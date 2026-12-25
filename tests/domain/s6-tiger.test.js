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

it("定向保护整招后叠 20%，多段只计一次，换系沿用同一档，最高 80%", () => {
  let state = battle();
  state.sides.attacker.ignoreTraits = true;
  state.sides.attacker.skills.four[0] = { skillId: "fire", overrides: { hitCount: 3 } };
  for (const prior of [0, 1, 2, 3, 4, 4]) {
    const [fire, water] = results(state);
    const multiplier = 1 - prior * 20 / 100;
    const damage = calculateDamage({ attackerStat: 200, defenderDefense: 100, displayedPower: 50, hitCount: 3,
      damageReductionMultiplier: multiplier }).total;
    expect(fire.mainDamage).toBe(damage);
    expect(water.mainDamage).toBe(calculateDamage({ attackerStat: 80, defenderDefense: 160,
      displayedPower: 50, damageReductionMultiplier: multiplier }).total);
    state = use(state, prior % 2);
  }
});

it("定向保护只有百分比，跨系主招与虎啸均叠乘防御减伤，手动可清零", () => {
  const state = battle();
  const inputs = getTraitEffectInputs({ name: "定向保护" }, "defender");
  expect(inputs).toHaveLength(1);
  const [guard] = inputs;
  expect(guard.selectOptions.map(option => option.label)).toEqual(["0%", "20%", "40%", "60%", "80%"]);
  state.directions.forward.context = { [guard.id]: 2 };
  state.directions.forward.reduction = 0.4;
  const [guarded] = results(state);
  state.directions.forward.context[guard.id] = 0;
  state.directions.forward.reduction = 0.24;
  const [reference] = results(state);
  expect(guarded.mainDamage).toBe(reference.mainDamage);
  expect(guarded.traitDamage).toBe(reference.traitDamage);
  expect(guarded.mainDamage).toBeGreaterThan(0);
  expect(guarded.traitDamage).toBeGreaterThan(0);
  state.directions.forward.reduction = 0.4;
  expect(results(state)[0].mainDamage).toBeGreaterThan(guarded.mainDamage);
});
