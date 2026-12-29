import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import Taro, { __setRouterParams } from "@tarojs/taro";
import { afterEach, expect, it, vi } from "vitest";
import snapshot from "../src/data/bundled-runtime.js";
import Tools from "../src/tools/index/index.jsx";
import { loadCatalog } from "../src/tools/models/catalog.js";
import { querySpiritFamilies, spiritSkills } from "../src/tools/models/query.js";
import { initialRound, advanceRound } from "../src/tools/models/round.js";
import { createDeerScanner, createDeerSetup, deerVariantsFor } from "../src/tools/models/deer.js";
import { switchSpirit } from "../src/tools/models/deer-config.js";
import { buildTypeQuery, findFinalDualTypeSpirits } from "../src/tools/models/types.js";

afterEach(() => {
  __setRouterParams({});
  vi.unstubAllGlobals();
  delete Taro.setNavigationBarTitle;
});

it("checks the same form for all skills and restores acquisition data across seasons", () => {
  const c = loadCatalog();
  expect(c.seasons).toEqual(["S6", "S5", "S4", "S3"]);
  const season = c.getSeason("S6");
  const s4 = c.getSeason("S4");
  expect(s4.spirits.find(s => s.fullName === "獠牙猪").traitDescription).toContain("+10%");
  expect(season.spirits.find(s => s.fullName === "獠牙猪").traitDescription).toContain("+15%");
  expect(s4.skills.some(skill => skill.costBySpiritId)).toBe(false);
  expect(season.skills.find(s => s.name === "降灵").costBySpiritId).toBeTruthy();
  const skillIds = ["电弧", "下注"].map(name => season.skills.find(s => s.name === name).id);
  const groups = querySpiritFamilies(season, { skillIds });
  expect(groups.map(group => group.representative.fullName)).toContain("爵士鹿");
  for (const group of groups) for (const member of group.members) {
    const pool = spiritSkills(season, member.id);
    for (const id of skillIds) expect(pool.some(skill => skill.id === id)).toBe(true);
  }
  expect(c.history({ category: "stats" }).every(row => row.items.every(item =>
    item.kind === "stat" && item.field && item.before != null && item.after != null))).toBe(true);
  expect(c.history({ query: "魔力猫" }).length).toBeGreaterThan(0);
});

it("keeps two-type defense separate from best attack", () => {
  const result = buildTypeQuery(["水", "火"], snapshot.typeChart);
  expect(result.defense).toHaveLength(18);
  for (const { parts, multiplier } of result.defense) expect(multiplier).toBe(parts[0].multiplier * parts[1].multiplier);
  for (const { parts, multiplier } of result.offense) expect(multiplier).toBe(Math.max(...parts.map(row => row.multiplier)));
  const dual = snapshot.spirits.find(s => s.formRole === "final" && s.types.length === 2);
  expect(findFinalDualTypeSpirits(snapshot.spirits, dual.types)).toContain(dual);
});

it("uses slot identity for movement, undo and simulated rounds", () => {
  const slots = ["轮班", "齿轮切开", "杠杆置换", "钢钻"].map(name => snapshot.skills.find(s => s.name === name));
  const state = initialRound(slots);
  const next = advanceRound(state, -1, "", "power");
  expect(next.slots.map(s => s.name)).toEqual(["钢钻", "轮班", "齿轮切开", "杠杆置换"]);
  expect(advanceRound(next, 1, "宝剑王牌", "power").issue).toBeTruthy();
  expect(state.round).toBe(0);
  expect(advanceRound(state, -1, "盲拧", "power").issue).toContain("随机");
  __setRouterParams({ tool: "transmission" });
  render(<Tools />);
  fireEvent.click(screen.getByText("调换位置"));
  fireEvent.click(screen.getByText("轮班"));
  fireEvent.click(screen.getByText("齿轮切开"));
  fireEvent.click(screen.getByText("开始传动"));
  expect(screen.getByText("撤销")).toBeTruthy();
  fireEvent.click(screen.getByText("撤销"));
  expect(screen.getByText("开始传动")).toBeTruthy();
});

it("keeps thresholds consistent with the S6 Web calculation after a target change", () => {
  const initial = createDeerSetup(snapshot);
  const scan = createDeerScanner(snapshot, initial);
  const variant = deerVariantsFor(snapshot, initial)[0];
  expect(scan(variant)).toMatchObject({ minimum: 19, comboMinimum: 14, current: { damage: 79 } });
  let next = switchSpirit(snapshot, initial, "attacker", snapshot.spirits.find(s => s.fullName === "爵士鹿"));
  next = switchSpirit(snapshot, next, "defender", snapshot.spirits.find(s => s.fullName === "魔力猫"));
  const second = createDeerScanner(snapshot, { ...next, stacks: 4, defenderHp: 60 });
  expect(second(variant)).toMatchObject({ minimum: 20, comboMinimum: 7, current: { damage: 90 } });
});

it("presents an actual skill lookup from the adjustment history and returns to the same record", async () => {
  __setRouterParams({ tool: "balance" });
  render(<Tools />);
  const name = screen.getAllByText("查 S6")[0];
  fireEvent.click(name);
  await waitFor(() => expect(screen.getByText("技能检索")).toBeTruthy());
  fireEvent.click(screen.getByText("‹ 返回"));
  expect(screen.getByText("平衡调整回顾")).toBeTruthy();
});

it("removes a duplicate header only after native confirmation and keeps nested back navigation", async () => {
  vi.stubGlobal("TARO_APP_TARGET", "qdmp");
  __setRouterParams({ tool: "balance" });
  Taro.setNavigationBarTitle = vi.fn(({ success }) => success({ errMsg: "setNavigationBarTitle:ok" }));
  render(<Tools />);
  expect(Taro.setNavigationBarTitle).toHaveBeenCalledWith(expect.objectContaining({ title: "平衡回顾" }));
  expect(screen.queryByText("‹ 返回")).toBeNull();
  fireEvent.click(screen.getAllByText("查 S6")[0]);
  expect(screen.getByText("技能检索")).toBeTruthy();
  fireEvent.click(screen.getByText("‹ 返回"));
  expect(screen.queryByText("‹ 返回")).toBeNull();
});

it("preserves a usable fallback for native failures and unknown routes", () => {
  vi.stubGlobal("TARO_APP_TARGET", "weapp");
  Taro.setNavigationBarTitle = vi.fn(({ fail }) => fail({ errMsg: "setNavigationBarTitle:fail" }));
  __setRouterParams({ tool: "unknown" });
  render(<Tools />);
  expect(screen.getByText("‹ 返回")).toBeTruthy();
  expect(screen.getByText("该工具暂不可用，请返回工具箱")).toBeTruthy();
  expect(screen.queryByText("属性查询")).toBeNull();
});
