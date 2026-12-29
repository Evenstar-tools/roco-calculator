import { buildCombatState } from "../../shared/build-combat-state.js";
import { buildCalculatorViewModel, getSpirit } from "../../shared/domain/calculator-view-model.js";
import { getSnapshotIndexes } from "../../shared/domain/snapshot-indexes.js";
import { damagePresentation } from "../../shared/domain/result-presentation.js";
import { hasCompleteRaceStats } from "../../shared/domain/stat.js";
import { withS5PreviewCalculationGuard } from "../../shared/features/s5-preview/calculation-guard.js";
import { withS5PreviewSettlements } from "../../shared/features/s5-preview/settlement.js";
import { projectBattleLevelHealth } from "../../shared/state/calculator-session.js";

export const fields = [
  ["hp", "生命"], ["physicalAttack", "物攻"], ["physicalDefense", "物防"],
  ["speed", "速度"], ["magicalAttack", "魔攻"], ["magicalDefense", "魔防"],
];
export const roles = ["attacker", "defender"];
const incoming = { attacker: "reverse", defender: "forward" };
const positive = n => Number.isSafeInteger(n) && n > 0;
const total = stats => fields.reduce((sum, [key]) => sum + stats[key], 0);

// The catalog is newest first. Stop before any gap, duplicate or stale patch.
// The record before an older patch also reverses every newer change.
export function historyOptions(spirit, records) {
  if (!Array.isArray(records) || !spirit || !hasCompleteRaceStats(spirit.raceStats) ||
      spirit.previewIdentity?.raceStatsPlaceholder) return [];
  const rows = records.filter(record => record?.id === spirit.id && (!record.kind || record.kind === "spirits"));
  const stats = { ...spirit.raceStats };
  const options = [];
  for (const { patch, items } of rows) {
    if (!patch?.id || !patch.date || rows.filter(r => r.patch?.id === patch.id).length !== 1 ||
        !Array.isArray(items)) break;
    if (items.some(item => item?.kind !== "stat")) break;
    const seen = new Set();
    for (const { field, before, after } of items) {
      if (!fields.some(([key]) => field === key) || seen.has(field) || !positive(before) ||
          !positive(after) || stats[field] !== after) return options;
      seen.add(field);
      stats[field] = before;
    }
    if (items.some(item => item.before !== item.after) && positive(total(stats))) {
      options.push({ id: patch.id, date: patch.date, stats: { ...stats, total: total(stats) } });
    }
  }
  return options;
}

function readHealth(input, health) {
  const percent = input.context?.currentHpPercent;
  const specified = Number.isFinite(percent);
  const full = input.currentHp == null && (!specified || percent === 100);
  // The HP box also writes the exact derived percentage. Keep that HP fixed
  // unless the source specifies percentage or only a rounded HP accompanies it.
  const derived = health.currentHp / health.maxHp * 100;
  const ratio = input.hpInputMode === "percent" || (input.currentHp == null && specified) ||
    (input.hpInputMode == null && specified && Math.abs(derived - percent) > 1e-8 &&
      Math.round(health.maxHp * percent / 100) === input.currentHp);
  return { ...health, mode: full ? "full" : ratio ? "percent" : "hp",
    percent: ratio && specified ? percent : derived };
}

function evaluate(snapshot, state, direction) {
  // Do not build the entire selection list on every numeric input.
  const spiritIndex = { values: () => roles.map(side => getSpirit(snapshot, state.sides[side])) };
  const view = buildCalculatorViewModel({ snapshot, state, activeDirection: direction, spiritIndex });
  const settled = withS5PreviewCalculationGuard(withS5PreviewSettlements(view, snapshot, state), snapshot, state);
  if (!settled.result || !roles.every(side => positive(settled.sides[side].health?.maxHp))) {
    throw new Error("当前对战暂不能试算");
  }
  return settled;
}

export function currentTrial(snapshot, source, direction) {
  if (!source?.sides || !source.directions?.forward || !source.directions.reverse) {
    return { error: "请从当前对战打开试算" };
  }
  try {
    let state = buildCombatState(source, snapshot);
    const spirits = {};
    for (const side of roles) {
      const spirit = getSpirit(snapshot, state.sides[side]);
      if (!spirit) return { error: "请在对战中选好双方精灵" };
      if (spirit.moePending || spirit.calculationStatus === "pending-race-stats" ||
          !hasCompleteRaceStats(spirit.raceStats)) return { error: (spirit.moePending || spirit.fullName) + "种族值待确认" };
      spirits[side] = spirit;
      const input = state.directions[incoming[side]];
      const ratio = input.context?.currentHpPercent;
      if ((input.currentHp != null && (!Number.isSafeInteger(input.currentHp) || input.currentHp < 0)) ||
          (ratio != null && (!Number.isFinite(ratio) || ratio < 0 || ratio > 100))) return { error: "请检查当前生命" };
      const percentOnly = input.currentHp == null && Number.isFinite(ratio) && ratio !== 100;
      const projected = projectBattleLevelHealth(state, { snapshot, side, force: true,
        hpInputMode: percentOnly ? "percent" : input.hpInputMode });
      // Preserve the calculator's precise condition (e.g. 50% of odd HP)
      // until the current HP actually needs clamping or materialization.
      if (projected.directions[incoming[side]].currentHp !== input.currentHp) state = projected;
    }
    const view = evaluate(snapshot, state, direction);
    const health = {};
    for (const side of roles) health[side] = readHealth(source.directions[incoming[side]], view.sides[side].health);
    return { snapshot, state, spirits, view, direction, health };
  } catch {
    return { error: "请检查对战形态和技能配置" };
  }
}

function trialSnapshot(base, edits) {
  const { snapshot, spirits } = base;
  const sides = { ...base.state.sides };
  const list = snapshot.spirits.slice();
  const learnsets = [...(snapshot.learnsets ?? [])];
  const mirror = spirits.attacker.id === spirits.defender.id;
  for (const side of roles) {
    const raceStats = edits[side];
    if (!raceStats) continue;
    const spirit = spirits[side];
    const { panelStats, ...config } = sides[side];
    if (!mirror) {
      const index = list.findIndex(item => item.id === spirit.id);
      list[index] = { ...list[index], raceStats };
      sides[side] = config;
      continue;
    }
    // Give only the edited side a private identity in mirror matches. The
    // resolved form already carries its retained trait and transformed types.
    const id = "trial:" + side + ":" + spirit.id;
    list.push({ ...spirit, id, raceStats });
    const pool = learnsets.find(entry => entry.spiritId === config.spiritId);
    if (pool) learnsets.push({ ...pool, spiritId: id });
    delete config.battleForm;
    if (config.s6Turn?.moe) config.s6Turn = { ...config.s6Turn, moe: 0 };
    sides[side] = { ...config, spiritId: id };
  }
  return { snapshot: { ...snapshot, spirits: list, learnsets }, sides };
}

export function revisedTrial(base, drafts, modes = {}) {
  if (base.error) return base;
  const edits = {};
  const invalid = {};
  for (const side of roles) {
    const current = base.spirits[side].raceStats;
    const stats = { ...current };
    for (const [key] of fields) {
      const text = String(drafts[side]?.[key] ?? current[key]);
      if (!/^\d+$/.test(text) || !positive(Number(text))) (invalid[side] ??= []).push(key);
      else stats[key] = Number(text);
    }
    if (fields.some(([key]) => current[key] !== stats[key])) {
      stats.total = total(stats);
      if (!positive(stats.total)) return { error: "种族值超出范围" };
      edits[side] = stats;
    }
  }
  if (Object.keys(invalid).length) return { invalid, error: "请输入正整数" };
  if (!Object.keys(edits).length) return { view: base.view };
  try {
    const { snapshot, sides } = trialSnapshot(base, edits);
    let state = { ...base.state, sides };
    for (const side of roles) {
      if (!edits[side] || edits[side].hp === base.spirits[side].raceStats.hp) continue;
      const key = incoming[side];
      const { currentHp, mode, percent } = base.health[side];
      const input = state.directions[key];
      const hp = { ...input, currentHp: mode === "full" ? null : currentHp,
        context: { ...input.context, currentHpPercent: percent } };
      state = { ...state, directions: { ...state.directions, [key]: hp } };
      state = projectBattleLevelHealth(state, { snapshot, side, force: true,
        hpInputMode: modes[side] ?? base.health[side].mode });
    }
    const view = evaluate(snapshot, state, base.direction);
    if (roles.some(side => Object.values(view.sides[side].panelStats).some(n => !Number.isSafeInteger(n)))) {
      return { error: "面板数值超出范围" };
    }
    return { view };
  } catch {
    return { error: "请检查试算数值" };
  }
}

export function outcome(result, hp) {
  if (!result?.skillId) return { message: result?.reason || "未选技能" };
  if (!result.statusOnly && result.status !== "exact") {
    const reason = result.reason;
    return { message: reason === "非伤害技能不计算伤害" ? "非伤害" :
      result.status === "needs_input" ? "待输入" : "暂不可算", reason };
  }
  const shown = damagePresentation(result);
  if (shown.damage == null && !shown.freezeLethal) return { message: "非伤害" };
  if (shown.damage != null && (!Number.isSafeInteger(shown.damage) || shown.damage < 0)) return { message: "暂不可算" };
  if (hp === 0) return { message: "目标已倒下" };
  const left = shown.remainingHp ?? Math.max(0, hp - shown.damage);
  return { damage: shown.damage, left, lethal: shown.lethal || left === 0,
    freeze: shown.freezeLethal, status: shown.statusDamage > 0 };
}

export function resultRows(base, trial) {
  const { state, direction, view, snapshot } = base;
  const config = state.directions[direction];
  const source = config.selectedDamageSource;
  const sourceKey = direction === "forward" ? "attacker" : "defender";
  const skills = state.sides[sourceKey].skills;
  const slots = state.mode === "four" ? skills.four : [skills.single];
  const knownSkills = getSnapshotIndexes(snapshot).skills;
  const rows = slots.map((slot, i) => {
    const row = view.result.results[i];
    const changed = trial.view?.result.results[i];
    const slotId = typeof slot === "string" ? slot : slot?.skillId ?? slot?.id;
    const missing = slotId && !knownSkills[slotId] && !row?.skillId;
    const describe = (r, hp) => missing ? { message: "未知技能" } : outcome(r, hp);
    return {
      index: i, name: row?.skillName || "技能 " + (i + 1), id: row?.skillId,
      known: !!knownSkills[row?.skillId],
      active: (!source || source === "skill") && i === (state.mode === "four" ? config.selectedSkillIndex : 0),
      before: describe(row, view.result.defenderHp),
      after: trial.view && changed?.skillId === row?.skillId ? describe(changed, trial.view.result.defenderHp) : null,
    };
  });
  if (source === "trait" || source === "bloodline") {
    const row = view.result.selectedResult;
    if (row?.skillId && !rows.some(item => item.id === row.skillId)) rows.unshift({
      index: -1, name: row.skillName || (source === "trait" ? "特性" : "血脉"), active: true,
      before: outcome(row, view.result.defenderHp),
      after: trial.view && outcome(trial.view.result.selectedResult, trial.view.result.defenderHp),
    });
  }
  return rows;
}
