import { calculateAllPanelStats, scaleEggStats } from "../stat.js";
import { resolveBattleSpirit } from "../battle-form.js";
import { s6SlotCost } from "../s6-card-traits.js";
import { refractionEnergyReduction } from "../refraction.js";
import { getEffectiveTraits } from "../effective-traits.js";
import { pressureValveUseCount } from "../skill-status-effects.js";
import { getSkillEffectInputs } from "../skill-effects.js";
import { s6CostReduction, s6TrackedCost } from "../s6-turn.js";
import { finiteNumber } from "./numeric.js";

function resolveNatureMultipliers(side, snapshot) {
  if (side.natureMultipliers) return side.natureMultipliers;
  if (side.nature?.multipliers) return side.nature.multipliers;
  if (side.nature && typeof side.nature === "object") return side.nature;
  if (typeof side.nature === "string" && Array.isArray(snapshot.natures)) {
    return (
      snapshot.natures.find(
        (nature) => nature.id === side.nature || nature.name === side.nature,
      )?.multipliers ?? {}
    );
  }
  return {};
}

export function skillEntriesForMode(side, mode) {
  if (mode === "four") {
    const entries = side.skills?.four ?? side.fourSkills ?? [];
    return Array.from(
      { length: Math.max(4, entries.length) },
      (_, index) => entries[index] ?? null,
    );
  }
  const single = side.skills?.single ?? side.singleSkill ?? side.skill ?? null;
  return [Array.isArray(single) ? (single[0] ?? null) : single];
}

export function resolveSkillEntity(entry, skillsById) {
  if (!entry) return null;
  if (typeof entry === "string") return skillsById[entry] ?? null;
  if (entry.skill && typeof entry.skill === "object") return entry.skill;
  const skillId = entry.skillId ?? entry.id;
  return skillsById[skillId] ?? (entry.category ? entry : null);
}

export function resolveEmbeddedDamageSkill(skill) {
  if (skill?.name !== "硬门") return skill;
  return {
    ...skill,
    basePower: 90,
    category: "physical",
    type: "武",
  };
}

export function isAdjacentPowerSkill(skill) {
  return skill?.name === "六自由度" || skill?.name === "钢钻";
}

export function entryDetails(entry) {
  return entry && typeof entry === "object" ? entry : {};
}

export function pressureValveFixedPowerAdds(entries, skillsById) {
  return Object.fromEntries(Object.entries(pressureValvePowerSources(entries, skillsById))
    .map(([slot, sources]) => [slot, sources.reduce((sum, source) => sum + source.amount, 0)]));
}

export function pressureValvePowerSources(entries, skillsById) {
  if (entries.length < 4) return {};
  const additions = {};
  entries.slice(0, 4).forEach((entry, index) => {
    const skill = resolveSkillEntity(entry, skillsById);
    if (skill?.name !== "减压阀") return;
    const useCount = pressureValveUseCount(skill, entryDetails(entry).context);
    const bonus = 10 + useCount * 20;
    const sources = [{ kind: "skill", id: `${skill.id}:${index}:passive`, name: `减压阀·被动 +${bonus}${useCount ? `（使用${useCount}次）` : ""}`, count: 0, amount: bonus }];
    for (const adjacentIndex of [(index + 3) % 4, (index + 1) % 4]) {
      const skillPosition = adjacentIndex + 1;
      additions[skillPosition] = [...(additions[skillPosition] ?? []), ...sources];
    }
  });
  return additions;
}

function carriedSkillEntries(side, mode) {
  const four = side.skills?.four ?? side.fourSkills;
  if (Array.isArray(four) && four.some(Boolean)) {
    return Array.from(
      { length: Math.max(4, four.length) },
      (_, index) => four[index] ?? null,
    );
  }
  return skillEntriesForMode(side, mode);
}

function collectCarriedSkills(side, mode, skillsById) {
  return carriedSkillEntries(side, mode)
    .map((entry) => resolveSkillEntity(entry, skillsById))
    .filter(Boolean);
}

export function carriedSkillTotalCost(side, mode, skillsById, costOverrides, { requireKnown = false, costIncrease = 0, directionContext } = {}) {
  const costs = carriedSkillEntries(side, mode).map((entry, index) => {
    // 空位不计费，保留原槽号用于向心加速度。
    if (typeof entry === "string" ? !entry : !(entry?.skill || entry?.skillId || entry?.id || entry?.category)) return 0;
    const skill = resolveSkillEntity(entry, skillsById);
    if (!skill) return null;
    if (skill.s6CardRule && skill.name === "捕捉足") return 1;
    const inputs = getSkillEffectInputs(skill);
    const input = inputs.find(control => control.contextKey === "actualSkillCost");
    const details = entryDetails(entry);
    const context = { ...directionContext, ...details.context, ...costOverrides?.context, ...details.overrides?.context };
    const manualCost = input ? finiteNumber(context[input.id], context.actualSkillCost) : undefined;
    if (manualCost !== undefined) return Math.min(input.max ?? Infinity, Math.max(0, manualCost));
    const { cost } = s6TrackedCost(skill, context, inputs, side.spiritId ?? side.spirit?.id);
    if (cost == null || cost === "" || !Number.isFinite(Number(cost))) return null;
    if (requireKnown && (!Number.isSafeInteger(cost) || cost < 0)) return null;
    const anger = side.s6Turn?.anger;
    const surcharge = (side.s6Turn?.costUp ?? 0) + (anger?.turns && anger.skillId !== skill.id ? 3 : 0);
    const slot = s6SlotCost(side, index + 1, context);
    const discount = refractionEnergyReduction(costOverrides) + s6CostReduction(side, skill, context, inputs) + slot.discount;
    return Math.max(0, Number(cost) + (costIncrease + surcharge - discount) * slot.factor);
  });
  if (requireKnown && costs.includes(null)) return null;
  return costs.reduce((total, cost) => total + (cost ?? 0), 0);
}

export function resolveCombatant(
  snapshot,
  side,
  mode,
  indexes,
  costOverrides,
  directionContext,
) {
  const spirit =
    resolveBattleSpirit(snapshot, side) ??
    side.spirit ??
    (side.raceStats ? side : null);
  if (!spirit) {
    throw new Error(`Unknown spirit: ${side.spiritId ?? "missing"}`);
  }

  const level = Number(side.level ?? 60);
  if (!Number.isSafeInteger(level) || level < 1) {
    throw new RangeError("level must be a positive integer");
  }
  const panelStats =
    side.panelStats ??
    calculateAllPanelStats({
      spirit,
      displayIvs: side.displayIvs,
      natureMultipliers: resolveNatureMultipliers(side, snapshot),
      level,
    });
  const traits = getEffectiveTraits(snapshot, { ...side, spirit });
  const carriedSkills = collectCarriedSkills(side, mode, indexes.skills);
  const flashEquipped = Boolean(side.s6Turn?.flash) && skillEntriesForMode(side, mode)
    .some(entry => resolveSkillEntity(entry, indexes.skills)?.name === side.s6Turn.flash);
  const costOwner = { ...side, traits, flashEquipped };

  return {
    ...side,
    spirit,
    level,
    types: side.types ?? spirit.types ?? [],
    ...(spirit.moeEgg && !spirit.moePending ? { eggAttackStats: panelStats } : {}),
    panelStats: spirit.moeEgg && !spirit.moePending ? scaleEggStats(panelStats) : panelStats,
    traits,
    flashEquipped,
    skillTypes: carriedSkills.map((skill) => skill.type).filter(Boolean),
    totalSkillCost: carriedSkillTotalCost(costOwner, mode, indexes.skills, costOverrides, { directionContext }),
    confirmedTotalSkillCost: carriedSkillTotalCost(costOwner, mode, indexes.skills, costOverrides, { requireKnown: true, directionContext }),
  };
}

export function statKeysForCategory(category, panelStats = {}) {
  if (category === "physical") {
    return { attack: "physicalAttack", defense: "physicalDefense" };
  }
  if (category === "magical") {
    return { attack: "magicalAttack", defense: "magicalDefense" };
  }
  if (category === "dual") {
    return Number(panelStats.physicalAttack) >=
      Number(panelStats.magicalAttack)
      ? { attack: "physicalAttack", defense: "physicalDefense" }
      : { attack: "magicalAttack", defense: "magicalDefense" };
  }
  return null;
}
