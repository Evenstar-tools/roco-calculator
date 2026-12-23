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

it("万毒鸩羽无威力不执行，减伤后按实际威力分别向下取整，不造成伤害", () => {
  let state = battle("厉毒鸩兽", "万毒鸩羽");
  expect(activate(state, 0).applied).toBe(false);
  const entry = state.sides.attacker.skills.four[0];
  entry.overrides = { powerOverride: { mode: "static", value: 499 } };
  state.sides.defender.skills.four[0] = { skillId: snapshot.skills.find(s => s.name === "泡沫幻影").id };
  state = applyBattleActivation({ state, snapshot, side: "defender", skillIndex: 0, calculation: calc(state) }).state;
  expect(result(state, 0).venom).toEqual({ layers: 9, marks: 0 });
  state.sides.attacker.skills.four[0].overrides.powerOverride.value = 500;
  expect(result(state, 0)).toMatchObject({ status: "exact", statusOnly: true, totalDamage: 0, venom: { layers: 10, marks: 1 } });
  state = use(state, 0);
  expect(state.negativeStatuses.defender.poison).toBe(10);
  expect(state.marks.defender.negative).toEqual({ id: "poison", stacks: 1 });
  expect(state.sides.attacker.s6Turn.poisonApplications).toBe(1);
  state = applyBattleActivation({ state, snapshot, side: "defender", skillIndex: 0, calculation: calc(state) }).state;
  expect(result(state, 0).venom).toEqual({ layers: 50, marks: 5 });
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
