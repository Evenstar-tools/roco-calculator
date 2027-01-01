// @vitest-environment node
import { expect, it } from "vitest";
import { calculateMatchup } from "../../src/domain/calculate.js";
import { calculateDamage } from "../../src/domain/damage.js";
import { getTraitEffectInputs } from "../../src/domain/trait-effects.js";
import { applyBattleActivation } from "../../src/state/battle-activation.js";
import { createInitialState } from "../../src/state/defaults.js";

const raceStats = { hp: 100, physicalAttack: 100, physicalDefense: 100, magicalAttack: 100, magicalDefense: 100, speed: 100 };
const snapshot = {
  meta: { id: "tiger-test", seasonId: "S6" },
  spirits: [
    { id: "ice", fullName: "测试冰系", types: ["冰"], traitName: "虎啸", introducedSeason: "S6", raceStats },
    { id: "dragon", fullName: "测试龙系", types: ["龙"], traitName: "定向保护", introducedSeason: "S6", raceStats },
    { id: "boss", fullName: "测试首领", types: ["冰"], traitName: "骑士誓言", introducedSeason: "S6", raceStats },
    { id: "baron", fullName: "测试男爵", types: ["冰"], traitName: "贪得无厌", raceStats },
  ],
  skills: [
    { id: "fire", name: "火物伤", type: "火", category: "physical", cost: 1, basePower: 100 },
    { id: "water", name: "水魔伤", type: "水", category: "magical", cost: 2, basePower: 100 },
    { id: "ice", name: "冰物伤", type: "冰", category: "physical", cost: 3, basePower: 55 },
    { id: "status", name: "状态招", type: "火", category: "status", cost: 4 },
    { id: "pending", name: "未定能耗", type: "火", category: "status", cost: null },
  ],
  traits: [],
};
function battle() {
  const state = createInitialState(snapshot);
  state.mode = "four";
  state.sides.attacker.panelStats = { ...raceStats, hp: 500, physicalAttack: 200, magicalAttack: 80 };
  state.sides.defender.panelStats = { ...raceStats, hp: 500, magicalDefense: 160 };
  return state;
}
const results = state => calculateMatchup(snapshot, state).forward.results;
function use(state, skillIndex) {
  const action = applyBattleActivation({ state, snapshot, side: "attacker", skillIndex, calculation: calculateMatchup(snapshot, state) });
  expect(action.applied, action.reason).toBe(true);
  return action.state;
}

it("虎啸只降主招威力，魔法多段命中后也只追加一次冰系物伤，物攻物防单独计层", () => {
  const state = battle();
  state.sides.attacker.skills.four[1] = { skillId: "water", overrides: { hitCount: 3 } };
  state.directions.forward.overrides = { physicalAttackLevelStageAdd: 3, defenseLevelStage: 2 };
  const [fire, water, , status] = results(state);
  const iceDamage = calculateDamage({ attackerStat: 260, defenderDefense: 120, displayedPower: 60 * 1.25 * 2 }).total;
  expect(water).toMatchObject({ status: "exact", actualPower: 70, hitCount: 3, traitDamage: iceDamage });
  expect(water.traitSettlements).toContainEqual(expect.objectContaining({
    name: "虎啸", cost: 10, power: 60, attackerStat: 260, defenderDefense: 120,
  }));
  expect(fire.traitDamage).toBe(iceDamage);
  expect(water.totalDamage).toBe(water.mainDamage + iceDamage);
  expect(status.traitDamage ?? 0).toBe(0);
  state.directions.forward.context = { weatherRainTurns: 1 };
  expect(results(state)[1]).toMatchObject({ actualPower: 145, traitDamage: iceDamage });
  state.directions.forward.reduction = 0;
  expect(results(state)[1].totalDamage).toBe(0);
});

it("蓄势与虎啸的 -30% 只结算在本招，首领逐次计算两次冰系附伤", () => {
  const state = battle();
  expect(getTraitEffectInputs({ name: "虎啸" }).map(control => control.key))
    .toEqual(["enemyTotalSkillCostAuto", "enemyTotalSkillCost"]);
  // 旧配置中保存的首领试算不能改变普通虎啸。
  state.directions.forward.context = { "attackerTrait.s6TigerBoss": true, "attackerTrait.s6TigerMomentum": true };
  const ice = calculateDamage({ attackerStat: 200, defenderDefense: 100, displayedPower: 60 * 1.25 * 2 }).total;
  const leader = battle();
  leader.sides.attacker.spiritId = "boss";
  const strike = calculateDamage({ attackerStat: 200, defenderDefense: 100, displayedPower: 40 * 1.25 * 2 }).total;
  for (const [stacks, actualPower] of [70, 100, 130, 160, 190].entries()) {
    state.marks = { attacker: { positive: { id: "momentum", stacks } } };
    const [normal, , lowPower] = results(state);
    expect(lowPower.actualPower).toBe(Math.floor(55 * (70 + 30 * stacks) / 100));
    expect(normal).toMatchObject({ actualPower, traitDamage: ice, hitCount: 1 });
    expect(normal.traitSettlements[0].hitDamages).toEqual([ice]);
    leader.marks = state.marks;
    const [boss, , , status] = results(leader);
    expect(boss).toMatchObject({ actualPower, mainDamage: normal.mainDamage, traitDamage: strike * 2, hitCount: 1 });
    expect(boss.traitSettlements[0].hitDamages).toEqual([strike, strike]);
    expect(boss.totalDamage).toBe(normal.mainDamage + 2 * strike);
    expect(status.traitDamage ?? 0).toBe(0);
  }
});

it("首领可试算蓄势附伤，两段分别按修正后的威力结算，切回普通冰虎或换印记后不沿用加成", () => {
  const state = battle();
  state.sides.attacker.spiritId = "boss";
  const controls = Object.fromEntries(getTraitEffectInputs({ name: "骑士誓言" }).map(field => [field.key, field.id]));
  const context = state.directions.forward.context = {
    [controls.enemyTotalSkillCostAuto]: false, [controls.enemyTotalSkillCost]: 8,
    [controls.s6TigerMomentum]: true,
  };
  const ice = power => calculateDamage({ attackerStat: 200, defenderDefense: 100, displayedPower: power * 1.25 * 2 }).total;
  for (const [stacks, power] of [32, 41, 51, 60].entries()) {
    state.marks = { attacker: { positive: { id: "momentum", stacks } } };
    context[controls.s6TigerMomentum] = false;
    const [plain] = results(state);
    expect(plain.traitDamage).toBe(2 * ice(32));
    context[controls.s6TigerMomentum] = true;
    const [boosted] = results(state);
    expect(boosted.mainDamage).toBe(plain.mainDamage);
    expect(boosted.traitSettlements[0]).toMatchObject({
      basePower: 32, power, momentumPercent: stacks * 30, hitDamages: [ice(power), ice(power)],
    });
    expect(boosted.totalDamage).toBe(plain.mainDamage + 2 * ice(power));
  }
  // 刚切换到手动模式，输入框初值为 0，不应回落到敌方实际总能耗。
  delete context[controls.enemyTotalSkillCost];
  expect(results(state)[0].traitDamage).toBe(0);
  context[controls.enemyTotalSkillCost] = 8;
  state.sides.attacker.spiritId = "ice";
  expect(results(state)[0].traitDamage).toBe(ice(48));
  state.sides.attacker.spiritId = "boss";
  state.marks.attacker.positive = { id: "attack", stacks: 3 };
  expect(results(state)[0].traitDamage).toBe(2 * ice(32));
});

it("能耗缺失不当零；可手动指定敌方总能耗，零耗不追伤", () => {
  const state = battle();
  state.sides.defender.skills.four[3] = "pending";
  expect(results(state)[0]).toMatchObject({ status: "needs_input", totalDamage: null });
  const [automatic, cost] = getTraitEffectInputs({ name: "虎啸" });
  state.directions.forward.context = { [automatic.id]: false, [cost.id]: 12 };
  expect(results(state)[0].traitSettlements[0].power).toBe(72);
  state.directions.forward.context[cost.id] = 0;
  expect(results(state)[0].traitDamage).toBe(0);
});

it("定向保护逐段叠加，续招从上次层数开始，换系首段重计，最高 80%", () => {
  let state = battle();
  state.sides.attacker.ignoreTraits = true;
  state.sides.attacker.skills.four[0] = { skillId: "fire", overrides: { hitCount: 3 } };
  for (const prior of [0, 3, 4]) {
    const [fire, water] = results(state);
    const reductions = [0, 1, 2].map(i => 1 - Math.min(4, prior + i) * 20 / 100);
    const hits = reductions.map(damageReductionMultiplier => calculateDamage({
      attackerStat: 200, defenderDefense: 100, displayedPower: 50, damageReductionMultiplier,
    }).total);
    expect(fire.hitDamages).toEqual(hits);
    expect(fire.mainDamage).toBe(hits.reduce((a, b) => a + b));
    expect(fire.hitReductionMultipliers).toEqual(reductions);
    expect(fire.formulaSteps.find(step => step.label === "减伤、连击与最终倍率").input)
      .toMatchObject({ hitDamages: hits, hitReductionMultipliers: reductions });
    expect(water.damageReductionMultiplier).toBe(1);
    state = use(state, 0);
  }
  state = use(state, 1);
  expect(results(state).slice(0, 2).map(r => r.damageReductionMultiplier)).toEqual([1, 0.8]);
  state = use(state, 3);
  expect(results(state)[1].damageReductionMultiplier).toBe(0.8);
  state = use(state, 0);
  expect(results(state).slice(0, 2).map(r => r.damageReductionMultiplier)).toEqual([0.4, 1]);
});

it("男爵吸血溢出和定向保护同场，前一段的增攻与减伤都作用于下一段", () => {
  const state = battle();
  state.sides.attacker.spiritId = "baron";
  state.sides.attacker.skills.four[0] = { skillId: "fire", overrides: { hitCount: 3 } };
  const [fire] = results(state);
  expect(fire.hitDamages).toEqual([90, 79, 70]);
  expect(fire.postAttackEffects.attackLevelStageAdd).toBe(4);
  expect(results(use(state, 0))[0].damageReductionMultiplier).toBeCloseTo(0.4);
});

it("定向保护按主招和冰系虎啸各自判定，与防御减伤叠乘，手动可清零", () => {
  const state = battle();
  const [guard, element] = getTraitEffectInputs({ name: "定向保护" }, "defender");
  expect(guard.selectOptions.map(option => option.label)).toEqual(["0%", "20%", "40%", "60%", "80%"]);
  state.directions.forward.context = { [guard.id]: 2, [element.id]: "火" };
  state.directions.forward.reduction = 0.4;
  const [guarded] = results(state);
  state.directions.forward.context[element.id] = "冰";
  const [iceGuarded] = results(state);
  state.directions.forward.context[guard.id] = 0;
  state.directions.forward.reduction = 0.24;
  const [reference] = results(state);
  expect(guarded.mainDamage).toBe(reference.mainDamage);
  expect(iceGuarded.traitDamage).toBe(reference.traitDamage);
  expect(guarded.mainDamage).toBeGreaterThan(0);
  expect(guarded.traitDamage).toBeGreaterThan(0);
  state.directions.forward.reduction = 0.4;
  expect(results(state)[0].mainDamage).toBe(iceGuarded.mainDamage);
  expect(results(state)[0].traitDamage).toBe(guarded.traitDamage);
  expect(iceGuarded.mainDamage).toBeGreaterThan(guarded.mainDamage);
  expect(guarded.traitDamage).toBeGreaterThan(iceGuarded.traitDamage);
});

it("星陨和重组单独吃幻系保护，附伤不会改写主招系别", () => {
  const state = battle();
  state.sides.attacker.skills.four[0] = { skillId: "fire", overrides: { hitCount: 3 } };
  state.marks.attacker.positive = { id: "reassembly", stacks: 2 };
  state.marks.defender.negative = { id: "starfall", stacks: 5 };
  const [guard, element] = getTraitEffectInputs({ name: "定向保护" }, "defender");
  const [base] = results(state);
  state.directions.forward.context = { [guard.id]: 3, [element.id]: "幻" };
  const [guarded] = results(state);
  expect(guarded.mainDamage).toBe(base.mainDamage);
  expect(guarded.additionalDamage).toBeLessThan(base.additionalDamage);
  expect(guarded.reassemblyDamage).toBeLessThan(base.reassemblyDamage);
  const after = use(state, 0);
  expect(after.directions.forward.context).toMatchObject({ [guard.id]: 3, [element.id]: "火" });
  expect(results(after)[0].additionalDamage).toBe(base.additionalDamage);
});
