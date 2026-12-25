import { getYarnTransformation } from "./s6-card-traits.js";
import { getSnapshotIndexes } from "./snapshot-indexes.js";
import { hasCompleteRaceStats } from "./stat.js";

function bossPath(boss, member) {
  return boss.previewIdentity?.cardEvidence?.kind === "boss-video" && boss.evolutionChainIds?.includes(member.id);
}

function samePath(left, right) {
  return Boolean(left && right && (left.id === right.id ||
    bossPath(left, right) || bossPath(right, left) ||
    left.evolutionChainIds?.includes(right.id) && right.evolutionChainIds?.includes(left.id)));
}

export function getBattleFormChoices(spirits, side) {
  const source = spirits.find((spirit) => spirit.id === side?.spiritId);
  const branch = spirits.find((spirit) => spirit.id === side?.battleForm?.branchId) ?? source;
  return spirits.filter((spirit) => samePath(source, spirit) && samePath(branch, spirit) && hasCompleteRaceStats(spirit.raceStats));
}

export function isValidBattleForm(snapshot, side) {
  const form = side?.battleForm;
  if (!form) return true;
  const spirits = getSnapshotIndexes(snapshot).spirits;
  const source = spirits[side.spiritId], branch = spirits[form.branchId], target = spirits[form.spiritId];
  return Boolean(samePath(source, branch) && samePath(source, target) && samePath(branch, target) && hasCompleteRaceStats(target.raceStats));
}

function equivalentTrait(left, right) {
  return left === right || [
    ["鼓气", "三鼓作气"],
    ["挺起胸脯", "“国王”的威严"],
  ].some((names) => names.includes(left) && names.includes(right));
}

function selectedBattleSpirit(snapshot, side) {
  const spirits = getSnapshotIndexes(snapshot).spirits;
  const source = spirits[side?.spiritId];
  if (!source || !side.battleForm) return source;
  if (!isValidBattleForm(snapshot, side)) throw new TypeError("本场形态不属于当前精灵分支");
  const form = spirits[side.battleForm.spiritId];
  if (form.previewIdentity?.cardEvidence?.kind === "boss-video") {
    return { ...form, battleFormTraitRetained: false };
  }
  // 毛线虫的两条同阶路线通过特性互变，当前形态决定系别和特性。
  const yarn = getYarnTransformation(source.traitName);
  if (yarn && yarn.target === form.fullName && yarn.nextTrait === form.traitName) {
    return { ...form, battleFormTraitRetained: false };
  }
  const equivalent = equivalentTrait(source.traitName, form.traitName);
  return {
    ...form,
    // 本场只换形态与种族值，不重新配招、换属性或触发入场。
    types: source.types,
    traitIds: equivalent ? form.traitIds : source.traitIds,
    traitName: equivalent ? form.traitName : source.traitName,
    traitDescription: equivalent ? form.traitDescription : source.traitDescription,
    traitSourceSpirit: source,
    battleFormTraitRetained: !equivalent,
  };
}

// 伊莎贝拉只替换战斗中的一号位，不覆盖原配招、原技能的状态或收藏。
export function withS6BossSkills(snapshot, state) {
  if (snapshot?.meta?.seasonId !== "S6" || !state?.sides) return state;
  let sides = state.sides;
  for (const key of ["attacker", "defender"]) {
    const side = sides[key];
    if (!side?.skills?.four || side.ignoreTraits) continue;
    const form = selectedBattleSpirit(snapshot, side);
    const forced = (form?.traitSourceSpirit ?? form)?.previewDefaults?.forcedSkillId;
    if (!forced) continue;
    const [first, ...others] = side.skills.four;
    if (first?.fixedSlotSource === form.traitName) continue;
    const skill = first?.skillId === forced ? first : { skillId: forced };
    const four = [{ ...skill, fixedSlotSource: form.traitName }, ...others];
    sides = { ...sides, [key]: { ...side, skills: { ...side.skills, four } } };
  }
  return sides === state.sides ? state : { ...state, sides };
}

const stages = ["一阶", "二阶", "三阶", "首领"];

// 进化链的第一个元素可能是当前形态。只沿本分支逐阶回退，同阶互变由特性处理。
export function moeRoute(snapshot, side) {
  const source = selectedBattleSpirit(snapshot, side);
  if (!source) return [];
  const index = getSnapshotIndexes(snapshot).spirits;
  const branch = source.previewIdentity?.cardEvidence?.kind === "boss-video" ? source : index[side.battleForm?.branchId] ?? source;
  const route = [source];
  for (const stage of stages.slice(0, Math.max(0, stages.indexOf(source.stage))).reverse()) {
    const candidates = (branch.evolutionChainIds ?? []).map(id => index[id])
      .filter(row => row?.stage === stage && samePath(source, row) && samePath(branch, row));
    if (candidates.length > 1) break;
    if (candidates.length) route.push(candidates[0]);
  }
  return route;
}

export function resolveBattleSpirit(snapshot, side) {
  if (!side?.s6Turn?.moe || snapshot.meta?.seasonId !== "S6") return selectedBattleSpirit(snapshot, side);
  const route = moeRoute(snapshot, side);
  const source = route[0];
  if (!source) return source;
  const target = route[Math.min(side.s6Turn.moe, route.length - 1)];
  const moeEgg = side.s6Turn.egg === true && side.s6Turn.moe >= route.length;
  // 未公布低阶数据时保留可编辑的原配置，禁用依赖低阶六维的伤害。
  if (!hasCompleteRaceStats(target.raceStats)) return { ...source, moePending: target.fullName, moeEgg };
  if (source.id === target.id) return { ...source, moeEgg };
  return {
    ...target, moeEgg, types: source.types, traitName: source.traitName,
    traitDescription: source.traitDescription, traitIds: source.traitIds,
    traitSourceSpirit: source.traitSourceSpirit ?? source, battleFormTraitRetained: true,
  };
}
