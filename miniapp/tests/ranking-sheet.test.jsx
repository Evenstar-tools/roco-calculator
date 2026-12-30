import live from "../src/data/bundled-runtime.js";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Taro from "@tarojs/taro";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import RankingSheet from "../src/components/RankingSheet.jsx";

// 原有用例按原默认的极速、满速两种口径写成；新默认（只开极速）和记住口径另有用例。
const PROFILES_KEY = "rock-calculator.servers.cn.settings.speed-rank-profiles.v1";
beforeEach(() => Taro.setStorageSync(PROFILES_KEY, JSON.stringify(["positive-max", "neutral-max"])));
afterEach(() => Taro.removeStorageSync(PROFILES_KEY));
const snapshot = { meta: {}, spirits: [
  { id: "water", fullName: "水测试", imageUrl: "/water.png", types: ["水"] },
  { id: "grass", fullName: "草测试", types: ["草"] },
].map((spirit) => ({ ...spirit, stage: "首领", sourceCategory: "首领形态", raceStats: { hp: 100, physicalDefense: 100, magicalDefense: 100, physicalAttack: 100, magicalAttack: 100, speed: 100 } })) };

test("倍率支持全取消、半选和任意组合；详情可返回", () => {
  const close = vi.fn();
  render(<RankingSheet kind="durability" snapshot={snapshot} onClose={close} />);
  fireEvent.change(screen.getByLabelText("承受属性"), { target: { value: "3" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /全选/ }));
  expect(screen.getByText("尚未勾选倍率")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "×0.5" }));
  expect(screen.getByRole("checkbox", { name: /全选/ })).toHaveAttribute("aria-checked", "mixed");
  expect(screen.getByText("水测试")).toBeInTheDocument();
  expect(screen.queryByText("草测试")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: "×2" }));
  fireEvent.click(screen.getByText("草测试"));
  expect(screen.getByText("榜单配置详情")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "返回" }));
  expect(screen.getByText("水测试")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "关闭" }));
  expect(close).toHaveBeenCalledOnce();
});

test("无队伍也能打开速度榜，同精灵多口径保留且不虚构当前速度", () => {
  render(<RankingSheet kind="speed" snapshot={snapshot} onClose={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "显示精灵文字" }));
  expect(screen.getAllByText("水测试")).toHaveLength(2);
  expect(screen.queryByText(/当前速度/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "速度口径" }));
  for (const name of ["无修正·0个体", "减速·0个体"]) {
    fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(`${name}$`) }));
  }
  expect(screen.getAllByText("水测试")).toHaveLength(4);
  fireEvent.click(screen.getByRole("checkbox", { name: /减速·0个体$/ }));
  expect(screen.getAllByText("水测试")).toHaveLength(3);
  fireEvent.click(screen.getByRole("button", { name: "重置" }));
  expect(screen.getAllByText("水测试")).toHaveLength(1);
});

test("速度试查、种族筛选及去字头像详情可操作", () => {
  render(<RankingSheet kind="speed" snapshot={snapshot} onClose={() => {}} />);
  expect(screen.queryByRole("button", { name: "试查 267" })).not.toBeInTheDocument();
  fireEvent.input(screen.getByLabelText("基准速度"), { target: { value: "267" } });
  expect(screen.getByLabelText("比 267 快 0 · 同速 0 · 慢 4 个配置")).toBeInTheDocument();
  expect(screen.getByText("没有同速配置")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "种族速度" }));
  const query = screen.getByLabelText("种族速度");
  expect(query).toHaveValue("");
  fireEvent.input(query, { target: { value: "267" } });
  expect(screen.getByText("没有符合当前条件的结果")).toBeInTheDocument();
  fireEvent.input(query, { target: { value: "" } });
  expect(query.placeholder).toContain("种族速度");
  fireEvent.click(screen.getByRole("button", { name: "名称 / 图鉴" }));
  expect(query.placeholder).toContain("图鉴号");
  fireEvent.click(screen.getByRole("button", { name: "重置" }));
  // 默认图标版，按钮说明当前显示模式。
  expect(screen.queryByText("水测试")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "显示精灵文字" })).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: /水测试，速度/ })[0]);
  expect(screen.getByText("榜单配置详情")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "返回" }));
  expect(screen.getByRole("button", { name: "显示精灵文字" })).toBeInTheDocument();
});

test("速度榜默认只开极速，改过的口径重开沿用，重置回到极速", () => {
  Taro.removeStorageSync(PROFILES_KEY);
  const { unmount } = render(<RankingSheet kind="speed" snapshot={snapshot} onClose={() => {}} />);
  expect(screen.queryByRole("checkbox")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "速度口径" }));
  expect(screen.getByRole("checkbox", { name: /极速/ })).toHaveAttribute("aria-checked", "true");
  expect(screen.getByRole("checkbox", { name: /满速/ })).toHaveAttribute("aria-checked", "false");
  expect(screen.getAllByRole("button", { name: /水测试，速度/ })).toHaveLength(1);
  expect(screen.queryByText(/极 \/ 满 \/ 性/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("checkbox", { name: /满速/ }));
  expect(screen.getAllByRole("button", { name: /水测试，速度/ })).toHaveLength(2);
  expect(JSON.parse(Taro.getStorageSync(PROFILES_KEY))).toEqual(["positive-max", "neutral-max"]);
  unmount();
  render(<RankingSheet kind="speed" snapshot={snapshot} onClose={() => {}} />);
  fireEvent.click(screen.getByRole("button", { name: "速度口径" }));
  expect(screen.getByRole("checkbox", { name: /满速/ })).toHaveAttribute("aria-checked", "true");
  fireEvent.click(screen.getByRole("button", { name: "重置" }));
  expect(screen.getByRole("checkbox", { name: /满速/ })).toHaveAttribute("aria-checked", "false");
  expect(JSON.parse(Taro.getStorageSync(PROFILES_KEY))).toEqual(["positive-max"]);
});

test("实速 281 按完整极速榜比较，切换图鉴仅按编号定位", () => {
  Taro.removeStorageSync(PROFILES_KEY);
  const { container } = render(<RankingSheet kind="speed" snapshot={live} onClose={() => {}} />);
  const input = screen.getByLabelText("基准速度");
  fireEvent.input(input, { target: { value: "281" } });
  expect(screen.getByLabelText("比 281 快 1 · 同速 0 · 慢 395 个配置")).toBeInTheDocument();
  expect(["更快", "同速", "更慢"].map(label => screen.getByText(label).parentElement.textContent)).toEqual(["更快1", "同速0", "更慢395"]);
  expect(container.querySelector(".ranking-speed-badge")).toBeNull();
  expect(screen.getByLabelText(/噼啪鸟，速度 294/)).toBeInTheDocument();
  const cats = [...container.querySelectorAll("#speed-tier-280 .ranking-form")];
  expect(cats.map(el => el.textContent)).toEqual(["本体", "阿布"]);
  expect(cats[0].parentElement).toHaveAccessibleName(/武斗酷猫，速度 280/);
  expect(cats[1].parentElement).toHaveAccessibleName(/武斗酷猫（陪伴阿布的样子），速度 280/);
  expect(container.querySelectorAll("#speed-tier-280 .ranking-a11y")).toHaveLength(8);
  expect(container.querySelector("#speed-tier-294 .ranking-form")).toBeNull();
  fireEvent.click(screen.getByText("名称 / 图鉴"));
  expect(input).toHaveValue("");
  fireEvent.input(input, { target: { value: "281" } });
  expect(container.querySelectorAll(".ranking-speed-target")).toHaveLength(1);
  expect(screen.getByLabelText(/混乱鱿彩，速度 194/)).toBeInTheDocument();
  expect(container.querySelector(".is-reference")).toBeNull();
});

test("实速、种族、名称各自保留，查档位只接管实速，清空当前和重置全部互不混淆", () => {
  const trial = vi.fn(), filters = { query: "194", queryMode: "actual" };
  const page = () => <RankingSheet kind="speed" snapshot={snapshot} filters={filters} onTrial={trial} />;
  const first = render(page());
  const click = name => fireEvent.click(screen.getByText(name));
  const enter = (label, value) => fireEvent.input(screen.getByLabelText(label), { target: { value } });
  click("名称 / 图鉴");
  expect(screen.getByLabelText("搜索榜单精灵")).toHaveValue("");
  enter("搜索榜单精灵", "水测试");
  click("种族速度");
  expect(screen.getByLabelText("种族速度")).toHaveValue("");
  enter("种族速度", "100");
  click("实战速度");
  expect(screen.getByLabelText("基准速度")).toHaveValue("194");
  click("名称 / 图鉴");
  click("查档位");
  act(() => trial.mock.calls[0][0]({ speed: 223, profileId: "positive-max" }));
  expect(screen.getByLabelText("基准速度")).toHaveValue("223");
  first.unmount();
  render(page());
  click("名称 / 图鉴");
  expect(screen.getByLabelText("搜索榜单精灵")).toHaveValue("水测试");
  fireEvent.click(screen.getByLabelText("清空搜索"));
  click("种族速度");
  expect(screen.getByLabelText("种族速度")).toHaveValue("100");
  click("名称 / 图鉴");
  expect(screen.getByLabelText("搜索榜单精灵")).toHaveValue("");
  click("实战速度");
  expect(screen.getByLabelText("基准速度")).toHaveValue("223");
  fireEvent.click(screen.getByLabelText("重置"));
  expect(screen.getByLabelText("基准速度")).toHaveValue("");
  click("种族速度");
  expect(screen.getByLabelText("种族速度")).toHaveValue("");
});

test("耐久榜返回和完成均显示实际模板，多等级结果只标一次", () => {
  const { container } = render(<RankingSheet kind="durability" snapshot={live} />);
  const search = value => fireEvent.input(screen.getByLabelText("搜索榜单精灵"), { target: { value } });
  const choose = index => {
    fireEvent.click(screen.getByText("筛选"));
    fireEvent.change(screen.getByLabelText("耐久榜模板"), { target: { value: String(index) } });
  };
  const white = () => screen.getByText("棋契陛下（白棋棋祈督分支）").closest(".ranking-row");
  search("棋契");
  choose(3);
  fireEvent.click(screen.getByText("返回"));
  expect(container.querySelector(".ranking-condition")).toHaveTextContent("魔防性格");
  expect(white()).toHaveTextContent("461");
  choose(0);
  fireEvent.click(screen.getByText(/完成筛选/));
  expect(container.querySelector(".ranking-condition")).toHaveTextContent("生命性格");
  expect(white()).toHaveTextContent("533");
  search("超能阿布");
  expect(container.querySelector(".ranking-condition")).not.toHaveTextContent("生命性格");
  expect(container.querySelector(".ranking-identity")).toHaveTextContent("生命性格");
});

test("相邻档可定位、切换名单和展开其余档位，空同速也保留基准", () => {
  Taro.removeStorageSync(PROFILES_KEY);
  const trial = vi.fn();
  const { container } = render(<RankingSheet kind="speed" snapshot={live} onClose={() => {}} onTrial={trial} />);
  fireEvent.click(screen.getByText("查档位"));
  expect(trial).toHaveBeenCalledOnce();
  const input = screen.getByLabelText("基准速度");
  const tiers = () => [...container.querySelectorAll(".ranking-speed-group")].map(e => e.id);
  fireEvent.input(input, { target: { value: "281" } });
  expect(tiers()).toEqual(["speed-tier-294", "speed-tier-281", "speed-tier-280"]);
  expect(screen.getByText("噼啪鸟")).toBeVisible();
  expect(container.querySelectorAll("#speed-tier-280 .ranking-speed-target")).toHaveLength(8);
  fireEvent.click(screen.getByRole("button", { name: /速度 280，查看 8 个配置/ }));
  expect(screen.getByText("魔眷鸟")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "隐藏精灵文字" }));
  fireEvent.click(screen.getByRole("button", { name: /下一档.*273/ }));
  expect(tiers()).toContain("speed-tier-273");
  fireEvent.click(screen.getByRole("button", { name: /定位基准 281/ }));
  expect(tiers()).toHaveLength(3);
  fireEvent.input(input, { target: { value: "280" } });
  expect(screen.getByText("同速").parentElement).toHaveTextContent("8");
  expect(screen.queryByText("没有同速配置")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "清空搜索" }));
  expect(container.querySelector(".ranking-reference")).toBeNull();
  expect(tiers()).toContain("speed-tier-267");
});

test("同名耐久等级、详情、快速清空和无命中不残留旧行", () => {
  const { container } = render(<RankingSheet kind="durability" snapshot={live} onClose={() => {}} />);
  const search = value => fireEvent.input(screen.getByLabelText("搜索榜单精灵"), { target: { value } });
  const rows = () => [...container.querySelectorAll(".ranking-row")];
  search("阿布");
  search("超能阿布");
  expect(rows()).toHaveLength(5);
  expect(container.querySelectorAll(".ranking-identity img")).toHaveLength(1);
  expect(container.querySelectorAll(".ranking-row img")).toHaveLength(0);
  expect(rows().map(row => row.querySelector(".ranking-row__rank").textContent)).toEqual(["3", "5", "10", "248", "379"]);
  for (const [i, level] of [99, 90, 80, 70, 60].entries()) {
    expect(rows()[i]).toHaveTextContent(level + " 级");
    expect(rows()[i]).toHaveTextContent(String([695, 651, 602, 551, 502][i]));
  }
  fireEvent.click(rows()[1]);
  expect(screen.getByText(/超能阿布 · 90 级/)).toBeInTheDocument();
  expect(screen.getByText(/HP 651/)).toBeInTheDocument();
  fireEvent.click(screen.getByText("返回"));
  expect(rows()[1]).toHaveClass("is-last-opened");
  for (const metric of ["物理耐久", "魔法耐久"]) {
    fireEvent.click(screen.getByRole("button", { name: metric }));
    expect(screen.getByText(metric + " ↓")).toBeVisible();
    expect(rows()).toHaveLength(5);
    const scores = rows().map(row => Number(row.querySelector(".ranking-row__score").textContent.replace(/,/g, "")));
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  }
  fireEvent.click(screen.getByRole("button", { name: "筛选" }));
  expect(screen.getByLabelText("承受属性")).toBeVisible();
  fireEvent.click(screen.getByText(/完成筛选/));
  expect(rows()).toHaveLength(5);
  search("查无此精灵");
  expect(rows()).toHaveLength(0);
  search("超能阿布");
  expect(rows()).toHaveLength(5);
});
