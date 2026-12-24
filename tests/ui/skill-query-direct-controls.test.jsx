import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import { unpackCatalog } from "../../src/features/skill-query/catalog.js";
import BidirectionalQuery from "../../src/features/skill-query/BidirectionalQuery.jsx";

const skills = ["甲", "乙", "丙", "丁", "戊"].map((name, i) => ({
  id: name, name, type: "普通", category: "physical", cost: i, basePower: 50,
  description: `${name}的效果`, introducedSeason: "S4",
}));
const season = { skills, spirits: [{ id: "s", fullName: "测试精灵", familyId: "f" }],
  learnsets: [{ spiritId: "s", skillIds: skills.map(s => s.id), acquisitions: Object.fromEntries(skills.map(s => [s.id, ["技能石"]])) }] };
function setup() { return render(<BidirectionalQuery season={season} skills={skills} spirits={[]} />); }
function add(name) {
  fireEvent.change(screen.getByLabelText("搜索技能或精灵"), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: `添加${name}` }));
}

test("S6 相关形态按家族展示，未收录的两个阶段能分别打开且不继承高阶技能", () => {
  const names = ["水滴蛇", "水蛇锁", "游蛇魔使"];
  const forms = names.map((baseName, index) => ({
    id: baseName, fullName: baseName + "（永生的样子）", baseName, variantName: "永生的样子",
    familyId: "蛇", stage: ["一阶", "二阶", "三阶"][index],
  }));
  Object.assign(forms[2], {
    sourceCategory: "S6任务", types: ["水", "毒"], previewDefaults: {},
    raceStats: { hp: 100, physicalAttack: 80, physicalDefense: 80, magicalAttack: 100, magicalDefense: 90, speed: 90 },
    previewIdentity: { catalogId: "s6-announcement", kind: "family",
      cardEvidence: { kind: "official-image", familyKey: "蛇", url: "https://www.bilibili.com/opus/1" } },
  });
  const preview = { id: "S6", seasonAnnouncement: {}, spirits: forms, skills,
    learnsets: names.map((spiritId, index) => ({ spiritId, skillIds: index === 2 ? ["甲"] : [] })) };
  render(<BidirectionalQuery season={preview} skills={skills} spirits={[]} />);
  fireEvent.click(screen.getByRole("button", { name: "查精灵技能" }));
  const gallery = () => screen.getByRole("region", { name: "S6 新精灵" });
  const card = within(gallery()).getByRole("button");
  expect(card).toHaveAccessibleName(forms[2].fullName + " 查看技能");
  expect(card).toHaveTextContent("1 招");
  fireEvent.click(card);
  expect(screen.getByRole("heading", { name: forms[2].fullName })).toBeVisible();
  expect(screen.getByRole("button", { name: "显示效果说明" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "查甲的可学精灵" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "返回新精灵" }));
  fireEvent.change(screen.getByLabelText("搜索技能或精灵"), { target: { value: "游" } });
  expect(screen.queryByRole("region", { name: "S6 新精灵" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "清空精灵搜索" }));
  expect(gallery()).toBeVisible();
  fireEvent.change(screen.getByLabelText("搜索技能或精灵"), { target: { value: "游" } });
  const family = () => within(screen.getByRole("region", { name: "水滴蛇家族" }));
  const open = i => fireEvent.click(family().getByRole("button", { name: forms[i].fullName + " 查看技能" }));
  expect(family().getAllByRole("button")).toHaveLength(3);
  for (const i of [0, 1]) {
    open(i);
    expect(screen.getByRole("heading", { name: forms[i].fullName })).toBeInTheDocument();
    expect(family().getByRole("button", { current: true })).toHaveAccessibleName(forms[i].fullName + " 查看技能");
    expect(screen.getByText("该形态的可学技能暂未收录。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "查甲的可学精灵" })).toBeNull();
  }
  open(2);
  fireEvent.click(screen.getByRole("button", { name: "查甲的可学精灵" }));
  expect(screen.getAllByRole("button", { name: / 查看技能$/ })).toHaveLength(1);
  expect(screen.getByRole("button", { name: forms[2].fullName + " 查看技能" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "返回" + forms[2].fullName + "技能" }));
  fireEvent.click(screen.getByRole("button", { name: "返回匹配结果" }));
  expect(screen.getByLabelText("搜索技能或精灵")).toHaveValue("游");
});

test("布丁家族的各技能池都可直接进入，返回后仍保留全部分支", () => {
  const catalog = unpackCatalog(JSON.parse(readFileSync("public/data/skill-query/catalog.json", "utf8")));
  const current = catalog.seasons.find(item => item.id === catalog.currentSeason);
  render(<BidirectionalQuery season={current} skills={current.skills} spirits={[]} />);
  fireEvent.click(screen.getByRole("button", { name: "查精灵技能" }));
  fireEvent.change(screen.getByLabelText("搜索技能或精灵"), { target: { value: "布丁" } });
  expect(screen.getByText("1 个匹配家族 · 4 个技能池")).toBeInTheDocument();
  for (const [name, skill, absent] of [["抹茶布丁", "花炮", "冷风"], ["椰浆布丁", "冷风", "花炮"], ["熔岩布丁", "火焰切割", "冷风"]]) {
    fireEvent.click(screen.getByRole("button", { name: `${name} 查看技能` }));
    expect(screen.getByRole("heading", { name })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `查看${skill}详情` })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `查看${absent}详情` })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "返回匹配结果" }));
    expect(screen.getAllByRole("button", { name: / 查看技能$/ })).toHaveLength(4);
  }
});

test("手机搜索栏只有一个效果开关，已选标签仍可逐个删除且不重复展示结果入口", () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const { container, unmount } = setup();
  try {
    expect(screen.getAllByRole("button", { name: "隐藏效果说明" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "隐藏效果说明" }).closest(".sq-search")).not.toBeNull();
    add("甲"); add("乙");
    expect(screen.queryByRole("button", { name: /查看匹配家族/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "移除甲" }));
    expect(container.querySelectorAll(".sq-selected strong")).toHaveLength(1);
    expect(screen.getByLabelText("搜索技能或精灵")).toHaveValue("乙");
    fireEvent.click(screen.getByRole("button", { name: "隐藏效果说明" }));
    expect(container.querySelector(".sq-card-description")).toBeNull();
  } finally { unmount(); vi.unstubAllGlobals(); }
});

test("筛选常驻、连续四技能无需切页、删除中间条件后可补充", () => {
  const { container } = setup();
  expect(screen.getByLabelText("技能属性").closest("details")).toBeNull();
  for (const name of ["甲", "乙", "丙", "丁"]) add(name);
  expect(screen.getByText(/已选满 4 个技能/)).toBeInTheDocument();
  expect(screen.getByLabelText("搜索技能或精灵")).toHaveValue("丁");
  expect(screen.queryByRole("button", { name: "编辑条件" })).not.toBeInTheDocument();
  expect(container.querySelector(".sq-workspace--results")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "移除乙" }));
  add("戊");
  expect([...container.querySelectorAll(".sq-selected strong")].map(el => el.textContent)).toEqual(["甲", "丙", "丁", "戊"]);
  fireEvent.change(screen.getByLabelText("技能所属赛季"), { target: { value: "S4" } });
  fireEvent.click(screen.getByRole("button", { name: "清除技能筛选" }));
  expect(container.querySelectorAll(".sq-selected strong")).toHaveLength(4);
});

test("精灵技能筛选和学习精灵空结果可清除，不丢失当前对象或已选技能", () => {
  const { container } = setup(); add("甲");
  fireEvent.change(screen.getByLabelText("筛选学习精灵"), { target: { value: "无结果" } });
  expect(screen.getByText(/没有符合条件的精灵/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "清除学习精灵筛选" }));
  fireEvent.click(screen.getByRole("button", { name: "测试精灵 查看技能" }));
  expect(screen.getByLabelText("筛选精灵技能").closest("details")).toBeNull();
  fireEvent.change(screen.getByLabelText("筛选精灵技能"), { target: { value: "无结果" } });
  expect(screen.getByText(/没有符合筛选条件的技能/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "清除精灵技能筛选" }));
  expect(screen.getByRole("heading", { name: "测试精灵" })).toBeInTheDocument();
  expect(container.querySelectorAll(".sq-skill-table article")).toHaveLength(5);
  expect(container.querySelectorAll(".sq-selected strong")).toHaveLength(1);
});

test("摘要和反查无需展开，往返恢复筛选及桌面和手机滚动位置", () => {
  const { container } = setup(); add("甲");
  const workspace = container.querySelector(".sq-workspace"), results = container.querySelector(".sq-results");
  workspace.scrollTop = 200; results.scrollTop = 120;
  fireEvent.click(screen.getByRole("button", { name: "测试精灵 查看技能" }));
  expect(workspace).toHaveClass("sq-workspace--detail");
  expect(workspace.scrollTop).toBe(0);
  fireEvent.change(screen.getByLabelText("筛选精灵技能"), { target: { value: "乙" } });
  const table = within(container.querySelector(".sq-skill-table"));
  expect(table.getByText("乙的效果")).toBeInTheDocument();
  expect(table.getByRole("button", { name: "查看乙详情" })).toHaveAttribute("aria-expanded", "false");
  workspace.scrollTop = 350; results.scrollTop = 240;
  fireEvent.click(table.getByRole("button", { name: "查乙的可学精灵" }));
  fireEvent.click(screen.getByRole("button", { name: "测试精灵 查看技能" }));
  fireEvent.click(screen.getByRole("button", { name: "返回匹配结果" }));
  fireEvent.click(screen.getByRole("button", { name: "返回测试精灵技能" }));
  expect(workspace.scrollTop).toBe(350); expect(results.scrollTop).toBe(240);
  expect(screen.getByLabelText("筛选精灵技能")).toHaveValue("乙");
  fireEvent.click(screen.getByRole("button", { name: "返回匹配结果" }));
  expect(workspace.scrollTop).toBe(200); expect(results.scrollTop).toBe(120);
  expect(container.querySelector("button button")).toBeNull();
});

test("卡片原位选中和取消，选满不替换，清空条件不清搜索", () => {
  const { container } = setup();
  const list = container.querySelector(".sq-suggestions");
  const first = list.firstElementChild;
  fireEvent.click(first);
  expect(list.firstElementChild).toBe(first);
  expect(first).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(first);
  expect(first).toHaveAttribute("aria-pressed", "false");
  for (const name of ["甲", "乙", "丙", "丁"]) add(name);
  fireEvent.change(screen.getByLabelText("搜索技能或精灵"), { target: { value: "戊" } });
  const fifth = screen.getByRole("button", { name: "添加戊" });
  expect(fifth).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(fifth);
  expect(container.querySelectorAll(".sq-selected strong")).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", { name: "清空", exact: true }));
  expect(screen.getByLabelText("搜索技能或精灵")).toHaveValue("戊");
  expect(fifth).toHaveAttribute("aria-disabled", "false");
});

test("隐藏效果保留技能库数值和效果检索，精灵技能表精简为整格反查，往返保留开关", () => {
  const { container } = setup();
  fireEvent.click(screen.getByRole("button", { name: "隐藏效果说明" }));
  fireEvent.change(screen.getByLabelText("搜索技能或精灵"), { target: { value: "甲的效果" } });
  const card = screen.getByRole("button", { name: "添加甲" });
  expect(card).toHaveTextContent("威力 50");
  expect(card).toHaveTextContent("能耗 0");
  expect(container.querySelector(".sq-card-description")).toBeNull();
  fireEvent.click(card);
  fireEvent.click(screen.getByRole("button", { name: "查看匹配家族（1）" }));
  fireEvent.click(screen.getByRole("button", { name: "测试精灵 查看技能" }));
  expect(container.querySelectorAll(".sq-skill-table article")).toHaveLength(5);
  const tile = screen.getByRole("button", { name: "查乙的可学精灵" });
  expect(tile).toHaveTextContent("乙普通 · 物攻");
  expect(tile).toHaveAttribute("title", expect.stringContaining("技能石"));
  expect(container.querySelector(".sq-skill-table :is(.sq-effect, .sq-values, .sq-method)")).toBeNull();
  fireEvent.click(tile);
  fireEvent.click(screen.getByRole("button", { name: "返回测试精灵技能" }));
  expect(screen.getByRole("button", { name: "查乙的可学精灵" })).toHaveTextContent("乙普通 · 物攻");
  fireEvent.click(screen.getByRole("button", { name: "显示效果说明" }));
  expect(screen.getByText("甲的效果")).toBeInTheDocument();
  expect(container.querySelector(".sq-skill-table .sq-values")).toHaveTextContent("威力 50");
  expect(container.querySelector(".sq-skill-table .sq-method")).toHaveTextContent("技能石");
  fireEvent.click(screen.getByRole("button", { name: "返回匹配结果" }));
  fireEvent.click(screen.getByRole("button", { name: "返回选技能 · 1/4" }));
  expect(screen.getByRole("button", { name: "隐藏效果说明" })).toBeInTheDocument();
  expect(container.querySelector(".sq-card-description")).toHaveTextContent("甲的效果");
});
