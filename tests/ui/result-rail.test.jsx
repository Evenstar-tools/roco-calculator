import { LocaleProvider } from "../../src/i18n/LocaleContext.jsx";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { ResultRail } from "../../src/components/ResultRail.jsx";
import { calculateNegativeStatusSettlement } from "../../src/domain/negative-status.js";

const result = {
  attackerName: "音速犬",
  defenderName: "水灵",
  defenderHp: 434,
  defenderMaxHp: 434,
  mode: "single",
  selectedSkillName: "风力冲击",
  selectedResult: {
    formulaSteps: [
      { label: "攻击面板", value: "271", source: "输入" },
      { label: "基础威力", value: "80", source: "技能快照" },
      { label: "属性克制", value: "×2", source: "S3 属性表" },
      { label: "专注力", value: "×2", source: "特性规则" },
      { label: "减伤、连击与最终倍率", value: "399", source: "伤害公式" },
    ],
    hpPercent: 91.9,
    lethal: false,
    status: "exact",
    totalDamage: 399,
  },
  skillResults: [
    { id: "wind", name: "风力冲击", damage: 399, hpPercent: 91.9, selected: true },
    { id: "empty-2", name: "技能2", damage: null, hpPercent: null },
  ],
};

test("击倒次数只按可重复的单次伤害推算，不重复计算重组", () => {
  const view = (bonus, changingGuard = false) => <ResultRail changingGuard={changingGuard} result={{ ...result, defenderHp: 200, selectedResult: {
    ...result.selectedResult, totalDamage: 73 + bonus, hpPercent: (73 + bonus) / 4.34,
    reassemblyDamage: bonus,
  } }} />;
  const { container, rerender } = render(view(30));
  expect(container.querySelector(".result-rail__lethal")).toHaveTextContent("剩余 97 HP");
  expect(container.querySelector(".result-rail__ko-hint")).toBeNull();
  rerender(view(0));
  expect(container.querySelector(".result-rail__ko-hint")).toHaveTextContent("3 次可击倒");
  rerender(view(0, true));
  expect(container.querySelector(".result-rail__lethal")).toHaveTextContent("剩余 127 HP");
  expect(container.querySelector(".result-rail__ko-hint")).toBeNull();
});

test("虎啸标记为合计伤害，区分本招与每次附伤，只有相同的附伤才折叠次数", () => {
  const show = (hitDamages) => <ResultRail result={{ ...result, selectedResult: {
    ...result.selectedResult, mainDamage: 30, totalDamage: 30 + hitDamages.reduce((sum, hit) => sum + hit, 0),
    traitSettlements: [{ name: "虎啸", hitDamages }],
  } }} />;
  const { rerender } = render(show([190]));
  expect(screen.getByText("本次合计伤害")).toBeVisible();
  expect(screen.getByTestId("primary-damage")).toHaveTextContent("220");
  const parts = () => screen.getByLabelText("伤害构成");
  expect(parts()).toHaveTextContent("技能伤害 30+ 特性附伤 190");
  rerender(show([190, 190]));
  expect(parts()).toHaveTextContent("特性附伤 190 × 2");
  expect(screen.getByTestId("primary-damage")).toHaveTextContent("410");
  rerender(show([190, 152]));
  expect(parts()).toHaveTextContent("特性附伤 190 + 152");
  rerender(<ResultRail result={result} />);
  expect(screen.getByText("单次伤害")).toBeVisible();
  expect(screen.queryByLabelText("伤害构成")).toBeNull();
});

test("换碟广播直接展示计算结果，不要求在战果区补填威力", () => {
  render(<ResultRail result={{
    ...result, selectedSkillName: "广播",
    selectedResult: { ...result.selectedResult, skillName: "广播", staticPower: 140, actualPower: 160, panelPower: 200 },
  }} />);
  expect(screen.getByTestId("primary-damage")).toHaveTextContent(String(result.selectedResult.totalDamage));
  expect(screen.queryByLabelText("广播显示威力")).toBeNull();
  expect(screen.queryByText(/换碟加成待核|点此填威力/)).toBeNull();
});

test("低血量时逐招沿用真实结算，非伤害格不生成击倒或余血", () => {
  const skill = { ...result.selectedResult, totalDamage: 70, hpPercent: 16.1 };
  const renderRail = defenderHp => <ResultRail result={{
    ...result, mode: "four", defenderHp, selectedResult: skill,
    results: [{ ...skill, lethal: defenderHp === 70, remainingHp: defenderHp - 70 }, { status: "unsupported" }],
    skillResults: [{ ...result.skillResults[0], damage: 70, hpPercent: 16.1 }, result.skillResults[1]],
  }} />;
  const { rerender } = render(renderRail(71));
  const rows = screen.getByLabelText("技能结果");
  expect(rows).toHaveTextContent("余 1 HP");
  expect(rows.querySelectorAll(".skill-result-row__status")).toHaveLength(1);
  rerender(renderRail(70));
  expect(rows).toHaveTextContent("可击倒");
  rerender(renderRail(434));
  expect(rows.querySelector(".skill-result-row__status")).toBeNull();
  const frozen = { ...skill, negativeStatusSettlement: {
    freeze: { thresholdPercent: 10, lethal: true }, lethal: true, remainingHp: 1,
  } };
  rerender(<ResultRail result={{ ...result, mode: "four", defenderHp: 71, results: [frozen],
    skillResults: [{ ...frozen, id: "frost", name: "寒潮" }],
  }} />);
  expect(rows.querySelector(".skill-result-row__status").textContent).toBe("冻结击倒");
});

test("等级对比按当前技能展示双60基准，可展开且支持负变化", () => {
  const { rerender } = render(<ResultRail result={{ ...result, levelComparison: {
    status: "ready", attackerLevel: 80, defenderLevel: 99,
    baselineDamage: 420, currentDamage: 399, percent: -5,
  } }} />);
  const comparison = screen.getByLabelText("等级伤害对比");
  expect(comparison.querySelector("summary")).toHaveTextContent("80级 → 99级");
  expect(comparison.querySelector("summary")).toHaveTextContent("较双60级 -5%");
  fireEvent.click(comparison.querySelector("summary"));
  expect(comparison).toHaveTextContent("伤害：双60级 420 → 当前 399");
  expect(comparison.querySelectorAll("p")).toHaveLength(1);
  rerender(<ResultRail result={result} />);
  expect(screen.queryByLabelText("等级伤害对比")).not.toBeInTheDocument();
});

test("零伤害基准只展示前后伤害，不产生无限增伤", () => {
  render(<ResultRail result={{ ...result, levelComparison: {
    status: "zero-baseline", attackerLevel: 99, defenderLevel: 60,
    baselineDamage: 0, currentDamage: 399, percent: null,
  } }} />);
  const comparison = screen.getByLabelText("等级伤害对比");
  expect(comparison.querySelector("summary")).toHaveTextContent("较双60级 —");
  expect(comparison).toHaveTextContent("基准伤害为0，不计算百分比");
  expect(comparison).not.toHaveTextContent(/Infinity|NaN/);
});

test.each([
  ["burn", 240, "灼烧"], ["poison", 260, "中毒"],
  ["parasitism", 240, "寄生"], ["electrified", 450, "引电"],
])("%s 追加扣血与主数字、技能列表保持一致", (id, damage, label) => {
  const settlement = calculateNegativeStatusSettlement({
    enabled: true, defender: { maxHp: 1000, currentHp: 1000, types: [] },
    directDamage: 200, statuses: { [id]: 2 },
  });
  const primary = { status: "exact", totalDamage: 200, hpPercent: 20,
    negativeStatusSettlement: settlement };
  const { container } = render(<ResultRail result={{ ...result,
    defenderHp: 1000, defenderMaxHp: 1000, mode: "four", selectedResult: primary,
    skillResults: [{ ...primary, id: "skill", name: "测试技能" }],
  }} />);
  expect(screen.getByTestId("primary-damage")).toHaveTextContent(String(damage));
  expect(screen.getByLabelText("测试技能实际伤害")).toHaveTextContent(String(damage));
  expect(container.querySelector(".result-rail__percent")).toHaveTextContent(`${(damage / 10).toFixed(1)}%`);
  expect(container.querySelector(".result-rail__coverage-detail")).toHaveTextContent(label);
});

test.each([
  [372, [], true, true, 0],
  [360, [], true, false, 65],
  [372, ["冰"], true, false, 53],
  [372, [], false, false, 53],
])("寒潮%d伤害、属性%j、异常结算%s：主结论采用冻结击倒结果", (damage, types, enabled, lethal, remainingHp) => {
  const settlement = calculateNegativeStatusSettlement({
    enabled,
    defender: { maxHp: 425, currentHp: 425, types },
    directDamage: damage,
    applications: { freeze: 3 },
  });
  const { container } = render(<ResultRail result={{
    ...result,
    attackerName: "圣代甜甜（樱桃巧克力口味）",
    defenderName: "寂灭骨龙",
    defenderHp: 425,
    defenderMaxHp: 425,
    selectedSkillName: "寒潮",
    selectedResult: {
      status: "exact",
      totalDamage: damage,
      hpPercent: damage / 425 * 100,
      lethal: false,
      negativeStatusSettlement: settlement,
    },
  }} />);

  // 冻结提供斩杀条件，不能伪装为技能直接伤害。
  expect(screen.getByTestId("primary-damage")).toHaveTextContent(String(damage));
  const outcome = container.querySelector(".result-rail__lethal");
  if (lethal) {
    expect(outcome).toHaveTextContent("可击倒");
    expect(outcome).not.toHaveTextContent(/剩余|2 次可击倒/);
  } else {
    expect(outcome).toHaveTextContent(`剩余 ${remainingHp} HP`);
    if (enabled && types.length === 0) {
      expect(outcome).not.toHaveTextContent(/\d+ 次可击倒/);
    } else {
      expect(outcome).toHaveTextContent("2 次可击倒");
    }
  }
  const coverage = enabled && types.length === 0 ? 15 : 0;
  const expectedPercent = (damage / 425 * 100 + coverage).toFixed(1);
  expect(container.querySelector(".result-rail__percent"))
    .toHaveTextContent(`${expectedPercent}%`);
  if (coverage > 0) {
    expect(container.querySelector(".result-rail__percent"))
      .not.toHaveTextContent(/覆盖|HP/);
    expect(container.querySelector(".result-rail__coverage-detail"))
      .toHaveTextContent("冻结斩杀线 15%");
  }
});

test.each([
  [44, 2, [], true, "冻结斩杀线10%"],
  [400, 2, [], true, "冻结斩杀线10%"],
  [401, 2, [], true, "冻结击倒"],
  [44, 4, [], true, "冻结斩杀线20%"],
  [445, 2, [], true, null],
  [44, 0, [], true, null],
  [44, 2, ["冰"], true, null],
  [44, 2, [], false, null],
])("伤害%d、冻结%d层：结果行保留完整异常摘要及正确占比", (damage, freeze, types, enabled, label) => {
  const settlement = calculateNegativeStatusSettlement({
    enabled, defender: { maxHp: 445, currentHp: 445, types },
    directDamage: damage, statuses: { freeze },
  });
  render(<ResultRail result={{ ...result, mode: "four", skillResults: [{
    id: "stomp", name: "跺地", damage, hpPercent: damage / 445 * 100,
    negativeStatusSettlement: settlement,
  }] }} />);
  const row = within(screen.getByRole("region", { name: "技能结果" })).getByText("跺地").closest(".skill-result-row");
  expect(within(row).getByLabelText("跺地实际伤害")).toHaveTextContent(String(damage));
  const coverage = Number(settlement?.freeze?.thresholdPercent) || 0;
  expect(within(row).getByLabelText("跺地生命百分比"))
    .toHaveTextContent(`${(damage / 445 * 100 + coverage).toFixed(1)}%`);
  expect(row.querySelector(".skill-result-row__name")).toHaveTextContent(/^跺地$/);
  if (label) expect(row.querySelector(".skill-result-row__status")).toHaveTextContent(label);
  else expect(row.querySelector(".skill-result-row__status")).toBeNull();
  if (label !== "冻结击倒") expect(row).not.toHaveTextContent("冻结击倒");
});

test("keeps the exact damage and percent prominent", () => {
  render(<ResultRail onShare={vi.fn()} result={result} />);

  expect(screen.queryByText("技能直接伤害")).not.toBeInTheDocument();
  expect(screen.getByTestId("primary-damage")).toHaveTextContent("399");
  expect(screen.getByText("91.9% HP")).toBeVisible();
  expect(screen.getByText("91.9% HP")).not.toHaveAttribute("data-status", "非伤害技能不计算伤害");
  expect(screen.queryByText("技能2")).not.toBeInTheDocument();
  expect(screen.queryByText(/随机|范围|置信/)).not.toBeInTheDocument();
});

test("非伤害使用中性提示，条件不足不冒充非伤害", () => {
  const withReason = reason => ({ ...result, selectedResult: {
    status: "unsupported", totalDamage: null, hpPercent: null, reason,
  } });
  const { rerender } = render(<ResultRail result={withReason("非伤害技能不计算伤害")} />);
  expect(screen.getByText("非伤害技能")).toHaveAttribute("data-status", "非伤害技能不计算伤害");
  expect(screen.getByTestId("primary-damage")).toHaveTextContent("—");
  rerender(<ResultRail result={withReason("需要更多输入")} />);
  expect(screen.queryByText("非伤害技能")).toBeNull();
  expect(screen.getByText("待补充条件")).not.toHaveAttribute("data-status", "非伤害技能不计算伤害");
});

test("生效来源紧跟血条，无来源时不留下空行", () => {
  const { container, rerender } = render(<ResultRail result={result} />);
  expect(container.querySelector(".result-rail__gains")).toBeNull();
  rerender(<ResultRail result={{ ...result, selectedResult: { ...result.selectedResult, gainSummary: "折射×2 · 夺目" } }} />);
  expect(container.querySelector(".result-rail__active-conditions")).toHaveTextContent("增益来源折射×2 · 夺目");
  expect(container.querySelector(".damage-bar").nextElementSibling).not.toHaveClass("result-rail__gains");
  expect(container.querySelector(".result-rail__gains details")).toBeNull();
});

test("separates actual status damage from freeze threshold without ambiguous loss copy", () => {
  render(
    <ResultRail
      result={{
        ...result,
        selectedResult: {
          ...result.selectedResult,
          negativeStatusSettlement: {
            added: { burn: 2, freeze: 1, parasitism: 0, poison: 0 },
            breakdown: [
              {
                damage: 40,
                healing: 0,
                id: "burn",
                immune: false,
                label: "灼烧",
                stacks: 2,
              },
            ],
            combinedHpLoss: 434,
            directDamage: 399,
            freeze: {
              immune: false,
              label: "冻结",
              stacks: 1,
              thresholdPercent: 5,
            },
            lethal: true,
            maxHp: 434,
            outcome: "负面状态击倒",
            remainingHp: 0,
            skipped: null,
            stacks: { burn: 2, freeze: 1, parasitism: 0, poison: 0 },
            statusDamage: 40,
            actualStatusDamage: 35,
          },
        },
      }}
    />,
  );

  expect(screen.getByTestId("primary-damage")).toHaveTextContent("434");
  const settlement = screen.getByRole("region", { name: "负面状态结算" });
  expect(within(settlement).getByText("状态结算")).toBeVisible();
  expect(within(settlement).queryByText("实际追加 35 HP")).not.toBeInTheDocument();
  expect(within(settlement).getByText("灼烧 ×2")).toBeVisible();
  expect(within(settlement).getByText("9.2% · 40 HP")).toBeVisible();
  expect(within(settlement).getByText("冻结 ×1")).toBeVisible();
  expect(within(settlement).getByText("5% 斩杀线")).toBeVisible();
  expect(within(settlement).getByText("≤21 HP · 不额外扣血")).toBeVisible();
  expect(within(settlement).getByText("异常合计 40 HP")).toBeVisible();
  expect(within(settlement).getByText("仅剩 35 HP 可扣")).toBeVisible();
  expect(within(settlement).queryByText("回合结束")).not.toBeInTheDocument();
});

test("explains freeze-only settlement as a threshold instead of extra damage", () => {
  render(
    <ResultRail
      result={{
        ...result,
        defenderHp: 372,
        defenderMaxHp: 372,
        selectedResult: {
          ...result.selectedResult,
          hpPercent: 50.8,
          totalDamage: 189,
          negativeStatusSettlement: {
            actualStatusDamage: 0,
            added: { burn: 0, freeze: 1, parasitism: 0, poison: 0 },
            breakdown: [],
            combinedHpLoss: 189,
            directDamage: 189,
            freeze: {
              immune: false,
              lethal: false,
              stacks: 1,
              thresholdHp: 18,
              thresholdPercent: 5,
            },
            lethal: false,
            outcome: "剩余 183 HP",
            remainingHp: 183,
            skipped: null,
            stacks: { burn: 0, freeze: 1, parasitism: 0, poison: 0 },
            statusDamage: 0,
          },
        },
      }}
    />,
  );

  const settlement = screen.getByRole("region", { name: "负面状态结算" });
  expect(within(settlement).getByText("冻结 ×1")).toBeVisible();
  expect(within(settlement).getByText("5% 斩杀线")).toBeVisible();
  expect(within(settlement).getByText("≤18 HP · 不额外扣血")).toBeVisible();
  expect(within(settlement).queryByText(/追加|总伤害|合计损失|合计/)).not.toBeInTheDocument();
  expect(within(settlement).queryByRole("img")).not.toBeInTheDocument();
  expect(screen.getByRole("img", { name: "伤害 50.8% ＋ 冻结斩杀线 5%" })).toBeVisible();
});

test.each([["freeze", "冻结"], ["poison", "中毒"], ["parasitism", "寄生"], ["electrified", "引电"]])(
  "%s只显示本次结算，不显示下回合预估", (id, label) => {
    const input = { enabled: true, defender: { maxHp: 1000, currentHp: 1000, types: [] },
      directDamage: 100, statuses: { [id]: 3 } };
    const current = calculateNegativeStatusSettlement(input);
    current.turnPreview = { focusStatusIds: [id], repeated: true,
      next: calculateNegativeStatusSettlement({ ...input, directDamage: 0, statuses: { [id]: 6 } }) };
    render(<ResultRail result={{ ...result, selectedResult: { ...result.selectedResult,
      totalDamage: 100, hpPercent: 10, negativeStatusSettlement: current } }} />);
    const settlement = screen.getByRole("region", { name: "负面状态结算" });
    expect(within(settlement).getByText(new RegExp(`${label} ×${current.stacks[id]}`))).toBeVisible();
    expect(screen.queryByRole("region", { name: "回合状态预估" })).not.toBeInTheDocument();
  },
);

test("shows a compact current and next-turn preview only for burn, keeping other current statuses", () => {
  const phase = ({ added, damage, next, remaining, stacks }) => ({
    actualStatusDamage: damage,
    added: { burn: added, electrified: 0, freeze: 0, parasitism: 0, poison: 0 },
    breakdown: [{ damage, id: "burn", stacks: stacks.burn }],
    combinedHpLoss: damage,
    directDamage: 0,
    freeze: { stacks: 0, thresholdPercent: 0 },
    maxHp: 1000,
    nextStacks: { burn: next, electrified: 0, freeze: 0, parasitism: 0, poison: 0 },
    remainingHp: remaining,
    stacks: { ...stacks, electrified: 0, freeze: 0, parasitism: 0, poison: 0 },
    statusDamage: damage,
  });
  const current = phase({ added: 10, damage: 200, next: 5, remaining: 800, stacks: { burn: 10 } });
  current.turnPreview = {
    focusStatusIds: ["burn", "poison", "freeze"],
    next: phase({ added: 10, damage: 300, next: 7, remaining: 500, stacks: { burn: 15 } }),
    repeated: true,
  };
  current.freeze = { stacks: 3, thresholdPercent: 15, thresholdHp: 150 };
  current.stacks.poison = 2;
  current.breakdown.push({ damage: 40, id: "poison", stacks: 2 });
  current.actualStatusDamage += 40;
  current.turnPreview.next.stacks.poison = 4;
  current.turnPreview.next.breakdown.push({ damage: 80, id: "poison", stacks: 4 });
  current.turnPreview.next.actualStatusDamage += 80;

  render(
    <ResultRail
      result={{
        ...result,
        selectedSkillName: "引燃",
        selectedResult: {
          ...result.selectedResult,
          hpPercent: 0,
          statusOnly: true,
          totalDamage: 0,
          negativeStatusSettlement: current,
        },
      }}
    />,
  );

  const preview = screen.getByRole("region", { name: "回合状态预估" });
  expect(within(preview).getByText("本回合")).toBeVisible();
  expect(within(preview).getByText("灼烧 ×10")).toBeVisible();
  expect(within(preview).getByText("20.0% · 200 HP")).toBeVisible();
  expect(within(preview).getByText("下回合")).toBeVisible();
  expect(within(preview).getByText("续用")).toBeVisible();
  expect(within(preview).getByText("灼烧 ×15")).toBeVisible();
  expect(within(preview).getByText("30.0% · 300 HP")).toBeVisible();
  expect(within(preview).queryByText(/不续|再用引燃/)).not.toBeInTheDocument();
  expect(preview).not.toHaveTextContent(/冻结|中毒/);
  expect(screen.getByText("中毒 ×2")).toBeVisible();
  expect(screen.getByText("冻结 ×3")).toBeVisible();
});

test.each([
  [12, 413, false],
  [3, 0, true],
])("纯异常实扣%d HP时保留主数字与剩余HP／击倒结论", (damage, remainingHp, lethal) => {
  const { container } = render(<ResultRail result={{
    ...result,
    selectedSkillName: "打喷嚏",
    selectedResult: {
      status: "exact", statusOnly: true, totalDamage: 0, hpPercent: 0,
      negativeStatusSettlement: {
        actualStatusDamage: damage, statusDamage: 12, directDamage: 0,
        breakdown: [{ id: "poison", stacks: 2, damage: 12 }],
        maxHp: 425, remainingHp, lethal,
        freeze: { stacks: 5, thresholdPercent: 25, lethal },
      },
    },
  }} />);
  expect(screen.getByTestId("primary-damage")).toHaveTextContent(String(damage));
  expect(container.querySelector(".result-rail__primary")).toHaveTextContent("本次合计伤害");
  const outcomes = container.querySelectorAll(".result-rail__lethal");
  expect(outcomes).toHaveLength(1);
  expect(outcomes[0]).toHaveTextContent(lethal ? "本次可击倒 · 异常结算" : `剩余 ${remainingHp} HP`);
  expect(container.querySelector(".result-rail__ko-hint")).toBeNull();
});

test("keeps a status-only result readable when negative settlement is enabled", () => {
  render(
    <ResultRail
      result={{
        ...result,
        mode: "four",
        selectedSkillName: "打喷嚏",
        skillResults: [
          {
            id: "sneeze",
            name: "打喷嚏",
            damage: 0,
            hpPercent: 0,
            selected: true,
            statusOnly: true,
            negativeStatusSettlement: {
              added: { freeze: 3 },
              freeze: { stacks: 3, thresholdPercent: 15 },
            },
          },
        ],
        selectedResult: {
          hpPercent: 0,
          lethal: false,
          status: "exact",
          statusOnly: true,
          totalDamage: 0,
          negativeStatusSettlement: {
            actualStatusDamage: 0,
            added: { burn: 0, freeze: 3, parasitism: 0, poison: 0 },
            breakdown: [],
            combinedHpLoss: 0,
            directDamage: 0,
            freeze: {
              immune: false,
              stacks: 3,
              thresholdPercent: 15,
            },
            lethal: false,
            maxHp: 434,
            outcome: "剩余 434 HP",
            remainingHp: 434,
            skipped: null,
            stacks: { burn: 0, freeze: 3, parasitism: 0, poison: 0 },
            statusDamage: 0,
          },
        },
      }}
    />,
  );

  expect(screen.queryByTestId("primary-damage")).not.toBeInTheDocument();
  expect(screen.queryByText("0.0% HP")).not.toBeInTheDocument();
  expect(screen.queryByRole("img", { name: "伤害占最大生命 0.0%" })).not.toBeInTheDocument();
  expect(screen.queryByText("无直接伤害")).not.toBeInTheDocument();
  const settlement = screen.getByRole("region", { name: "负面状态结算" });
  expect(within(settlement).getByText("冻结 ×3")).toBeVisible();
  expect(within(settlement).getByText("15% 斩杀线")).toBeVisible();
  expect(within(settlement).getByText("≤65 HP · 不额外扣血")).toBeVisible();
  expect(within(settlement).queryByText(/合计/)).not.toBeInTheDocument();
  const results = screen.getByRole("region", { name: "技能结果" });
  const row = within(results).getByText("打喷嚏").closest(".skill-result-row");
  expect(within(row).getByLabelText("打喷嚏实际伤害"))
    .toHaveTextContent("—");
  expect(within(row).getByLabelText("打喷嚏生命百分比"))
    .toHaveTextContent("15.0%");
  expect(within(row).queryByText("0.0%")).not.toBeInTheDocument();
});

test("restores complete status summaries below skill names while preserving settled results", () => {
  render(
    <ResultRail
      result={{
        ...result,
        mode: "four",
        skillResults: [
          {
            id: "burn",
            name: "易燃物质",
            damage: 50,
            hpPercent: 11.5,
            negativeStatusSettlement: {
              added: { burn: 4, freeze: 0, parasitism: 0, poison: 0 },
              actualStatusDamage: 80,
              breakdown: [{ damage: 80, id: "burn", stacks: 4 }],
              maxHp: 434,
              statusDamage: 80,
              freeze: { stacks: 0, thresholdPercent: 0 },
              outcome: "剩余 304 HP",
            },
          },
        ],
      }}
    />,
  );

  const row = screen.getByText("易燃物质").closest(".skill-result-row");
  expect(row.querySelector(".skill-result-row__name")).toHaveTextContent(/^易燃物质$/);
  expect(within(row).getByText("灼烧×4")).toBeVisible();
  expect(within(row).getByLabelText("易燃物质实际伤害")).toHaveTextContent("130");
});

test("uses distinct visual identities for all five negative states", () => {
  render(
    <ResultRail
      result={{
        ...result,
        selectedResult: {
          ...result.selectedResult,
          negativeStatusSettlement: {
            added: { burn: 1, electrified: 1, freeze: 1, parasitism: 1, poison: 1 },
            breakdown: [
              { damage: 8, id: "burn", label: "灼烧", stacks: 1 },
              { damage: 12, id: "poison", label: "中毒", stacks: 1 },
              { damage: 6, healing: 6, id: "parasitism", label: "寄生", stacks: 1 },
              { damage: 108, id: "electrified", label: "引电", stacks: 2, triggered: true },
            ],
            combinedHpLoss: 434,
            directDamage: 399,
            freeze: { immune: false, stacks: 1, thresholdPercent: 5 },
            outcome: "负面状态击倒",
            statusDamage: 134,
            totalHealing: 6,
          },
        },
      }}
    />,
  );

  const settlement = screen.getByRole("region", { name: "负面状态结算" });
  for (const id of ["burn", "poison", "parasitism", "freeze", "electrified"]) {
    expect(settlement.querySelector(`[data-status="${id}"]`)).toBeTruthy();
  }
  expect(within(settlement).getByText("来源回复")).toBeVisible();
  expect(within(settlement).getByText("+6 HP")).toBeVisible();
  expect(within(settlement).getByText("引电 ×2 · 已触发")).toBeVisible();
});

test("explains a repeated choice skill as two independently calculated passes", () => {
  render(
    <ResultRail
      result={{
        ...result,
        mode: "four",
        selectedResult: {
          ...result.selectedResult,
          choiceTraitSequence: {
            executions: [
              { damage: 140, label: "第一段", power: 140 },
              { damage: 70, label: "第二段", power: 70 },
            ],
            text: "有求必应：第一段 140 + 第二段 70 = 210",
            traitName: "有求必应",
          },
          totalDamage: 210,
        },
      }}
    />,
  );

  expect(
    screen.getByRole("status", { name: "选择特性结算" }),
  ).toHaveTextContent("有求必应：第一段 140 + 第二段 70 = 210");
});

test("shows attacker and defender mark settlements separately", () => {
  render(
    <ResultRail
      result={{
        ...result,
        selectedResult: {
          ...result.selectedResult,
          markSettlements: [
            {
              markId: "tailwind",
              side: "attacker",
              stacks: 2,
              status: "applied",
              text: "风起 ×2 技能威力 +40%",
            },
            {
              damage: 35,
              markId: "starfall",
              side: "defender",
              stacks: 3,
              status: "applied",
              text: "星陨 ×3 +35 伤害",
            },
          ],
        },
      }}
    />,
  );

  const marks = screen.getByRole("region", { name: "印记结算" });
  expect(within(marks).getByText("进攻方")).toBeVisible();
  expect(within(marks).getByText("风起 ×2 技能威力 +40%")).toBeVisible();
  expect(within(marks).getByText("防御方")).toBeVisible();
  expect(within(marks).getByText("星陨 ×3 +35 伤害")).toBeVisible();
});

test("shows a concise reassembly damage note in the settlement rail", () => {
  render(
    <ResultRail
      result={{
        ...result,
        selectedResult: {
          ...result.selectedResult,
          markSettlements: [
            {
              damage: 117,
              markId: "reassembly",
              side: "attacker",
              stacks: 3,
              status: "applied",
              text: "重组（应对防御）：追加 300% 幻系伤害 117",
            },
          ],
        },
      }}
    />,
  );

  const marks = screen.getByRole("region", { name: "印记结算" });
  expect(within(marks).getByText("重组（应对防御）：追加 300% 幻系伤害 117"))
    .toBeVisible();
});

test("shows Beast Flower bloodline settlements without pretending they are marks", () => {
  render(
    <ResultRail
      result={{
        ...result,
        selectedResult: {
          ...result.selectedResult,
          traitSettlements: [
            {
              traitId: "trait_beast_flower",
              bloodlineType: "normal",
              side: "attacker",
              status: "applied",
              text: "普通血脉｜技能威力 +40",
            },
            {
              traitId: "trait_beast_flower",
              bloodlineType: "fire",
              side: "defender",
              status: "recorded",
              text: "火系血脉｜灼烧 ×6 · 本次伤害不追加",
            },
          ],
        },
      }}
    />,
  );

  const settlements = screen.getByRole("region", { name: "特性结算" });
  expect(within(settlements).getByText("普通血脉｜技能威力 +40")).toBeVisible();
  expect(within(settlements).getByText("火系血脉｜灼烧 ×6 · 本次伤害不追加")).toBeVisible();
  expect(screen.queryByRole("region", { name: "印记结算" })).not.toBeInTheDocument();
});

test("shows Baron Greed ten-hit details without truncating the whole-skill gain", () => {
  render(
    <ResultRail
      result={{
        ...result,
        selectedResult: {
          ...result.selectedResult,
          traitSettlements: [
            {
              attackPercentAdd: 80,
              hitDamages: [100, 101, 102, 103, 104, 105, 106, 107, 108, 109],
              kind: "baron-greed",
              lifestealPercent: 50,
              lines: [
                "逐击 100/101/102/103/104/105/106/107/108/109",
                "吸血50% · 溢出200 · 本次加攻+80%",
              ],
              overflowHealing: 200,
              side: "attacker",
              status: "applied",
              text: "legacy fallback",
              traitId: "reviewed-trait:baron-greed-v2",
            },
          ],
        },
      }}
    />,
  );

  const settlements = screen.getByRole("region", { name: "特性结算" });
  expect(within(settlements).getByText("贪得无厌")).toBeVisible();
  expect(within(settlements).getByText(
    "逐击 100/101/102/103/104/105/106/107/108/109",
  )).toBeVisible();
  expect(within(settlements).getByText("吸血50% · 溢出200 · 本次加攻+80%"))
    .toBeVisible();
  expect(within(settlements).queryByText("legacy fallback")).not.toBeInTheDocument();
});

test("keeps the result visible while naming an unapplied trait", () => {
  render(
    <ResultRail
      result={{
        ...result,
        selectedResult: {
          ...result.selectedResult,
          warnings: ["未计入特性：未验证特性"],
        },
      }}
    />,
  );

  expect(screen.getByTestId("primary-damage")).toHaveTextContent("399");
  expect(screen.getByText("未计入特性：未验证特性")).toBeVisible();
});

test("keeps the four-skill comparison visible in four-skill mode", () => {
  render(
    <ResultRail
      onShare={vi.fn()}
      result={{
        ...result,
        mode: "four",
        skillResults: [
          { id: "safe", name: "感电", damage: 78, hpPercent: 17.9 },
          { id: "warning-low", name: "超导", damage: 123, hpPercent: 28.3 },
          { id: "warning-high", name: "影袭", damage: 217, hpPercent: 50 },
          { id: "danger", name: "追打", damage: 545, hpPercent: 125.6 },
        ],
      }}
    />,
  );

  const skillResults = screen.getByRole("region", { name: "技能结果" });
  expect(within(skillResults).getByText("17.9%").closest(".skill-result-row"))
    .toHaveAttribute("data-tone", "safe");
  expect(within(skillResults).getByText("28.3%").closest(".skill-result-row"))
    .toHaveAttribute("data-tone", "warning");
  expect(within(skillResults).getByText("50.0%").closest(".skill-result-row"))
    .toHaveAttribute("data-tone", "warning");
  expect(within(skillResults).getByText("125.6%").closest(".skill-result-row"))
    .toHaveAttribute("data-tone", "danger");
  expect(within(skillResults).getByLabelText("追打实际伤害"))
    .toHaveTextContent("545");
});

test("shows actual damage and HP columns without inventing unavailable values", () => {
  render(
    <ResultRail
      result={{
        ...result,
        mode: "four",
        skillResults: [
          { id: "exact", name: "精准打击", damage: 1234, hpPercent: 87.6 },
          { id: "pending", name: "参数待补", damage: null, hpPercent: null },
          {
            id: "status",
            name: "状态技能",
            damage: 0,
            hpPercent: 0,
            statusOnly: true,
            negativeStatusSettlement: {
              actualStatusDamage: 40,
              maxHp: 400,
            },
          },
        ],
        traitResult: {
          damage: 54,
          hpPercent: 12.5,
          name: "刺肤",
        },
      }}
    />,
  );

  const list = screen.getByRole("region", { name: "技能结果" });
  expect(within(list).getByText("伤害")).toBeVisible();
  expect(within(list).getByText("占比")).toBeVisible();
  expect(within(list).getByLabelText("精准打击实际伤害")).toHaveTextContent("1234");
  expect(within(list).getByLabelText("精准打击生命百分比")).toHaveTextContent("87.6%");
  expect(within(list).getByLabelText("参数待补实际伤害")).toHaveTextContent("—");
  expect(within(list).getByLabelText("参数待补生命百分比")).toHaveTextContent("—");
  expect(within(list).getByLabelText("状态技能实际伤害")).toHaveTextContent("40");
  expect(within(list).getByLabelText("状态技能生命百分比")).toHaveTextContent("10.0%");
  expect(within(list).getByLabelText("刺肤实际伤害")).toHaveTextContent("54");
  expect(within(list).getByLabelText("刺肤生命百分比")).toHaveTextContent("12.5%");
});

test("keeps the calculation-process entry out of the result rail", () => {
  render(<ResultRail result={{ ...result, mode: "four" }} />);

  expect(screen.queryByRole("button", { name: "查看当前技能计算过程" }))
    .not.toBeInTheDocument();
});

test("places active advanced conditions after the skill list without a process entry", async () => {
  const user = userEvent.setup();
  const onAdvancedOptionsOpen = vi.fn();
  const { rerender } = render(
    <ResultRail
      activeAdvancedConditions={["雨天", "减伤 20%", "最终倍率 ×1.25"]}
      onAdvancedOptionsOpen={onAdvancedOptionsOpen}
      result={{ ...result, mode: "four", skillResults: [] }}
    />,
  );

  const skillList = screen.getByRole("region", { name: "技能结果" });
  const summary = screen.getByRole("region", {
    name: "当前非默认高级条件",
  });
  expect(within(summary).getByText("计算条件")).toBeVisible();
  expect(summary).toHaveTextContent("雨天 · 减伤 20% · 最终倍率 ×1.25");
  expect(skillList.compareDocumentPosition(summary))
    .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  expect(screen.queryByRole("button", { name: "查看当前技能计算过程" }))
    .not.toBeInTheDocument();

  await user.click(within(summary).getByRole("button", { name: "调整" }));
  expect(onAdvancedOptionsOpen).toHaveBeenCalledOnce();

  rerender(
    <ResultRail
      activeAdvancedConditions={[]}
      onAdvancedOptionsOpen={onAdvancedOptionsOpen}
      result={{ ...result, mode: "four", skillResults: [] }}
    />,
  );
  expect(screen.queryByRole("region", {
    name: "当前非默认高级条件",
  })).not.toBeInTheDocument();
});

test("shows direct trait damage as a separate selected result above skills", () => {
  render(
    <ResultRail
      result={{
        ...result,
        mode: "four",
        selectedSkillName: "刺肤",
        selectedResult: {
          hpPercent: 12.5,
          lethal: false,
          status: "exact",
          totalDamage: 54,
        },
        traitResult: {
          damage: 54,
          hpPercent: 12.5,
          name: "刺肤",
          selected: true,
        },
      }}
    />,
  );

  const list = screen.getByRole("region", { name: "技能结果" });
  const trait = within(list).getByText("特性造成伤害").closest(".skill-result-row");
  expect(trait).toHaveClass("is-selected");
  expect(within(trait).getByText("12.5%")).toBeVisible();
  expect(within(trait).getByText("刺肤")).toBeVisible();
  expect(within(trait).getByText("特性")).toBeVisible();
});

test("shows bloodline true damage separately and lets the user select it", async () => {
  const user = userEvent.setup();
  const onBloodlineResultFocus = vi.fn();
  render(
    <ResultRail
      onBloodlineResultFocus={onBloodlineResultFocus}
      result={{
        ...result,
        bloodlineResult: {
          damage: 108,
          hpPercent: 24.9,
          name: "戏耍·光合治愈",
          selected: false,
        },
        mode: "four",
      }}
    />,
  );

  const row = screen.getByRole("button", {
    name: "查看戏耍·光合治愈伤害",
  });
  expect(within(row).getByText("24.9%")).toBeVisible();
  await user.click(row);
  expect(onBloodlineResultFocus).toHaveBeenCalledTimes(1);
});

test("does not expose formula, share, or developer provenance in the result rail", () => {
  render(<ResultRail onShare={vi.fn()} result={result} />);

  expect(screen.queryByRole("button", { name: "公式" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "分享" })).not.toBeInTheDocument();
  expect(screen.queryByText("数据依据")).not.toBeInTheDocument();
  expect(screen.queryByText("S3 属性表")).not.toBeInTheDocument();
});

test("can switch the calculation direction from the always-visible rail", async () => {
  const user = userEvent.setup();
  const onDirectionToggle = vi.fn();
  render(
    <ResultRail
      onDirectionToggle={onDirectionToggle}
      onShare={vi.fn()}
      result={result}
    />,
  );

  const directionButton = screen.getByRole("button", {
    name: "切换计算方向",
  });
  expect(directionButton).toHaveAttribute("title", "切换计算方向");
  await user.click(directionButton);
  expect(onDirectionToggle).toHaveBeenCalledOnce();
});

test("edits the defender current HP without leaving the result rail", async () => {
  const user = userEvent.setup();
  const onCurrentHpChange = vi.fn();
  render(
    <ResultRail
      onCurrentHpChange={onCurrentHpChange}
      onShare={vi.fn()}
      result={result}
    />,
  );

  const currentHp = screen.getByRole("spinbutton", {
    name: "防御方当前生命",
  });
  expect(currentHp).toHaveValue(434);
  expect(screen.getByText("/ 434")).toBeVisible();

  fireEvent.change(currentHp, { target: { value: "200" } });
  expect(onCurrentHpChange).toHaveBeenLastCalledWith(200);

  await user.click(screen.getByRole("button", { name: "恢复满血" }));
  expect(onCurrentHpChange).toHaveBeenLastCalledWith(434);
});

test.each(["hp", "percent"])("恢复满血同步 %s 输入和百分比状态", async (mode) => {
  const user = userEvent.setup();
  function ControlledRail() {
    const [hp, setHp] = useState(result.defenderMaxHp);
    const [percent, setPercent] = useState(100);
    return <ResultRail
      result={{ ...result, defenderHp: hp, defenderHpPercent: percent }}
      onCurrentHpChange={setHp}
      onCurrentHpPercentChange={setPercent}
    />;
  }
  render(<ControlledRail />);
  expect(screen.getByRole("button", { name: "按当前值输入" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "按百分比输入" })).toHaveAttribute("aria-pressed", "false");
  if (mode === "percent") {
    await user.click(screen.getByRole("button", { name: "按百分比输入" }));
  }
  const input = screen.getByRole("spinbutton", {
    name: mode === "percent" ? "防御方生命百分比" : "防御方当前生命",
  });
  expect(screen.getByRole("button", { name: mode === "percent" ? "按百分比输入" : "按当前值输入" })).toHaveAttribute("aria-pressed", "true");
  for (const finish of ["blur", "enter"]) {
    fireEvent.change(input, { target: { value: "9999" } });
    expect(input).toHaveValue(9999);
    if (finish === "blur") fireEvent.blur(input);
    else fireEvent.keyDown(input, { key: "Enter" });
    expect(input).toHaveValue(mode === "percent" ? 100 : result.defenderMaxHp);
  }
  fireEvent.change(input, { target: { value: "-10" } });
  fireEvent.blur(input);
  expect(input).toHaveValue(0);
  fireEvent.change(input, { target: { value: "" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(input).toHaveValue(0);
  await user.clear(input);
  await user.type(input, "90");
  expect(input).toHaveValue(90);
  await user.click(screen.getByRole("button", { name: "恢复满血" }));
  expect(input).toHaveValue(mode === "percent" ? 100 : result.defenderMaxHp);
  await user.click(screen.getByRole("button", {
    name: mode === "percent" ? "按当前值输入" : "按百分比输入",
  }));
  expect(screen.getByRole("spinbutton", {
    name: mode === "percent" ? "防御方当前生命" : "防御方生命百分比",
  })).toHaveValue(mode === "percent" ? result.defenderMaxHp : 100);
});

test("switches target HP to percentage input without committing an empty draft", async () => {
  const user = userEvent.setup();
  const onCurrentHpChange = vi.fn();
  render(
    <ResultRail
      onCurrentHpChange={onCurrentHpChange}
      result={result}
    />,
  );

  await user.click(screen.getByRole("button", { name: "按百分比输入" }));
  const percent = screen.getByRole("spinbutton", {
    name: "防御方生命百分比",
  });
  expect(percent).toHaveValue(100);

  await user.clear(percent);
  expect(onCurrentHpChange).not.toHaveBeenCalled();
  await user.type(percent, "50");
  expect(onCurrentHpChange).toHaveBeenLastCalledWith(217);
});

test("does not invent a number when a dynamic rule still needs input", () => {
  render(
    <ResultRail
      onShare={vi.fn()}
      result={{
        ...result,
        selectedResult: {
          formulaSteps: [],
          hpPercent: null,
          lethal: false,
          reason: "需要输入当前能量",
          status: "needs_input",
          totalDamage: null,
        },
      }}
    />,
  );

  expect(screen.getByTestId("primary-damage")).toHaveTextContent("—");
  expect(screen.getByText("需要输入当前能量")).toBeVisible();
  expect(screen.queryByText(/NaN|0.0% HP/)).not.toBeInTheDocument();
});

test("renders icon-based type analysis only when the display setting is enabled", () => {
  const typeAnalysis = {
    subjectName: "测试精灵",
    defense: {
      weaknesses: [{ type: "草", multiplier: 2 }],
      resistances: [{ type: "火", multiplier: 0.5 }],
    },
    offense: {
      coverage: [{ type: "水", multiplier: 2 }],
      blindSpots: [{ type: "龙", multiplier: 0.5 }],
    },
  };
  const { rerender } = render(
    <ResultRail result={{ ...result, typeAnalysis }} showTypeCoverage={false} />,
  );
  expect(screen.queryByRole("region", { name: "属性分析" })).not.toBeInTheDocument();

  rerender(
    <ResultRail result={{ ...result, typeAnalysis }} showTypeCoverage />,
  );
  const panel = screen.getByRole("region", { name: "属性分析" });
  expect(within(panel).getByText("测试精灵 · 自身防御面")).toBeVisible();
  expect(within(panel).getByText("四技能进攻面")).toBeVisible();
  expect(within(panel).getByRole("img", { name: "草" })).toBeVisible();
  expect(within(panel).getByLabelText("草 2倍")).toBeVisible();
  expect(within(panel).getByText("盲点")).toBeVisible();
});


test("Japanese result skill names retain skill terminology when weather uses a different translation", () => {
  render(<LocaleProvider locale="ja"><ResultRail result={{ ...result, mode: "four", selectedSkillName: "暴风雪",
    skillResults: [{ id: "blizzard", name: "暴风雪", damage: 399, hpPercent: 91.9, selected: true }] }} /></LocaleProvider>);
  expect(screen.getAllByText("雪あらし")).toHaveLength(2);
  expect(screen.queryByText("吹雪")).not.toBeInTheDocument();
  expect(screen.getByTestId("primary-damage")).toHaveTextContent("399");
});
