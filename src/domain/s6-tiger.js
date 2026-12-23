import { calculateDamage } from "./damage.js";
import { resolveS6DamageType } from "./s6-card-traits.js";
import { projectTraitRuntimeContext } from "./trait-runtime.js";
import { normalizeTriggerControls } from "./trigger-controls.js";
import { getTypeMultiplier } from "./type-chart.js";

export const tigerInputs = normalizeTriggerControls([
  { key: "enemyTotalSkillCostAuto", type: "boolean", label: "自动能耗", defaultValue: true },
  { key: "enemyTotalSkillCost", type: "number", label: "敌方技能总能耗", min: 0, defaultValue: 0,
    visibleWhen: { contextKey: "enemyTotalSkillCostAuto", equals: false, defaultValue: true } },
], { source: "attackerTrait" });

// 保留原受击计数，界面按百分比选档。主段和追加段共用同一档，换系由玩家调整。
export const guardInputs = normalizeTriggerControls([{
  key: "s6GuardHits", type: "number", label: "减伤比例", min: 0, max: 4, defaultValue: 0,
  selectOptions: [0, 1, 2, 3, 4].map(value => ({ value, label: value * 20 + "%" })),
}], { source: "defenderTrait" });

export function nextGuard(context) {
  const [control] = guardInputs;
  const { s6GuardHits } = projectTraitRuntimeContext(context, {}, guardInputs);
  return { key: control.id, value: Math.min(control.max, s6GuardHits + 1) };
}

export function tigerCost(attacker, defender, context, skill) {
  const trait = attacker.traits.find(t => t.name === "虎啸");
  if (!trait) return undefined;
  const fields = projectTraitRuntimeContext(context, trait, tigerInputs);
  if (fields.enemyTotalSkillCostAuto === false) return Math.max(0, Math.trunc(Number(fields.enemyTotalSkillCost) || 0));
  if (skill?.name === "冰晶坠" && defender.afterIceCost !== undefined) return defender.afterIceCost;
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
