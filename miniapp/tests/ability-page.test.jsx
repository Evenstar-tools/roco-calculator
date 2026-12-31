import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Taro from "@tarojs/taro";
import snapshot from "../src/data/bundled-runtime.js";
import { createInitialState } from "../src/shared/state/defaults.js";
import { openAbility, abilityConnection, closeAbility } from "../src/services/ability-bridge.js";
import { openRanking } from "../src/services/ranking-bridge.js";
import RankingPage from "../src/ranking/index.jsx";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import Page from "../src/ability/index.jsx";
import { configure, analyze, applyPlan, createBaseSpeedGroups, selectBaseSpeedGroups, targetsFor, targetMatches, zeroValues } from "../src/ability/model.js";

const values = { ...zeroValues, hp: 60, physicalAttack: 60, physicalDefense: 60 };
const spiritId = snapshot.spirits.find(s => s.fullName === "爵士鹿").id;
function setup() {
  const source = createInitialState(snapshot);
  Object.assign(source.sides.attacker, { spiritId, nature: "cheerful", displayIvs: values });
  const store = { getState: () => source };
  return { snapshot, source, store, side: "attacker", onApply: vi.fn() };
}
beforeEach(() => {
  Taro.navigateTo = vi.fn().mockResolvedValue(true);
  Taro.navigateBack = vi.fn().mockResolvedValue(true);
});
afterEach(() => {
  closeAbility(abilityConnection());
  delete Taro.navigateTo;
  delete Taro.navigateBack;
  delete Taro.setNavigationBarTitle;
  vi.unstubAllGlobals();
});

it("超额试算可逐项取消，减少到三项之前不允许等量替换或应用", async () => {
  const ctx = setup();
  ctx.source.sides.attacker.displayIvs = { ...values, speed: 60, magicalDefense: 60 };
  await openAbility(ctx);
  render(<Page />);
  expect(screen.getByText(/已选 5 项.*还需减少 2 项/)).toBeInTheDocument();
  expect(screen.getByLabelText("魔攻个体 0")).toBeDisabled();
  expect(screen.queryByText(/核对方案/)).toBeNull();
  fireEvent.click(screen.getByLabelText("物攻个体 60"));
  expect(screen.getByText(/已选 4 项.*还需减少 1 项/)).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("魔防个体 60"));
  expect(screen.getByText(/已选 3\/3/)).toBeInTheDocument();
  expect(screen.getByLabelText("魔攻个体 0")).toBeEnabled();
  expect(ctx.source.sides.attacker.displayIvs.physicalAttack).toBe(60);
  expect(ctx.onApply).not.toHaveBeenCalled();
});

it("guards investments, impossible targets and attack locks even on apply", async () => {
  const ctx = setup();
  const draft = configure(ctx);
  const options = { targets: [{ speed: 203 }], active: [], locks: ["physicalAttack"], mode: "at-least" };
  const result = analyze(snapshot, draft, options);
  const plan = result.recommendation.results.combined;
  expect(plan.values.physicalAttack).toBe(60);
  expect(plan.effectiveSpeed).toBeGreaterThanOrEqual(203);
  const invalid = analyze(snapshot, { ...draft, displayIvs: { ...values, speed: 60 } }, options);
  expect(invalid.validation.valid).toBe(false);
  expect(invalid.recommendation).toBeNull();
  const impossible = analyze(snapshot, draft, { ...options, targets: [{ speed: 999 }] });
  expect(impossible.recommendation.status).toBe("no-solution");
  expect(await applyPlan(ctx, draft, plan, options.locks, impossible.constraint)).toContain("不满足");
  expect(await applyPlan(ctx, draft, { ...plan, values: { ...plan.values, physicalAttack: 0 } }, options.locks, result.constraint)).toContain("不满足");
  ctx.store.getState = () => ({ ...ctx.source });
  expect(await applyPlan(ctx, draft, plan, options.locks, result.constraint)).toContain("已变化");
  expect(ctx.onApply).not.toHaveBeenCalled();
});

it("requires review and confirmation before one unchanged-origin battle callback", async () => {
  const ctx = setup();
  expect(await openAbility(ctx)).toBe(true);
  const { container } = render(<Page />);
  fireEvent.click(screen.getByLabelText("速度个体 0"));
  expect(screen.getByText(/加入速度/)).toBeTruthy();
  fireEvent.click(screen.getByText("取消"));
  fireEvent.click(screen.getAllByText("核对方案 ›")[0]);
  fireEvent.click(screen.getByText("取消"));
  expect(ctx.onApply).not.toHaveBeenCalled();
  fireEvent.click(screen.getAllByText("核对方案 ›")[0]);
  const confirm = within(container).getByText("确认应用到攻击方");
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await waitFor(() => expect(Taro.navigateBack).toHaveBeenCalledTimes(1));
  expect(ctx.onApply).toHaveBeenCalledTimes(1);
  const next = ctx.onApply.mock.calls[0][0];
  expect(next.sides.defender).toBe(ctx.source.sides.defender);
  expect(next.sides.attacker.skills).toBe(ctx.source.sides.attacker.skills);
  expect(next.sides.attacker.displayIvs).not.toEqual(values);
  expect(ctx.source.sides.attacker.displayIvs).toEqual(values);
});

it("applies only the intended member, and handles a stale roster refusal", async () => {
  const member = { ...setup().source.sides.attacker, natureId: "cheerful" };
  const ctx = { snapshot, member, onApplyMember: vi.fn().mockReturnValue(false) };
  const draft = configure(ctx);
  const options = { targets: [], active: [], locks: ["physicalAttack"], mode: "keep" };
  const result = analyze(snapshot, draft, options);
  const plan = result.recommendation.results.combined;
  expect(await applyPlan(ctx, draft, plan, options.locks, result.constraint)).toContain("队员已变化");
  const changed = ctx.onApplyMember.mock.calls[0][0];
  expect(changed.skills).toBe(member.skills);
  expect(changed.natureId).toBe(plan.natureId);
  expect(changed.displayIvs).toEqual(plan.values);
});

it("locates the selected actual speed without applying a build", async () => {
  const groups = selectBaseSpeedGroups(createBaseSpeedGroups({ snapshot }), "噼啪鸟");
  expect(groups[0].values).toEqual([220, 253, 294]);
  expect(targetMatches({ speed: 220, spirit: { dexNo: 294 } }, "294")).toBe(false);
  expect(targetsFor(snapshot, ["positive-max"]).some(row => row.name === "噼啪鸟" && row.speed === 294)).toBe(true);
  await openAbility({ snapshot, mode: "speed" });
  render(<Page />);
  fireEvent.click(screen.getAllByText("294")[0]);
  expect(screen.getByText("实速定位")).toBeTruthy();
  expect(screen.getAllByText("噼啪鸟").length).toBeGreaterThan(0);
  expect(screen.queryByText("核对方案 ›")).toBeNull();
});

it("returns to the real ranking at the requested speed and profile", async () => {
  const filters = {};
  await openRanking({ snapshot, kind: "speed", filters });
  const ranking = render(<RankingPage />);
  fireEvent.click(screen.getByLabelText("速度档位试算"));
  const speed = render(<Page />);
  const picker = within(speed.container);
  fireEvent.input(picker.getByLabelText("精灵、图鉴号或种族速度"), { target: { value: "噼啪鸟" } });
  fireEvent.click(picker.getByText("噼啪鸟"));
  fireEvent.click(picker.getAllByText("253")[0]);
  expect(Taro.navigateBack).toHaveBeenCalledTimes(1);
  expect(within(ranking.container).getByLabelText("基准速度")).toHaveValue("253");
  const target = ranking.container.querySelector("#speed-tier-253");
  expect(target.classList.contains("is-reference")).toBe(true);
  expect(within(ranking.container).getByLabelText("速度口径")).toHaveTextContent("满速");
  speed.unmount();
  fireEvent.click(within(ranking.container).getByLabelText("速度档位试算"));
  const reopened = render(<Page />);
  expect(within(reopened.container).getByLabelText("精灵、图鉴号或种族速度")).toHaveValue("噼啪鸟");
  expect(reopened.container.querySelector(".ab-detail")).toHaveTextContent("噼啪鸟");
  expect(reopened.container.querySelector(".ab-value.ab-on")).toHaveTextContent("253");
  fireEvent.click(within(reopened.container).getAllByText("294")[0]);
  expect(within(ranking.container).getByLabelText("基准速度")).toHaveValue("294");
  expect(filters.trial.reference).toEqual({ speed: 294, profileId: "positive-max" });
});

it("preserves target filters and selected speed when returning from an unreachable target", async () => {
  const ctx = setup();
  await openAbility(ctx);
  const { container } = render(<Page />);
  fireEvent.click(screen.getByLabelText("物攻个体 60"));
  expect(container.querySelectorAll(".ab-totals .ab-name")).toHaveLength(3);
  const target = () => fireEvent.click(container.querySelector(".ab-target"));
  target();
  const query = () => screen.getByLabelText("名称、拼音或实际速度");
  fireEvent.input(query(), { target: { value: "噼啪鸟" } });
  fireEvent.click(screen.getByText("满速"));
  expect(container.querySelectorAll(".ab-list")).toHaveLength(2);
  fireEvent.click(screen.getByText("294"));
  expect(screen.getByText("速度个体 60 仍达不到目标，换一个目标再试")).toBeTruthy();
  target();
  expect(query()).toHaveValue("噼啪鸟");
  expect(container.querySelectorAll(".ab-list")).toHaveLength(2);
  expect(container.querySelector(".ab-list.ab-on")).toHaveTextContent("294");
  fireEvent.click(screen.getByText("返回分析"));
  expect(ctx.onApply).not.toHaveBeenCalled();
});

it("updates only the selected side nature/IVs and can restore the real store", async () => {
  const seed = setup().source;
  const store = createCalculatorStore(snapshot, seed);
  const source = store.getState();
  const ctx = { snapshot, source, store, side: "attacker",
    onApply: next => store.dispatch({ type: "state/replace", value: next }) };
  const draft = configure(ctx);
  const locks = ["physicalAttack"];
  const result = analyze(snapshot, draft, { targets: [{ speed: 203 }], active: [], locks, mode: "at-least" });
  const plan = result.recommendation.results.combined;
  expect(plan.effectiveSpeed).toBeGreaterThanOrEqual(203);
  expect(await applyPlan(ctx, draft, plan, locks, result.constraint)).toBe("");
  const wanted = { ...source.sides.attacker, nature: plan.natureId, displayIvs: plan.values };
  expect(store.getState()).toEqual({ ...source, sides: { ...source.sides, attacker: wanted } });
  store.dispatch({ type: "state/replace", value: source });
  expect(store.getState()).toEqual(source);
});

it.each(["attacker", "defender"])("starts %s from all-max trial without overwriting the calculator", async side => {
  const store = createCalculatorStore(snapshot);
  const source = store.getState();
  const onApply = vi.fn();
  await openAbility({ snapshot, store, side, onApply });
  render(<Page />);
  expect(screen.getByText("全满试算")).toBeTruthy();
  expect(screen.queryByText(/6\/3/)).toBeNull();
  expect(screen.queryByText("核对方案 ›")).toBeNull();
  fireEvent.click(screen.getByText("开始分配"));
  for (const key of ["生命", "速度", "物攻"]) fireEvent.click(screen.getByLabelText(key + "个体 0"));
  expect(screen.getByText(/已选 3\/3/)).toBeTruthy();
  fireEvent.click(screen.getByText("重置"));
  expect(screen.getByText("全满试算")).toBeTruthy();
  expect(store.getState()).toBe(source);
  expect(onApply).not.toHaveBeenCalled();
});

it.each([["qdmp", "speed", "速度总览"], ["weapp", "analysis", "能力分析"]])(
  "acknowledges the native %s title without dropping the internal analysis return",
  async (platform, mode, title) => {
    vi.stubGlobal("TARO_APP_TARGET", platform);
    Taro.setNavigationBarTitle = vi.fn(({ success }) => success({ errMsg: "setNavigationBarTitle:ok" }));
    await openAbility({ ...setup(), mode });
    const { container } = render(<Page />);
    expect(Taro.setNavigationBarTitle).toHaveBeenCalledWith(expect.objectContaining({ title }));
    expect(container.querySelector(".ab-head")).toBeNull();
    expect(container.querySelector(".ab-native .ab-scroll")).toBeTruthy();
    if (mode === "analysis") {
      fireEvent.click(screen.getByText("种族档位 ›"));
      fireEvent.click(screen.getByText("返回分析"));
      expect(screen.getByText("耐久方案")).toBeTruthy();
      expect(Taro.navigateBack).not.toHaveBeenCalled();
    }
  },
);

it.each(["h5", "qdmp"])("retains the page title and back button on %s without acknowledgement", async platform => {
  vi.stubGlobal("TARO_APP_TARGET", platform);
  Taro.setNavigationBarTitle = vi.fn(({ fail }) => fail({ errMsg: "setNavigationBarTitle:fail" }));
  await openAbility({ snapshot, mode: "speed" });
  const { container } = render(<Page />);
  expect(Taro.setNavigationBarTitle).toHaveBeenCalledTimes(platform === "h5" ? 0 : 1);
  expect(container.querySelector(".ab-head")).toHaveTextContent("速度总览");
  fireEvent.click(screen.getByText("‹ 返回"));
  expect(Taro.navigateBack).toHaveBeenCalledTimes(1);
});

it("只看耐久也保留喵喵的速度目标，核对后取消不会写回队伍", async () => {
  const member = { spiritId: snapshot.spirits.find(s => s.fullName === "喵喵").id,
    displayIvs: { ...zeroValues, physicalAttack: 60, magicalAttack: 60, speed: 60 }, natureId: "neutral" };
  const onApplyMember = vi.fn();
  await openAbility({ snapshot, member, onApplyMember });
  const { container } = render(<Page />);
  const origin = container.querySelector(".ab-scroll");
  fireEvent.click(screen.getByText("种族档位 ›"));
  expect(container.querySelector(".ab-scroll")).not.toBe(origin);
  fireEvent.click(screen.getByText("返回分析"));
  fireEvent.click(screen.getByText("只看耐久"));
  fireEvent.click(screen.getAllByText("核对方案 ›")[0]);
  expect(screen.getByText("129 → 96")).toBeVisible();
  expect(screen.getByText("126")).toBeVisible();
  expect(screen.getByText("慢 30")).toBeVisible();
  fireEvent.click(screen.getByText("取消"));
  expect(onApplyMember).not.toHaveBeenCalled();
});

it("迪莫的伙伴层数单选，加成更换自动目标时说明变化", async () => {
  const member = { spiritId: snapshot.spirits.find(s => s.fullName === "迪莫").id, displayIvs: zeroValues };
  await openAbility({ snapshot, member });
  const { container } = render(<Page />);
  expect(screen.getAllByText("最好的伙伴")).toHaveLength(1);
  const steps = container.querySelectorAll(".ab-layers .ab-btn");
  expect(steps).toHaveLength(5);
  fireEvent.click(steps[0]);
  expect(screen.getByText(/自动换目标/)).toBeVisible();
  fireEvent.click(steps[1]);
  expect(container.querySelectorAll(".ab-layers .ab-on")).toHaveLength(1);
  expect(steps[1]).toHaveAttribute("aria-pressed", "true");
});
