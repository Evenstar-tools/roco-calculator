import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import BattleWorkspace from "../src/components/BattleWorkspace.jsx";
import snapshot from "../src/data/bundled-runtime.js";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import { createCalculationView } from "../src/view-models/calculation.js";

const tap = label => fireEvent.click(screen.getByLabelText(label));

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

test("广播按换碟自动加 20，面板锁定只覆盖一次，清空和恢复自动都回到计算值", () => {
  const rows = broadcast("single");
  const automatic = () => {
    expect(rows()[0]).toMatchObject({
      status: "exact", powerSource: "automatic", staticPower: 140, actualPower: 160,
      displayedPower: 160, panelPower: 200,
    });
    expect(rows()[0].gainSources.traitFixed).toMatchObject([{ name: "换碟", amount: 20 }]);
    expect(screen.getByLabelText("确定性伤害")).toHaveTextContent(String(rows()[0].totalDamage));
  };
  automatic();
  expect(screen.getByLabelText("基础技能参数")).toHaveTextContent("换碟 +20 · 威力 160");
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
  tap("撤回上一步");
  expect(screen.getByLabelText("显示威力")).toHaveValue(149);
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
    expect(screen.getByLabelText(`选择攻击方技能 ${index + 1}`)).toHaveTextContent(String(row.actualPower));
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
  expect(screen.getByLabelText("选择攻击方技能 1")).toHaveTextContent("149");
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
    tap(`选择${side}单技能`);
    fireEvent.click(within(screen.getByRole("dialog")).getByText(name));
  };
  expect(row()).toMatchObject({ skillName: "午夜噪音", hitCount: 5 });
  change("广播");
  expect(row()).toMatchObject({ skillName: "广播", hitCount: 1, actualPower: 160, panelPower: 200 });
  const once = row().totalDamage;
  expect(once).toBeGreaterThan(0);
  tap("撤回上一步");
  expect(row()).toMatchObject({ skillName: "午夜噪音", hitCount: 5 });
  change("广播");
  tap("增加连击数");
  expect(screen.getByLabelText("基础技能参数")).toHaveTextContent("技能默认 1 连击");
  expect(row()).toMatchObject({ hitCount: 2, totalDamage: once * 2 });
  change("午夜噪音");
  expect(row().hitCount).toBe(5);
  fireEvent.input(screen.getByLabelText("连击数"), { target: { value: "1" } });
  expect(row().hitCount).toBe(1);
  expect(screen.getByLabelText("基础技能参数")).toHaveTextContent("技能默认 5 连击");
  change("广播");
  expect(row()).toMatchObject({ hitCount: 2, totalDamage: once * 2 });
  tap("恢复默认连击数");
  expect(row()).toMatchObject({ hitCount: 1, totalDamage: once });
  fireEvent.click(screen.getByRole("button", { name: "显示威力" }));
  fireEvent.input(screen.getByLabelText("显示威力"), { target: { value: "149" } });
  expect(row()).toMatchObject({ powerSource: "manual-panel", panelPower: 149 });
  tap("恢复自动威力");
  expect(row()).toMatchObject({ hitCount: 1, powerSource: "automatic", panelPower: 200, totalDamage: once });
  change("午夜噪音");
  expect(row().hitCount).toBe(1);
  tap("恢复默认连击数");
  expect(row().hitCount).toBe(5);
});

test("两个广播默认都自动计算，手调不串格，换目标恢复自动，撤回还原", () => {
  const rows = broadcast("four");
  const auto = { status: "exact", powerSource: "automatic", actualPower: 160, displayedPower: 160 };
  const locked = { status: "exact", powerSource: "manual-panel", panelPower: 149 };
  expect(rows().slice(0, 2)).toMatchObject([auto, auto]);
  expect(screen.getByLabelText("选择攻击方技能 1")).toHaveTextContent("160");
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
  expect(screen.getByLabelText("选择攻击方技能 1")).toHaveTextContent("149");
  tap("防守方宠物摘要");
  fireEvent.input(screen.getByLabelText("搜索防守方宠物"), { target: { value: "水灵" } });
  tap("选择水灵");
  expect(rows().slice(0, 2)).toMatchObject([auto, auto]);
  tap("撤回上一步");
  expect(rows().slice(0, 2)).toMatchObject([locked, auto]);
});

test("忽略换碟时广播使用基础威力，不计入特性加值", () => {
  const rows = broadcast("single", true);
  expect(rows()[0]).toMatchObject({ status: "exact", actualPower: 140, powerSource: "automatic" });
  expect(screen.getByLabelText("基础技能参数")).not.toHaveTextContent("换碟");
});
