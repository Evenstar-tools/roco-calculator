// @vitest-environment node
import { beforeAll, it, expect } from "vitest";
import { buildS6PreviewRuntime } from "../../scripts/s6-announcement.mjs";
import { withCalculatorExtras } from "../../src/data/snapshot-extras.js";
import { buildCalculatorViewModel } from "../../src/domain/calculator-view-model.js";
import { createInitialState } from "../../src/state/defaults.js";
import { selectSpirit } from "../../src/state/calculator-session.js";
import { applyBattleActivation } from "../../src/state/battle-activation.js";
import { s6TurnAction } from "../../src/state/s6-turn.js";

let snapshot;
beforeAll(async () => { snapshot = withCalculatorExtras(await buildS6PreviewRuntime()); }, 20000);
const spirit = name => snapshot.spirits.find(row => row.fullName === name).id;
function entry(name, context = {}, power) {
  return { skillId: snapshot.skills.find(row => row.name === name).id, context,
    ...(power ? { overrides: { powerOverride: { mode: "static", value: power } } } : {}) };
}
function battle(attacker, defender, a, b = []) {
  const state = createInitialState(snapshot);
  state.mode = "four";
  for (const [side, name, skills] of [["attacker", attacker, a], ["defender", defender, b]]) {
    state.sides[side].spiritId = spirit(name);
    state.sides[side].skills.four = Array.from({ length: 4 }, (_, i) => skills[i] ?? null);
  }
  return state;
}
const view = state => buildCalculatorViewModel({ state, snapshot, activeDirection: "forward" });
const results = state => view(state).result.results;
const turn = (state, action, amount, side = "attacker") => s6TurnAction(state, snapshot, side, action, amount);
const replace = (state, name) => selectSpirit(state, { side: "attacker", snapshot, spiritId: spirit(name),
  initialState: createInitialState(snapshot) }).state;
function use(state, skillIndex = 0, side = "attacker") {
  const result = applyBattleActivation({ state, side, skillIndex, snapshot, calculation: view(state).calculation });
  expect(result.applied, result.reason).toBe(true);
  return result.state;
}

it("纸鸢乘风须换人才能加速，状态技能也消耗下一次行动", () => {
  const start = battle("纸鸢儿", "立方人", [entry("飞羽")]);
  const switched = replace(start, "不倒奇驹");
  switched.sides.attacker.skills.four = [entry("摇晃"), entry("全力撞击"), null, null];
  const speed = state => results(state)[1].combatPanel.attacker.speed;
  const after = use(switched);
  expect(speed(switched) - speed(after)).toBe(80);
  expect(speed(use(after, 1))).toBe(speed(after));
});
it("致：未来连续两次分开结算，回能跟随换入者，按上限计算糖酵解", () => {
  let state = battle("寄远舟", "恶魔狼", [entry("未竟之念", { s6BaseCost: 2 }, 40)]);
  state = turn(state, "energy", 5, "defender");
  expect(results(state)[0].actualPower).toBe(40);
  state.sides.attacker.skills.four[1] = entry("墓地鬼火");
  state.sides.attacker.skills.four[2] = entry("未竟之念");
  for (const result of results(state).slice(0, 3)) expect(result.linkedMoeConditions.enemyEnergy).toBe(5);
  state = use(state);
  expect(results(state)[0].actualPower).toBe(90);
  expect(state.sides.defender.s6Turn.energy).toBe(4);
  state = use(turn(state, "end"));
  expect(state.sides.attacker.s6Turn.future).toEqual([1, 2]);
  state = replace(state, "轮滑豆");
  state.sides.attacker.skills.four = [entry("糖酵解", {}, 40), null, null, null];
  state = turn(turn(state, "energy", 6), "end");
  expect(state.sides.attacker.s6Turn.energy).toBe(9);
  expect(results(state)[0].actualPower).toBe(85);
  state = turn(turn(state, "end"), "end");
  expect(state.sides.attacker.s6Turn.energy).toBe(10);
  expect(results(state)[0].actualPower).toBe(100);
});
it("画地为牢只禁非本系，计算与使用都限制，三回合后恢复", () => {
  let state = battle("恶魔狼", "彩尖猬", [entry("全力撞击")], [entry("画地为牢")]);
  state = use(state, 0, "defender");
  expect(results(state)[0].reason).toMatch(/画地为牢/);
  expect(applyBattleActivation({ state, snapshot, side: "attacker", skillIndex: 0 }).applied).toBe(false);
  state = turn(turn(state, "end"), "end");
  expect(results(state)[0].reason).toContain("1回合");
  expect(results(turn(state, "end"))[0].actualPower).toBe(65);
});
it("甜味信息素按实际能耗跨档结余，未知费用不会使嗅迹加威力", () => {
  let state = battle("蜜糖砂翁", "立方人", [entry("嗅迹", {}, 40), entry("能量轮"), entry("虫茧"), entry("信息素")]);
  state = use(state, 1);
  expect(results(state)[0].actualPower).toBe(40);
  state = use(turn(state, "spent", 9), 2);
  expect(state.sides.attacker.s6Turn).toMatchObject({ spent: 0, donations: 5 });
  expect(results(state)[0].actualPower).toBe(70);
  state = use(state, 3);
  expect(state.sides.attacker.s6Turn).toMatchObject({ spent: 4, donations: 6 });
});
it("膨化不误判本系，支持确认实际灼烧方", () => {
  let state = battle("轮滑豆", "爆米栗鼠", [entry("能量轮"), entry("午夜噪音")]);
  state = use(state);
  expect(state.negativeStatuses?.attacker?.burn ?? 0).toBe(0);
  state = use(state, 1);
  expect(state.negativeStatuses.attacker.burn).toBe(8);
  state = use(turn(state, "burnTarget", "holder", "defender"), 1);
  expect(state.negativeStatuses.defender.burn).toBe(8);
});
it("交叉步法累计两个不同本系技能，重复不加速", () => {
  let state = battle("轮滑豆", "恶魔狼", [entry("能量轮", {}, 30), entry("刺藤")]);
  const speed = state => results(state)[1].combatPanel.attacker.speed;
  const base = speed(state);
  state = use(use(state));
  expect(speed(state)).toBe(base);
  state = use(state, 1);
  expect(speed(state)).toBe(base + 50);
  expect(speed(use(state, 1))).toBe(base + 50);
});
it("巴掌按本次获得萌化减耗，弹溜溜只在受击后清除并离场", () => {
  let state = battle("七珠猪", "不倒奇驹", [entry("巴掌", { s6BaseCost: 5, attackerMoeActive: true }, 35)],
    [entry("摇晃"), entry("全力撞击")]);
  expect(results(state)[0].skillCost).toBe(1);
  state = use(use(state), 0, "defender");
  expect(state.sides.attacker.s6Turn.moe).toBe(1);
  state = use(state, 1, "defender");
  expect(state.sides.attacker.s6Turn).toMatchObject({ moe: 0, leave: true });
  expect(results(state)[0].reason).toMatch(/离场/);
  expect(view(state).calculation.reverse.results[1].reason).toContain("对方已离场");
  expect(replace(state, "轮滑豆").sides.attacker.s6Turn?.leave).toBeFalsy();
});
it("合劲按上回合应对恢复，测不准原理实际减耗不能减为负数", () => {
  let state = battle("针织哼哼", "抹抹擦", [entry("合劲", { s6BaseCost: 1, s6GatherResponded: true }),
    entry("测不准原理", { s6CostLayers: 3 }), entry("全力撞击")]);
  state = use(turn(state, "energy", 3));
  expect(state.sides.attacker.s6Turn.energy).toBe(8);
  state = use(state, 1);
  expect(results(state)[2].skillCost).toBe(0);
});

it.each([true, false])("热失控只记一次 20 层并使火龙卷 5 连击，异常结算开关 %s", enabled => {
  const state = battle("爆米栗鼠", "恶魔狼", [entry("热失控"), entry("火龙卷", {}, 40)]);
  state.calculationOptions.includeNegativeStatusSettlement = enabled;
  expect(results(state)[1].hitCount).toBe(2);
  const next = use(state);
  expect(next.negativeStatuses.defender.burn).toBe(20);
  expect(results(next)[1].hitCount).toBe(5);
  const swapped = selectSpirit(next, { side: "defender", snapshot, spiritId: spirit("轮滑豆"),
    initialState: createInitialState(snapshot) }).state;
  expect(swapped.negativeStatuses.defender.burn).toBe(0);
  expect(results(swapped)[1].hitCount).toBe(2);
});
