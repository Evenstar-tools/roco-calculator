import { isDamageSkill } from "../domain/wing-extension.js";
import { getSkill, getSpirit, getTraitView } from "../domain/calculator-view-model.js";
import { getEffectiveTraits } from "../domain/effective-traits.js";
import { hasPersistentSkillProgression } from "../domain/choice-skill-sequence.js";
import { getSkillEffectInputs } from "../domain/skill-effects.js";
import { getSkillStatusEffectInputs } from "../domain/skill-status-effects.js";
import { getNegativeStatusInputs } from "../domain/negative-status-rules.js";
import { projectTriggerContext } from "../domain/trigger-controls.js";
import { normalizeNegativeStatusSide } from "../domain/negative-status.js";
import { getYarnTransformation, memoryGainedKey, readS6Memory, s6Response, whaleTurnControl } from "../domain/s6-card-traits.js";
import { moeRoute } from "../domain/battle-form.js";
import { skillEntriesForMode } from "../domain/skill-result/loadout.js";
import { firstActionTraits, flashChoices, s6TrackedCost } from "../domain/s6-turn.js";
import { poisonCastReady } from "../domain/s6-poison.js";
import { nextGuard } from "../domain/s6-tiger.js";
import { withBurnDecay } from "../domain/s6-burn-lifesteal.js";
import { projectBattleLevelHealth, updateMirroredTraitContext } from "./calculator-session.js";

const opposite = side => side === "attacker" ? "defender" : "attacker";
const outgoing = side => side === "attacker" ? "forward" : "reverse";
const traitsFor = (state, snapshot, side) => {
  const config = state.sides[side];
  return getEffectiveTraits(snapshot, { ...config, spirit: getSpirit(snapshot, config) });
};
const activeTraits = (state, snapshot, side) => traitsFor(state, snapshot, side).map(trait => trait.displayName ?? trait.name);
export const hasStarfallDefense = (state, snapshot, side) =>
  traitsFor(state, snapshot, side).some(t => t.name === "乌龟塔理论" && t.s6Adjusted);

function hasFlashSource(state, snapshot, side, name) {
  return skillEntriesForMode(state.sides[side], state.mode).some(entry => getSkill(snapshot, entry)?.name === name);
}
const both = ["attacker", "defender"];

export function needsS6Action(state, snapshot, side, skill) {
  if (!skill || snapshot?.meta?.seasonId !== "S6") return false;
  if (skill.s6CardRule || skill.id?.startsWith("skill_preview_s6_")) return true;
  if (hasStarfallDefense(state, snapshot, opposite(side))) return true;
  if (state.marks?.[side]?.positive?.id === "reassembly" && isDamageSkill(skill)) return true;
  return both.some(key => {
    const config = state.sides[key];
    return config.s6Turn || getSpirit(snapshot, config)?.introducedSeason === "S6" ||
      (key === side && config.skills.four.some(entry =>
        ["嗅迹", "糖酵解"].includes(getSkill(snapshot, entry)?.name)));
  });
}

export function s6EnergyShortfall(state, side, result) {
  const current = state.sides[side].s6Turn?.energy;
  return Number.isInteger(current) && Number.isInteger(result?.skillCost)
    ? Math.max(0, result.skillCost - current) : 0;
}

function change(state, side, patch) {
  const row = state.sides[side];
  const s6Turn = { ...row.s6Turn, ...patch };
  return { ...state, sides: { ...state.sides, [side]: { ...row, s6Turn } } };
}

// Apply to the active skill and any matching carried copies, not the action's slot.
function bumpControl(state, snapshot, side, key, amount, skillId) {
  if (!amount) return state;
  const direction = outgoing(side);
  const skills = state.sides[side].skills;
  function apply(entry, context) {
    const skill = getSkill(snapshot, entry);
    if (!skill || (skillId && skill.id !== skillId)) return context;
    const controls = getSkillEffectInputs(skill);
    const input = controls.find(item => item.contextKey === key);
    if (!input) return context;
    const total = Number(projectTriggerContext(context, controls)[key] ?? 0) + amount;
    return { ...context, [input.id]: total };
  }
  const four = skills.four.map(entry => {
    if (!entry) return entry;
    const context = apply(entry, entry.context);
    return context === entry.context ? entry : { ...(typeof entry === "string" ? { skillId: entry } : entry), context };
  });
  const row = state.directions[direction];
  const context = skills.single ? apply(skills.single, row.context) : row.context;
  return {
    ...state, directions: { ...state.directions, [direction]: { ...row, context } },
    sides: { ...state.sides, [side]: { ...state.sides[side], skills: { ...skills, four } } },
  };
}

function spend(state, side, amount) {
  const data = state.sides[side].s6Turn ?? {};
  const consumed = (data.spent ?? 0) + amount;
  const grants = Math.floor(consumed / 10) * 5;
  return change(state, side, {
    spent: consumed % 10, donations: (data.donations ?? 0) + grants,
  });
}

// A blank energy field tracks changes only. Never treat an unknown cost as a free use.
function adjustEnergy(state, snapshot, side, delta) {
  if (!delta) return state;
  const { energy, deltaEnergy = 0 } = state.sides[side].s6Turn ?? {};
  const known = Number.isInteger(energy);
  const limit = activeTraits(state, snapshot, side).includes("伏击") ? 5 : 10;
  const actual = known ? Math.max(-energy, Math.min(limit - energy, delta)) : delta;
  const next = change(state, side, known ? { energy: energy + actual } : { deltaEnergy: deltaEnergy + actual });
  return actual > 0 ? bumpControl(next, snapshot, side, "s6EnergyRestored", actual) : next;
}

const dragon = (state, snapshot, side) => activeTraits(state, snapshot, side).includes("诞生时的记忆");

export function setS6Moe(state, snapshot, side, layers, { gained = false, forceEgg = false } = {}) {
  const row = state.sides[side];
  const enemy = opposite(side);
  const enemyDragon = dragon(state, snapshot, enemy);
  const allowEgg = enemyDragon || dragon(state, snapshot, side);
  const depth = moeRoute(snapshot, row).length;
  const count = forceEgg && allowEgg ? depth : Math.max(0, Math.floor(layers || 0));
  const current = getSpirit(snapshot, row);
  const yarn = !row.ignoreTraits && !forceEgg && getYarnTransformation(current?.traitName);
  const egg = Boolean(!yarn && depth && count >= depth && allowEgg);
  const maximum = yarn ? 2 : depth - 1 + Number(egg);
  const moe = snapshot.meta?.seasonId === "S6" && depth ? Math.min(count, maximum) : count;
  let next = change(state, side, { moe, egg });
  if (enemyDragon && gained && moe > (row.s6Turn?.moe ?? 0)) {
    next = updateMirroredTraitContext(next, {
      direction: outgoing(enemy), key: memoryGainedKey("attacker"), value: true,
    }).state;
  }
  const updated = getSpirit(snapshot, next.sides[side]);
  const hpChanged = current?.raceStats?.hp !== updated?.raceStats?.hp ||
    Boolean(current?.moeEgg && !current.moePending) !== Boolean(updated?.moeEgg && !updated.moePending);
  return projectBattleLevelHealth(next, { side, snapshot, force: hpChanged });
}

export function finishDragonTurn(state, snapshot, side) {
  const direction = outgoing(side);
  if (!dragon(state, snapshot, side) || !readS6Memory("attacker", state.directions[direction].context).gained) return state;
  const layers = state.sides[side].s6Turn?.moe ?? 0;
  const next = setS6Moe(state, snapshot, side, layers + 1);
  return updateMirroredTraitContext(next, { direction, key: memoryGainedKey("attacker"), value: false }).state;
}

function addStatusLayers(state, side, key, amount) {
  const statuses = normalizeNegativeStatusSide(state.negativeStatuses?.[side]);
  return { ...state, negativeStatuses: { ...state.negativeStatuses, [side]: normalizeNegativeStatusSide({
    ...statuses, [key]: statuses[key] + amount,
  }) } };
}

function raiseCost(state, side) {
  return change(state, side, { costUp: Math.min(99, (state.sides[side].s6Turn?.costUp ?? 0) + 1) });
}

export function s6TurnAction(state, snapshot, side, action, value) {
  if (action === "firstAction" && activeTraits(state, snapshot, side).some(t => firstActionTraits.includes(t))) {
    return change(state, side, { firstAction: Boolean(value) });
  }
  if (action === "clearExtra") return change(state, side, { nextExtra: 0 });
  if (action === "burnTrigger" && activeTraits(state, snapshot, side).includes("膨化")) {
    return addStatusLayers(state, opposite(side), "burn", 8);
  }
  if (action === "iceTrigger" && activeTraits(state, snapshot, side).includes("抓到你了")) {
    const target = opposite(side);
    return raiseCost(addStatusLayers(state, target, "freeze", 1), target);
  }
  if (action === "flash" && activeTraits(state, snapshot, side).includes("灵光一闪") &&
      (!value || (flashChoices.includes(value) && hasFlashSource(state, snapshot, side, value)))) {
    return change(state, side, { flash: value || "" });
  }
  if (action === "fin") return change(state, side, { fin: value });
  if (action === "energy") {
    const limit = activeTraits(state, snapshot, side).includes("伏击") ? 5 : 10;
    return change(state, side, { energy: value == null ? null : Math.min(value, limit), deltaEnergy: 0 });
  }
  if (action === "restore") return adjustEnergy(state, snapshot, side, 1);
  if (action === "spent") return spend(state, side, value);
  if (action === "moe") return setS6Moe(state, snapshot, side, value);
  if (action === "egg") return setS6Moe(state, snapshot, side, 0, { forceEgg: value });
  if (action === "poison") return { ...state, negativeStatuses: { ...state.negativeStatuses,
    [side]: normalizeNegativeStatusSide({ ...state.negativeStatuses?.[side], poison: value }),
  } };
  if (action === "poisonApplications" || action === "poisonLoss") return change(state, side, { [action]: value });
  if (action === "flowerFirst" || action === "flowerPoison") return change(state, side, { [action]: value });
  if (action === "burnDecay" && activeTraits(state, snapshot, side).includes("血与火之诗")) {
    const direction = outgoing(side);
    const row = state.directions[direction];
    return { ...state, directions: { ...state.directions,
      [direction]: { ...row, overrides: withBurnDecay(row.overrides, value) },
    } };
  }
  if (action === "venomExhausted" && activeTraits(state, snapshot, side).includes("饮鸩止渴") && !state.sides[side].s6Turn?.venomExhausted) {
    const mark = state.marks?.[side]?.negative;
    const stacks = Math.min(99, 5 + (mark?.id === "poison" ? mark.stacks : 0));
    return change({ ...state, marks: { ...state.marks, [side]: {
      ...state.marks?.[side], negative: { id: "poison", stacks },
    } } }, side, { venomExhausted: true });
  }
  if (action !== "end") return state;
  let next = state;
  for (const key of both) {
    next = finishDragonTurn(next, snapshot, key);
    if (next.directions[outgoing(key)].context?.[whaleTurnControl]) {
      next = updateMirroredTraitContext(next, { direction: outgoing(key), key: whaleTurnControl, value: false }).state;
    }
    const turn = next.sides[key].s6Turn;
    if (turn?.fieldShield) {
      next = change(next, key, { fieldShield: turn.fieldShield === "extend" ? "next" : null });
      const dir = outgoing(key);
      const row = next.directions[dir];
      if (row.overrides?.activeDefenseStatus?.fieldShield) {
        next = { ...next, directions: { ...next.directions, [dir]: {
          ...row, overrides: { ...row.overrides, activeDefenseStatus: null },
        } } };
      }
    }
    if (turn?.flash) next = change(next, key, { flash: "" });
    if (turn?.grounded) next = change(next, key, { grounded: turn.grounded - 1 });
    if (turn?.anger) next = change(next, key, {
      anger: turn.anger.turns <= 1 ? null : { ...turn.anger, turns: turn.anger.turns - 1 },
    });
    if (!turn?.ban && !turn?.future?.length && !turn?.interrupted) continue;
    const future = (turn.future ?? []).map(count => count - 1);
    next = change(next, key, {
      ...(turn.interrupted ? { interrupted: null } : {}), future: future.filter(n => n > 0), ban: Math.max(0, (turn.ban ?? 0) - 1),
    });
    next = adjustEnergy(next, snapshot, key, 3 * future.filter(n => n === 0).length);
  }
  return next;
}

// A replacement has its own stats and energy. Team grants and scheduled refunds stay with the team.
export function carryS6Switch(before, state, snapshot, side) {
  if (snapshot?.meta?.seasonId !== "S6") return state;
  const prev = before.sides[side];
  const current = state.sides[side];
  if (!prev || prev.spiritId === current.spiritId) return state;
  const { future = [], donations = 0 } = prev.s6Turn ?? {};
  const traits = activeTraits(before, snapshot, side);
  const tailwind = traits.includes("纸鸢乘风");
  const barrel = traits.includes("木桶戏法");
  const row = { ...current };
  delete row.s6Turn;
  if (tailwind || barrel || future?.length || donations) row.s6Turn = { tailwind, future, donations, ...(barrel && { barrel }) };
  return { ...state, sides: { ...state.sides, [side]: row },
    negativeStatuses: { ...state.negativeStatuses, [side]: normalizeNegativeStatusSide() },
  };
}

export function s6ActivationContext(state, side, skill, context) {
  const enemy = state.sides[opposite(side)].s6Turn;
  const controls = getSkillStatusEffectInputs(skill);
  if (skill.s6CardRule && skill.name === "以毒攻毒") {
    const layers = state.negativeStatuses?.[opposite(side)]?.poison;
    const control = controls.find(c => c.contextKey === "poisonStacks");
    if (layers && control) return { ...context, [control.id]: layers, poisonStacks: layers };
  }
  const difference = controls.find(input => input.contextKey === "s6EnergyLead");
  const own = state.sides[side].s6Turn;
  if (difference && Number.isInteger(own?.energy) && Number.isInteger(enemy?.energy)) {
    const lead = Math.max(0, own.energy - enemy.energy);
    return { ...context, [difference.id]: lead, s6EnergyLead: lead };
  }
  const energy = controls.find(input => input.contextKey === "enemyEnergy");
  if (energy && Number.isInteger(enemy?.energy)) return { ...context, [energy.id]: enemy.energy, enemyEnergy: enemy.energy };
  return context;
}

function counterSucceeded(skill, context) {
  // 硬门的攻击目标已在 s6GateIssue 校验。其余只读本次招式实际提供的成功条件。
  if (skill.s6CardRule && skill.name === "硬门") return true;
  const inputs = [...getSkillEffectInputs(skill), ...getSkillStatusEffectInputs(skill), ...getNegativeStatusInputs(skill)];
  const selected = projectTriggerContext(context, inputs);
  return inputs.some(({ contextKey }) => /^(?:counterTriggered|defenseCounterSucceeded|counter(?:Attack|Defense|State)Succeeded|negativeStatusCounter(?:Attack|Defense|State))$/.test(contextKey) &&
    selected[contextKey] === true);
}

export function afterS6Action(state, { snapshot, calculation, side, skill, context, result, extraCast, firstAction, repeated, operations = {} }) {
  const target = opposite(side);
  const user = state.sides[side], enemy = state.sides[target];
  const spirit = getSpirit(snapshot, user);
  const effective = getEffectiveTraits(snapshot, { ...user, spirit });
  const traits = effective.map(trait => trait.displayName ?? trait.name);
  const opposed = activeTraits(state, snapshot, target);
  const isAttack = ["physical", "magical", "dual"].includes(skill.category);
  const sameType = (user.types ?? spirit.types)?.includes(skill.type);
  const turn = user.s6Turn ?? {};
  const ownCost = result?.skillCost ?? s6TrackedCost(skill, context, getSkillEffectInputs(skill), user.spiritId).cost;
  const notices = [];
  let next = state;
  if (turn.firstAction) next = change(next, side, { firstAction: false });
  if (turn.nextExtra && !extraCast) next = change(next, side, { nextExtra: 0 });
  if (skill.name === "冰晶坠" && result?.mainDamage > 0) next = raiseCost(next, target);
  if (skill.name === "过载回路" || (skill.name === "电磁偏转" && counterSucceeded(skill, context))) {
    next = change(next, side, { nextExtra: Math.min(99, (next.sides[side].s6Turn?.nextExtra ?? 0) + 1) });
    notices.push("下次出招次数 +1");
  }
  if (turn.tailwind) next = change(next, side, { tailwind: false });
  if (isAttack && opposed.includes("定向保护") && result?.mainDamage > 0) {
    const direction = outgoing(side);
    const hits = result.hitDamages?.filter(amount => amount > 0).length ?? 1;
    for (const guard of nextGuard(state.directions[direction].context, result.typeLabel ?? skill.type, hits)) {
      next = updateMirroredTraitContext(next, { direction, ...guard }).state;
    }
  }
  if (turn.barrel) next = change(next, side, { barrel: false });
  if (operations.s6Quench || (turn.quench && isAttack)) next = change(next, side, { quench: Boolean(operations.s6Quench) });
  if (isAttack && enemy.s6Turn?.barrel) next = change(next, target, { barrel: false });
  const direction = outgoing(side);
  if (traits.includes("段折翼")) {
    const input = getTraitView(snapshot, spirit, "attacker").inputs.find(c => c.contextKey === "s6LateWing");
    if (input) next = updateMirroredTraitContext(next, { direction, key: input.id, value: false }).state;
  }
  const response = s6Response(effective, state.directions[direction].context);
  if (response) {
    const success = counterSucceeded(skill, context);
    const keep = response.ready && response.name === "圣火骑士" && !isAttack;
    if (success || (response.ready && !keep)) next = updateMirroredTraitContext(next, {
      direction, key: response.key, value: success,
    }).state;
  }
  if (operations.s6Rekindle) next = bumpControl(next, snapshot, side, "s6RekindleCount", 1);
  if (operations.s6Immobilize) next = change(next, target, { grounded: 3 });
  if (traits.includes("反折鳍") || (traits.includes("霸王餐") && ownCost <= 1)) {
    const index = state.mode === "four" ? state.directions[outgoing(target)].selectedSkillIndex ?? 0 : 0;
    const selected = getSkill(snapshot, state.mode === "four" ? enemy.skills.four[index] : enemy.skills.single);
    const otherCost = calculation?.[outgoing(target)]?.results?.[index]?.skillCost ?? selected?.cost;
    if (traits.includes("反折鳍")) next = change(next, side, {
      fin: Number.isInteger(ownCost) && Number.isInteger(otherCost) && ownCost > otherCost,
    });
    if (traits.includes("霸王餐") && Number.isInteger(ownCost) && ownCost <= 1 && selected) {
      next = change(next, target, { anger: { turns: 3, skillId: selected.id } });
      notices.push("激怒 · 除" + selected.name + "外能耗 +3");
    }
  }
  if (skill.type === "水" && skill.name !== "跳水") next = bumpControl(next, snapshot, side, "s6OtherWaterUses", 1);
  if (operations.s6BanTurns) next = change(next, target, { ban: operations.s6BanTurns });
  if (operations.s6Discount) next = change(next, side, { discount: (turn.discount ?? 0) + operations.s6Discount });
  if (Number.isInteger(ownCost) && ownCost >= 0) {
    if (!extraCast && Number.isInteger(turn.energy)) next = adjustEnergy(next, snapshot, side, -ownCost);
    if (repeated && !hasPersistentSkillProgression(skill) &&
        getSkillEffectInputs(skill).some(input => input.contextKey === "skillUseCount")) {
      next = bumpControl(next, snapshot, side, "skillUseCount", 1, skill.id);
    }
    if (traits.includes("甜味信息素")) next = spend(next, side, ownCost);
    if (skill.name !== "嗅迹" && ownCost <= 1) next = bumpControl(next, snapshot, side, "s6OtherCheapUses", 1);
  } else if (traits.includes("甜味信息素") || Number.isInteger(turn.energy)) {
    notices.push("能耗待填，未扣除或累计");
  }
  const defeated = isAttack && result?.status === "exact" && result.lethal && result.totalDamage > 0;
  const rallied = defeated && traits.find(name => name === "振奋虫心" || name === "网布窥天");
  const grants = (operations.s6Donations ?? 0) + (rallied ? 5 : 0);
  if (grants) {
    next = change(next, side, { donations: (next.sides[side].s6Turn?.donations ?? 0) + grants });
    if (rallied) notices.push(rallied + " · 随机奉献 +5");
  }
  if (firstAction && traits.includes("噼啪噼啪！")) next = adjustEnergy(next, snapshot, side, 2);
  if (operations.ownEnergyGain) next = adjustEnergy(next, snapshot, side, operations.ownEnergyGain);
  if (operations.s6StealEnergy) {
    const stolen = Math.min(operations.s6StealEnergy, enemy.s6Turn?.energy ?? operations.s6StealEnergy);
    next = adjustEnergy(next, snapshot, target, -stolen);
    next = adjustEnergy(next, snapshot, side, stolen);
  }
  if (sameType && traits.includes("致：未来")) {
    next = adjustEnergy(next, snapshot, target, -1);
    next = change(next, side, { future: [...turn.future ?? [], 2] });
  }
  if (sameType && traits.includes("交叉步法")) {
    const skills = [...new Set([...turn.steps ?? [], skill.id])];
    next = change(next, side, { steps: skills });
    const input = getTraitView(snapshot, spirit, "attacker")?.inputs?.find(c => c.contextKey.includes("s6CrossStepActive"));
    if (skills.length >= 2 && input) next = updateMirroredTraitContext(next, {
      direction: outgoing(side), key: input.id, value: true,
    }).state;
  }

  function addStatus(recipient, key, amount) {
    next = addStatusLayers(next, recipient, key, amount);
    const label = { burn: "灼烧", poison: "中毒", parasitism: "寄生", electrified: "引电" }[key];
    notices.push((recipient === "attacker" ? "攻击方" : "防御方") + label + " +" + amount);
  }
  if (operations.s6Parasites) addStatus(target, "parasitism", operations.s6Parasites);
  if (operations.s6Electrified || (traits.includes("灵光一闪") && turn.flash === "感应起电" &&
      isAttack && skill.type === "光" && hasFlashSource(state, snapshot, side, turn.flash))) addStatus(target, "electrified", 1);
  const flower = traits.includes("花羽粉");
  const appliedPoison = (operations.targetPoisonLayers ?? 0) + (isAttack && flower ? (turn.flowerPoison ?? 0) * (result?.hitCount ?? 1) : 0);
  if (appliedPoison > 0) {
    addStatus(target, "poison", appliedPoison);
    next = change(next, side, { poisonApplications: Math.min(99, (turn.poisonApplications ?? 0) + 1) });
  }
  if (flower && turn.flowerFirst) {
    next = change(next, side, { flowerFirst: false, flowerPoison: Math.min(99, (turn.flowerPoison ?? 0) + 1) });
    notices.push("花羽粉 · 附加中毒 +1");
  }
  for (const mark of operations.markApplications ?? []) {
    if (mark.id === "poison") notices.push("中毒印记 +" + mark.stacks);
  }
  if (skill.s6CardRule && skill.name === "投毒" && poisonCastReady(user, state.negativeStatuses?.[target]?.poison)) {
    next = bumpControl(next, snapshot, side, "s5PoisonPowerGrowthCount", 1);
  }
  if (skill.name === "热失控") addStatus(target, "burn", 20);
  const moe = enemy.s6Turn?.moe;
  if (isAttack && opposed.includes("弹溜溜") && moe > 0) {
    next = change(next, target, { moe: 0, egg: false, leave: true });
    notices.push("弹溜溜 · 解除萌化并离场");
  }
  return { state: next, clearEnemy: isAttack && opposed.includes("弹溜溜") && moe > 0, notice: notices.join(" · ") };
}
