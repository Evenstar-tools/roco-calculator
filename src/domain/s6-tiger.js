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

// 仅骑士誓言保留待实测的蓄势选项。普通虎啸始终只追加一次。
const bossInputs = [...costInputs, ...normalizeTriggerControls([
  { key: "s6TigerMomentum", type: "boolean", label: "附伤计入蓄势（试算）", defaultValue: false },
], { source: "attackerTrait" })];

export const isTigerTrait = trait => trait?.name === "虎啸" || trait?.name === "骑士誓言";

export function tigerInputs(trait) {
  return trait.name === "骑士誓言" ? bossInputs : costInputs;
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

export function tigerAttack(attacker, defender, context, skill, momentumPercent = 0) {
  const trait = attacker.traits.find(isTigerTrait);
  if (!trait) return undefined;
  const fields = projectTraitRuntimeContext(context, trait, tigerInputs(trait));
  let cost = defender.confirmedTotalSkillCost === null ? null : defender.totalSkillCost;
  if (fields.enemyTotalSkillCostAuto === false) cost = Math.max(0, Math.trunc(Number(fields.enemyTotalSkillCost) || 0));
  else if (skill?.name === "冰晶坠" && defender.afterIceCost !== undefined) cost = defender.afterIceCost;
  const boss = trait.name === "骑士誓言";
  return { name: trait.name, factor: boss ? 4 : 6, cost, hits: boss ? 2 : 1,
    momentumPercent: boss && fields.s6TigerMomentum ? momentumPercent : 0 };
}

// 附伤只按选定的蓄势加成修正威力，不继承携带技能的 -30%、其他增幅或连击。
export function tigerStrike({ name, factor, cost, hits, momentumPercent = 0, attacker, defender, context, typeChart, level, attackerStat,
  defenderDefense, reduction, finalMultiplier, resolveDefense }) {
  const basePower = cost * factor;
  const power = momentumPercent ? Math.floor(basePower * (100 + momentumPercent) / 100) : basePower;
  const skill = { name, type: "冰", category: "physical", basePower: power };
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
  return { name, factor, cost, basePower, momentumPercent, power, typeMultiplier, stab, attackerStat, defenderDefense, hitDamages, damage };
}
