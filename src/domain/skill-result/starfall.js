import { calculateDamage } from "../damage.js";
import { asMultiplierList, defenseStatForDamage, finiteNumber, product } from "./numeric.js";
import { formulaStep, unresolvedResult } from "./results.js";
import { getTypeMultiplier } from "../type-chart.js";

export function starfallDamage({
  stacks,
  skill,
  category,
  attackerStat,
  defenderDefense,
  defenderTypes,
  typeChart,
  damageReductionMultiplier,
  finalDamageMultiplier,
  level,
  attackDefenseLevelMultiplier,
  otherPowerMultiplier,
  powerOverride,
  forceTrigger = false,
}) {
  const stackCount = Math.max(0, Math.floor(Number(stacks) || 0));
  if (stackCount === 0 || (!forceTrigger && powerOverride === undefined && skill.type === "幻")) {
    return {
      total: 0,
      power: 0,
    };
  }

  const power = Number.isFinite(Number(powerOverride))
    ? Number(powerOverride)
    : stackCount ** 2 + 24 * stackCount - 24;
  const typeMultiplier = getTypeMultiplier("幻", defenderTypes, typeChart);
  const calculationPower =
    power *
    typeMultiplier *
    attackDefenseLevelMultiplier *
    otherPowerMultiplier;
  const hit = calculateDamage({
    attackerStat,
    displayedPower: calculationPower,
    defenderDefense,
    damageReductionMultiplier,
    hitCount: 1,
    finalDamageMultiplier,
    level,
  });
  return {
    total: hit.total,
    power,
    typeMultiplier,
    // 追加段独立结算。手动显示威力下，攻防值可能与主招不同。
    hitFormula: {
      category, attackerStat, defenderDefense, calculationPower, attackDefenseLevelMultiplier, otherPowerMultiplier,
      level, coefficient: hit.coefficient, numerator: hit.numerator, damageReductionMultiplier,
      oneHit: hit.oneHit, finalDamageMultiplier,
    },
  };
}

// 引力偏转仅结算对方已有星陨，不附加主技能、连击、本系或重组伤害。
export function resolveStarfallCounter({
  attacker, combatPanel, defender, defenderCurrentHp, details, direction, directionOverrides, level,
  magicalDefenseStage, skill, slotOverrides, stacks, targetSide, trait, typeChart,
}) {
  if (!stacks) return unresolvedResult(skill, {
    status: "unsupported", reason: "敌方没有星陨印记",
  }, { combatPanel });
  const { total, power, typeMultiplier, hitFormula } = starfallDamage({
    stacks, skill, category: "magical", typeChart, level, forceTrigger: true, defenderTypes: defender.types,
    attackerStat: defender.traits.some(item => item.name === "童心")
      ? attacker.panelStats.magicalAttack : combatPanel.attacker.magicalAttack,
    defenderDefense: defenseStatForDamage(defender.panelStats.magicalDefense,
      attacker.traits.some(item => item.name === "童心") ? 0 : magicalDefenseStage),
    damageReductionMultiplier: Math.max(0, finiteNumber(direction.reduction) ?? 1) *
      (trait.damageReductionMultiplier ?? 1) *
      Math.max(0, finiteNumber(slotOverrides.damageReductionMultiplier, directionOverrides.damageReductionMultiplier) ?? 1),
    finalDamageMultiplier: (trait.finalDamageMultiplier ?? 1) * Math.max(0, finiteNumber(
      slotOverrides.finalDamageMultiplier, directionOverrides.finalDamageMultiplier, direction.finalDamageMultiplier,
    ) ?? 1),
    attackDefenseLevelMultiplier: 1,
    otherPowerMultiplier: product([direction, directionOverrides, details, slotOverrides]
      .flatMap(item => asMultiplierList(item.otherPowerMultipliers))),
  });
  const source = "reviewed-rule:starfall-v1";
  return {
    status: "exact", skillId: skill.id, skillName: skill.name, combatPanel,
    hitCount: 1, mainDamage: 0, additionalDamage: total, totalDamage: total, skillPower: 0, effectivePower: 0,
    typeLabel: "幻", typeMultiplier, hpPercent: total / defender.panelStats.hp * 100,
    lethal: (defenderCurrentHp ?? defender.panelStats.hp) <= total,
    markSettlements: [{ markId: "starfall", name: "星陨", side: targetSide, stacks, status: "applied",
      damage: total, text: "星陨 ×" + stacks + " +" + total + " 伤害" }],
    formulaSteps: [formulaStep("引力偏转 · 星陨魔伤", { stacks, power, typeMultiplier, hitFormula }, 0, total, source)],
    traitSettlements: [], sources: [source], warnings: [],
  };
}
