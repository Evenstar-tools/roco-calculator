import { expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import snapshot from "../../data/bundled-runtime.js";
import { createCalculatorStore } from "../../state/calculator-store.js";
import { withMiniappBattleLevelDefaults } from "../../state/battle-level-defaults.js";
import { createCalculationView } from "../../view-models/calculation.js";
import Trial from "./index.jsx";
import { currentTrial, fields, historyOptions, outcome, resultRows, revisedTrial } from "./model.js";

const pet = name => snapshot.spirits.find(s => s.fullName === name);
const skill = name => snapshot.skills.find(s => s.name === name).id;
const click = name => fireEvent.click(screen.getByRole("button", { name }));
const edit = (label, value) => fireEvent.input(screen.getByLabelText("试算" + label + "种族值"), { target: { value } });
function matchup(left = "火神", right = "水灵") {
  const state = structuredClone(createCalculatorStore(snapshot).getState());
  state.sides.attacker.spiritId = pet(left).id;
  state.sides.defender.spiritId = pet(right).id;
  state.sides.attacker.skills.single = skill("火焰切割");
  state.sides.defender.skills.single = skill("抓挠");
  return state;
}

test("沿用对战计算，物攻 139→140 使水灵从余 1 HP 变为可击倒，退出舍弃草稿", () => {
  const state = matchup();
  state.directions.forward.currentHp = 71;
  state.directions.forward.context.currentHpPercent = 71 / 434 * 100;
  const connection = { state, library: { entries: [] } };
  const original = structuredClone(connection);
  const inspect = vi.fn();
  const page = render(<Trial snapshot={snapshot} connection={connection} inspect={inspect} />);
  expect(screen.getAllByText("余 1 HP")).toHaveLength(2);
  expect(screen.getAllByText("70")).toHaveLength(2);
  edit("物攻", "140");
  expect(screen.getByText("可击倒")).toBeInTheDocument();
  expect(screen.getByText("余 1 HP")).toBeInTheDocument();
  expect(screen.getByText("71")).toBeInTheDocument();
  click("查技能 火焰切割");
  expect(inspect).toHaveBeenCalledWith(undefined, skill("火焰切割"));
  click("编辑对方 水灵");
  edit("生命", "154");
  expect(screen.getByText("HP 71/434 → 71/483")).toBeInTheDocument();
  click("按比例");
  expect(screen.getByText("HP 71/434 → 79/483")).toBeInTheDocument();
  expect(screen.getByText("余 8 HP")).toBeInTheDocument();
  click("对方出招");
  expect(screen.getByText("抓挠")).toBeInTheDocument();
  click("我方出招");
  click("编辑我方 火神");
  expect(screen.getByLabelText("试算物攻种族值")).toHaveValue(140);
  click("还原");
  expect(screen.getByText("余 9 HP")).toBeInTheDocument();
  edit("物攻", "0");
  expect(screen.getByRole("alert")).toHaveTextContent("正整数");
  expect(screen.queryByText("余 9 HP")).not.toBeInTheDocument();
  page.unmount();
  expect(connection).toEqual(original);
  expect(pet("火神").raceStats.physicalAttack).toBe(139);
  render(<Trial snapshot={snapshot} connection={connection} />);
  expect(screen.getAllByText("余 1 HP")).toHaveLength(2);
});

test("四招按选中项与真实双向结果对齐，非伤害、缺技能和未知条件不冒充伤害", () => {
  const state = matchup();
  state.mode = "four";
  state.sides.attacker.skills.four = [skill("抓挠"), skill("力量增效"), skill("火焰切割"), skill("地刺")];
  state.sides.defender.skills.four = [skill("抓挠"), null, "unknown", skill("力量增效")];
  state.directions.forward.selectedSkillIndex = 2;
  state.directions.forward.context.weatherRainTurns = 3;
  for (const direction of ["forward", "reverse"]) {
    const base = currentTrial(snapshot, state, direction);
    const expected = createCalculationView(snapshot, state, direction);
    const rows = resultRows(base, revisedTrial(base, {}));
    expect(rows).toHaveLength(4);
    expect(rows.find(row => row.active).id).toBe(expected.selectedResult.skillId);
    rows.forEach((row, i) => {
      expect(row.before).toEqual(row.after);
      if (expected.rows[i].status === "exact") {
        expect(row.before).toMatchObject({ damage: expected.rows[i].totalDamage, left: expected.rows[i].remainingHp });
      } else expect(row.before.damage).toBeUndefined();
    });
    expect(rows.at(direction === "forward" ? 1 : 3).before.message).toBe("非伤害");
    if (direction === "reverse") {
      expect(rows[1].before.message).toContain("未选择");
      expect(rows[2].after.message).toBe("未知技能");
    }
  }
  expect(outcome({ skillId: "test", status: "needs_input", totalDamage: 999 }, 1)).toMatchObject({ message: "待输入" });
  expect(outcome({ skillId: "test", status: "exact", totalDamage: 70 }, 0).message).toBe("目标已倒下");
});

test("同宠对阵只改指定方的六维，攻守独立且保留技能配置", () => {
  const state = matchup("火神", "火神");
  const base = currentTrial(snapshot, state, "forward");
  const changes = Object.fromEntries(fields.map(([key]) => [key, pet("火神").raceStats[key] + 25]));
  const one = revisedTrial(base, { attacker: changes });
  expect(one.view.sides.defender.panelStats).toEqual(base.view.sides.defender.panelStats);
  for (const [key] of fields) expect(one.view.sides.attacker.panelStats[key]).toBeGreaterThan(base.view.sides.attacker.panelStats[key]);
  const both = revisedTrial(base, { attacker: changes, defender: { physicalDefense: 220 } });
  expect(both.view.sides.attacker.panelStats).toEqual(one.view.sides.attacker.panelStats);
  expect(resultRows(base, both)[0].after.damage).toBeLessThan(resultRows(base, one)[0].after.damage);
  expect(state.sides.attacker.spiritId).toBe(state.sides.defender.spiritId);
  expect(state.sides.attacker.skills.single).toBe(skill("火焰切割"));
});

test("HP 按实际输入口径投影，固定值超上限时截到新上限", () => {
  for (const [hp, ratio, expected] of [[null, undefined, 483], [null, 50, 242], [217, 50, 217], [71, 71 / 434 * 100, 71]]) {
    const state = matchup();
    state.directions.forward.currentHp = hp;
    state.directions.forward.context.currentHpPercent = ratio;
    const base = currentTrial(snapshot, state, "forward");
    expect(revisedTrial(base, { defender: { hp: 154 } }).view.result.defenderHp).toBe(expected);
  }
  const state = matchup();
  state.directions.forward.currentHp = 420;
  const base = currentTrial(snapshot, state, "forward");
  const after = revisedTrial(base, { defender: { hp: 45 } }).view.result;
  expect(after.defenderHp).toBe(after.defenderMaxHp);
  expect(after.defenderHp).toBeLessThan(420);
  const odd = matchup("火神", "迪莫");
  odd.directions.forward.currentHp = 213;
  odd.directions.forward.context.currentHpPercent = 50;
  const percent = currentTrial(snapshot, odd, "forward");
  expect(percent.health.defender.mode).toBe("percent");
  expect(percent.view.result.defenderHpPercent).toBe(50);
  expect(revisedTrial(percent, { attacker: { speed: 110 } }).view.result.defenderHpPercent).toBe(50);
  expect(revisedTrial(percent, { defender: { hp: 154 } }).view.result.defenderHp).toBe(242);
  expect(revisedTrial(percent, { defender: { hp: 154 } }, { defender: "hp" }).view.result.defenderHp).toBe(213);
});

test("阿布有效等级、本场形态和原配招同步，非法分支拒绝计算", () => {
  const state = withMiniappBattleLevelDefaults(snapshot, matchup("阿布", "火神"));
  state.sides.defender.battleForm = { spiritId: pet("火花").id, branchId: pet("火神").id };
  const base = currentTrial(snapshot, state, "forward");
  const trial = revisedTrial(base, { defender: { hp: 123 }, attacker: { speed: 110 } });
  expect(base.spirits.defender.fullName).toBe("火花");
  expect(trial.view.sides.attacker.combatLevel).toBe(99);
  expect(trial.view.sides.defender.spirit.fullName).toBe("火花");
  expect(trial.view.sides.defender.health.maxHp).not.toBe(base.health.defender.maxHp);
  expect(trial.view.result.results[0].skillName).toBe("火焰切割");
  state.sides.defender.battleForm.spiritId = pet("水灵").id;
  expect(currentTrial(snapshot, state, "reverse").error).toMatch(/形态/);
});

test("仅完整的连续历史可应用，目录只取一次，换边和撤回不改原值", () => {
  const state = matchup("阿布", "多多");
  const abu = pet("阿布");
  const row = { id: abu.id, kind: "spirits", patch: { id: "s5-2026-12-03", date: "2026.12.03" },
    items: [{ kind: "stat", field: "speed", before: 100, after: 90 }] };
  const history = vi.fn(() => [row]);
  const loadCatalog = vi.fn(() => ({ history }));
  const page = render(<Trial connection={{ state }} snapshot={snapshot} loadCatalog={loadCatalog} />);
  expect(history).toHaveBeenCalledWith({ category: "stats" });
  fireEvent.change(screen.getByLabelText("历史种族值"), { target: { value: "1" } });
  expect(screen.getByLabelText("试算速度种族值")).toHaveValue(100);
  click("编辑对方 多多");
  expect(screen.queryByLabelText("历史种族值")).not.toBeInTheDocument();
  click("编辑我方 阿布");
  click("还原");
  expect(screen.getByLabelText("试算速度种族值")).toHaveValue(90);
  expect(loadCatalog).toHaveBeenCalledTimes(1);
  expect(abu.raceStats.speed).toBe(90);
  page.unmount();
  const older = { ...row, patch: { id: "older", date: "2026.10.14" },
    items: [{ kind: "stat", field: "speed", before: 85, after: 100 }] };
  expect(historyOptions(abu, [row, older]).map(p => p.stats.speed)).toEqual([100, 85]);
  expect(historyOptions(abu, [older])).toEqual([]);
  expect(historyOptions(abu, [row, row])).toEqual([]);
  expect(historyOptions(abu, [{ ...row, items: [{ ...row.items[0], before: null }] }])).toEqual([]);
});

test("缺失对战、未知种族值和无效输入都不产生试算伤害", () => {
  const state = matchup();
  const base = currentTrial(snapshot, state, "forward");
  for (const hp of ["", "0", -1, "1.2", "1e5", "9".repeat(26)]) {
    const bad = revisedTrial(base, { defender: { hp } });
    expect(bad.error).toBeTruthy();
    expect(resultRows(base, bad)[0].after).toBeNull();
  }
  const pending = { ...snapshot, spirits: snapshot.spirits.map(row => row.id === state.sides.attacker.spiritId
    ? { ...row, raceStats: { ...row.raceStats, hp: null } } : row) };
  expect(currentTrial(pending, state, "forward").error).toMatch(/种族值待确认/);
  render(<Trial snapshot={snapshot} />);
  expect(screen.getByRole("alert")).toHaveTextContent("请从当前对战打开试算");
  expect(screen.queryByText("可击倒")).not.toBeInTheDocument();
});
