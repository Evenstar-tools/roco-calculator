import { useSyncExternalStore } from "react";
import { createRequire } from "node:module";
import path from "node:path";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import BattleExtras, { activateTurnSkill } from "../src/components/BattleExtras.jsx";
import snapshot from "../src/data/bundled-runtime.js";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import { buildCombatState } from "../src/shared/build-combat-state.js";
import { createInitialState } from "../src/shared/state/defaults.js";
import { canonicalTraitControlKey } from "../src/shared/state/trait-values.js";
import { getTraitView } from "../src/shared/domain/calculator-view-model.js";
import { createCalculationView } from "../src/view-models/calculation.js";
import { releaseSource } from "./release-source.js";

const native = createRequire(import.meta.url);
const web = name => native(path.join(releaseSource.source, "src", name + ".js"));
const { findStarfallThreshold, evaluateStarfallAt, createStarfallThresholdRanking } = web("domain/starfall-thresholds");
const { applyBattleActivation } = web("state/battle-activation");
const { buildCalculatorViewModel } = web("domain/calculator-view-model");
const spirit = name => snapshot.spirits.find(item => item.fullName === name);
const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
const fill = (label, value) => fireEvent.input(screen.getByLabelText(label), { target: { value: String(value) } });

function battle(attacker, defender, mode = "single") {
  const state = createInitialState(snapshot);
  state.mode = mode;
  for (const [side, [name, ...skills]] of [["attacker", attacker], ["defender", defender]]) {
    const row = state.sides[side];
    row.spiritId = spirit(name).id;
    const legal = snapshot.learnsets.find(item => item.spiritId === row.spiritId).skillIds;
    const ids = skills.map(skill => snapshot.skills.find(item => item.name === skill && legal.includes(item.id)).id);
    row.skills = { single: ids[0], four: Array.from({ length: 4 }, (_, i) => ids[i] ?? null) };
  }
  return state;
}

function mount(initial, direction = "forward") {
  const store = createCalculatorStore(snapshot, initial);
  const replace = vi.fn(value => store.dispatch({ type: "state/replace", value }));
  function Host() {
    const state = useSyncExternalStore(store.subscribe, store.getState);
    return <BattleExtras state={state} snapshot={snapshot} direction={direction} onReplace={replace} />;
  }
  const view = render(<Host />);
  return { ...view, read: store.getState, replace, reset: value => act(() => { store.dispatch({ type: "state/replace", value }); }) };
}

test("无相关技能、特性或星陨不占位，单技能不读取四技能的迸发选项", () => {
  const state = battle(["迪莫", "光球"], ["魔力猫", "抓挠"]);
  const { container, reset } = mount(state);
  expect(container).toBeEmptyDOMElement();
  const fox = battle(["狐光大师", "光球", "引雷", "感应起电"], ["魔力猫", "抓挠"]);
  reset(fox);
  expect(screen.queryByLabelText("回合联动")).toBeNull();
  reset({ ...fox, mode: "four" });
  click("回合联动");
  const picker = screen.getByLabelText("攻击方灵光一闪");
  expect(within(picker).getAllByRole("option").map(item => item.textContent)).toEqual(["未触发", "感应起电", "引雷"]);
  fireEvent.change(picker, { target: { value: "1" } });
  click("使用光球");
  expect(screen.getByText(/引电 ×1/)).toBeInTheDocument();
  click("结束回合");
  expect(picker).toHaveValue("0");
  expect(screen.queryByText("结束回合")).toBeNull();
});

test("单技能能量上限、留空、拒绝不足和致未来两回合结算，查看状态不偷跑", () => {
  const state = battle(["寄远舟", "离魂术"], ["飞天刀螂", "防御"]);
  const { read, replace } = mount(state);
  const action = { kind: "skill", side: "attacker", slotIndex: 0 };
  expect(activateTurnSkill({ state, snapshot, action, automatic: true }).state).toBe(state);
  click("回合联动");
  fill("防守方当前能量", 10);
  expect(read().sides.defender.s6Turn.energy).toBe(5);
  fill("攻击方当前能量", 2);
  const before = read();
  click("使用离魂术");
  expect(screen.getByRole("status")).toHaveTextContent("还差 1 点能量");
  expect(read()).toBe(before);
  fill("攻击方当前能量", "");
  expect(read().sides.attacker.s6Turn.energy).toBeNull();
  fill("攻击方当前能量", 3);
  const prepared = buildCombatState(read(), snapshot);
  const calculation = buildCalculatorViewModel({ snapshot, state: prepared, activeDirection: "forward" }).calculation;
  const webUse = applyBattleActivation({ state: prepared, snapshot, calculation, side: "attacker", skillIndex: 0, skillMode: "single" });
  replace.mockClear();
  click("使用离魂术");
  expect(replace).toHaveBeenCalledTimes(1);
  for (const key of ["attacker", "defender"]) expect(read().sides[key].s6Turn).toEqual(webUse.state.sides[key].s6Turn);
  expect(read().sides.attacker.s6Turn).toMatchObject({ energy: 2, future: [2] });
  expect(read().sides.defender.s6Turn.energy).toBe(2);
  click("结束回合");
  expect(read().sides.attacker.s6Turn).toMatchObject({ energy: 2, future: [1] });
  click("结束回合");
  expect(read().sides.attacker.s6Turn).toMatchObject({ energy: 5, future: [] });
  expect(screen.queryByText("结束回合")).toBeNull();
});

test("反向力场护盾应对成功延长一回合，冷却和手动减伤独立", () => {
  const state = battle(["寄远舟", "幽灵爆发"], ["罗卡德", "力场护盾"], "four");
  state.directions.forward.reduction = 0.75;
  const row = state.sides.defender;
  row.skills.four[0] = { skillId: row.skills.single, context: { defenseCounterSucceeded: true } };
  const { read } = mount(state, "reverse");
  click("使用力场护盾");
  expect(button("解除力场护盾")).toBeEnabled();
  expect(read().sides.defender.s6Turn.fieldShield).toBe("extend");
  click("结束回合");
  expect(screen.getByRole("status")).toHaveTextContent("防御技能冷却");
  expect(screen.queryByText("使用力场护盾")).toBeNull();
  click("结束回合");
  expect(read().directions.forward.reduction).toBe(0.75);
  expect(button("使用力场护盾")).toBeEnabled();
});

test("开局额外施放逐次触发星陨，零伤害不触发，打断只限制对应的槽", () => {
  const initial = battle(["风暴酷拉", "球状闪电", "电弧"], ["玳塔", "拍击"], "four");
  const { read, reset } = mount(initial);
  click("回合联动");
  click("攻击方首次行动 · 多用一次");
  click("使用球状闪电");
  expect(read().marks.attacker.negative).toEqual({ id: "starfall", stacks: 4 });
  expect(read().sides.attacker.s6Turn.firstAction).toBe(false);
  expect(button("星陨斩杀线")).toBeEnabled();
  const zero = structuredClone(initial);
  zero.directions.forward.reduction = 0;
  reset(zero);
  click("使用球状闪电");
  expect(read().marks.attacker.negative.stacks).toBe(0);
  const stopped = structuredClone(initial);
  stopped.sides.attacker.s6Turn = { interrupted: { skillId: stopped.sides.attacker.skills.single, mode: "four", index: 0 } };
  reset(stopped);
  expect(screen.getByRole("status")).toHaveTextContent("打断");
  expect(screen.queryByText("使用球状闪电")).toBeNull();
  reset({ ...stopped, directions: { ...stopped.directions, forward: { ...stopped.directions.forward, selectedSkillIndex: 1 } } });
  expect(button("使用电弧")).toBeEnabled();
});

test("萌化和鲸涛由小程序特性值触发，回合末同步清除，变蛋后攻击破壳", () => {
  const state = battle(["幻晶龙炎", "音波弹"], ["领海至尊", "气泡"]);
  for (const [key, name] of [["attacker", "幻晶龙炎"], ["defender", "领海至尊"]]) {
    const control = getTraitView(snapshot, spirit(name), "attacker").inputs[0];
    state.sides[key].traitValues[canonicalTraitControlKey(control)] = true;
  }
  const { read } = mount(state);
  click("回合联动");
  expect(screen.getByText(/鲸涛/)).toBeInTheDocument();
  click("结束回合");
  expect(read().sides.attacker.s6Turn.moe).toBe(1);
  expect(screen.queryByText("结束回合")).toBeNull();
  click("攻击方变蛋");
  expect(read().sides.attacker.s6Turn.egg).toBe(true);
  click("使用音波弹");
  expect(read().sides.attacker.s6Turn.egg).toBe(false);
});

test("花羽粉先手本次结算后才叠毒，饮鸩止渴力竭限一次", () => {
  const { read } = mount(battle(["紫花雀", "毒泡泡"], ["厉毒鸩兽", "鸩毒"]));
  click("回合联动");
  click("攻击方花羽粉 · 本次先手");
  click("使用毒泡泡");
  expect(read().negativeStatuses.defender.poison).toBe(0);
  expect(read().sides.attacker.s6Turn.flowerPoison).toBe(1);
  click("使用毒泡泡");
  expect(read().negativeStatuses.defender.poison).toBe(1);
  fill("防守方敌方累计毒伤 %", 203);
  expect(screen.getByText(/敌方魔力 −2/)).toBeInTheDocument();
  click("防守方力竭 · 己方毒印 +5");
  expect(read().marks.defender.negative).toEqual({ id: "poison", stacks: 5 });
  expect(screen.queryByText(/力竭 · 己方毒印/)).toBeNull();
});

function marked() {
  const state = battle(["寄远舟", "幽灵爆发"], ["玳塔", "多维击打", "拍击", "防御"], "four");
  state.directions.reverse.currentHp = 170;
  state.directions.reverse.reduction = 0.7;
  state.marks.attacker.negative = { id: "starfall", stacks: 3 };
  return state;
}

test("反向试算与固定 Web 同一配置同一技能，切槽、关闭重开、填入和主界面伤害一致", async () => {
  const state = marked();
  const request = { state: buildCombatState(state, snapshot), snapshot, direction: "reverse" };
  const first = findStarfallThreshold(request);
  const second = findStarfallThreshold({ ...request, selectedSkillIndex: 1 });
  expect(first.minimum).toBeGreaterThan(second.minimum);
  const { replace, read } = mount(state, "reverse");
  click("星陨斩杀线");
  expect(await screen.findByText("最低 " + first.minimum + " 层")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("星陨计算技能"), { target: { value: "1" } });
  fill("试算星陨层数", second.minimum - 1);
  expect(await screen.findByText("还差 1 层")).toBeInTheDocument();
  const current = evaluateStarfallAt({ ...request, selectedSkillIndex: 1, stacks: second.minimum - 1 });
  expect(screen.getByText("伤害 " + current.damage + " · 目标 170/" + current.maxHp + " HP")).toBeInTheDocument();
  click("关闭星陨斩杀线");
  expect(replace).not.toHaveBeenCalled();
  click("星陨斩杀线");
  expect(screen.getByLabelText("星陨计算技能")).toHaveValue("1");
  expect(screen.getByLabelText("试算星陨层数")).toHaveValue(second.minimum - 1);
  fireEvent.click(await screen.findByText("填入 " + second.minimum + " 层"));
  expect(replace).toHaveBeenCalledTimes(1);
  expect(read().marks.attacker.negative).toEqual({ id: "starfall", stacks: second.minimum });
  expect(read().directions.reverse.selectedSkillIndex).toBe(1);
  expect(read().directions.forward).toEqual(state.directions.forward);
  expect(read().sides).toEqual(state.sides);
  expect(createCalculationView(snapshot, read(), "reverse").selectedResult.totalDamage).toBe(second.threshold.damage);
});

test("冻结只改变击倒条件，同一层数不把冻结阈值叠加到伤害", async () => {
  const state = marked();
  state.directions.reverse.currentHp = null;
  state.directions.reverse.reduction = 1;
  state.negativeStatuses.attacker.freeze = 3;
  state.calculationOptions.includeNegativeStatusSettlement = true;
  const request = { snapshot, state: buildCombatState(state, snapshot), direction: "reverse" };
  const { minimum, threshold } = findStarfallThreshold(request);
  expect(threshold.freezeLethal).toBe(true);
  const { reset } = mount(state, "reverse");
  click("星陨斩杀线");
  fill("试算星陨层数", minimum);
  expect(await screen.findByText("冻结击倒")).toBeInTheDocument();
  const damage = "伤害 " + threshold.damage + " · 目标 " + threshold.targetHp + "/" + threshold.maxHp + " HP";
  expect(screen.getByText(damage)).toBeInTheDocument();
  reset({ ...state, calculationOptions: { includeNegativeStatusSettlement: false } });
  click("星陨斩杀线");
  fill("试算星陨层数", minimum);
  expect(await screen.findByText(/还差.*层/)).toBeInTheDocument();
  expect(screen.getByText(damage)).toBeInTheDocument();
  expect(screen.queryByText("冻结击倒")).toBeNull();
});

test("三档培养对比同固定 Web，搜索图鉴号与别名，换目标后恢复不死鸟且不误报斩杀", async () => {
  const state = marked();
  const { read, replace } = mount(state, "reverse");
  click("星陨斩杀线");
  click(/三档培养对比.*换目标/);
  fill("搜索星陨斩杀精灵", "没有这种精灵");
  expect(screen.getByText("没有匹配的完整形态")).toBeInTheDocument();
  fill("搜索星陨斩杀精灵", "胖猫");
  expect(button("选择魔力猫培养")).toBeEnabled();
  fill("搜索星陨斩杀精灵", "#378");
  const row = button("选择火羽培养");
  const signal = { aborted: false };
  let expected;
  await act(async () => {
    await createStarfallThresholdRanking({ snapshot, state: buildCombatState(state, snapshot), direction: "reverse",
      scope: "all", signal, onProgress: ({ rows }) => { expected = rows[0].templates; signal.aborted = true; } });
  });
  fill("搜索星陨斩杀精灵", "寄远舟");
  const same = button("选择寄远舟培养");
  await within(same).findAllByText(expected[0].minimum + " 层", {}, { timeout: 5000 });
  expect([...same.children].slice(1).map(el => el.textContent)).toEqual(expected.map(item => item.minimum + " 层"));
  fill("搜索星陨斩杀精灵", "火羽");
  expect(row).not.toBeInTheDocument();
  click("选择火羽培养");
  expect(replace).not.toHaveBeenCalled();
  click(/代入纯肉/);
  expect(read().sides.attacker).toMatchObject({ spiritId: spirit("火羽").id, nature: "grounded", ignoreTraits: false,
    displayIvs: { hp: 60, physicalDefense: 60, magicalDefense: 60, speed: 0 } });
  expect(read().directions.reverse.reduction).toBe(1);
  expect(read().marks.attacker.negative.stacks).toBe(0);
  expect(await screen.findByText("待核验")).toBeInTheDocument();
  expect(screen.getByText(/不死鸟/)).toBeInTheDocument();
  expect(screen.queryByText(/^填入/)).toBeNull();
});

test("非伤害技能、无法斩杀、零层与外部替换的试算隔离", async () => {
  const state = marked();
  state.directions.reverse.selectedSkillIndex = 2;
  const { read, reset, replace } = mount(state, "reverse");
  click("星陨斩杀线");
  expect(await screen.findByText("不适用")).toBeInTheDocument();
  expect(screen.queryByText(/^填入/)).toBeNull();
  const immune = marked();
  immune.directions.reverse.reduction = 0;
  reset(immune);
  expect(screen.queryByRole("dialog")).toBeNull();
  click("星陨斩杀线");
  expect(await screen.findByText("不可斩杀")).toBeInTheDocument();
  expect(replace).not.toHaveBeenCalled();
  const low = marked();
  low.directions.reverse.currentHp = 1;
  reset(low);
  click("星陨斩杀线");
  fireEvent.click(await screen.findByText("填入 0 层"));
  expect(read().marks.attacker.negative.stacks).toBe(0);
  expect(screen.queryByRole("dialog")).toBeNull();
});
