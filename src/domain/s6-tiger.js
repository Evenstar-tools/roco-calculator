import { calculateDamage } from "./damage.js";
import { resolveS6DamageType } from "./s6-card-traits.js";
import { projectTraitRuntimeContext } from "./trait-runtime.js";
import { normalizeTriggerControls } from "./trigger-controls.js";
import { getTypeMultiplier } from "./type-chart.js";

const costInputs = normalizeTriggerControls([
  { key: "enemyTotalSkillCostAuto", type: "boolean", label: "自动能耗", defaultValue: true },
  { key: "enemyTotalSkillCost", type: "number", label: "敌方技能总能耗", min: 0, defaultValue: 0,
    visibleWhen: { contextKey: "enemyTotalSkillCostAuto", equals: false, defaultValue: true } },
], { source: "attackerTrait" });

const trialInputs = [...costInputs, ...normalizeTriggerControls([
  { key: "s6TigerBoss", type: "boolean", label: "首领试算（附伤 ×2）", defaultValue: false },
], { source: "attackerTrait" })];

export function tigerInputs(trait) {
  return trait.tigerHits === 2 ? costInputs : trialInputs;
}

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

export function tigerAttack(attacker, defender, context, skill) {
  const trait = attacker.traits.find(t => t.name === "虎啸");
  if (!trait) return undefined;
  const fields = projectTraitRuntimeContext(context, trait, tigerInputs(trait));
  let cost = defender.confirmedTotalSkillCost === null ? null : defender.totalSkillCost;
  if (fields.enemyTotalSkillCostAuto === false) cost = Math.max(0, Math.trunc(Number(fields.enemyTotalSkillCost) || 0));
  else if (skill?.name === "冰晶坠" && defender.afterIceCost !== undefined) cost = defender.afterIceCost;
  return { cost, hits: trait.tigerHits === 2 || fields.s6TigerBoss ? 2 : 1 };
}

// 本招已结算蓄势和携带技能威力 -30%。虎啸逐次按冰系物伤取整，不继承本招的威力和连击。
export function tigerStrike({ cost, hits, attacker, defender, context, typeChart, level, attackerStat,
  defenderDefense, reduction, finalMultiplier, resolveDefense }) {
  const power = cost * 6;
  const skill = { name: "虎啸", type: "冰", category: "physical", basePower: power };
  const defense = resolveDefense({ attacker, defender, skill, defenderTraits: defender.traits, context });
  const { type } = resolveS6DamageType(attacker, defender, skill, context);
  const typeMultiplier = getTypeMultiplier(type, defender.types, typeChart);
  const stab = attacker.types.includes("冰") ? 1.25 : 1;
  const hitDamages = Array.from({ length: hits }, () => !power ? 0 : calculateDamage({
    attackerStat, defenderDefense, level, hitCount: 1,
    displayedPower: power * typeMultiplier * stab,
    damageReductionMultiplier: reduction * (defense.damageReductionMultiplier ?? 1),
    finalDamageMultiplier: finalMultiplier * (defense.finalDamageMultiplier ?? 1),
  }).total);
  const damage = hitDamages.reduce((sum, amount) => sum + amount, 0);
  return { cost, power, typeMultiplier, stab, attackerStat, defenderDefense, hitDamages, damage };
}
