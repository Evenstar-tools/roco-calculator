import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import snapshot from "../src/data/bundled-runtime.js";
import BattleWorkspace from "../src/components/BattleWorkspace.jsx";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import { selectSingleSkill, selectSpirit } from "../src/shared/state/calculator-session.js";
import { getSkillEffectInputs } from "../src/shared/domain/skill-effects.js";
import { createInitialState } from "../src/shared/state/defaults.js";
import { createSkillPresentation } from "../src/view-models/skill-presentation.js";
import { createCalculationView } from "../src/view-models/calculation.js";
import { createDirectionTraitViews } from "../src/view-models/traits.js";
import { createConditionSummary, linkedChargeControl } from "../src/view-models/condition-summary.js";
import { battleReport, resultConclusion } from "../src/view-models/result-presentation.js";
import { activateTurnSkill } from "../src/battle-extras/activation.js";
import { battleText } from "../qdmp/share.js";
import SkillConditionEditor from "../src/components/SkillConditionEditor.jsx";
import ResultBar from "../src/components/ResultBar.jsx";
import SharePreviewSheet from "../src/components/SharePreviewSheet.jsx";

function duel(attacker, skillName, defender) {
  const state = createInitialState(snapshot);
  state.mode = "single";
  const skill = snapshot.skills.find(entry => entry.name === skillName);
  state.sides.attacker.spiritId = snapshot.spirits.find(entry => entry.fullName === attacker).id;
  state.sides.attacker.skills.single = skill.id;
  state.sides.defender.spiritId = snapshot.spirits.find(entry => entry.fullName === defender).id;
  return { state, skill, calculate: () => createCalculationView(snapshot, state, "forward") };
}

test("满血占比与当前血量无关，已倒地不再算本次击倒", () => {
  const { state, calculate } = duel("迪莫", "抓挠", "圣光迪莫");
  render(<ResultBar view={calculate()} />);
  const bar = screen.getByLabelText("当前伤害结果");
  expect(within(bar).getByLabelText("伤害占目标生命上限 6.3%")).toHaveTextContent(/^6\.3%$/u);
  expect(bar).toHaveTextContent("余 401 HP");
  expect(bar).not.toHaveTextContent(/满血|合计|伤害/u);
  for (const [hp, conclusion, outcome] of [[28, "余 1", "余 1 HP"], [27, "击倒", "直接击倒"], [0, "已倒地", "目标已倒地"]]) {
    state.directions.forward.currentHp = hp;
    const view = calculate();
    const report = battleReport(view);
    expect(resultConclusion(view.selectedResult)).toBe(conclusion);
    expect(report).toMatchObject({ damage: 27, percentText: "6.3%", outcome, lethal: hp === 27 });
    expect(battleText(view, report)).toContain(hp + " → " + (hp === 28 ? 1 : 0) + " HP");
    if (!hp) expect(battleText(view, report)).toContain("27 理论伤害");
  }
  expect(resultConclusion(null)).toBe("");
  expect(resultConclusion({ status: "unresolved", message: "请选择技能" })).toBe("");
  expect(resultConclusion({ status: "unresolved", skillId: "pending" })).toBe("待输入");
  expect(resultConclusion({ status: "unresolved", message: "非伤害技能不计算伤害" })).toBe("非伤害");
});

test("中毒、灼烧免疫和冻结同时存在时保留真实扣血与击倒时点", () => {
  const { state, calculate } = duel("圣光迪莫", "抓挠", "火花");
  state.sides.defender.displayIvs.physicalDefense = 0;
  state.calculationOptions.includeNegativeStatusSettlement = true;
  Object.assign(state.negativeStatuses.defender, { poison: 1, burn: 1, freeze: 1 });
  const direction = state.directions.forward;
  direction.currentHp = 50;
  const view = calculate();
  const report = battleReport(view);
  expect(report).toMatchObject({
    damage: 50, split: "直伤 47 + 中毒 3", percentText: "14.7%", outcome: "中毒后击倒", hpChange: "50 → 0 HP",
  });
  expect(resultConclusion(view.selectedResult)).toBe("中毒击倒");
  expect(createConditionSummary({ state, view, direction: "forward" }).labels).toEqual([
    "目标中毒 ×1", "目标冻结 ×1", "灼烧免疫", "目标 HP 50",
  ]);
  const { rerender } = render(<><ResultBar view={view} /><SharePreviewSheet open view={view} /></>);
  const bar = screen.getByLabelText("当前伤害结果");
  expect(within(bar).getByText(report.outcome)).toBeVisible();
  expect(within(bar).getByLabelText("伤害占目标生命上限 14.7%")).toHaveTextContent("合计 14.7%");
  expect(bar).not.toHaveTextContent(/满血|直伤 47|中毒 3/u);
  const preview = screen.getByLabelText("分享预览");
  expect(within(preview).getByText(report.outcome)).toBeVisible();
  expect(preview).toHaveTextContent("满血 14.7%");
  expect(preview).toHaveTextContent(report.split);
  expect(battleText(view, report)).toContain("满血 14.7% · 50 → 0 HP · 直伤 47 + 中毒 3");
  direction.currentHp = 47;
  expect(battleReport(calculate())).toMatchObject({ outcome: "直接击倒", split: "", freezeText: "" });
  direction.currentHp = 65;
  const frozen = calculate();
  expect(resultConclusion(frozen.selectedResult)).toBe("冻结击倒");
  expect(battleReport(frozen)).toMatchObject({
    damage: 57, hpChange: "65 → 8 HP", outcome: "冻结击倒", freezeText: "冻结斩杀线 5%", percentText: "16.8%",
  });
  rerender(<ResultBar view={frozen} />);
  expect(screen.getByLabelText("当前伤害结果")).toHaveTextContent("冻结击倒");
  expect(screen.getByLabelText("伤害占目标生命上限 16.8%")).toHaveTextContent("合计 16.8%");
});

test("储备金接管过充电时只回写特性聚能，忽略特性后恢复技能输入", () => {
  const { state, calculate, skill } = duel("龙头金", "过充电", "圣光迪莫");
  const traits = createDirectionTraitViews(snapshot, state, "forward");
  const direction = state.directions.forward;
  direction.context.s5OverchargeChargeCount = 1;
  const onContextChange = vi.fn();
  const setTrait = vi.fn((owner, key, value) => { state.sides[owner].traitValues[key] = value; });
  const linked = () => linkedChargeControl(state, traits.attacker, setTrait);
  const editor = () => {
    const result = calculate().selectedResult;
    return <SkillConditionEditor direction={direction} context={direction.context} skill={skill}
      presentation={createSkillPresentation({ skill, result, context: direction.context })}
      linkedCharge={linked()} onContextChange={onContextChange} result={result} />;
  };
  const { rerender } = render(editor());
  expect(calculate().selectedResult.actualPower).toBe(65);
  expect(screen.getByText("计入「过充电」")).toBeVisible();
  expect(screen.queryByText("本次威力")).toBeNull();
  expect(screen.queryByLabelText("聚能次数")).toBeNull();
  fireEvent.click(screen.getByLabelText("储备金 · 聚能次数增加"));
  expect(setTrait).toHaveBeenCalledWith("attacker", linked().control.canonicalKey, 1, linked().control);
  expect(onContextChange).not.toHaveBeenCalled();
  direction.context.s5OverchargeChargeCount = 0;
  rerender(editor());
  expect(calculate().selectedResult.actualPower).toBe(95);
  expect(createConditionSummary({ state, direction: "forward", traitViews: traits }).labels).toEqual(["储备金 · 聚能 1 次"]);
  expect(screen.getByLabelText("本次威力 65 + 30 = 95")).toHaveTextContent("65 + 30 = 95");
  fireEvent.click(screen.getByLabelText("储备金 · 聚能次数增加"));
  rerender(editor());
  expect(screen.getByLabelText("储备金 · 聚能次数")).toHaveValue(2);
  expect(screen.getByLabelText("本次威力 65 + 30 = 95")).toBeVisible();
  direction.overrides.powerOverride = { mode: "static", value: 87 };
  rerender(editor());
  expect(calculate().selectedResult.actualPower).toBe(87);
  expect(screen.queryByLabelText("本次威力 65 + 30 = 95")).toBeNull();
  expect(screen.getByText("过充电已手动设威力")).toBeVisible();
  state.sides.attacker.ignoreTraits = true;
  rerender(editor());
  expect(screen.queryByLabelText("储备金 · 聚能次数")).toBeNull();
  expect(screen.getByLabelText("聚能次数")).toBeVisible();
});

test("过充电主卡、编辑值和聚能撤回同步，手动静态值优先于自动值", () => {
  const { state } = duel("龙头金", "过充电", "圣光迪莫");
  const store = createCalculatorStore(snapshot, state);
  const { container } = render(<BattleWorkspace quickUndoEnabled store={store} snapshot={snapshot} />);
  const meta = () => container.querySelector(".skill-panel .skill-picker__trigger .skill-picker__meta");
  fireEvent.click(screen.getByLabelText("储备金 · 聚能次数增加"));
  expect(screen.getByLabelText("撤回上一步")).toHaveTextContent("聚能");
  expect(meta()).toHaveTextContent("威力 95");
  fireEvent.click(screen.getByRole("button", { name: /威力与连击/u }));
  fireEvent.input(screen.getByLabelText("静态威力"), { target: { value: "87" } });
  expect(meta()).toHaveTextContent("静态威力 87");
  fireEvent.blur(screen.getByLabelText("静态威力"));
  fireEvent.input(screen.getByLabelText("静态威力"), { target: { value: "102" } });
  expect(meta()).toHaveTextContent("静态威力 102");
  fireEvent.click(screen.getByLabelText("撤回上一步"));
  expect(meta()).toHaveTextContent("威力 95");
  fireEvent.click(screen.getByLabelText("撤回上一步"));
  expect(meta()).toHaveTextContent("威力 65");
});

test("四格只显示技能读数，切招更新底栏结论与异常结算，撤回能辨认状态", () => {
  const state = createInitialState(snapshot);
  state.mode = "four";
  state.directions.forward.currentHp = 38;
  state.calculationOptions.includeNegativeStatusSettlement = true;
  const store = createCalculatorStore(snapshot, state);
  render(<BattleWorkspace store={store} snapshot={snapshot} quickUndoEnabled negativeStatusEnabled />);
  const grid = screen.getByLabelText("攻击方四技能");
  const bar = screen.getByLabelText("当前伤害结果");
  const checkMatrix = () => {
    expect(grid.querySelectorAll(".slot-main")).toHaveLength(4);
    expect(grid.querySelector(".slot-status")).toBeNull();
    expect(grid).not.toHaveTextContent(/余\s*\d|击倒|已倒地/u);
  };
  checkMatrix();
  expect(bar).toHaveTextContent("38 → 11 HP");
  fireEvent.click(within(grid).getByText("飞踢"));
  expect(bar).toHaveTextContent("直接击倒");
  checkMatrix();
  fireEvent.click(within(grid).getByText("飞踢"));
  const power = screen.getByLabelText("静态威力");
  for (const value of ["1", "13", "135"]) fireEvent.input(power, { target: { value } });
  fireEvent.blur(power);
  fireEvent.input(power, { target: { value: "150" } });
  fireEvent.click(screen.getByLabelText("关闭伤害结果"));
  const undo = screen.getByLabelText("撤回上一步");
  expect(undo).toHaveTextContent("威力");
  fireEvent.click(undo);
  expect(within(grid).getByText("110")).toBeVisible();
  expect(undo).toHaveTextContent("选招");
  expect(bar).toHaveTextContent("直接击倒");
  fireEvent.click(screen.getByLabelText("撤回上一步"));
  expect(bar).toHaveTextContent("38 → 11 HP");
  fireEvent.click(screen.getByLabelText("编辑战斗条件"));
  fireEvent.click(screen.getByLabelText(/防守方中毒.*增加/u));
  expect(screen.getByLabelText("撤回上一步")).toHaveTextContent("中毒");
  expect(bar).toHaveTextContent("中毒后击倒");
  checkMatrix();
});

test("吹火本轮操作不预填此前次数，0 次和 1 次按各自威力结算", () => {
  const { state } = duel("火花", "吹火", "圣光迪莫");
  state.sides.attacker.s6Turn = { energy: 10 };
  const action = { kind: "skill", side: "attacker", slotIndex: 0 };
  const turn = activateTurnSkill({ state, snapshot, action });
  expect(turn.message).toBe("本轮已用吹火 · 此前次数不变 · 剩余 9 能量");
  const damage = () => createCalculationView(snapshot, turn.state, "forward").selectedResult.totalDamage;
  expect(damage()).toBe(49);
  turn.state.directions.forward.context.skillUseCount = 1;
  expect(damage()).toBe(69);
});

test("选宠换招后编辑历史次数，技能卡、详情和换回后的记忆与正式结算一致", () => {
  const initialState = createInitialState(snapshot);
  const params = { side: "attacker", direction: "forward", snapshot };
  const fire = snapshot.spirits.find(entry => entry.fullName === "火花");
  const skill = snapshot.skills.find(entry => entry.name === "吹火");
  const [control] = getSkillEffectInputs(skill);
  const pick = (state, name) => selectSingleSkill(state, {
    ...params, skillId: snapshot.skills.find(entry => entry.name === name).id,
  }).state;
  const changed = selectSpirit(initialState, { ...params, initialState, spiritId: fire.id }).state;
  const store = createCalculatorStore(snapshot, pick(changed, "吹火"));
  render(<BattleWorkspace store={store} snapshot={snapshot} />);
  const damage = () => createCalculationView(snapshot, store.getState(), "forward").selectedResult.totalDamage;
  expect(damage()).toBe(49);
  fireEvent.click(screen.getByLabelText("此前使用次数增加"));
  expect(screen.getByLabelText("此前使用次数")).toHaveValue(1);
  expect(damage()).toBe(69);
  expect(store.getState().sides.attacker.skills.single.context[control.id]).toBe(1);
  expect(screen.getByLabelText("当前伤害结果")).toHaveTextContent("69");
  act(() => store.dispatch({
    type: "state/replace", value: pick(pick(store.getState(), "抓挠"), "吹火"),
  }));
  expect(screen.getByLabelText("此前使用次数")).toHaveValue(1);
  expect(damage()).toBe(69);
  fireEvent.click(screen.getByLabelText("展开伤害结果"));
  const sheet = within(screen.getByLabelText("伤害结果"));
  fireEvent.click(sheet.getByLabelText("此前使用次数重置"));
  expect(damage()).toBe(49);
  expect(sheet.getByLabelText("此前使用次数")).toHaveValue(0);
});

test.each([
  ["乘胜追击", 2, 40],
  ["孢子爆散", 4, 30],
  ["迫近攻击", 1, 135],
  ["见招拆招", 1, 120],
])("%s 在选招后写入对应技能的条件，不被默认值盖回", (name, hitCount, actualPower) => {
  const skill = snapshot.skills.find(entry => entry.name === name);
  const [input] = getSkillEffectInputs(skill);
  const { state } = selectSingleSkill(createInitialState(snapshot), {
    snapshot, direction: "forward", side: "attacker", skillId: skill.id,
  });
  state.sides.attacker.ignoreTraits = true;
  const store = createCalculatorStore(snapshot, state);
  render(<BattleWorkspace store={store} snapshot={snapshot} />);
  fireEvent.click(screen.getByLabelText(input.label + (input.type === "boolean" ? "" : "增加")));
  const result = createCalculationView(snapshot, store.getState(), "forward").selectedResult;
  expect(result).toMatchObject({ hitCount, actualPower });
});

test("旧配置含不同版本次数字段时，编辑和分享均取与计算相同的值", () => {
  const { skill } = duel("火花", "吹火", "圣光迪莫");
  const [input] = getSkillEffectInputs(skill);
  const legacy = "skill.skillUseCount";
  const saved = { [input.id]: 2, [legacy]: 1, skillUseCount: 0 };
  const change = vi.fn();
  const editor = context => <SkillConditionEditor skill={skill} direction={{}} context={context} onContextChange={change} />;
  const { rerender } = render(<>{editor(saved)}
    <SharePreviewSheet open skillPresentation={{ inputs: [input] }} skillContext={saved} />
  </>);
  expect(screen.getByLabelText("此前使用次数")).toHaveValue(2);
  expect(screen.getByLabelText("分享配置摘要")).toHaveTextContent("此前使用次数 2");
  fireEvent.click(screen.getByLabelText("此前使用次数减少"));
  expect(change).toHaveBeenLastCalledWith({ [input.id]: 1, [legacy]: 1, skillUseCount: 1 });
  rerender(editor({ [legacy]: 1 }));
  fireEvent.click(screen.getByLabelText("此前使用次数增加"));
  expect(change).toHaveBeenLastCalledWith({ [legacy]: 2, skillUseCount: 2 });
});
