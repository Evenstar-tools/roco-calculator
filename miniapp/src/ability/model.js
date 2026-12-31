import { hasCompleteRaceStats, calculateAllPanelStats } from "../shared/domain/stat.js";
import { getNatureMultipliers, STAT_LABELS, NATURES } from "../shared/domain/natures.js";
import { resolveS5PreviewBattleLevel } from "../shared/domain/battle-level.js";
import { calculateDurability } from "../shared/features/team-ability/domain/durability.js";
import { createSpeedModifiers } from "../shared/features/team-ability/domain/speed-modifiers.js";
import { createBaseSpeedGroups, createSpeedTargetCatalog, selectBaseSpeedGroups } from "../shared/features/team-ability/domain/ranking-tools.js";
import { SPEED_TARGET_PROFILES, findNearestSpeedTarget } from "../shared/features/team-ability/domain/speed-targets.js";
import { transitionAbilityInvestment, validateAbilityInvestment, analyzeSpeedBreakpoints,
  isDurabilityBuildApplicable, recommendDurabilityBuilds } from "./ability-analysis.js";

export { NATURES, STAT_LABELS, createBaseSpeedGroups, selectBaseSpeedGroups, transitionAbilityInvestment };
export const statKeys = ["physicalAttack", "magicalAttack", "speed", "hp", "physicalDefense", "magicalDefense"];
export const metrics = [["combined", "综合"], ["physical", "物理"], ["magical", "魔法"]];
export const profiles = [...Object.values(SPEED_TARGET_PROFILES), { id: "special", label: "特殊口径" }];
export const defaults = ["positive-max", "neutral-max", "neutral-zero", "special"];
export const zeroValues = Object.fromEntries(statKeys.map(key => [key, 0]));
export function configure(ctx) {
  const side = ctx.member ?? ctx.source?.sides?.[ctx.side];
  const spirit = ctx.snapshot.spirits.find(item => item.id === side?.spiritId);
  if (!spirit || !hasCompleteRaceStats(spirit.raceStats)) return null;
  return {
    ...side, spirit, raceStats: spirit.raceStats,
    level: ctx.member ? (side.level ?? 60) : resolveS5PreviewBattleLevel(ctx.snapshot, ctx.source, ctx.side),
    natureId: side.natureId ?? side.nature ?? "neutral",
    displayIvs: Object.fromEntries(statKeys.map(key => [key, Number(side.displayIvs?.[key] ?? 0)])),
  };
}
export function panelFor(config) {
  const panel = calculateAllPanelStats({ spirit: config.spirit, displayIvs: config.displayIvs,
    natureMultipliers: getNatureMultipliers(config.natureId), level: config.level });
  const durability = calculateDurability({ maxHp: panel.hp, physicalDefense: panel.physicalDefense, magicalDefense: panel.magicalDefense });
  return { panel, durability };
}
export function targetsFor(snapshot, ids) {
  return createSpeedTargetCatalog({ snapshot, profiles: ids }).map(target => target.specialLabel
    ? target : { ...target, id: target.profileId + ":" + target.id })
    .sort((a, b) => b.speed - a.speed);
}
export function targetMatches(target, needle) {
  const value = needle.trim().toLowerCase();
  if (!value) return true;
  if (/^\d+$/.test(value)) return String(target.speed) === value;
  const spirit = target.spirit;
  return [target.name, spirit?.initials, spirit?.pinyin, ...(spirit?.aliases ?? [])]
    .some(text => text?.toLowerCase().includes(value));
}
export function analyze(snapshot, draft, { targets, targetId, active, locks, mode }) {
  const validation = validateAbilityInvestment({ values: draft.displayIvs });
  const { panel, durability } = panelFor(draft);
  const getModifiers = currentSpeed => createSpeedModifiers({ snapshot, spirit: draft.spirit, configuration: draft, currentSpeed });
  const modifiers = getModifiers(panel.speed);
  const cache = new Map();
  const bonus = speed => {
    if (!active.length) return 0;
    if (!cache.has(speed)) cache.set(speed, getModifiers(speed).filter(modifier => active.includes(modifier.id))
      .reduce((sum, modifier) => sum + modifier.amount, 0));
    return cache.get(speed);
  };
  const speedBonus = bonus(panel.speed);
  const speed = panel.speed + speedBonus;
  const target = targets.find(t => t.id === targetId) ?? findNearestSpeedTarget(targets, speed);
  const constraint = { mode, flatBonus: speedBonus, speedBonusForSpeed: bonus, targetSpeed: target?.speed };
  const speedResult = target && analyzeSpeedBreakpoints({
    configuration: draft, target: target.speed, speedBonus, speedBonusForSpeed: bonus, snapshotId: snapshot.meta?.id,
  });
  const recommendation = validation.valid && (mode !== "at-least" || target) ? recommendDurabilityBuilds({
    current: draft, lockedDimensions: locks, compareDefensiveNatures: true, speedConstraint: constraint, snapshotId: snapshot.meta?.id,
  }) : null;
  return { validation, panel, durability, modifiers, speed, speedResult, target, constraint, recommendation };
}

export function changes(config, build) {
  return config.natureId !== build.natureId || statKeys.some(key => config.displayIvs[key] !== build.values[key]);
}
export async function applyPlan(ctx, draft, candidate, locks, constraint) {
  if (!candidate || !isDurabilityBuildApplicable({ current: draft, candidate, lockedDimensions: locks, speedConstraint: constraint })) {
    return "方案已不满足当前约束，请重新选择";
  }
  const original = configure(ctx);
  if (!original || original.spiritId !== draft.spiritId || !changes(original, candidate)) return "没有可应用的改动";
  const displayIvs = { ...candidate.values };
  if (ctx.member) {
    if (typeof ctx.onApplyMember !== "function" ||
        await ctx.onApplyMember({ ...ctx.member, displayIvs, natureId: candidate.natureId }) === false) {
      return "队员已变化，请返回重试";
    }
  } else {
    const { side, source, store, onApply } = ctx;
    if (typeof onApply !== "function" || store?.getState?.() !== source) return "对战配置已变化，请返回重试";
    const next = { ...source.sides[side], displayIvs, nature: candidate.natureId };
    // A restored panel cache must not override the updated training values.
    delete next.panelStats;
    delete next.natureMultipliers;
    if (Object.hasOwn(next, "natureId")) next.natureId = candidate.natureId;
    if (await onApply({ ...source, sides: { ...source.sides, [side]: next } }) === false) return "未能应用到当前对战";
  }
  return "";
}
