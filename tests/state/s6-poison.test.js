// @vitest-environment node
import { beforeAll, it, expect } from "vitest";
import { buildS6PreviewRuntime } from "../../scripts/s6-announcement.mjs";
import { withCalculatorExtras } from "../../src/data/snapshot-extras.js";
import { buildCalculatorViewModel } from "../../src/domain/calculator-view-model.js";
import { createInitialState } from "../../src/state/defaults.js";
import { selectSpirit } from "../../src/state/calculator-session.js";
import { applyBattleActivation } from "../../src/state/battle-activation.js";
import { s6TurnAction } from "../../src/state/s6-turn.js";
import { isValidS6Turn } from "../../src/state/s6-turn-storage.js";

let snapshot;
beforeAll(async () => { snapshot = withCalculatorExtras(await buildS6PreviewRuntime()); }, 20000);
function battle(name, ...skills) {
  const state = createInitialState(snapshot);
  state.mode = "four";
  state.sides.attacker.spiritId = snapshot.spirits.find(s => s.fullName === name).id;
  state.sides.attacker.skills.four = Array.from({ length: 4 }, (_, i) => skills[i] ? {
    skillId: snapshot.skills.find(s => s.name === skills[i]).id, context: {},
  } : null);
  return state;
}
const calc = state => buildCalculatorViewModel({ state, snapshot, activeDirection: "forward" }).calculation;
const result = (state, i) => calc(state).forward.results[i];
const settlement = (state, i) => buildCalculatorViewModel({ state, snapshot, activeDirection: "forward" })
  .result.results[i].negativeStatusSettlement;
const activate = (state, skillIndex) => applyBattleActivation({
  state, snapshot, side: "attacker", skillIndex, calculation: calc(state),
});
function use(state, i) {
  const action = activate(state, i);
  expect(action.applied, action.reason).toBe(true);
  return action.state;
}

it.each([true, false])("中毒与毒印互斥，施毒次数只记录实际施加中毒的招式，异常结算 %s", enabled => {
  let state = battle("厉毒鸩兽", "绝情蛊", "花香瘴", "毒孢子");
  state.calculationOptions.includeNegativeStatusSettlement = enabled;
  state = use(use(use(state, 0), 1), 2);
  expect(state.negativeStatuses.defender.poison).toBe(8);
  expect(state.marks.defender.negative?.id).not.toBe("poison");
  state.sides.attacker.skills.four[0].context.counterStateSucceeded = true;
  state.sides.attacker.skills.four[1].context.counterDefenseSucceeded = true;
  state = use(use(state, 0), 1);
  expect(state.negativeStatuses.defender.poison).toBe(8);
  expect(state.marks.defender.negative).toEqual({ id: "poison", stacks: 3 });
  expect(state.sides.attacker.s6Turn.poisonApplications).toBe(3);
  state = s6TurnAction(state, snapshot, "attacker", "poisonLoss", 235);
  state = s6TurnAction(state, snapshot, "attacker", "venomExhausted");
  state = s6TurnAction(state, snapshot, "attacker", "venomExhausted");
  expect(state.marks.attacker.negative).toEqual({ id: "poison", stacks: 5 });
  expect(isValidS6Turn(state.sides.attacker.s6Turn)).toBe(true);
});

it("万毒鸩羽按显示威力施毒，本系、克制和攻防等级生效，不造成直接伤害", () => {
  const state = battle("厉毒鸩兽", "万毒鸩羽");
  state.sides.defender.spiritId = snapshot.spirits.find(s => s.fullName === "水灵").id;
  expect(result(state, 0)).toMatchObject({
    status: "exact", skillCost: 4, staticPower: 80, panelPower: 100, totalDamage: 0, venom: { layers: 10, marks: 1 },
  });
  const entry = state.sides.attacker.skills.four[0];
  entry.overrides = { fixedPowerAdd: 20 };
  expect(result(state, 0)).toMatchObject({ panelPower: 125, venom: { layers: 12, marks: 1 } });
  state.sides.defender.spiritId = snapshot.spirits.find(s => s.fullName === "喵喵").id;
  entry.overrides = { powerOverride: { mode: "static", value: 80 }, attackLevelStage: 2, defenseLevelStage: 5 };
  expect(result(state, 0)).toMatchObject({ panelPower: 160, totalDamage: 0, venom: { layers: 16, marks: 1 } });
  const after = use(state, 0);
  expect(after.negativeStatuses.defender.poison).toBe(16);
  expect(after.marks.defender.negative).toEqual({ id: "poison", stacks: 1 });
});

it("万毒鸩羽手填显示威力直接取层，防御技能的伤害减免不再折算", () => {
  let state = battle("厉毒鸩兽", "万毒鸩羽");
  state.sides.defender.spiritId = snapshot.spirits.find(s => s.fullName === "喵喵").id;
  state.sides.attacker.skills.four[0].overrides = { defenseLevelStage: 10 };
  state.sides.defender.skills.four[0] = { skillId: snapshot.skills.find(s => s.name === "泡沫幻影").id };
  state = applyBattleActivation({ state, snapshot, side: "defender", skillIndex: 0, calculation: calc(state) }).state;
  expect(state.directions.forward.reduction).toBeCloseTo(0.2);
  expect(result(state, 0)).toMatchObject({ panelPower: 100, venom: { layers: 10, marks: 1 } });
  state.sides.attacker.skills.four[0].overrides.powerOverride = { mode: "panel", value: 99 };
  expect(result(state, 0)).toMatchObject({ panelPower: 99, venom: { layers: 9, marks: 0 } });
  state.sides.attacker.skills.four[0].overrides.powerOverride.value = 100;
  expect(result(state, 0)).toMatchObject({ status: "exact", statusOnly: true, totalDamage: 0, venom: { layers: 10, marks: 1 } });
  state = use(state, 0);
  expect(state.negativeStatuses.defender.poison).toBe(10);
  expect(state.marks.defender.negative).toEqual({ id: "poison", stacks: 1 });
  expect(state.sides.attacker.s6Turn.poisonApplications).toBe(1);
});

it("投毒按施毒次数解锁，目标中毒时每次使用 +25，预览不重复加值", () => {
  let state = battle("游蛇魔使（永生的样子）", "剧毒", "投毒");
  state.sides.attacker.skills.four[0].context.counterDefenseSucceeded = true;
  state = use(state, 0);
  expect(state.negativeStatuses.defender.poison).toBe(8);
  expect(result(state, 1).actualPower).toBe(90);
  state = use(state, 0);
  expect(result(state, 1).actualPower).toBe(115);
  state = use(state, 1);
  expect(result(state, 1).actualPower).toBe(140);
  state = selectSpirit(state, { side: "defender", snapshot, initialState: createInitialState(snapshot),
    spiritId: snapshot.spirits.find(s => s.fullName === "厉毒鸩兽").id }).state;
  expect(state.negativeStatuses.defender.poison).toBe(0);
  expect(state.sides.attacker.s6Turn.poisonApplications).toBe(2);
  expect(result(state, 1).actualPower).toBe(115);
  state = use(state, 1);
  expect(result(state, 1).actualPower).toBe(115);
});

it("毒液渗透按出招前层数减费，鸩毒联动出招后的层数", () => {
  let state = battle("炽心勇狮（永生的样子）", "毒液渗透", "鸩毒");
  state = s6TurnAction(state, snapshot, "defender", "poison", 2);
  expect(result(state, 0).skillCost).toBe(3);
  state = use(state, 0);
  expect(result(state, 0).skillCost).toBe(2);
  expect(result(state, 1).actualPower).toBe(105);
  state = s6TurnAction(state, snapshot, "defender", "poison", 0);
  expect(result(state, 1).linkedMoeConditions.enemyPoisonStacks).toBe(0);
  expect(result(state, 1).actualPower).toBe(75);
});

it("破溃只触发已有中毒，药毒同源按实际毒伤提示场下回复，开启回合末结算时再结一次", () => {
  let state = battle("除病鸟", "破溃");
  state.sides.defender.spiritId = snapshot.spirits.find(s => s.fullName === "不倒奇驹").id;
  state.sides.attacker.skills.four[0].overrides = { powerOverride: { mode: "static", value: 30 } };
  state = s6TurnAction(state, snapshot, "defender", "poison", 3);
  const immediate = settlement(state, 0);
  const tick = immediate.breakdown.find(row => row.id === "poison");
  expect(tick.triggerCount).toBe(1);
  expect(tick.damage).toBeGreaterThan(0);
  expect(immediate).toMatchObject({ poisonBenchHealing: tick.damage, totalHealing: 0 });
  expect(use(state, 0).negativeStatuses.defender.poison).toBe(3);
  state.calculationOptions.includeNegativeStatusSettlement = true;
  expect(settlement(state, 0).breakdown.find(row => row.id === "poison"))
    .toMatchObject({ triggerCount: 2, damage: 2 * tick.damage });
  state.directions.forward.currentHp = immediate.directDamage + 5;
  expect(settlement(state, 0).poisonBenchHealing).toBe(5);
  state.sides.defender.spiritId = snapshot.spirits.find(s => s.fullName === "罗卡德").id;
  expect(settlement(state, 0).poisonBenchHealing).toBeUndefined();
});

it("花羽粉先手行动后才增加附加中毒，后续多段攻击只附加一次，状态技能只施加原有层数", () => {
  let state = battle("紫花雀", "空气弹", "坏死");
  state.sides.attacker.skills.four[0].overrides = { powerOverride: { mode: "static", value: 10 } };
  state = s6TurnAction(state, snapshot, "attacker", "flowerFirst", true);
  state = use(state, 0);
  expect(state.negativeStatuses.defender.poison).toBe(0);
  expect(state.sides.attacker.s6Turn).toMatchObject({ flowerFirst: false, flowerPoison: 1 });
  expect(isValidS6Turn(state.sides.attacker.s6Turn)).toBe(true);
  state.calculationOptions.includeNegativeStatusSettlement = true;
  expect(settlement(state, 0).added.poison).toBe(1);
  state = use(state, 0);
  expect(state.negativeStatuses.defender.poison).toBe(1);
  state = use(state, 1);
  expect(state.negativeStatuses.defender.poison).toBe(4);
});

it("血与火之诗按已衰减总层数调整吸血，回调和清零保留其他吸血来源", () => {
  let state = battle("猩红榴火", "复燃");
  state.directions.forward.overrides.lifestealPercent = 10;
  for (const layers of [3, 1, 0]) {
    state = s6TurnAction(state, snapshot, "attacker", "burnDecay", layers);
    expect(state.directions.forward.overrides.lifestealPercent).toBe(10 + layers * 20);
  }
});
