import { createRequire } from "node:module";
import path from "node:path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import Taro from "@tarojs/taro";
import { releaseSource } from "./release-source.js";
import snapshot from "../src/data/bundled-runtime.js";
import { emptyTeam, pickMember } from "../src/squad/model.js";
import Matchup from "../src/squad/match/index.jsx";
import { matchup, resistances } from "../src/squad/match/model.js";

const native = createRequire(import.meta.url);
const { analyzeTeamMatchups } = native(path.join(releaseSource.source, "src/domain/team-type-analysis.js"));
const { analyzeDefensiveTypes } = native(path.join(releaseSource.source, "src/domain/type-chart.js"));
const ownNames = ["火神", "水灵", "幻晶龙炎", "寄远舟", "彩虹独角兽", "卡瓦重（火山附近的样子）"];
const otherNames = ["魔力猫", "玳塔", "红顶剑龙", "小翼龙", "草头鸭", "机幕方舟"];
const ctx = { snapshot };
const load = name => pickMember(ctx, snapshot.spirits.find(s => s.fullName === name).id);
function lineup(name, names) {
  return { ...emptyTeam(name), members: Array.from({ length: 6 }, (_, i) => names[i] ? load(names[i]) : null) };
}
const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
const pick = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const details = () => screen.getByLabelText("单元格详情");
const grid = () => within(screen.getByLabelText("队伍六乘六对位")).getAllByRole("button");

afterEach(() => vi.restoreAllMocks());

test("S6 满编双向 6×6 逐格对照固定 Web，覆盖七槽、血脉愿力、首领与双属性抗性", () => {
  const own = ownNames.map(load), other = otherNames.map(load);
  expect(own[4].skills.four).toHaveLength(7);
  own[0].bloodlineType = "ice";
  for (const [attackers, defenders] of [[own, other], [other, own]]) {
    for (const includeWishPower of [false, true]) {
      const web = analyzeTeamMatchups({ ...snapshot, attackers, defenders, includeWishPower });
      const actual = matchup(snapshot, attackers, defenders, includeWishPower);
      expect(actual).toEqual({ ...web, skipped: 0 });
      expect(actual.cells.flat()).toHaveLength(36);
      for (const { types } of actual.defenders) {
        expect(resistances(snapshot.typeChart, types)).toEqual(analyzeDefensiveTypes(types, snapshot.typeChart).resistances);
      }
    }
  }
  expect(matchup(snapshot, own, other, true).cells[0][3]).toMatchObject({
    sourceKind: "wish-power", skillType: "冰", skillName: "愿力冲击", multiplier: 3,
  });
  expect(matchup(snapshot, own, other, false).cells[4][3]).toMatchObject({ skillName: "极寒领域", multiplier: 3 });
});

test("非连续占位保留原槽，只有状态招式时不借单技能，缺失属性表不按等倍算", () => {
  const water = load("水灵"), fire = load("火神"), cat = load("魔力猫");
  const status = { ...water, skills: { ...water.skills, four: [null, water.skills.four[1], null, null] } };
  const attackers = [null, status, null, { ...fire, needsRepair: true }, null, fire];
  const defenders = [null, null, cat, null, { spiritId: "unknown" }, null];
  const result = matchup(snapshot, attackers, defenders, false);
  expect(result.skipped).toBe(2);
  expect(result.cells[0][0]).toMatchObject({ attackerSlotIndex: 1, defenderSlotIndex: 2, multiplier: null, skillName: null });
  expect(result.cells[1][0]).toMatchObject({ attackerSlotIndex: 5, defenderSlotIndex: 2, skillName: "火苗", multiplier: 2 });
  const incomplete = { ...fire, skills: { single: fire.skills.single } };
  expect(matchup(snapshot, [incomplete], [cat], false).cells[0][0].multiplier).toBeNull();
  const chart = snapshot.typeChart;
  const matrix = chart.matrix.map(row => row.slice());
  matrix[chart.types.indexOf("火")][chart.types.indexOf("草")] = null;
  const single = { ...fire, skills: { four: [fire.skills.four[1]] } };
  expect(matchup({ ...snapshot, typeChart: { ...chart, matrix } }, [single], [cat], false)
    .cells[0][0]).toMatchObject({ multiplier: null, missing: true });
});

test("导入副本、查看格子抗性、切攻防和愿力、现场清招再导入均不改本队或存档", () => {
  const team = lineup("当前队", ownNames), other = lineup("对方队", otherNames);
  const teams = [team, other];
  const before = JSON.stringify(teams);
  const write = vi.spyOn(Taro, "setStorageSync");
  const remove = vi.spyOn(Taro, "removeStorageSync");
  render(<Matchup {...{ ctx, team, teams }} />);
  expect(screen.queryByLabelText("队伍六乘六对位")).toBeNull();
  click("导入为对手");
  expect(grid()).toHaveLength(36);
  expect(details()).toHaveTextContent("火苗");
  click("彩虹独角兽对小翼龙打击×3");
  expect(details()).toHaveTextContent("极寒领域");
  click("查看抗性");
  expect(details()).toHaveTextContent("小翼龙 · 抵抗与免疫");
  const pinned = details().closest(".sm-pinned");
  const toolbar = button("切换攻击方向").closest(".sq-head");
  expect(toolbar).toContainElement(button("返回"));
  expect(toolbar).toContainElement(button("计入愿力冲击"));
  expect(toolbar.closest(".sq-scroll")).toBeNull();
  expect(pinned.querySelectorAll(".sm-head")).toHaveLength(7);
  fireEvent.click(grid()[35]);
  expect(details()).toHaveTextContent(/卡瓦重.*机幕方舟/);
  expect(pinned).toContainElement(button("收起抗性"));
  fireEvent.click(grid()[0]);
  expect(details()).toHaveTextContent(/火神.*魔力猫/);
  click("彩虹独角兽对小翼龙打击×3");
  click("切换攻击方向");
  expect(details()).toHaveTextContent(/小翼龙.*彩虹独角兽/);
  expect(grid().filter(b => b.getAttribute("aria-pressed") === "true")).toHaveLength(1);
  click("计入愿力冲击");
  expect(button("计入愿力冲击")).toHaveAttribute("aria-pressed", "true");
  click("编辑现场小翼龙 4");
  pick("技能1", "0");
  click("收起");
  click("编辑现场小翼龙 4");
  expect(screen.getByLabelText("技能1")).toHaveValue("0");
  click("清空");
  expect(grid()).toHaveLength(30);
  click("导入为对手");
  expect(grid()).toHaveLength(36);
  click("编辑现场小翼龙 4");
  expect(screen.getByLabelText("技能1")).not.toHaveValue("0");
  click("收起");
  pick("导入现有队伍", "0");
  click("导入为对手");
  expect(button("编辑现场火神 1")).toBeInTheDocument();
  expect(JSON.stringify(teams)).toBe(before);
  expect(write).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

test("空位手编对手使用配置库，切换和清空后不污染原配置", () => {
  const team = lineup("未满", [null, "魔力猫"]);
  const custom = load("水灵");
  const configLibrary = { entries: [{ ...custom, skills: [custom.skills.four[1], null, null, null] }] };
  const before = JSON.stringify(configLibrary);
  render(<Matchup ctx={{ ...ctx, configLibrary }} team={team} teams={[]} />);
  click("编辑现场空位 5");
  fireEvent.input(screen.getByLabelText("搜索精灵"), { target: { value: "水灵" } });
  click("选择水灵");
  expect(grid()).toHaveLength(1);
  expect(details()).toHaveTextContent(/2 · 魔力猫.*5 · 水灵/);
  click("切换攻击方向");
  expect(details()).toHaveTextContent("无已知攻击招式");
  expect(grid()[0]).toHaveTextContent("—");
  click("编辑现场水灵 5");
  click("换人");
  fireEvent.input(screen.getByLabelText("搜索精灵"), { target: { value: "火神" } });
  click("选择火神");
  expect(details()).toHaveTextContent(/火神.*魔力猫.*火苗/);
  click("编辑现场火神 5");
  click("清空");
  expect(screen.queryByLabelText("队伍六乘六对位")).toBeNull();
  expect(JSON.stringify(configLibrary)).toBe(before);
});
