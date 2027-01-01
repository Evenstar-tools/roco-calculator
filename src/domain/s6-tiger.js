import { calculateDamage, floorEffectiveSkillPower } from "./damage.js";
import { resolveS6DamageType } from "./s6-card-traits.js";
import { projectTraitRuntimeContext } from "./trait-runtime.js";
import { normalizeTriggerControls } from "./trigger-controls.js";
import { ELEMENT_TYPES, getTypeMultiplier } from "./type-chart.js";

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

// 每段主攻结算后叠层，换系首段不吃旧减伤。预览期间只推进局部层数。
export const guardStepPercent = 20;
export const guardInputs = normalizeTriggerControls([{
  key: "s6GuardHits", type: "number", label: "减伤比例", min: 0, max: 4, defaultValue: 0,
  selectOptions: [0, 1, 2, 3, 4].map(value => ({ value, label: value * guardStepPercent + "%" })),
}, {
  key: "s6GuardType", type: "choice", label: "保护系别",
  options: [{ value: "", label: "未记录" }, ...ELEMENT_TYPES.map(value => ({ value, label: value + "系" }))],
}], { source: "defenderTrait" });

function guardHits(context, type, trait) {
  const { s6GuardHits, s6GuardType } = projectTraitRuntimeContext(context, trait, guardInputs);
  return s6GuardType === type ? s6GuardHits ?? 0 : 0;
}

export function nextGuard(context, type, count = 1) {
  if (!ELEMENT_TYPES.includes(type)) return [];
  const [hits, element] = guardInputs;
  const value = Math.min(hits.max, guardHits(context, type) + count);
  return [{ key: hits.id, value }, { key: element.id, value: type }];
}

export function guardSequence(context, traits, type, firstReduction) {
  const trait = traits.find(t => t.name === "定向保护");
  if (!trait || !ELEMENT_TYPES.includes(type)) return null;
  let hits = guardHits(context, type, trait);
  // 首段已含定向保护，只替换这一项，保留护盾和其他乘区。
  const remaining = () => 1 - hits * guardStepPercent / 100;
  const otherReduction = firstReduction / remaining();
  const hitReductionMultipliers = [];
  return {
    hitReductionMultipliers,
    calculate(input) {
      const damageReductionMultiplier = otherReduction * remaining();
      const hit = calculateDamage({ ...input, damageReductionMultiplier });
      hitReductionMultipliers.push(damageReductionMultiplier);
      if (hit.total > 0 && hits < guardInputs[0].max) hits++;
      return hit;
    },
  };
}

export function tigerAttack(attacker, defender, context, skill, momentumPercent = 0) {
  const trait = attacker.traits.find(isTigerTrait);
  if (!trait) return undefined;
  const fields = projectTraitRuntimeContext(context, trait, tigerInputs(trait));
  let cost = defender.confirmedTotalSkillCost === null ? null : defender.totalSkillCost;
  const manualCost = fields.enemyTotalSkillCostAuto === false;
  const afterIce = !manualCost && skill?.name === "冰晶坠" && defender.afterIceCost !== undefined;
  if (manualCost) cost = Math.max(0, Math.trunc(Number(fields.enemyTotalSkillCost) || 0));
  else if (afterIce) cost = defender.afterIceCost;
  const boss = trait.name === "骑士誓言";
  const momentumEnabled = boss && Boolean(fields.s6TigerMomentum);
  return { name: trait.name, factor: boss ? 4 : 6, cost, manualCost, afterIce, hits: boss ? 2 : 1,
    momentumEnabled, momentumPercent: momentumEnabled ? momentumPercent : 0 };
}

// 附伤只按选定的蓄势加成修正威力，不继承携带技能的 -30%、其他增幅或连击。
export function tigerStrike({ name, factor, cost, manualCost, afterIce, hits, momentumEnabled, momentumPercent = 0, attacker, defender, context, typeChart, level, attackerStat,
  defenderDefense, reduction, finalMultiplier, resolveDefense }) {
  const basePower = cost * factor;
  const power = momentumPercent ? floorEffectiveSkillPower(basePower * (100 + momentumPercent) / 100) : basePower;
  const skill = { name, type: "冰", category: "physical", basePower: power };
  const { type } = resolveS6DamageType(attacker, defender, skill, context);
  const defense = resolveDefense({ attacker, defender, skill: { ...skill, damageType: type }, defenderTraits: defender.traits, context });
  const typeMultiplier = getTypeMultiplier(type, defender.types, typeChart);
  const stab = attacker.types.includes("冰") ? 1.25 : 1;
  const calculationPower = power * typeMultiplier * stab;
  const damageReductionMultiplier = reduction * (defense.damageReductionMultiplier ?? 1);
  const finalDamageMultiplier = finalMultiplier * (defense.finalDamageMultiplier ?? 1);
  const strikes = power ? Array.from({ length: hits }, () => calculateDamage({
    attackerStat, defenderDefense, level, hitCount: 1,
    displayedPower: calculationPower, damageReductionMultiplier, finalDamageMultiplier,
  })) : [];
  const hitDamages = power ? strikes.map(hit => hit.total) : Array(hits).fill(0);
  const damage = hitDamages.reduce((sum, amount) => sum + amount, 0);
  // 两次追击的输入相同。保留单次取整步骤，详情不复用本招的攻防与减伤。
  const first = strikes[0];
  const hitFormula = first && {
    calculationPower, level, coefficient: first.coefficient, numerator: first.numerator,
    damageReductionMultiplier, oneHit: first.oneHit, finalDamageMultiplier,
  };
  return { name, factor, cost, manualCost, afterIce, basePower, momentumEnabled, momentumPercent, power, typeMultiplier, stab,
    attackerStat, defenderDefense, hitFormula, hitDamages, damage };
}
