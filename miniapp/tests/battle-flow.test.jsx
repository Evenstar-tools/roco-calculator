import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import BattleWorkspace from "../src/components/BattleWorkspace.jsx";
import snapshot from "../src/data/bundled-runtime.js";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import { createCalculationView } from "../src/view-models/calculation.js";

const slotPower = label => screen.getByLabelText(label).closest(".slot-pair").querySelector(".skill-picker__meta");
const tap = label => fireEvent.click(screen.getByLabelText(label));

function searchAndSelectSkill(name) {
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.input(dialog.getByRole("textbox"), { target: { value: name } });
  fireEvent.click(dialog.getByText(name));
}

function battle() {
  const store = createCalculatorStore(snapshot);
  render(<BattleWorkspace snapshot={snapshot} store={store} quickUndoEnabled />);
  return store;
}

const { id: spiritId } = snapshot.spirits.find(pet => pet.fullName === "音碟吼");
const { id: broadcastId } = snapshot.skills.find(skill => skill.name === "广播");

function broadcast(mode, ignoreTraits = false) {
  const state = createCalculatorStore(snapshot).getState();
  const attacker = { ...state.sides.attacker, spiritId, ignoreTraits,
    skills: { single: broadcastId, four: [broadcastId, broadcastId, null, null] } };
  const store = createCalculatorStore(snapshot, { ...state, mode, sides: { ...state.sides, attacker } });
  render(<BattleWorkspace snapshot={snapshot} store={store} quickUndoEnabled />);
  return () => createCalculationView(snapshot, store.getState(), "forward").rows;
}

test("怨灵能耗可变但威力已知，选招、搜索和结果一致", () => {
  battle();
  tap("攻击方宠物摘要");
  fireEvent.input(screen.getByLabelText("搜索攻击方宠物"), { target: { value: "小灵菇" } });
  tap("选择小灵菇");
  tap("选择攻击方单技能");
  const dialog = within(screen.getByRole("dialog"));
  const search = dialog.getByRole("textbox");
  fireEvent.input(search, { target: { value: "能量0" } });
  expect(dialog.queryByText("怨灵")).toBeNull();
  fireEvent.input(search, { target: { value: "威力120" } });
  fireEvent.click(dialog.getByText("怨灵"));
  const card = screen.getByLabelText("选择攻击方单技能").closest(".single-pair");
  expect(card).toHaveTextContent("威力 120");
  expect(card).not.toHaveTextContent(/参数待确认|能量 0/u);
});

test("占星术未给本次威力不出伤，手填显示威力只算一次，清空回到待填", () => {
  const store = battle();
  const row = () => createCalculationView(snapshot, store.getState(), "forward").rows[0];
  tap("攻击方宠物摘要");
  fireEvent.input(screen.getByLabelText("搜索攻击方宠物"), { target: { value: "星星眼" } });
  tap("选择星星眼");
  tap("选择攻击方单技能");
  searchAndSelectSkill("占星术");
  expect(row().status).toBe("unresolved");
  const card = screen.getByLabelText("选择攻击方单技能").closest(".single-pair");
  expect(card).toHaveTextContent("威力随机");
  fireEvent.click(screen.getByRole("button", { name: /威力与连击/u }));
  fireEvent.click(screen.getByRole("button", { name: "显示威力" }));
  const input = value => fireEvent.input(screen.getByLabelText("显示威力"), { target: { value } });
  input("149");
  expect(row()).toMatchObject({ status: "exact", powerSource: "manual-panel", panelPower: 149 });
  expect(card).toHaveTextContent("显示威力 149");
  input("");
  expect(row().status).toBe("unresolved");
  expect(card).toHaveTextContent("威力随机");
});

test("广播按换碟自动加 20，手填只覆盖一次，清空、撤回和恢复自动都回到计算值", () => {
  const rows = broadcast("single");
  const automatic = () => {
    expect(rows()[0]).toMatchObject({
      status: "exact", powerSource: "automatic", staticPower: 140, actualPower: 160,
      displayedPower: 160, panelPower: 200,
    });
    expect(rows()[0].gainSources.traitFixed).toMatchObject([{ name: "换碟", amount: 20 }]);
    expect(screen.getByLabelText("确定性伤害")).toHaveTextContent(String(rows()[0].totalDamage));
    expect(screen.queryByText(/换碟加成待核|待填威力|换目标请重填/u)).toBeNull();
  };
  automatic();
  const summary = screen.getByRole("button", { name: /威力与连击/u });
  expect(summary).toHaveAttribute("aria-expanded", "false");
  expect(summary).toHaveTextContent(/换碟.*\+20.*160/u);
  expect(screen.queryByLabelText("显示威力")).toBeNull();
  fireEvent.click(summary);
  expect(screen.getByLabelText("静态威力")).toHaveValue(140);
  fireEvent.click(screen.getByRole("button", { name: "显示威力" }));
  const enter = value => fireEvent.input(screen.getByLabelText("显示威力"), { target: { value } });
  for (const value of ["-1", "1.2", "10000"]) {
    enter(value);
    automatic();
  }
  for (const value of ["0", "9999", "149"]) {
    enter(value);
    expect(rows()[0]).toMatchObject({ status: "exact", powerSource: "manual-panel", panelPower: Number(value) });
    expect(rows()[0].gainSources.traitFixed).toEqual([]);
  }
  enter("");
  automatic();
  const expectAutomaticAfterUndo = () => {
    tap("撤回上一步");
    automatic();
    expect(screen.getByLabelText("静态威力")).toHaveValue(140);
    expect(summary).toHaveTextContent(/换碟.*\+20.*160/u);
    expect(screen.queryByRole("button", { name: "恢复自动威力" })).toBeNull();
  };
  expectAutomaticAfterUndo();
  const lockPanel = () => {
    fireEvent.click(screen.getByRole("button", { name: "显示威力" }));
    enter("149");
    expect(rows()[0]).toMatchObject({ powerSource: "manual-panel", panelPower: 149 });
    expect(screen.getByLabelText("显示威力")).toHaveValue(149);
  };
  lockPanel();
  expectAutomaticAfterUndo();
  lockPanel();
  tap("恢复自动威力");
  automatic();
});

test("音碟吼对石刺蜥，四招卡片随换碟更新，详情显示实战面板威力", () => {
  const state = createCalculatorStore(snapshot).getState();
  const names = ["广播", "金属噪音", "音爆", "午夜噪音"];
  const skills = names.map(name => snapshot.skills.find(skill => skill.name === name).id);
  const target = snapshot.spirits.find(pet => pet.fullName === "石刺蜥").id;
  const store = createCalculatorStore(snapshot, { ...state, mode: "four", sides: {
    attacker: { ...state.sides.attacker, spiritId, skills: { single: broadcastId, four: skills } },
    defender: { ...state.sides.defender, spiritId: target },
  } });
  render(<BattleWorkspace snapshot={snapshot} store={store} />);
  const rows = createCalculationView(snapshot, store.getState(), "forward").rows;
  expect(rows.map(row => row.panelPower)).toEqual([400, 300, 93, 25]);
  expect(rows.map(row => row.displayedPower)).toEqual([160, 120, 150, 25]);
  expect(rows.every(row => row.powerSource === "automatic" && row.status === "exact")).toBe(true);
  for (const [index, row] of rows.entries()) {
    expect(slotPower(`选择攻击方技能 ${index + 1}`)).toHaveTextContent(String(row.actualPower));
  }
  tap("展开伤害结果");
  const dialog = within(screen.getByRole("dialog", { name: "伤害结果" }));
  for (const [index, name] of names.entries()) {
    fireEvent.click(dialog.getByLabelText(`查看${name}结果`));
    const summary = dialog.getByLabelText("伤害摘要");
    expect(summary).toHaveTextContent(`换碟 +${[20, 20, 20, 5][index]} · 威力 ${rows[index].actualPower}`);
    if (index !== 3) expect(summary).toHaveTextContent(`面板 ${rows[index].panelPower}`);
    else expect(summary).not.toHaveTextContent("面板 25");
  }
});

test("旧存档显示威力能从卡片读回，点恢复后换碟自动生效", () => {
  const state = createCalculatorStore(snapshot).getState();
  state.mode = "four";
  state.sides.attacker = { ...state.sides.attacker, spiritId, skills: {
    single: broadcastId,
    four: [{ skillId: broadcastId, powerMode: "displayed", displayedPower: 149 }, null, null, null],
  } };
  const store = createCalculatorStore(snapshot, state);
  render(<BattleWorkspace snapshot={snapshot} store={store} />);
  expect(slotPower("选择攻击方技能 1")).toHaveTextContent("149");
  tap("展开伤害结果");
  expect(screen.getByLabelText("显示威力")).toHaveValue(149);
  tap("恢复自动威力");
  expect(createCalculationView(snapshot, store.getState(), "forward").rows[0])
    .toMatchObject({ powerSource: "automatic", actualPower: 160 });
});

test.each(["forward", "reverse"])("单招 %s 从午夜噪音切广播不沿用五连，手调立即生效且按招记忆", direction => {
  const store = battle();
  const side = direction === "forward" ? "攻击方" : "防守方";
  tap(`${side}宠物摘要`);
  fireEvent.input(screen.getByLabelText(`搜索${side}宠物`), { target: { value: "音碟吼" } });
  tap("选择音碟吼");
  if (direction === "reverse") tap("切换计算方向");
  const row = () => createCalculationView(snapshot, store.getState(), direction).rows[0];
  const change = name => {
    tap(`选择${direction === "forward" ? "攻击方" : "出招方"}单技能`);
    searchAndSelectSkill(name);
  };
  const expand = () => {
    if (!screen.queryByLabelText("连击数")) {
      fireEvent.click(screen.getByRole("button", { name: /威力与连击/u }));
    }
  };
  expect(row()).toMatchObject({ skillName: "午夜噪音", hitCount: 5 });
  change("广播");
  expect(row()).toMatchObject({ skillName: "广播", hitCount: 1, actualPower: 160, panelPower: 200 });
  const once = row().totalDamage;
  expect(once).toBeGreaterThan(0);
  tap("撤回上一步");
  expect(row()).toMatchObject({ skillName: "午夜噪音", hitCount: 5 });
  change("广播");
  expand();
  tap("增加连击数");
  expect(row()).toMatchObject({ hitCount: 2, totalDamage: once * 2 });
  change("午夜噪音");
  expect(row().hitCount).toBe(5);
  expand();
  fireEvent.input(screen.getByLabelText("连击数"), { target: { value: "1" } });
  expect(row().hitCount).toBe(1);
  change("广播");
  expect(row()).toMatchObject({ hitCount: 2, totalDamage: once * 2 });
  expand();
  tap("恢复默认连击数");
  expect(row()).toMatchObject({ hitCount: 1, totalDamage: once });
  fireEvent.click(screen.getByRole("button", { name: "显示威力" }));
  fireEvent.input(screen.getByLabelText("显示威力"), { target: { value: "149" } });
  expect(row()).toMatchObject({ powerSource: "manual-panel", panelPower: 149 });
  tap("恢复自动威力");
  expect(row()).toMatchObject({ hitCount: 1, powerSource: "automatic", panelPower: 200, totalDamage: once });
  change("午夜噪音");
  expect(row().hitCount).toBe(1);
  expand();
  tap("恢复默认连击数");
  expect(row().hitCount).toBe(5);
});

test("两个广播默认都自动计算，手调不串格，换目标恢复自动，撤回还原", () => {
  const rows = broadcast("four");
  const auto = { status: "exact", powerSource: "automatic", actualPower: 160, displayedPower: 160 };
  const locked = { status: "exact", powerSource: "manual-panel", panelPower: 149 };
  expect(rows().slice(0, 2)).toMatchObject([auto, auto]);
  expect(slotPower("选择攻击方技能 1")).toHaveTextContent("160");
  tap("展开伤害结果");
  const sheet = within(screen.getByRole("dialog", { name: "伤害结果" }));
  expect(sheet.getByLabelText("伤害摘要")).toHaveTextContent(/换碟.*\+20.*160/u);
  fireEvent.click(sheet.getByRole("button", { name: "显示威力" }));
  fireEvent.input(sheet.getByLabelText("显示威力"), { target: { value: "149" } });
  expect(rows().slice(0, 2)).toMatchObject([locked, auto]);
  expect(sheet.getByLabelText("伤害摘要")).not.toHaveTextContent("换碟");
  const select = index => fireEvent.click(screen.getAllByLabelText("查看广播结果")[index]);
  select(1);
  expect(sheet.getByLabelText("伤害摘要")).toHaveTextContent(/换碟.*\+20.*160/u);
  select(0);
  expect(screen.getByLabelText("显示威力")).toHaveValue(149);
  tap("关闭伤害结果");
  expect(slotPower("选择攻击方技能 1")).toHaveTextContent("149");
  fireEvent.click(screen.getByRole("button", { name: "编辑技能" }));
  expect(document.querySelector(".bx-btn")).toBeNull();
  expect(document.querySelector(".se-mask")).not.toBeNull();
  tap("换位第1格广播");
  tap("换位第2格广播");
  fireEvent.click(screen.getByRole("button", { name: "完成" }));
  expect(document.querySelector(".se-mask")).toBeNull();
  expect(rows().slice(0, 2)).toMatchObject([auto, locked]);
  tap("撤回上一步");
  expect(rows().slice(0, 2)).toMatchObject([locked, auto]);
  tap("防守方宠物摘要");
  fireEvent.input(screen.getByLabelText("搜索防守方宠物"), { target: { value: "水灵" } });
  tap("选择水灵");
  expect(rows().slice(0, 2)).toMatchObject([auto, auto]);
  tap("撤回上一步");
  expect(rows().slice(0, 2)).toMatchObject([locked, auto]);
});

test.each(["160", "0"])("反向双广播威力 %s：空槽取消不换焦点，填招一次撤回还原技能和伤害", power => {
  const state = createCalculatorStore(snapshot).getState();
  const defender = { ...state.sides.defender, spiritId,
    skills: { single: broadcastId, four: [broadcastId, null, broadcastId, null] } };
  const reverse = { ...state.directions.reverse, selectedSkillIndex: 2 };
  const store = createCalculatorStore(snapshot, { ...state, mode: "four",
    sides: { ...state.sides, defender }, directions: { ...state.directions, reverse } });
  render(<BattleWorkspace snapshot={snapshot} store={store} quickUndoEnabled />);
  tap("切换计算方向");
  const original = store.getState();
  const bar = () => screen.getByLabelText("当前伤害结果");
  tap("选择出招方技能 4");
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^关闭.+选项/ }));
  expect(store.getState()).toEqual(original);
  expect(screen.getByLabelText("撤回上一步")).toHaveTextContent("换向");
  expect(bar()).toHaveTextContent("广播3/4");

  tap("展开伤害结果");
  fireEvent.click(screen.getByRole("button", { name: "显示威力" }));
  fireEvent.input(screen.getByLabelText("显示威力"), { target: { value: power } });
  expect(screen.getByLabelText("显示威力")).toHaveValue(Number(power));
  tap("关闭伤害结果");
  const before = store.getState();
  const result = bar().textContent;
  const row = createCalculationView(snapshot, before, "reverse").rows[2];
  expect(row).toMatchObject({ status: "exact", powerSource: "manual-panel" });
  expect(screen.getByLabelText("确定性伤害")).toHaveTextContent(String(row.totalDamage));
  expect(slotPower("选择出招方技能 3")).toHaveTextContent(power);
  tap("选择出招方技能 2");
  fireEvent.input(screen.getByLabelText("搜索出招方技能 2"), { target: { value: "音波弹" } });
  fireEvent.click(within(screen.getByRole("dialog")).getByText("音波弹"));
  expect(bar()).toHaveTextContent("音波弹2/4");
  expect(store.getState().directions.reverse.selectedSkillIndex).toBe(1);
  tap("撤回上一步");
  expect(store.getState()).toEqual(before);
  expect(bar().textContent).toBe(result);
  expect(screen.getByLabelText("选择出招方技能 2")).toHaveTextContent("＋ 选技能");
  tap("撤回上一步");
  expect(store.getState()).toEqual(original);
  expect(screen.getByLabelText("撤回上一步")).toHaveTextContent("换向");
  tap("撤回上一步");
  expect(store.getState().activeDirection ?? "forward").toBe("forward");
  expect(screen.getByLabelText("撤回上一步")).toBeDisabled();
});

test("忽略换碟时广播沿用自动威力，不强制展开", () => {
  const rows = broadcast("single", true);
  expect(rows()[0]).toMatchObject({ status: "exact", actualPower: 140, powerSource: "automatic" });
  expect(screen.queryByLabelText("显示威力")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: /威力与连击/u })).toHaveAttribute("aria-expanded", "false");
});

test.each(["单技能", "技能 1"])("打开当前%s不占撤回，换招一次撤回即可还原", label => {
  const store = battle();
  if (label === "技能 1") tap("四技能模式");
  const before = store.getState();
  const open = () => tap("选择攻击方" + label);
  open();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^关闭.+选项/ }));
  expect(screen.getByLabelText("撤回上一步")).toBeDisabled();
  open();
  fireEvent.click(within(screen.getByRole("dialog")).getByText("光球"));
  expect(store.getState().sides.attacker.skills).not.toEqual(before.sides.attacker.skills);
  tap("撤回上一步");
  expect(store.getState()).toEqual(before);
  expect(screen.getByLabelText("撤回上一步")).toBeDisabled();
});

test("切到非伤害招式后，仍能从同一详情切回伤害结果", () => {
  const store = battle();
  tap("四技能模式");
  tap("选择攻击方技能 3");
  fireEvent.click(within(screen.getByRole("dialog")).getByText("力量增效"));
  tap("展开伤害结果");
  const results = within(screen.getByLabelText("技能结果"));
  expect(results.getByLabelText("查看力量增效结果")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(results.getByLabelText("查看抓挠结果"));
  expect(store.getState().directions.forward.selectedSkillIndex).toBe(0);
  expect(screen.getByLabelText("查看抓挠结果")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("关闭伤害结果")).toBeVisible();
});
