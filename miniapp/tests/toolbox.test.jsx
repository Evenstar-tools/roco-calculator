import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import Taro, { __setRouterParams } from "@tarojs/taro";
import { afterEach, expect, it, vi } from "vitest";
import snapshot from "../src/data/bundled-runtime.js";
import Tools from "../src/tools/index/index.jsx";
import Balance from "../src/tools/index/Balance.jsx";
import { Field } from "../src/tools/index/ui.jsx";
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
  delete Taro.navigateTo;
  delete Taro.navigateBack;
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

it("按技能和学习途径检索同一则公告，保留所有对象并去重相同机制", () => {
  const c = loadCatalog();
  const patchId = c.patches[0].id;
  expect(c.history({ patchId, query: "毒沼" }).map(row => row.name)).toEqual(
    ["迪莫", "圣光迪莫", "圣草迪莫", "圣火迪莫", "圣水迪莫"]);
  expect(c.history({ patchId, query: "技能石", category: "learnset" }).some(row => row.name === "迪莫")).toBe(true);
  const changes = c.history({ query: "蓄能轰击" }).find(row => row.name === "蓄能轰击").items;
  expect(changes.filter(item => item.after?.includes?.("其他普通系技能"))).toHaveLength(1);
  expect(changes).toContainEqual(expect.objectContaining({ before: 130, after: 120 }));
});

it("同公告同技能只列一次，保留精灵、技能和跨日期的原前后值", () => {
  const c = loadCatalog();
  const inspect = vi.fn();
  const { container } = render(<Balance loadCatalog={loadCatalog} inspect={inspect} />);
  const search = screen.getByPlaceholderText("精灵、技能或首字母");
  fireEvent.input(search, { target: { value: "蓄能轰击" } });
  fireEvent.change(screen.getByLabelText("调整日期"), { target: { value: "0" } });
  const entries = () => container.querySelectorAll(".rt-entry");
  expect(entries()).toHaveLength(3);
  const [skill, level, book] = entries();
  expect(skill).toHaveTextContent("2026.09.10");
  expect(skill).toHaveTextContent(/130\s*→\s*120/);
  expect(skill.querySelectorAll(".rt-diff")).toHaveLength(2);
  expect(skill).toHaveTextContent("每使用1次普通系技能");
  expect(skill).toHaveTextContent("每使用1次其他普通系技能");
  const rows = c.history({ query: "蓄能轰击", category: "skills" });
  for (const member of rows.filter(row => row.kind === "spirits")) {
    fireEvent.click(within(skill).getByLabelText(member.name + " 查 S6 技能"));
    expect(inspect).toHaveBeenLastCalledWith(member.id);
  }
  fireEvent.click(within(skill).getByText("查 S6"));
  expect(inspect).toHaveBeenLastCalledWith(false, rows.find(row => row.kind === "skills").id);
  expect(level).toHaveTextContent("2026.07.17");
  expect(level).toHaveTextContent("等级技能 · Lv.28");
  expect(level.querySelectorAll(".rt-look")).toHaveLength(3);
  expect(book).toHaveTextContent("2026.07.17");
  expect(book).toHaveTextContent("技能书");
  expect(book.querySelectorAll(".rt-look")).toHaveLength(2);
  fireEvent.input(search, { target: { value: "鸭吉吉（紧实的样子）" } });
  expect(screen.getByText("蓄能轰击")).toBeVisible();
  expect(container.querySelectorAll(".rt-look").length).toBeGreaterThan(0);
  fireEvent.input(search, { target: { value: "吨位压制" } });
  expect(screen.getAllByText(/体重越低，本次技能威力越高/)).toHaveLength(1);
  expect(screen.getByText("仅文案调整，效果不变")).toBeVisible();
});

it("同名同日但威力变化不同的精灵各保留一组", () => {
  const c = loadCatalog();
  const [first, second] = c.history({ query: "蓄能轰击", category: "skills" });
  const variant = { ...second, items: second.items.map(i => i.field === "basePower" ? { ...i, after: 125 } : i) };
  const { container } = render(<Balance loadCatalog={() => ({ ...c, history: () => [first, variant] })} />);
  const entries = container.querySelectorAll(".rt-entry");
  expect(entries).toHaveLength(2);
  expect(entries[0]).toHaveTextContent("120");
  expect(entries[0]).toHaveTextContent(first.name);
  expect(entries[1]).toHaveTextContent("125");
  expect(entries[1]).toHaveTextContent(second.name);
});

it("老公告按组展开后仍能查最后一个同技能对象", () => {
  const c = loadCatalog();
  const members = c.history({ patchId: c.patches.find(p => p.date === "2026.05.21").id });
  const { container } = render(<Balance loadCatalog={() => ({ ...c, history: () => members })} />);
  const group = container.querySelector(".rt-entry");
  const all = Number(within(group).getByText(/^涉及 \d+ 只$/).textContent.match(/\d+/)[0]);
  const size = group.querySelectorAll(".rt-look").length;
  expect(size).toBeGreaterThan(0);
  expect(size).toBeLessThan(all);
  for (let shown = size; shown < all; shown += size) fireEvent.click(within(group).getByText(/^再看 /));
  expect(within(group).queryByText(/^再看 /)).toBeNull();
  expect(group.querySelectorAll(".rt-look")).toHaveLength(all);
});

it.each(["h5", "qdmp"])("平衡回顾单独打开技能检索，%s 返回保留原公告", async platform => {
  vi.stubGlobal("TARO_APP_TARGET", platform);
  Taro.navigateTo = vi.fn().mockResolvedValue(true);
  Taro.navigateBack = vi.fn().mockResolvedValue(true);
  Taro.setNavigationBarTitle = vi.fn(({ success }) => success({ errMsg: "setNavigationBarTitle:ok" }));
  __setRouterParams({ tool: "balance" });
  const first = render(<Tools />);
  const search = screen.getByPlaceholderText("精灵、技能或首字母");
  fireEvent.input(search, { target: { value: "毒沼" } });
  expect(screen.getAllByText("毒沼")).toHaveLength(1);
  expect(screen.getAllByText("查 S6 技能 ›")).toHaveLength(5);
  fireEvent.click(screen.getByLabelText("圣光迪莫 查 S6 技能"));
  expect(Taro.navigateTo).toHaveBeenCalledWith({ url: "/tools/index/index?tool=skills" });
  __setRouterParams({ tool: "skills" });
  const next = render(<Tools />);
  const detail = within(next.container);
  expect(detail.getByText("圣光迪莫", { selector: ".rt-title" })).toBeVisible();
  if (platform === "qdmp") {
    expect(Taro.setNavigationBarTitle).toHaveBeenLastCalledWith(expect.objectContaining({ title: "技能检索" }));
    expect(next.container.querySelector(".rt-head")).toBeNull();
  } else {
    fireEvent.click(detail.getByText("‹ 返回平衡回顾"));
    expect(Taro.navigateBack).toHaveBeenCalledWith({ delta: 1 });
  }
  next.unmount();
  expect(within(first.container).getByRole("textbox")).toHaveValue("毒沼");
});

it("第三属性须显式替换，取消保留原双属性", () => {
  __setRouterParams({ tool: "types" });
  const { container } = render(<Tools />);
  const types = within(container.querySelector(".rt-elements"));
  fireEvent.click(types.getByText("水"));
  fireEvent.click(types.getByText("草"));
  expect(screen.getByText("火 / 水")).toBeVisible();
  fireEvent.click(screen.getByText("取消"));
  expect(screen.getByText("火 / 水")).toBeVisible();
  fireEvent.click(types.getByText("草"));
  fireEvent.click(screen.getByText("替换水系"));
  expect(screen.getByText("火 / 草")).toBeVisible();
});

it("传动重配后继续第 3 回合，保留撤销记录和当前技能", () => {
  __setRouterParams({ tool: "transmission" });
  const { container } = render(<Tools />);
  const tap = text => fireEvent.click(screen.getByText(text));
  const icons = container.querySelectorAll(".rt-drive-icon");
  expect(icons).toHaveLength(4);
  for (const icon of icons) fireEvent.error(icon);
  const tokens = () => [...container.querySelectorAll(".rt-drive-token")].map(e => e.textContent);
  expect(tokens()).toEqual(["轮", "齿", "杠", "钢"]);
  tap("开始传动");
  expect(tokens()).toEqual(["钢", "轮", "齿", "杠"]);
  tap("待机 · 下回合"); tap("待机 · 下回合");
  tap("轮班"); tap("额外传动"); tap("重配"); tap("调换位置"); tap("钢钻"); tap("轮班");
  tap("继续第 3 回合");
  expect(screen.getByText("额外传动")).toHaveAttribute("aria-pressed", "true");
  tap("撤销");
  expect(screen.getByText("第 2 回合", { selector: ".rt-title" })).toBeVisible();
});

it("电鹿输入整数立即生效，未完成的编辑只在确认或失焦时校正，切换后舍弃旧草稿", () => {
  const change = vi.fn();
  const field = value => <Field label="目标 HP %" min={1} value={value} onChange={change} />;
  const { rerender } = render(field(100));
  const hp = screen.getByLabelText("目标 HP %");
  const edit = value => fireEvent.input(hp, { target: { value } });
  edit("50");
  expect(change).toHaveBeenCalledWith(50);
  rerender(field(50));
  fireEvent.blur(hp);
  edit("");
  expect(hp).toHaveValue(null);
  fireEvent.blur(hp);
  expect(hp).toHaveValue(50);
  edit("999");
  expect(hp).toHaveValue(999);
  expect(change).toHaveBeenCalledTimes(1);
  fireEvent.keyDown(hp, { key: "Enter" });
  fireEvent.blur(hp);
  expect(change.mock.calls).toEqual([[50], [100]]);
  rerender(field(100));
  edit("37.6");
  expect(hp).toHaveValue(37.6);
  fireEvent.blur(hp);
  expect(change.mock.lastCall).toEqual([38]);
  rerender(field(38));
  edit("0");
  rerender(field(75));
  expect(hp).toHaveValue(75);
  fireEvent.blur(hp, { detail: { value: "0" } });
  expect(change).toHaveBeenCalledTimes(3);
});

it("电鹿重置、换精灵和套用耐久模板后，迟到的失焦不覆盖新设置", () => {
  __setRouterParams({ tool: "deer" });
  render(<Tools />);
  function replaceBeforeBlur(input, value, replace) {
    fireEvent.input(input, { target: { value } });
    act(() => {
      replace();
      fireEvent.blur(input);
    });
  }
  const hp = () => screen.getByLabelText("目标 HP %");
  replaceBeforeBlur(hp(), "0", () => fireEvent.click(screen.getByText("重置")));
  expect(hp()).toHaveValue(100);
  fireEvent.click(screen.getByText("战斗条件"));
  const ivs = () => screen.getAllByLabelText("魔攻个体");
  replaceBeforeBlur(ivs()[0], "99", () => fireEvent.click(screen.getByRole("button", { name: "爵士鹿" })));
  expect(ivs()[0]).toHaveValue(0);
  replaceBeforeBlur(ivs()[1], "99", () => fireEvent.change(screen.getByLabelText("自定义耐久"), { target: { value: "3" } }));
  expect(ivs()[1]).toHaveValue(0);
  expect(screen.getByLabelText("自定义耐久")).toHaveValue("3");
});

it("电鹿接先发和单招分别标出斩杀层数与剩余 HP", async () => {
  __setRouterParams({ tool: "deer" });
  const { container } = render(<Tools />);
  const summary = () => container.querySelectorAll(".rt-entry .rt-threshold-cell");
  await waitFor(() => expect(summary().length).toBeGreaterThan(0));
  if (!screen.queryByText("接先发")) fireEvent.click(screen.getByText("接先发补刀"));
  await screen.findByText("接先发");
  const first = container.querySelector(".rt-entry");
  expect(first.querySelectorAll(".rt-threshold-cell")).toHaveLength(2);
  const setup = { ...createDeerSetup(snapshot), showFollowup: true };
  const { current, minimum, comboMinimum } = createDeerScanner(snapshot, setup)(deerVariantsFor(snapshot, setup)[0]);
  expect(summary()[0]).toHaveTextContent(minimum + " 层余 " + current.remainingHp);
  expect(summary()[1]).toHaveTextContent(comboMinimum + " 层余 " + (current.comboLethal ? 0 : current.targetHp - current.comboDamage));
  expect(container.querySelector(".rt-threshold-head")).toHaveTextContent("单招接先发");
  fireEvent.input(screen.getByLabelText("目标 HP %"), { target: { value: "50" } });
  await waitFor(() => expect(container.querySelector(".rt-threshold-head")).toHaveTextContent("HP 240/480"));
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
