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
  ],
  skills: [
    { id: "fire", name: "火物伤", type: "火", category: "physical", cost: 1, basePower: 100 },
    { id: "water", name: "水魔伤", type: "水", category: "magical", cost: 2, basePower: 100 },
    { id: "ice", name: "冰物伤", type: "冰", category: "physical", cost: 3, basePower: 100 },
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

it("定向保护在整招结束后生效，每次叠 20%，多段仅计一次，换系首击不减并重记一层", () => {
  let state = battle();
  state.sides.attacker.ignoreTraits = true;
  state.sides.attacker.skills.four[0] = { skillId: "fire", overrides: { hitCount: 3 } };
  const base = results(state);
  for (const prior of [0, 1, 2, 3, 4, 4]) {
    const [fire, water] = results(state);
    const damage = calculateDamage({ attackerStat: 200, defenderDefense: 100, displayedPower: 50, hitCount: 3,
      damageReductionMultiplier: 1 - prior * 0.2 }).total;
    expect(fire.mainDamage).toBe(damage);
    expect(water.mainDamage).toBe(base[1].mainDamage);
    state = use(state, 0);
  }
  state = use(state, 1);
  expect(results(state)[0].mainDamage).toBe(base[0].mainDamage);
  expect(results(state)[1].mainDamage).toBeLessThan(base[1].mainDamage);
});

it("手动定向保护按真实追加系别判定，冰系减伤不影响异系主段", () => {
  const state = battle();
  const [type, hits] = getTraitEffectInputs({ name: "定向保护" }, "defender");
  const [base] = results(state);
  state.directions.forward.context = { [type.id]: "冰", [hits.id]: 8 };
  const [fire] = results(state);
  expect(fire.mainDamage).toBe(base.mainDamage);
  expect(fire.traitDamage).toBeLessThan(base.traitDamage);
  state.directions.forward.context[hits.id] = 4;
  expect(results(state)[0].traitDamage).toBe(fire.traitDamage);
});
