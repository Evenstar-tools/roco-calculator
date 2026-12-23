import { calculateDamage } from "./damage.js";
import { resolveS6DamageType } from "./s6-card-traits.js";
import { projectTraitRuntimeContext } from "./trait-runtime.js";
import { normalizeTriggerControls } from "./trigger-controls.js";
import { ELEMENT_TYPES, getTypeMultiplier } from "./type-chart.js";

export const tigerInputs = normalizeTriggerControls([
  { key: "enemyTotalSkillCostAuto", type: "boolean", label: "自动能耗", defaultValue: true },
  { key: "enemyTotalSkillCost", type: "number", label: "敌方技能总能耗", min: 0, defaultValue: 0,
    visibleWhen: { contextKey: "enemyTotalSkillCostAuto", equals: false, defaultValue: true } },
], { source: "attackerTrait" });

export const guardInputs = normalizeTriggerControls([
  { key: "s6GuardType", type: "choice", label: "上次受击系别", defaultValue: "",
    options: [{ value: "", label: "按当前系别" }, ...ELEMENT_TYPES.map(value => ({ value, label: value }))] },
  { key: "s6GuardHits", type: "number", label: "同系已受击次数", min: 0, max: 4, defaultValue: 0 },
], { source: "defenderTrait" });

export function guardHits(context, type) {
  if (context.s6GuardType && context.s6GuardType !== type) return 0;
  return Math.min(4, Math.max(0, Math.floor(Number(context.s6GuardHits) || 0)));
}

export function nextGuard(context, type) {
  const prior = projectTraitRuntimeContext(context, {}, guardInputs);
  return { [guardInputs[0].id]: type, [guardInputs[1].id]: Math.min(4, guardHits(prior, type) + 1) };
}

export function tigerCost(attacker, defender, context) {
  const trait = attacker.traits.find(t => t.name === "虎啸");
  if (!trait) return undefined;
  const fields = projectTraitRuntimeContext(context, trait, tigerInputs);
  if (fields.enemyTotalSkillCostAuto === false) return Math.max(0, Math.trunc(Number(fields.enemyTotalSkillCost) || 0));
  return defender.confirmedTotalSkillCost === null ? null : defender.totalSkillCost;
}

// 虎啸是独立的一段物伤。只读对方能耗，不继承主招的威力、系别、连击或魔法攻防。
export function tigerStrike({ cost, attacker, defender, context, typeChart, level, attackerStat,
  defenderDefense, reduction, finalMultiplier, resolveDefense }) {
  const power = cost * 6;
  const skill = { name: "虎啸", type: "冰", category: "physical", basePower: power };
  const defense = resolveDefense({ attacker, defender, skill, defenderTraits: defender.traits, context });
  const { type } = resolveS6DamageType(attacker, defender, skill, context);
  const typeMultiplier = getTypeMultiplier(type, defender.types, typeChart);
  const stab = attacker.types.includes("冰") ? 1.25 : 1;
  const damage = !power ? 0 : calculateDamage({
    attackerStat, defenderDefense, level, hitCount: 1,
    displayedPower: power * typeMultiplier * stab,
    damageReductionMultiplier: reduction * (defense.damageReductionMultiplier ?? 1),
    finalDamageMultiplier: finalMultiplier * (defense.finalDamageMultiplier ?? 1),
  }).total;
  return { cost, power, typeMultiplier, stab, attackerStat, defenderDefense, damage };
}
