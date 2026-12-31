import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import Skills from "../src/tools/index/Skills.jsx";
import { loadCatalog } from "../src/tools/models/catalog.js";
import { querySpiritFamilies } from "../src/tools/models/query.js";

vi.mock("@tarojs/components", async importOriginal => {
  const components = await importOriginal();
  return { ...components, Input: ({ onInput, ...props }) => <components.Input {...props}
    onInput={event => onInput({ detail: { value: event.target.value } })} /> };
});

const season = loadCatalog().getSeason("S6");
const names = ["抓挠", "休息回复", "棘突", "扫尾"];
const skills = names.map(name => season.skills.find(skill => skill.name === name).id);
const type = value => fireEvent.input(screen.getByRole("textbox"), { target: { value } });
const tap = text => fireEvent.click(screen.getByText(text));
const select = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const pick = () => fireEvent.click(screen.getAllByText("查精灵")[0]);

it("保留家族搜索、途径和四招交集，错拼与取消均可恢复", () => {
  render(<Skills loadCatalog={loadCatalog} />);
  type("抓挠");
  pick();
  tap("技能查精灵");
  expect(screen.getByText("可学 · 37 族")).toBeVisible();
  type("moolixx");
  expect(screen.getByText(/没有匹配家族/)).toBeVisible();
  fireEvent.click(screen.getByLabelText("清空搜索"));
  type("魔力猫");
  expect(screen.queryByText("清除筛选")).toBeNull();
  select("学习途径", "1");
  expect(screen.getByText("清除筛选")).toBeVisible();
  tap("＋ 技能");
  type("不存在");
  tap("取消");
  for (const name of names.slice(1)) {
    tap("＋ 技能");
    type(name);
    pick();
  }
  expect(screen.queryByText("＋ 技能")).toBeNull();
  tap("魔力猫");
  tap("精灵查技能");
  select("同族形态", "0");
  expect(screen.getByText("喵喵", { selector: ".rt-title" })).toBeVisible();
  tap("‹ 返回可学精灵");
  expect(screen.getByRole("textbox")).toHaveValue("魔力猫");
  expect(screen.getByLabelText("学习途径")).toHaveValue("1");
  expect(screen.getByText("同时可学 · 1 族")).toBeVisible();
  select("学习途径", "2");
  expect(screen.getByText("同时可学 · 0 族")).toBeVisible();
  tap("清除筛选");
  expect(screen.getByText("同时可学 · 1 族")).toBeVisible();
  tap("扫尾 ×");
  expect(screen.getByText("＋ 技能")).toBeVisible();
});

it("更换精灵恢复原检索，详情反查可回，未公开的圣龙阿布不进候选", () => {
  render(<Skills loadCatalog={loadCatalog} />);
  tap("精灵查技能");
  type("火神");
  tap("火神");
  type("火苗");
  pick();
  tap("‹ 返回火神技能");
  expect(screen.getByRole("textbox")).toHaveValue("火苗");
  tap("‹ 更换精灵");
  expect(screen.getByRole("textbox")).toHaveValue("火神");
  type("圣龙阿布");
  expect(screen.queryByText("圣龙阿布")).toBeNull();
  type("阿布");
  expect(screen.getByText("阿布")).toBeVisible();
  type("超能阿布");
  expect(screen.getByText("超能阿布")).toBeVisible();
  for (const id of ["S5", "S6"]) {
    expect(querySpiritFamilies(loadCatalog().getSeason(id), { query: "圣龙阿布" })).toEqual([]);
  }
});

it("精灵逐形态求交，缺任一招、途径不同或未收录均不进榜", () => {
  const rows = querySpiritFamilies(season, { skillIds: skills, source: "default" });
  expect(rows.map(group => group.representative.fullName)).toEqual(["魔力猫"]);
  const learned = rows.flatMap(row => row.members.map(m => m.id)).sort();
  const direct = season.learnsets.filter(e => skills.every(id => e.acquisitions[id]?.some(m => m.includes("默认学习"))));
  expect(learned).toEqual(direct.map(e => e.spiritId).sort());
  expect(querySpiritFamilies(season, { skillIds: skills, query: "圣龙阿布" })).toEqual([]);
  expect(querySpiritFamilies(season, { skillIds: skills, source: "技能石" })).toEqual([]);
  const moves = ["猛烈撞击", "魔法增效"].map(name => season.skills.find(skill => skill.name === name).id);
  const duck = skillIds => querySpiritFamilies(season, { skillIds, query: "鸭吉吉" });
  expect(duck([moves[0]])[0].members.map(m => m.fullName)).toContain("鸭吉吉（蓬松的样子）");
  expect(duck([moves[1]])[0].members.map(m => m.fullName)).toContain("鸭吉吉（紧实的样子）");
  expect(duck(moves)).toEqual([]);
});

it("反查火焰切割、切换精灵查询后保留两路各自的搜索及分页", () => {
  render(<Skills loadCatalog={loadCatalog} />);
  type("火焰切割");
  pick();
  expect(screen.getByText("可学 · 14 族")).toBeVisible();
  tap("再看 2 项");
  tap("精灵查技能");
  type("迪莫");
  tap("技能查精灵");
  expect(screen.getByText("火焰切割 ×")).toBeVisible();
  expect(screen.queryByText("再看 2 项")).toBeNull();
  tap("精灵查技能");
  expect(screen.getByRole("textbox")).toHaveValue("迪莫");
  tap("技能查精灵");
  tap("火焰切割 ×");
  expect(screen.getByRole("textbox")).toHaveValue("火焰切割");
  select("查询赛季", "1");
  tap("精灵查技能");
  expect(screen.getByRole("textbox")).toHaveValue("");
});
