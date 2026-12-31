import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Taro, { __setRouterParams } from "@tarojs/taro";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import BattleWorkspace from "../src/components/BattleWorkspace.jsx";
import snapshot from "../src/data/bundled-runtime.js";
import { closeTool, toolConnection } from "../src/services/tool-bridge.js";
import { MARK_DEFINITIONS } from "../src/shared/domain/marks.js";
import { createInitialState } from "../src/shared/state/defaults.js";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import Tools from "../src/tools/index/index.jsx";
import { createCalculationView } from "../src/view-models/calculation.js";

// 真实 Taro 的输入值位于 detail.value，测试环境默认只传 DOM 事件。
vi.mock("@tarojs/components", async importOriginal => {
  const components = await importOriginal();
  return { ...components, Input: ({ onInput, ...props }) => <components.Input {...props}
    onInput={event => onInput?.({ target: event.target, detail: { value: event.target.value } })} /> };
});

beforeEach(() => {
  Taro.navigateTo = vi.fn(async ({ url }) => __setRouterParams({ tool: url.split("=")[1] }));
  Taro.navigateBack = vi.fn(async () => {});
});

afterEach(() => {
  closeTool(toolConnection("reference"));
  __setRouterParams({});
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete Taro.navigateTo;
  delete Taro.navigateBack;
  delete Taro.setNavigationBarTitle;
});

const byLabel = name => screen.getByLabelText(name);
const click = name => fireEvent.click(byLabel(name));

function editor() {
  const state = createInitialState(snapshot);
  state.negativeStatuses.attacker.freeze = 3;
  state.marks.attacker.positive = { id: "dragon-bite", stacks: 2, triggerCount: 4 };
  state.marks.defender.negative = { id: "starfall", stacks: 19 };
  state.sides.attacker.s6Turn = { energy: 2, future: [1] };
  const store = createCalculatorStore(snapshot, state);
  render(<BattleWorkspace snapshot={snapshot} store={store} negativeStatusEnabled quickUndoEnabled />);
  click("切换计算方向");
  click("编辑战斗条件");
  click("查看目标方负面状态");
  click("编辑目标方印记");
  return store;
}

it("反向编辑目标方冻结只修改左侧，切回正向后归属不变", () => {
  const store = editor();
  click("目标方冻结层数增加");
  expect(store.getState().negativeStatuses.attacker.freeze).toBe(4);
  expect(store.getState().negativeStatuses.defender.freeze).toBe(0);
  click("关闭战斗条件");
  click("切换计算方向");
  click("编辑战斗条件");
  click("查看攻击方负面状态");
  click("攻击方冻结层数减少");
  expect(store.getState().negativeStatuses.attacker.freeze).toBe(3);
  expect(store.getState().negativeStatuses.defender.freeze).toBe(0);
  expect(byLabel("攻击方龙噬层数")).toHaveValue(2);
  expect(byLabel("防守方星陨层数")).toHaveValue(19);
});

it.each(["weapp", "qdmp"])("opens each group from its editor and returns without settling on %s", platform => {
  vi.stubGlobal("TARO_APP_TARGET", platform);
  Taro.setNavigationBarTitle = vi.fn(({ title, success }) => {
    if (title === "异常与印记") success({ errMsg: "setNavigationBarTitle:ok" });
  });
  const store = editor();
  const before = structuredClone(store.getState());
  expect(before.sides.attacker.s6Turn).toMatchObject({ energy: 2, future: [1] });
  expect(before.marks.attacker.positive.triggerCount).toBe(4);
  const actions = vi.spyOn(store, "dispatch");
  const original = byLabel("目标方龙噬层数");
  for (const [entry, group, title] of [
    ["查看负面状态说明", "status", "持续异常"],
    ["查看目标方正面印记说明", "positive", "正面印记"],
    ["查看出招方负面印记说明", "negative", "负面印记"],
  ]) {
    if (group === "negative") click("编辑出招方印记");
    click(entry);
    expect(Taro.navigateTo).toHaveBeenLastCalledWith({ url: "/tools/index/index?tool=reference" });
    expect(toolConnection("reference").state).toEqual({ group });
    const tool = render(<Tools />);
    const view = within(tool.container);
    expect(view.queryByText("‹ 返回")).toBeNull();
    expect(view.getByText(title)).toHaveAttribute("aria-pressed", "true");
    tool.unmount(); // 系统返回会卸载分包页，战斗条件仍在原页面
    expect(toolConnection("reference")).toBeUndefined();
    expect(screen.getByText("防守方对攻击方")).toBeInTheDocument();
    expect(byLabel("查看目标方负面状态")).toHaveAttribute("aria-pressed", "true");
    expect(byLabel(group === "negative" ? "编辑出招方印记" : "编辑目标方印记")).toHaveAttribute("aria-pressed", "true");
    expect(byLabel("目标方龙噬层数")).toBe(original);
    expect(original).toHaveValue(2);
    expect(byLabel("目标方龙噬触发次数")).toHaveValue(4);
    expect(byLabel("出招方星陨层数")).toHaveValue(19);
    expect(store.getState()).toEqual(before);
  }
  expect(actions).not.toHaveBeenCalled();
});

it("filters the five statuses and both mark groups, resetting the query on group change", () => {
  __setRouterParams({ tool: "reference" });
  const { container } = render(<Tools />);
  const list = () => [...container.querySelectorAll(".rt-ref-entry")];
  const search = value => fireEvent.input(screen.getByRole("textbox"), { target: { value } });
  expect(list().map(row => row.querySelector(".rt-title").textContent)).toEqual(["灼烧", "冻结", "寄生", "中毒", "引电"]);
  expect(list()[1]).toHaveTextContent("每层冻结 5% 最大生命");
  expect(list()[1]).toHaveTextContent("不高于冻结阈值时判定击倒，不直接扣除");
  search(" 中毒 ");
  expect(list()).toHaveLength(1);
  expect(list()[0]).toHaveTextContent("最大生命 3% 的毒系伤害");
  for (const [key, title] of [["negative", "负面印记"], ["positive", "正面印记"]]) {
    fireEvent.click(screen.getByText(title));
    expect(byLabel("搜索" + title)).toHaveValue("");
    expect(list().map(row => row.querySelector(".rt-desc").textContent)).toEqual(MARK_DEFINITIONS[key].map(mark => mark.summary));
    search(key === "negative" ? "中毒" : "龙噬");
    expect(list()).toHaveLength(1);
    if (key === "negative") {
      expect(list()[0]).toHaveTextContent("中毒印记");
      expect(list()[0]).toHaveTextContent("本次技能不追加伤害");
    } else {
      expect(list()[0]).toHaveTextContent("每次双攻 +40%");
      expect(list()[0]).toHaveTextContent("层数与次数分开");
    }
  }
  search("冻结");
  expect(screen.getByRole("status")).toHaveTextContent("未找到对应条目");
  click("清空搜索");
  expect(list()).toHaveLength(MARK_DEFINITIONS.positive.length);
  fireEvent.click(screen.getByText("‹ 返回"));
  expect(Taro.navigateBack).toHaveBeenCalledWith({ delta: 1 });
});

it("keeps the original page on navigation failure and allows retry", async () => {
  vi.stubGlobal("TARO_APP_TARGET", "qdmp");
  Taro.setNavigationBarTitle = ({ fail }) => fail({ errMsg: "setNavigationBarTitle:fail" });
  const toast = vi.spyOn(Taro, "showToast");
  const store = editor();
  const before = structuredClone(store.getState());
  Taro.navigateTo.mockRejectedValueOnce(new Error("stack full"));
  click("查看目标方正面印记说明");
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "说明打开失败，请重试" })));
  expect(toolConnection("reference")).toBeUndefined();
  click("查看目标方正面印记说明");
  render(<Tools />);
  Taro.navigateBack.mockRejectedValueOnce(new Error("unavailable"));
  fireEvent.click(screen.getByText("‹ 返回"));
  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "请用系统返回" })));
  expect(store.getState()).toEqual(before);
});

it("edits dragon-bite triggers independently, pauses at zero stacks and restores them on undo", () => {
  const store = editor();
  const slot = () => store.getState().marks.attacker.positive;
  const damage = () => createCalculationView(snapshot, store.getState(), "forward").selectedResult.totalDamage;
  const count = () => byLabel("目标方龙噬触发次数");
  const fill = (field, n) => fireEvent.input(byLabel("目标方龙噬" + field), { target: { value: String(n) } });
  const bonus = n => expect(screen.getByText("双攻 +" + n + "%")).toBeInTheDocument();
  const active = damage();
  bonus(160);
  fill("层数", 6);
  expect(slot()).toEqual({ id: "dragon-bite", stacks: 6, triggerCount: 4 });
  expect(damage()).toBe(active);
  fill("层数", 0);
  expect(count()).toHaveValue(4);
  expect(count()).toBeDisabled();
  expect(byLabel("目标方增加龙噬触发次数")).toBeDisabled();
  expect(byLabel("目标方减少龙噬触发次数")).toBeDisabled();
  bonus(0);
  const base = damage();
  expect(base).toBeLessThan(active);
  fill("层数", 1);
  click("目标方正面印记龙噬");
  expect(damage()).toBe(active);
  fill("触发次数", 100);
  expect(count()).toHaveValue(99);
  expect(byLabel("目标方增加龙噬触发次数")).toBeDisabled();
  bonus(3960);
  fill("触发次数", -1);
  expect(count()).toHaveValue(0);
  expect(byLabel("目标方减少龙噬触发次数")).toBeDisabled();
  expect(damage()).toBe(base);
  fill("触发次数", 2.9);
  click("目标方增加龙噬触发次数");
  bonus(120);
  click("目标方减少龙噬触发次数");
  bonus(80);
  expect(slot()).toEqual({ id: "dragon-bite", stacks: 1, triggerCount: 2 });
  expect(damage()).toBeGreaterThan(base);
  expect(damage()).toBeLessThan(active);
  click("目标方正面印记光栅");
  expect(slot()).toEqual({ id: "grating", stacks: 1 });
  expect(screen.queryByLabelText("目标方龙噬触发次数")).toBeNull();
  click("关闭战斗条件");
  click("撤回上一步");
  expect(slot()).toEqual({ id: "dragon-bite", stacks: 1, triggerCount: 2 });
  click("编辑战斗条件");
  click("编辑出招方印记");
  click("出招方正面印记龙噬");
  expect(byLabel("出招方龙噬触发次数")).toHaveValue(0);
  click("出招方增加龙噬触发次数");
  expect(store.getState().marks.defender.positive.triggerCount).toBe(1);
  expect(slot().triggerCount).toBe(2);
  click("出招方正面印记无");
  expect(store.getState().marks.defender.positive).toEqual({ id: null, stacks: 0 });
  click("出招方正面印记龙噬");
  expect(byLabel("出招方龙噬触发次数")).toHaveValue(0);
});
