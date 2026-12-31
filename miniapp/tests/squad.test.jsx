import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Taro from "@tarojs/taro";
import game from "../../tests/fixtures/qiandao-lineup.json";
import official from "../../tests/fixtures/game-lineup-share.txt?raw";
import snapshot from "../src/data/bundled-runtime.js";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import { createUndoHistory } from "../src/state/undo-history.js";
import { MINIAPP_TEAM_ANALYSIS_MEMBERS_KEY } from "../src/state/persistence.js";
import * as runtime from "../src/services/runtime-taro.js";
import { createCalculationView } from "../src/view-models/calculation.js";
import { closeSquad, openSquad, squadConnection } from "../src/services/squad-bridge.js";
import { abilityConnection, closeAbility } from "../src/services/ability-bridge.js";
import { addToEmpty, createDex, filterDex, loadCandidates, toggleCandidate } from "../src/squad/model.js";
import SquadPage from "../src/squad/index.jsx";
import { activeTeam, applyMember, changeMember, changeTeam, compare, emptyTeam, idOf, loadSquad,
  memberIds, pickMember, readCode, report, restoreBattle, saveSquad, setMove, toggleIv, writeCode } from "../src/squad/model.js";

const id = name => snapshot.spirits.find(s => s.fullName === name).id;
const ctx = () => ({ snapshot, store: createCalculatorStore(snapshot),
  teamAnalysisMembers: Array(6).fill(null), onTeamAnalysisMembersChange: vi.fn(ids => ids) });
const click = label => fireEvent.click(screen.getByRole("button", { name: label }));
const key = "rock-calculator.miniapp.squad.v1.cn.S6";
beforeEach(() => {
  Taro.removeStorageSync(key);
  Taro.navigateTo = vi.fn().mockResolvedValue({});
  Taro.navigateBack = vi.fn().mockResolvedValue({});
});
afterEach(() => {
  vi.restoreAllMocks();
  closeAbility(abilityConnection());
  closeSquad(squadConnection());
  Taro.removeStorageSync(key);
  Taro.removeStorageSync(key + ".candidates");
  Taro.removeStorageSync(MINIAPP_TEAM_ANALYSIS_MEMBERS_KEY);
  delete Taro.showActionSheet;
  delete Taro.navigateTo;
  delete Taro.navigateBack;
});

const queryPet = text => fireEvent.input(screen.getByLabelText("搜索精灵"), { target: { value: text } });
const choose = (label, name) => {
  const select = screen.getByLabelText(label);
  const option = Array.from(select.options).find(row => row.textContent === name);
  fireEvent.change(select, { target: { value: option.value } });
};

test("组合属性、抵抗、特性与可学技能取交集，排位禁招不算命中", () => {
  const c = ctx(), dex = createDex(snapshot);
  const find = q => filterDex(c, dex, q, []).map(row => row.spirit.fullName);
  const query = { type: "地", secondary: "恶", resist: "火", text: "石头大餐 鸣沙陷阱" };
  expect(find(query)).toEqual(["罗隐"]);
  expect(find({ ...query, resist: "水" })).not.toContain("罗隐");
  expect(find({ ...query, secondary: "草" })).not.toContain("罗隐");
  expect(find({ text: "水灵 润泽" })).not.toContain("水灵");
  expect(find({ text: "luoyin" })[0]).toBe("罗隐");
});

test("星标独立保存，换人取消保留筛选，体检切换目标后只替换选定槽位", async () => {
  const c = ctx();
  c.teamAnalysisMembers = ["火神", "水灵", "伊雷龙", "迪莫", "草头鸭", "抹抹擦"].map(id);
  await openSquad(c);
  const page = render(<SquadPage />);
  click("换人");
  choose("筛选属性", "地");
  choose("第二属性", "恶");
  choose("抗性筛选", "火");
  queryPet("石头大餐 鸣沙陷阱");
  click("加入候选 罗隐");
  expect(loadCandidates(c, Taro).ids).toEqual([id("罗隐")]);
  click("选择罗隐");
  click("取消");
  expect(screen.getByLabelText("搜索精灵")).toHaveValue("石头大餐 鸣沙陷阱");
  expect(screen.getByLabelText("第二属性").selectedOptions[0].textContent).toBe("恶");
  expect(c.onTeamAnalysisMembersChange).not.toHaveBeenCalled();
  page.unmount();
  await openSquad(c);
  render(<SquadPage />);
  click("队伍分析 · 6/6");
  click("防守");
  click("换人候选 · 1");
  choose("选择换下队员", "2位 · 水灵");
  click("选择罗隐");
  click("确认替换");
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0]).toEqual(c.teamAnalysisMembers.map((v, i) => i === 1 ? id("罗隐") : v));
  expect(screen.getByText("换人候选 · 0")).toBeInTheDocument();
  click("撤回");
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0]).toEqual(c.teamAnalysisMembers);
  click("换人候选 · 1");
  click("移出候选 罗隐");
  expect(loadCandidates(c, Taro).ids).toEqual([]);
});

test("连续添加跳过已填槽并绕回空位，满员结束，可逐只撤回", async () => {
  const c = ctx();
  c.teamAnalysisMembers = [null, id("火神"), id("迪莫"), id("罗隐"), null, id("伊雷龙")];
  await openSquad(c);
  render(<SquadPage />);
  click("第5位 添加精灵");
  expect(screen.getByText("第 5 位")).toBeVisible();
  expect(screen.queryByLabelText("搜索精灵")).toBeNull();
  expect(c.onTeamAnalysisMembersChange).not.toHaveBeenCalled();
  click("从图鉴选择");
  click("连续添加");
  queryPet("水灵");
  click("选择水灵");
  expect(screen.getByText("第 1 位")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "选择水灵" })).toBeDisabled();
  queryPet("草头鸭");
  click("选择草头鸭");
  const current = activeTeam(loadSquad({ ...c, teamAnalysisMembers: c.onTeamAnalysisMembersChange.mock.lastCall[0] }, Taro).state);
  expect(memberIds(current)).toEqual(["草头鸭","火神","迪莫","罗隐","水灵","伊雷龙"].map(id));
  expect(addToEmpty(current, pickMember(c, id("抹抹擦")))).toBeNull();
  click("撤回");
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0][0]).toBeNull();
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0][4]).toBe(id("水灵"));
});

test("图鉴与对局复制都禁止跨位重复，原位仍可对比配置，撤回后可再添加", async () => {
  const c = ctx();
  await openSquad(c);
  render(<SquadPage />);
  click("复制出招 · 左侧迪莫");
  click("复制出招 · 左侧迪莫");
  expect(screen.getByText("确认替换")).toBeVisible();
  click("取消");
  click("第2位 添加精灵");
  const copy = screen.getByRole("button", { name: /复制出招 · 左侧迪莫已在1位/ });
  expect(copy).toBeDisabled();
  fireEvent.click(copy);
  expect(c.onTeamAnalysisMembersChange).toHaveBeenCalledTimes(1);
  click("从图鉴选择");
  queryPet("迪莫");
  expect(screen.getByRole("button", { name: "选择迪莫" })).toBeDisabled();
  click("返回");
  click("撤回");
  click("第2位 添加精灵");
  click("复制出招 · 左侧迪莫");
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0]).toEqual([null, id("迪莫"), null, null, null, null]);
});

test("调位显示棋色与分支，同名旧队保留序号、人数和原有重复成员，预览不写入", async () => {
  const c = ctx();
  const names = ["棋契陛下（白棋棋骑士分支）", "棋契陛下（白棋棋绮后分支）"];
  const team = { ...emptyTeam("同名"), members: [...names.map(name => pickMember(c, id(name))), null, null, null, null] };
  const other = { ...team, members: [...team.members.slice(0, 2), team.members[0], null, null, null] };
  const raw = JSON.stringify({ teams: [team, emptyTeam("空队"), other], active: 0 });
  Taro.setStorageSync(key, raw);
  await openSquad(c);
  render(<SquadPage />);
  click("调位");
  expect(screen.getByLabelText("第1位 " + names[0])).toHaveTextContent("白棋·骑士");
  expect(screen.getByLabelText("第2位 " + names[1])).toHaveTextContent("白棋·绮后");
  click("取消");
  expect(screen.getByRole("option", { name: "#1 · 2人 · 同名" })).toBeInTheDocument();
  click("对位");
  const picker = screen.getByLabelText("导入现有队伍");
  expect([...picker.options].map(o => o.text)).toEqual(["#1 · 2人 · 同名", "#3 · 3人 · 同名"]);
  click("导入为对手");
  expect(screen.getByLabelText("编辑现场" + names[0] + " 3")).toHaveTextContent("白骑士");
  expect(Taro.getStorageSync(key)).toBe(raw);
});

test("右侧出招时复制和代入都定位到对应实体", async () => {
  const c = ctx();
  c.store.dispatch({ type: "direction/activate", value: "reverse" });
  await openSquad(c);
  render(<SquadPage />);
  const [first, second] = screen.getAllByRole("button", { name: /^复制(目标|出招)/ });
  expect(first).toHaveAccessibleName("复制出招 · 右侧圣光迪莫");
  expect(second).toHaveAccessibleName("复制目标 · 左侧迪莫");
  fireEvent.click(first);
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0][0]).toBe(id("圣光迪莫"));
  click("代入左侧 · 目标");
  expect(c.store.getState().sides.attacker.spiritId).toBe(id("圣光迪莫"));
  expect(c.store.getState().activeDirection).toBe("reverse");
});

test("配队与工作台只撤回同一次代入，保留之前的换向、技能槽和手调", () => {
  const c = ctx(), { store } = c;
  const history = createUndoHistory();
  const stop = store.subscribeApplication(history.syncApplication);
  store.dispatch({ type: "mode/set", value: "four" });
  store.dispatch({ type: "direction/update", direction: "reverse",
    value: { selectedSkillIndex: 2, hitCount: 3, currentHp: 50 } });
  history.record(store.getState(), { label: "换向" });
  store.dispatch({ type: "direction/activate", value: "reverse" });
  const before = store.getState();
  const member = pickMember(c, id("火神"));
  applyMember(c, member, "attacker");
  expect(history.peekLabel()).toBe("代入");
  expect(restoreBattle(store)).toBe(true);
  expect(store.getState()).toEqual(before);
  expect(restoreBattle(store)).toBe(false);
  expect(history.peekLabel()).toBe("换向");

  applyMember(c, member, "attacker");
  store.dispatch({ type: "state/replace", value: { ...history.undo().state } });
  expect(restoreBattle(store)).toBe(false);
  expect(store.getState()).toEqual(before);
  expect(history.peekLabel()).toBe("换向");
  stop();
  applyMember(c, member, "attacker");
  expect(history.size()).toBe(1);
});

test("复制六满圣光迪莫不截断，培养只回填性格个体，失效回调拒绝写入", async () => {
  const c = ctx();
  await openSquad(c);
  const page = render(<SquadPage />);
  click("复制目标 · 右侧圣光迪莫");
  expect(screen.getByText(/试算个体 6 项/)).toBeInTheDocument();
  expect(screen.getByText("培养和阵容码最多 3 项")).toBeInTheDocument();
  expect(screen.queryByText(/6\/3/)).not.toBeInTheDocument();
  const team = () => activeTeam(JSON.parse(Taro.getStorageSync(key)));
  const copy = team().members[0];
  expect(copy.spiritId).toBe(id("圣光迪莫"));
  expect(Object.values(copy.displayIvs)).toEqual(Array(6).fill(60));
  expect(() => writeCode(team(), snapshot)).toThrow(/最多 3 项/);
  for (const stat of ["物攻", "物防", "魔防"]) click("个体" + stat);
  expect(screen.getByText(/个体已选 3 项/)).toBeInTheDocument();
  const legal = team().members[0];
  expect(writeCode(team(), snapshot)).toBeTruthy();
  click("培养");
  const plan = abilityConnection();
  expect(plan.member).toEqual(legal);
  const updated = { ...legal, natureId: "cheerful", skills: {}, displayIvs: { ...legal.displayIvs, hp: 0, physicalDefense: 60 } };
  expect(plan.onApplyMember(copy)).toBe(false);
  act(() => expect(plan.onApplyMember(updated)).toBe(true));
  expect(team().members[0]).toEqual({ ...legal, natureId: "cheerful", displayIvs: updated.displayIvs });
  expect(plan.onApplyMember(legal)).toBe(false);
  closeAbility(plan);
  click("撤回");
  expect(team().members[0]).toEqual(legal);
  click("培养");
  const stale = abilityConnection();
  click("第2位 添加精灵");
  expect(stale.onApplyMember(updated)).toBe(false);
  expect(team().members[0]).toEqual(legal);
  page.unmount();
  expect(stale.onApplyMember(updated)).toBe(false);
  expect(c.store.getState().sides.defender.displayIvs).toEqual(copy.displayIvs);
});

test("候选坏档和写入失败只保留本页选择，原队伍和原候选不被清空", () => {
  const c = ctx(), storageKey = key + ".candidates";
  Taro.setStorageSync(key, "saved");
  Taro.setStorageSync(storageKey, "{broken");
  const picked = toggleCandidate(c, Taro, loadCandidates(c, Taro), id("火神"));
  expect(picked.readOnly).toBe(true);
  expect(picked.ids).toEqual([id("火神")]);
  expect(Taro.getStorageSync(storageKey)).toBe("{broken");
  Taro.setStorageSync(storageKey, [id("迪莫")]);
  vi.spyOn(Taro, "setStorageSync").mockImplementationOnce(() => { throw new Error("quota"); });
  expect(toggleCandidate(c, Taro, loadCandidates(c, Taro), id("火神")).temporary).toBe(true);
  expect(Taro.getStorageSync(storageKey)).toEqual([id("迪莫")]);
  expect(Taro.getStorageSync(key)).toBe("saved");
});

test("调位连同配招整体插入，跨空位可撤回，对位方向、选择和临时队不会写入存档", async () => {
  const c = ctx();
  c.teamAnalysisMembers = ["火神", "水灵", "魔力猫"].map(id).concat(null, null, null);
  await openSquad(c);
  render(<SquadPage />);
  const active = () => activeTeam(JSON.parse(Taro.getStorageSync(key)));
  fireEvent.change(screen.getByLabelText("性格"), { target: { value: "1" } });
  const before = active();
  click("调位");
  click("取消");
  expect(active()).toEqual(before);
  click("调位");
  click("第4位 添加精灵");
  expect(active().members).toEqual([before.members[1], before.members[2], null, before.members[0], null, null]);
  expect(active().slot).toBe(3);
  click("撤回");
  expect(active()).toEqual(before);
  const raw = Taro.getStorageSync(key);
  click("对位");
  click("导入为对手");
  const matchup = screen.getByLabelText("队伍六乘六对位");
  fireEvent.click(matchup.querySelectorAll(".sm-cell")[1]);
  click("切换攻击方向");
  click("查看抗性");
  click("计入愿力冲击");
  const details = screen.getByLabelText("单元格详情").textContent;
  expect(details).toMatch(/水灵.*火神.*弱点.*抵抗与免疫/);
  click("返回");
  click("对位");
  expect(screen.getByLabelText("单元格详情").textContent).toBe(details);
  expect(screen.getByLabelText("计入愿力冲击")).toHaveAttribute("aria-pressed", "true");
  click("编辑现场水灵 2");
  click("清空");
  expect(screen.getByLabelText("队伍六乘六对位").querySelectorAll(".sm-cell")).toHaveLength(6);
  click("撤回对手");
  expect(screen.getByLabelText("单元格详情").textContent).toBe(details);
  expect(Taro.getStorageSync(key)).toBe(raw);
});

test("未满编也可从无人抵抗直达查询，换人预览使用列表所选槽位，确认前不落盘", async () => {
  const c = ctx();
  c.teamAnalysisMembers = ["火神", "水灵", "魔力猫"].map(id).concat(null, null, null);
  await openSquad(c);
  render(<SquadPage />);
  click("队伍分析 · 3/6");
  click("抗毒候选");
  expect(screen.getByLabelText("抗性筛选").selectedOptions[0].textContent).toBe("毒");
  const target = "选择补入或换下位置";
  expect(screen.getByLabelText(target).selectedOptions[0].textContent).toBe("4位 · 空位");
  choose(target, "6位 · 空位");
  queryPet("罗隐");
  click("选择罗隐");
  expect(screen.getByLabelText("队伍分析 · 4/6")).toBeVisible();
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0]).toEqual([id("火神"), id("水灵"), id("魔力猫"), null, null, id("罗隐")]);
  click("撤回");
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0]).toEqual(c.teamAnalysisMembers);
  c.onTeamAnalysisMembersChange.mockClear();
  click("换人候选 · 0");
  choose(target, "2位 · 水灵");
  queryPet("罗");
  click("选择罗隐");
  expect(screen.getByText("第 2 位")).toBeInTheDocument();
  expect(screen.getByText("水灵")).toBeInTheDocument();
  expect(c.onTeamAnalysisMembersChange).not.toHaveBeenCalled();
  click("取消");
  expect(screen.getByLabelText("搜索精灵")).toHaveValue("罗");
  expect(screen.getByLabelText(target).selectedOptions[0].textContent).toBe("2位 · 水灵");
  click("选择罗隐");
  click("确认替换");
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0]).toEqual([id("火神"), id("罗隐"), id("魔力猫"), null, null, null]);
  click("撤回");
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0]).toEqual(c.teamAnalysisMembers);
});

test("进攻倍率开关在换人预览和能力页签切换中保持一致", async () => {
  const c = ctx();
  c.teamAnalysisMembers = ["火神", "水灵", "魔力猫"].map(id).concat(null, null, null);
  await openSquad(c);
  render(<SquadPage />);
  click("队伍分析 · 3/6");
  click("进攻");
  click("计入愿力冲击");
  expect(screen.getByText(/计入愿力后克制/)).toBeInTheDocument();
  click("换人候选 · 0");
  queryPet("罗隐");
  click("选择罗隐");
  expect(screen.getByText("全队克制面 · 含愿力冲击")).toBeInTheDocument();
  click("取消");
  click("返回");
  click("能力");
  expect(screen.getByText("速度顺序 · 60 级")).toBeInTheDocument();
  click("进攻");
  expect(screen.getByLabelText("计入愿力冲击")).toHaveAttribute("aria-pressed","true");
  expect(c.onTeamAnalysisMembersChange).not.toHaveBeenCalled();
});

test("对位返回保留分析页签、展开的弱点和当前队员", async () => {
  const c = ctx();
  c.teamAnalysisMembers[0] = id("火神");
  await openSquad(c);
  render(<SquadPage />);
  click("队伍分析 · 1/6");
  click("防守");
  click("水系详情");
  click("对位");
  expect(screen.getByText("队伍对位")).toBeInTheDocument();
  click("返回");
  click("查抵抗水系的精灵");
  expect(screen.getByLabelText("抗性筛选").selectedOptions[0].textContent).toBe("水");
  click("返回");
  click("队员配置");
  expect(screen.getByLabelText("第1位 火神")).toHaveAttribute("aria-pressed", "true");
  expect(c.onTeamAnalysisMembersChange).not.toHaveBeenCalled();
});

test("H5 空存储走显式接口，改名可取消、拒绝空名并在新会话恢复", async () => {
  const values = new Map();
  const storage = {
    getStorageSync: vi.fn(k => values.get(k) ?? ""),
    setStorageSync: vi.fn((k, v) => values.set(k, v)),
  };
  vi.spyOn(runtime, "createRuntimeTaro").mockReturnValue(storage);
  // H5 only injects the explicitly referenced APIs, not the entire Taro namespace.
  vi.spyOn(Taro, "getStorageSync").mockImplementation(() => { throw new Error("missing adapter"); });
  vi.spyOn(Taro, "setStorageSync").mockImplementation(() => { throw new Error("missing adapter"); });
  Taro.showActionSheet = vi.fn().mockResolvedValue({ tapIndex: 2 });
  await openSquad(ctx());
  const page = render(<SquadPage />);
  expect(storage.getStorageSync).toHaveBeenCalledWith(key);
  expect(screen.queryByText(/队伍存档读取失败/)).not.toBeInTheDocument();
  click("管理");
  const field = await screen.findByLabelText("队伍名称");
  fireEvent.input(field, { target: { value: "  " } });
  expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
  click("取消");
  expect(storage.setStorageSync).not.toHaveBeenCalled();
  click("管理");
  fireEvent.input(await screen.findByLabelText("队伍名称"), { target: { value: "  雨天队  " } });
  click("保存");
  expect(JSON.parse(values.get(key)).teams[0].name).toBe("雨天队");
  page.unmount();
  await openSquad(ctx());
  render(<SquadPage />);
  expect(screen.getByText("雨天队", { selector: "span" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("损坏记录只读保护，缺失的旧防守面不清空已保存的配置，明确清空仍同步", () => {
  const c = ctx();
  Taro.setStorageSync(key, "{bad");
  expect(loadSquad(c, Taro).error).toMatch(/读取失败/);
  expect(Taro.getStorageSync(key)).toBe("{bad");
  const team = emptyTeam("已有队伍");
  team.members[0] = { ...pickMember(c, id("火神")), natureId: "cheerful" };
  Taro.setStorageSync(key, { active: 0, teams: [team] });
  expect(activeTeam(loadSquad(c, Taro).state).members[0]).toEqual(team.members[0]);
  Taro.setStorageSync(MINIAPP_TEAM_ANALYSIS_MEMBERS_KEY, Array(6).fill(null));
  expect(activeTeam(loadSquad(c, Taro).state).members[0]).toBeNull();
});

test("配队写入失败保留原队、旧防守面和会话草稿，重试可保存", () => {
  const c = ctx();
  const previous = loadSquad(c, Taro).state;
  const saved = JSON.stringify(previous);
  Taro.setStorageSync(key, saved);
  const next = changeTeam(previous, changeMember(activeTeam(previous), pickMember(c, id("火神"))));
  vi.spyOn(Taro, "setStorageSync").mockImplementationOnce(() => { throw new Error("quota"); });
  expect(saveSquad(c, Taro, next, previous)).toMatch(/保存失败/);
  expect(c.onTeamAnalysisMembersChange).not.toHaveBeenCalled();
  expect(Taro.getStorageSync(key)).toBe(saved);
  expect(loadSquad(c, Taro).state).toEqual(next);
  expect(saveSquad(c, Taro, next, next)).toBe("");
  expect(c.onTeamAnalysisMembersChange).toHaveBeenCalledTimes(1);
  expect(activeTeam(JSON.parse(Taro.getStorageSync(key)))).toEqual(activeTeam(next));
});

test("分包从图鉴选人、编辑、换人预览、取消和撤回，旧防守面只同步确认结果", async () => {
  const c = ctx();
  expect(await openSquad(c)).toBe(true);
  expect(Taro.navigateTo).toHaveBeenCalledWith({ url: "/squad/index" });
  const view = render(<SquadPage />);
  click("第1位 添加精灵");
  click("从图鉴选择");
  click("下一页");
  click("上一页");
  const search = text => fireEvent.input(screen.getByLabelText("搜索精灵"), { target: { value: text } });
  search("火神");
  expect(screen.queryByLabelText("图鉴页码")).not.toBeInTheDocument();
  expect(screen.queryByText("下一页")).not.toBeInTheDocument();
  click("选择火神");
  expect(c.onTeamAnalysisMembersChange).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText("性格"), { target: { value: "1" } });
  click("第2位 添加精灵");
  click("从图鉴选择");
  search("水灵");
  click("选择水灵");
  click("第1位 火神");
  expect(screen.getByLabelText("性格")).toHaveValue("1");
  click("换人");
  search("抹抹擦");
  click("选择抹抹擦");
  expect(screen.getByText("换人对比")).toBeInTheDocument();
  expect(c.onTeamAnalysisMembersChange).toHaveBeenCalledTimes(2);
  click("取消");
  expect(screen.getByLabelText("搜索精灵")).toHaveValue("抹抹擦");
  click("选择抹抹擦");
  click("确认替换");
  expect(c.onTeamAnalysisMembersChange.mock.lastCall[0][0]).toBe(id("抹抹擦"));
  click("撤回");
  expect(screen.getByLabelText("性格")).toHaveValue("1");
  click("队伍分析 · 2/6");
  click("防守");
  click("火系详情");
  click("进攻");
  expect(screen.getByText(/已带技能克制/)).toBeInTheDocument();
  click("能力");
  click("队员配置");
  click("代入左侧 · 出招");
  expect(c.store.getState().sides.attacker.spiritId).toBe(id("火神"));
  expect(Taro.navigateBack).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(squadConnection()).toBeUndefined();
  const next = { ...c, teamAnalysisMembers: c.onTeamAnalysisMembersChange.mock.lastCall[0] };
  await openSquad(next);
  render(<SquadPage />);
  expect(screen.getByLabelText("性格")).toHaveValue("1");
  click("撤回上次代入");
  expect(c.store.getState().sides.attacker.spiritId).not.toBe(id("火神"));
});

test("阵容码保留千岛原码和未知个体，非法输入不覆盖队伍，六人换人分析复用真实快照", () => {
  expect(snapshot.meta.seasonId).toBe("S6");
  const team = readCode(game.code, snapshot);
  expect(memberIds(team)).toEqual(game.members.map(m => m.spiritId));
  expect(writeCode(team, snapshot)).toBe(game.code);
  expect(() => readCode(game.code.slice(1), snapshot)).toThrow();
  expect(team.members[0].ivsPending).toBe(true);
  expect(() => applyMember(ctx(), team.members[0], "attacker")).toThrow("确认个体");
  const next = pickMember(ctx(), id("抹抹擦"));
  const result = compare(snapshot, team, next);
  expect(result.health.previous.index).toBe(team.slot);
  expect(result.health.proposed.spirit.id).toBe(next.spiritId);
  expect(result.defense.length).toBeGreaterThan(0);
  expect(report(snapshot, team.members).health.ready).toBe(6);
  expect(writeCode(team, snapshot)).toBe(game.code);
});

test("同形态分槽、同族不同形态、切队和旧防守面改人都保留其余配置", () => {
  const c = ctx();
  const form = id("卡瓦重（火山附近的样子）"), other = id("卡瓦重（雪山附近的样子）");
  c.teamAnalysisMembers = [form, form, other, null, null, null];
  const { state } = loadSquad(c, Taro);
  const team = activeTeam(state);
  const second = { ...team.members[1], natureId: "cheerful" };
  const next = changeTeam(state, { ...changeMember({ ...team, slot: 1 }, second), slot: 1 });
  const two = { active: 1, teams: [...next.teams, emptyTeam("第二队")] };
  saveSquad(c, Taro, two, next);
  saveSquad(c, Taro, { ...two, active: 0 }, two);
  const restored = activeTeam(loadSquad({ ...ctx(), teamAnalysisMembers: [id("水灵"), form, other, null, null, null] }, Taro).state);
  expect(restored.slot).toBe(1);
  expect(restored.members[0].spiritId).toBe(id("水灵"));
  expect(restored.members[1]).toEqual(second);
  expect(restored.members[2].spiritId).toBe(other);
  expect(memberIds(team)[0]).toBe(form);
});

test("游戏分享文案、未知技能和七技能导出均不截断原配置", () => {
  const team = readCode(official, snapshot);
  const code = writeCode(team, snapshot);
  // The web fixture is Markdown with escaped tildes and underscores.
  expect(official.replace(/\\([~_])/g, "$1")).toContain(code);
  expect(readCode(code, snapshot).members).toEqual(team.members);
  const wish = pickMember(ctx(), id("圣光迪莫"));
  const seven = pickMember(ctx(), id("彩虹独角兽"));
  const replace = member => ({ ...team, ...changeMember(team, member) });
  expect(() => writeCode(replace(wish), snapshot)).toThrow(/圣光迪莫.*愿力冲击/);
  expect(() => writeCode(replace(seven), snapshot)).toThrow(/彩虹独角兽.*超过四个技能/);
  expect(seven.skills.four.filter(Boolean)).toHaveLength(7);
  expect(writeCode(team, snapshot)).toBe(code);
});

test("旧防守面写入失败后重进仍保留队伍，并可重试同步", () => {
  const c = ctx();
  c.onTeamAnalysisMembersChange.mockReturnValueOnce(null);
  const { state } = loadSquad(c, Taro);
  const next = changeTeam(state, changeMember(activeTeam(state), pickMember(c, id("抹抹擦"))));
  expect(saveSquad(c, Taro, next, state)).toMatch(/同步失败/);
  const reopened = ctx();
  const loaded = loadSquad(reopened, Taro);
  expect(activeTeam(loaded.state).members[0].spiritId).toBe(id("抹抹擦"));
  expect(loaded.warning).toMatch(/同步失败/);
  expect(saveSquad(reopened, Taro, loaded.state, loaded.state)).toBe("");
  expect(loadSquad(reopened, Taro).warning).toBe("");
  expect(loadSquad(ctx(), Taro).warning).toBe("");
  expect(reopened.onTeamAnalysisMembersChange).toHaveBeenCalledTimes(1);
});

test("代入攻守使用真实 S6 计算，伤害不变时余 1 HP 与击倒分界正确，后续编辑不被旧撤回覆盖", () => {
  const c = ctx();
  const a = pickMember(c, id("火神")), d = pickMember(c, id("水灵"));
  const key = Object.keys(a.displayIvs).find(k => !a.displayIvs[k]);
  expect(() => toggleIv(a, key)).toThrow("先取消");
  const fire = a.skills.four[2];
  expect(() => setMove(snapshot, a, 0, idOf(fire))).toThrow("其他位置");
  applyMember(c, { ...a, skills: { ...a.skills, single: fire } }, "attacker");
  applyMember(c, d, "defender");
  const view = () => createCalculationView(snapshot, c.store.getState(), "forward");
  const damage = view().selectedResult.totalDamage;
  expect(damage).toBeGreaterThan(0);
  for (const hp of [damage + 1, damage]) {
    c.store.dispatch({ type: "direction/update", direction: "forward", value: { currentHp: hp } });
    const v = view();
    expect(v.selectedResult.totalDamage).toBe(damage);
    expect(v.defenderHp - damage).toBe(hp - damage);
    expect(v.selectedResult.lethal).toBe(hp === damage);
  }
  expect(restoreBattle(c.store)).toBe(false);
});
