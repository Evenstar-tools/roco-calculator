import { LocaleProvider } from "../../src/i18n/LocaleContext.jsx";
import { RuntimeProvider } from "../../src/runtime/RuntimeContext.jsx";
import { translateCalculatorText, clearMissingCalculatorTexts, getMissingCalculatorTexts } from "../../src/i18n/calculator-text.js";
import globalSnapshot from "../../data/snapshots/global/s3-midseason.json";
import { getGlobalEntityText } from "../../src/runtime/global-entity-localization.js";
import {
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import {
  AdvancedOptions,
  buildFormulaAudit,
  FormulaAudit,
} from "../../src/components/AdvancedOptions.jsx";
import {
  CompactFourSkillEditor,
  CompactSingleSkillEditor,
} from "../../src/components/CompactSkillEditor.jsx";
import { CompactConditionDialog } from "../../src/components/CompactConditions.jsx";
import { getSkillSlotConditions } from "../../src/components/skill-condition-inputs.js";
import { FourSkillEditor } from "../../src/components/FourSkillEditor.jsx";
import { SkillPicker } from "../../src/components/SkillPicker.jsx";
import {
  getTraitAutomaticStack,
  getTraitEffectInputs,
} from "../../src/domain/trait-effects.js";
import {
  describeResolution,
  dynamicInputsForSkill,
  dynamicInputValue,
  SingleSkillEditor,
  TraitInputs,
} from "../../src/components/SingleSkillEditor.jsx";
import snapshot from "../../data/snapshots/current.json";
import { getSkillEffectInputs } from "../../src/domain/skill-effects.js";
import { calculateNegativeStatusSettlement } from "../../src/domain/negative-status.js";
import { buildRefractionHint } from "../../src/domain/refraction.js";

function CompactConditionsHarness({ children }) {
  const [opened, setOpened] = useState(null);
  return <>
    {children((model, anchor) => setOpened({ model, anchor }), opened?.model.key)}
    {opened ? <CompactConditionDialog model={opened.model} anchor={opened.anchor} onClose={() => setOpened(null)} /> : null}
  </>;
}

function compactConditionModel(skill, result, triggerLabel, selectedSkills = [skill]) {
  return {
    key: triggerLabel, title: `${skill.name}条件`, triggerLabel,
    inputs: getSkillSlotConditions({ selected: skill, result, selectedSkills }).dynamicInputs,
    context: skill.slotContext ?? {}, onChange: vi.fn(), result, description: skill.description,
  };
}

test.each(["鸩毒", "以毒攻毒", "腐化", "不可接触"])("%s 的中毒条件可手动输入且支持 99 层", (name) => {
  const skill = snapshot.skills.find((entry) => entry.name === name);
  for (const enabled of [false, true]) {
    expect(dynamicInputsForSkill(skill, { includeStatusEffects: true, includeNegativeStatusEffects: enabled }))
      .toContainEqual(expect.objectContaining({ type: "number", max: 99, contextKey: expect.stringMatching(/poisonStacks|enemyPoisonStacks/) }));
  }
});

test("收起高级选项仅显示非默认配置，最多两项并保留完整说明", () => {
  const { rerender } = render(<AdvancedOptions finalMultiplier={1} reductionPercent={0} />);
  const toggle = screen.getByRole("button", { name: "高级选项" });
  expect(toggle.querySelector("small")).toBeNull();
  rerender(<AdvancedOptions finalMultiplier={1} weather="rain" />);
  expect(toggle.querySelector("small")).toHaveTextContent(/^雨天$/);
  rerender(<AdvancedOptions finalMultiplier={1.5} weather="rain" reductionPercent={20} marks={{ attacker: { positive: { id: "tailwind", stacks: 2 } } }} />);
  expect(toggle.querySelector("small")).toHaveTextContent(/^雨天 · 减伤 20% \+2$/);
  expect(toggle).toHaveAttribute("aria-description", expect.stringContaining("是否生效以计算结果为准"));
  expect(toggle.querySelector("small").title).toContain("2层");
  fireEvent.click(toggle);
  expect(toggle.querySelector("small")).toBeNull();
});

test("已关闭的负面状态不计入摘要，启用后带双方与层数", () => {
  const props = { negativeStatuses: { defender: { poison: 2 } } };
  const { rerender } = render(<AdvancedOptions {...props} />);
  const toggle = screen.getByRole("button", { name: "高级选项" });
  expect(toggle.querySelector("small")).toBeNull();
  rerender(<AdvancedOptions {...props} negativeStatusEnabled />);
  expect(toggle.querySelector("small")).toHaveTextContent("防御中毒 2层");
  rerender(<AdvancedOptions finalMultiplier="1" rainTurns={2} bloodlineMagicId="photosynthetic-healing" />);
  expect(toggle.querySelector("small")).toHaveTextContent("雨天 · 光合治愈（未使用）");
});

const skills = [
  {
    basePower: 80,
    category: "physical",
    cost: 1,
    id: "wind-impact",
    name: "风力冲击",
    type: "翼",
  },
  {
    basePower: 60,
    category: "magical",
    cost: 1,
    id: "water-bomb",
    name: "水之波纹",
    searchText: "水之波纹|shuizhibowen|szbw",
    type: "水",
  },
];

test("单技能位置控件持续显示，向心力加成不会标成未触发", () => {
  render(<SingleSkillEditor
    hitCount={1} selectedSkill={skills[0]} skills={skills}
    traitContext={{ skillPosition: 1 }}
    result={{ status: "exact", inputs: [{ key: "skillPosition", label: "技能位置", type: "number", min: 1, max: 4 }], formulaSteps: [{ label: "向心力", after: 30 }] }}
    onHitCountChange={vi.fn()} onSkillSelect={vi.fn()} />);
  expect(screen.getByRole("spinbutton", { name: "技能位置" })).toHaveValue(1);
  expect(screen.getByText("向心力：威力 +30")).toBeVisible();
  expect(screen.queryByText("当前条件未触发加成")).not.toBeInTheDocument();
});

test.each(["single", "four"])("齿轮扭矩在%s技能界面可调至20次以上，保留0下限", (mode) => {
  const torque = snapshot.skills.find(({ name }) => name === "齿轮扭矩");
  const id = "skill.positionChangeCount.30de2dc0";
  const onChange = vi.fn();
  const context = { [id]: 20 };
  render(mode === "single" ? (
    <SingleSkillEditor selectedSkill={torque} skills={[torque]} hitCount={1}
      traitContext={context} onTraitContextChange={onChange} />
  ) : (
    <FourSkillEditor attackerName="攻击方" defenderName="防御方"
      attackerSkills={[{ ...torque, slotContext: context }, null, null, null]}
      defenderSkills={[null, null, null, null]} skills={[torque]}
      onSkillContextChange={onChange} onSkillSelect={vi.fn()} />
  ));
  const input = screen.getByRole("spinbutton", {
    name: mode === "single" ? "位置变化次数" : "攻击方技能1位置变化次数",
  });
  expect(input).not.toHaveAttribute("max");
  expect(input).toHaveAttribute("min", "0");
  expect(input).toHaveValue(20);
  input.stepUp();
  expect(input).toHaveValue(21);
  input.stepUp();
  expect(input).toHaveValue(22);
  input.stepDown();
  expect(input).toHaveValue(21);
  for (const value of [22, 100, -1]) {
    fireEvent.change(input, { target: { value: String(value) } });
    expect(onChange).toHaveBeenLastCalledWith(
      ...(mode === "four" ? ["attacker", 0] : []), id, Math.max(0, value),
    );
  }
});

test("传感器反复恢复默认仍显示按槽位计算的 3 连击", () => {
  const sensor = snapshot.skills.find(({ name }) => name === "传感器");
  const onHitCountChange = vi.fn();
  render(<SingleSkillEditor hitCount={3} selectedSkill={sensor} skills={[sensor]}
    result={{ status: "exact", automaticHitCount: 3 }}
    onHitCountChange={onHitCountChange} onSkillSelect={vi.fn()} />);
  fireEvent.click(screen.getByText("手动调整"));
  fireEvent.click(screen.getByRole("button", { name: "恢复默认", exact: true }));
  fireEvent.click(screen.getByRole("button", { name: "恢复默认", exact: true }));
  expect(onHitCountChange).toHaveBeenLastCalledWith(3, { reset: true });
  expect(screen.getByRole("spinbutton", { name: "连击次数", exact: true })).toHaveValue(3);
});

test("传感器位置控件显示当前槽位，连击显示计算结果", () => {
  const sensor = snapshot.skills.find(({ name }) => name === "传感器");
  render(<FourSkillEditor
    attackerName="声波缇塔"
    attackerSkills={[sensor, sensor, sensor, { ...sensor, slotContext: { skillPosition: 1 } }]}
    attackerResults={[3, 2, 3, 3].map((hitCount) => ({ hitCount }))}
    defenderSkills={[null, null, null, null]}
    onSkillSelect={vi.fn()}
    skills={[sensor]}
  />);
  [1, 2, 3, 1].forEach((position, index) => {
    expect(screen.getByRole("spinbutton", { name: `攻击方技能${index + 1}技能位置` }))
      .toHaveValue(position);
    expect(screen.getByRole("spinbutton", { name: `攻击方技能${index + 1}连击次数` }))
      .toHaveValue([3, 2, 3, 3][index]);
  });
});

test("精简单技能保留简短累计状态，条件层可查看下次预览", () => {
  const result = { status: "exact", totalDamage: 80, hpPercent: 20,
    usageSummary: { count: 2, powerGain: 20, hitCountGain: 2, currentEffects: ["威力 +20"], nextHint: "本次可得：威力+10" } };
  const model = compactConditionModel(skills[0], result, "当前技能条件");
  render(<CompactConditionsHarness>{(onOpen, openKey) => <CompactSingleSkillEditor
    attackName="攻击方" defenseName="防御方" skills={skills} selectedSkill={skills[0]} onSkillSelect={vi.fn()}
    result={result} conditionModel={model} onOpenConditions={onOpen} openConditionKey={openKey} />}</CompactConditionsHarness>);
  expect(screen.getByText(/已用 2 次.*威力\+20.*连击\+2/)).toBeVisible();
  expect(screen.getByRole("status")).toHaveTextContent("80");
  expect(screen.queryByText("本次可得：威力+10")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "当前技能条件" }));
  expect(within(screen.getByRole("dialog", { name: "风力冲击条件" })).getByText("本次可得：威力+10")).toBeVisible();
});

test("手动连击加减和恢复默认沿用现有回调，默认保留自动增益", () => {
  const onHitCountChange = vi.fn();
  render(<SingleSkillEditor skills={skills} selectedSkill={{ ...skills[0], description: "造成物伤，3连击。" }} hitCount={7} onHitCountChange={onHitCountChange} result={{ automaticHitCountAdd: 2 }} />);
  fireEvent.click(screen.getByText("手动调整"));
  fireEvent.click(screen.getByRole("button", { name: "减少连击次数" }));
  expect(onHitCountChange).toHaveBeenLastCalledWith(6);
  fireEvent.click(screen.getByRole("button", { name: "增加连击次数" }));
  expect(onHitCountChange).toHaveBeenLastCalledWith(7);
  fireEvent.click(screen.getByRole("button", { name: "恢复默认", exact: true }));
  expect(onHitCountChange).toHaveBeenLastCalledWith(5);
  expect(screen.getByLabelText("连击次数")).toHaveValue(5);
});

test("formula audit keeps 重组追加伤害 separate from 星陨", () => {
  const audit = buildFormulaAudit({
    additionalDamage: 0,
    formulaSteps: [
      {
        after: 90,
        before: 90,
        input: { hitCount: 1, oneHitAfterFinal: 90 },
        label: "减伤、连击与最终倍率",
      },
    ],
    reassemblyDamage: 27,
    skillName: "抓挠",
    status: "exact",
    totalDamage: 117,
    traitDamage: 0,
  });

  expect(audit.total).toMatchObject({
    additionalDamage: 0,
    reassemblyDamage: 27,
    value: 117,
  });
});

test("formula audit expands shared power gains before flooring without duplicate integer results", () => {
  const result = {
    status: "exact", skillName: "水刃", staticPower: 115, effectivePower: 129,
    totalDamage: 211, hitCount: 1,
    gainSources: { powerPercent: [
      { name: "顺风", amount: 0.5 }, { name: "雨天", amount: 0.75 },
    ] },
    formulaSteps: [
      { label: "基础威力", before: 115, after: 115, input: 115 },
      { label: "技能威力百分比", before: 115, after: 258, input: [0.5, 0.75] },
      { label: "本系", before: 258, after: 258, input: 1 },
      { label: "属性克制", before: 258, after: 129 },
      { label: "显示威力", before: 129, after: 129, input: { method: "floor" } },
      { label: "等级系数与攻防比", after: 211, input: {
        attackerStat: 271, calculationPower: 129, displayedPower: 129,
        coefficient: 37 / 41, defenderDefense: 149, roundedNumerator: 31548,
      } },
      { label: "减伤、连击与最终倍率", before: 211, after: 211, input: { hitCount: 1, finalDamageMultiplier: 1 } },
    ],
  };
  const { container, rerender } = render(<FormulaAudit result={result} />);
  const rows = container.querySelectorAll(".formula-audit__row");
  expect(rows).toHaveLength(3);
  expect(rows[0].textContent).toBe("静态威力技能115");
  expect(rows[1]).toHaveTextContent("（1 + 50%（顺风） + 75%（雨天））");
  expect(rows[1]).toHaveTextContent("258.75→向下取整加成后威力258×克制倍率0.5=显示威力129");
  expect(rows[1]).not.toHaveTextContent("公式值");
  expect(rows[2]).toHaveTextContent("四舍五入伤害分子31548÷物防149→向下取整结果211");
  expect(screen.queryByText("总伤害")).not.toBeInTheDocument();
  expect(screen.queryByText("1段")).not.toBeInTheDocument();
  rerender(<FormulaAudit result={{ ...result, effectivePower: 258, formulaSteps: result.formulaSteps.map((step) =>
    step.label === "属性克制" ? { ...step, after: 258 }
      : step.label === "显示威力" ? { ...step, before: 258, after: 258 }
      : step.label === "等级系数与攻防比" ? { ...step, input: { ...step.input, displayedPower: 258 } }
      : step
  ) }} />);
  const noFactors = container.querySelectorAll(".formula-audit__row")[1];
  expect(noFactors).toHaveTextContent("258.75→向下取整显示威力258");
  expect(noFactors).not.toHaveTextContent("加成后威力258=显示威力258");
  rerender(<FormulaAudit result={{ ...result, effectivePower: 99, formulaSteps: [
    { label: "手动显示威力", before: 99, after: 99 },
    { label: "等级系数与攻防比", after: 211, input: { displayedPower: 99, calculationPower: 99 } },
  ] }} />);
  expect(container.querySelectorAll(".formula-audit__row")[1].textContent).toBe("显示威力手动99");
  expect(container.querySelectorAll(".formula-audit__row")[1]).not.toHaveTextContent("雨天");
  for (const extra of [
    { hitCount: 2, totalDamage: 422 },
    { finalDamageMultiplier: 2, totalDamage: 422 },
    { additionalDamage: 25, totalDamage: 236 },
    { reassemblyDamage: 25, totalDamage: 236 },
    { traitDamage: 25, totalDamage: 236 },
    { totalDamage: 212 },
  ]) {
    rerender(<FormulaAudit result={{ ...result, ...extra, formulaSteps: result.formulaSteps.map((step) =>
      step.label === "减伤、连击与最终倍率" ? { ...step, input: {
        ...step.input, hitCount: extra.hitCount ?? 1,
        finalDamageMultiplier: extra.finalDamageMultiplier ?? 1,
      } } : step
    ) }} />);
    const totalRow = container.querySelector('[data-tone="total"].formula-audit__row');
    expect(totalRow).toHaveTextContent("总伤害");
    expect(totalRow).toHaveTextContent(`结果${extra.totalDamage}`);
  }
});

test("雷暴来源显示悬停效果，并与星光狮特性迸发保持独立", async () => {
  const user = userEvent.setup();
  const onSkillContextChange = vi.fn();
  const thunderstorm = snapshot.skills.find((skill) => skill.name === "雷暴");
  const inputs = getSkillEffectInputs(thunderstorm);
  const bioelectric = inputs.find(
    (input) => input.contextKey === "burstSourceBioelectric",
  );
  const doublePulse = inputs.find(
    (input) => input.contextKey === "burstSourceDoublePulse",
  );
  const kindCount = inputs.find(
    (input) => input.contextKey === "activeBurstKinds",
  );
  const slotContext = {
    [bioelectric.id]: true,
    [doublePulse.id]: true,
    [kindCount.id]: 0,
  };

  expect(dynamicInputValue(kindCount, slotContext)).toBe(2);

  render(
    <FourSkillEditor
      attackerName="星光狮"
      attackerResults={[{ skillCost: 1 }]}
      attackerSkills={[{ ...thunderstorm, slotContext }, null, null, null]}
      attackerTrait={{
        inputs: [{
          contextKey: "burstTriggered",
          defaultValue: true,
          id: "trait.current-stimulus.burst-triggered",
          label: "触发迸发",
          scope: "slot",
          type: "boolean",
        }],
        name: "电流刺激",
      }}
      defenderName="木桩"
      defenderSkills={[skills[1], null, null, null]}
      onSkillContextChange={onSkillContextChange}
      onSkillSelect={vi.fn()}
      skills={[...skills, thunderstorm]}
    />,
  );

  expect(screen.getByText("已选 2")).toBeVisible();
  expect(screen.getByRole("group", { name: "攻击方技能1迸发来源" })).not.toBeVisible();
  await user.click(screen.getByText("迸发来源", { selector: "summary span" }));
  expect(screen.getByRole("group", { name: "攻击方技能1迸发来源" })).toBeVisible();
  expect(within(screen.getByRole("group", { name: "攻击方技能1迸发来源" })).getByText("特性")).toBeVisible();
  expect(within(screen.getByRole("group", { name: "攻击方技能1迸发来源" })).getByText("技能")).toBeVisible();
  expect(within(screen.getByRole("group", { name: "攻击方技能1迸发来源" })).getByText("印记")).toBeVisible();
  expect(screen.getByRole("spinbutton", { name: "攻击方技能1迸发种类数" })).toHaveValue(2);
  expect(
    within(screen.getByRole("group", { name: "攻击方技能1，当前选中" }))
      .getByText("1", { selector: ".skill-slot__cost" }),
  ).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "攻击方技能1雷暴迸发" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "攻击方技能1触发电流刺激" })).toBeChecked();

  const currentStimulusSource = screen.getByRole("checkbox", {
    name: "攻击方技能1电流刺激（迸发来源）",
  });
  await user.hover(currentStimulusSource.closest("label"));
  expect(currentStimulusSource.closest("label")).toHaveAttribute(
    "title",
    "携带的攻击技能获得迸发：威力 +40。",
  );

  await user.click(screen.getByRole("checkbox", {
    name: "攻击方技能1生物电（迸发来源）",
  }));
  expect(onSkillContextChange).toHaveBeenCalledWith(
    "attacker",
    0,
    bioelectric.id,
    false,
  );

  await user.click(screen.getByRole("checkbox", {
    name: "攻击方技能1触发电流刺激",
  }));
  expect(onSkillContextChange).toHaveBeenCalledWith(
    "attacker",
    0,
    "trait.current-stimulus.burst-triggered",
    false,
  );
});

test("特性选择只在满足条件时显示依赖字段", () => {
  const inputs = [
    {
      contextKey: "contractBallType",
      id: "trait.ball",
      label: "咕噜球",
      options: [{ value: "normal", label: "普通球" }, { value: "prism", label: "棱镜球" }],
      scope: "direction",
      type: "choice",
    },
    {
      contextKey: "contractPrismEffect",
      id: "trait.prism",
      label: "棱镜效果",
      options: [{ value: "normal", label: "普通球" }],
      scope: "direction",
      type: "choice",
      visibleWhen: { equals: "prism", id: "trait.ball" },
    },
  ];
  const { rerender } = render(
    <TraitInputs context={{ "trait.ball": "normal" }} inputs={inputs} />,
  );
  expect(screen.queryByRole("combobox", { name: "棱镜效果" })).not.toBeInTheDocument();

  rerender(<TraitInputs context={{ "trait.ball": "prism" }} inputs={inputs} />);
  expect(screen.getByRole("combobox", { name: "棱镜效果" })).toBeVisible();
});

test("单招、四招和精简详情用特性实得值，区分威力与显示威力", () => {
  const result = {
    skillName: "广播", powerSource: "automatic", staticPower: 140, actualPower: 160, panelPower: 400,
    gainSources: { traitFixed: [{ name: "换碟", amount: 20 }] },
  };
  expect(describeResolution(result)).toBe("换碟 +20 · 威力 160");
  expect(describeResolution(result, { includePanel: true })).toBe("换碟 +20 · 威力 160 · 面板 400");
  expect(describeResolution({ ...result, panelPower: 160 }, { includePanel: true })).toBe("换碟 +20 · 威力 160");
  expect(describeResolution({ ...result, gainSources: {} })).toBeNull();
  expect(describeResolution({ ...result, powerSource: "manual-panel", panelPower: 149 })).toBeNull();
});

test.each([0, 37])("广播手填显示威力后，不把星陨追加伤害 %i 写成威力变化", (additional) => {
  expect(describeResolution({
    skillName: "广播",
    formulaSteps: [
      { label: "手动显示威力", source: "battle-input", before: 149, after: 149 },
      { label: "等级系数与攻防比", source: "damage-formula-v1", before: 40473, after: 193 },
      { label: "星陨追加伤害", source: "reviewed-rule:starfall-v1", before: 193, after: additional },
    ],
  })).toBeNull();
});

test("带前缀的基础威力同样结束技能威力说明", () => {
  expect(describeResolution({
    formulaSteps: [
      { label: "技能基础威力", before: 140, after: 140 },
      { label: "星陨追加伤害", source: "reviewed-rule:starfall-v1", before: 193, after: 37 },
    ],
  })).toBeNull();
});

test("explains automatic difference-based power with both panel values", () => {
  expect(
    describeResolution({
      formulaSteps: [
        {
          after: 60,
          before: -22,
          input: { attacker: 176, defender: 198 },
          label: "速度差威力",
          source: "reviewed-rule:speed-defense-difference-v1",
        },
        { label: "等级系数与攻防比", source: "damage-formula-v1" },
        { label: "星陨追加伤害", source: "reviewed-rule:starfall-v1", before: 98, after: 0 },
      ],
    }),
  ).toBe("速度 176 − 198 = -22 → 威力 60");

  expect(
    describeResolution({
      formulaSteps: [
        {
          after: 100,
          before: 33,
          input: { attacker: 283, defender: 250 },
          label: "物防差威力",
          source: "reviewed-rule:speed-defense-difference-v1",
        },
      ],
    }),
  ).toBe("物防 283 − 250 = 33 → 威力 100");
});

test("explains 炙热波动 counter power and burn-stack doubling together", () => {
  expect(
    describeResolution({
      formulaSteps: [
        {
          after: 110,
          before: 55,
          input: true,
          label: "应对：威力 ×2，灼烧 4→8层",
          source: "reviewed-rule:blazing-wave-v1",
        },
      ],
    }),
  ).toBe("应对：威力 ×2，灼烧 4→8层");
});

test("single-skill difference rules keep table power separate from trait power", () => {
  const flashStrike = {
    ...skills[0],
    basePower: 60,
    id: "flash-strike-single",
    name: "闪击",
    ruleId: "speed_difference",
  };

  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={60}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      result={{
        resolvedPower: 190,
        skillPower: 285,
        status: "exact",
      }}
      selectedSkill={flashStrike}
      skills={[flashStrike]}
    />,
  );

  expect(screen.getByRole("spinbutton", { name: "静态威力" })).toHaveValue(190);
  expect(screen.queryByDisplayValue("285")).not.toBeInTheDocument();
});

test("other absolute dynamic rules also show their resolved power before traits", () => {
  const manaBurst = {
    ...skills[1],
    basePower: 45,
    id: "mana-burst-display",
    name: "魔能爆",
    ruleId: "mana_burst",
  };

  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={45}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      result={{
        resolvedPower: 135,
        skillPower: 203,
        status: "exact",
      }}
      selectedSkill={manaBurst}
      skills={[manaBurst]}
    />,
  );

  expect(screen.getByRole("spinbutton", { name: "静态威力" })).toHaveValue(135);
  expect(screen.queryByDisplayValue("203")).not.toBeInTheDocument();
});

test("single-skill editor keeps actual power directly editable", async () => {
  const user = userEvent.setup();
  const onPowerOverrideChange = vi.fn();

  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={80}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onPowerOverrideChange={onPowerOverrideChange}
      powerOverride={null}
      onSkillSelect={vi.fn()}
      selectedSkill={skills[0]}
      skills={skills}
    />,
  );

  expect(screen.getByRole("combobox", { name: "选择技能" })).toHaveValue("风力冲击");
  expect(screen.queryByText("从技能库选择技能")).not.toBeInTheDocument();
  expect(screen.getByText("物理")).toBeVisible();
  expect(screen.getByText("翼")).toBeVisible();
  expect(screen.queryByRole("tab", { name: /手动威力/ })).not.toBeInTheDocument();
  const manualPower = screen.getByRole("spinbutton", {
    name: "静态威力",
  });
  expect(manualPower).toBeVisible();
  await user.clear(manualPower);
  await user.type(manualPower, "92");
  await user.keyboard("{Enter}");
  expect(onPowerOverrideChange).toHaveBeenLastCalledWith({
    mode: "static",
    value: 92,
  });
});

test("single-skill editor displays the effective type returned by calculation", () => {
  const normalSkill = {
    ...skills[0],
    id: "normal-strike",
    name: "先发制人",
    type: "普通",
  };

  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={55}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      result={{ typeLabel: "翼" }}
      selectedSkill={normalSkill}
      skills={[...skills, normalSkill]}
    />,
  );

  const facts = screen.getByLabelText("技能属性");
  expect(within(facts).getByText("翼")).toBeVisible();
  expect(within(facts).queryByText("普通")).not.toBeInTheDocument();
});

test("single-skill editor uses the selected display mode as the next input semantic", async () => {
  const user = userEvent.setup();
  const onPowerOverrideChange = vi.fn();

  render(
    <SingleSkillEditor
      attackerTrait={{
        description: "入场首回合物攻提高。",
        name: "专注力",
      }}
      hitCount={1}
      manualPower={160}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onPowerOverrideChange={onPowerOverrideChange}
      onSkillSelect={vi.fn()}
      powerDisplayMode="panel"
      powerOverride={null}
      result={{ actualPower: 80, panelPower: 160, status: "exact" }}
      selectedSkill={skills[0]}
      skills={skills}
    />,
  );

  const input = screen.getByRole("spinbutton", { name: "显示威力" });
  expect(input).toHaveValue(160);
  await user.clear(input);
  await user.type(input, "180{Enter}");
  expect(onPowerOverrideChange).toHaveBeenLastCalledWith({
    mode: "panel",
    value: 180,
  });
  expect(screen.getByText("攻击特性")).toBeVisible();
});

test("single-skill picker filters by typed pinyin and commits the matching skill", async () => {
  const user = userEvent.setup();
  const onSkillSelect = vi.fn();

  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={80}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={onSkillSelect}
      selectedSkill={skills[0]}
      skills={skills}
    />,
  );

  const picker = screen.getByRole("combobox", { name: "选择技能" });
  await user.clear(picker);
  await user.type(picker, "shuizhi");
  await user.click(screen.getByRole("option", { name: /水之波纹/ }));

  expect(onSkillSelect).toHaveBeenCalledWith("water-bomb");
});

test("skill picker virtualizes the complete library without truncating search", async () => {
  const user = userEvent.setup();
  const completeLibrary = Array.from({ length: 553 }, (_, index) => ({
    basePower: 40 + index,
    category: "physical",
    cost: 1,
    id: `skill-${index + 1}`,
    name: `技能${index + 1}`,
    type: "普通",
  }));

  render(
    <SkillPicker
      ariaLabel="选择技能"
      onSelect={vi.fn()}
      selected={completeLibrary[0]}
      skills={completeLibrary}
    />,
  );

  await user.click(screen.getByRole("combobox", { name: "选择技能" }));

  expect(screen.getAllByRole("option").length).toBeLessThanOrEqual(24);
  expect(screen.queryByRole("option", { name: /技能553/ })).not.toBeInTheDocument();

  await user.clear(screen.getByRole("combobox", { name: "选择技能" }));
  await user.type(
    screen.getByRole("combobox", { name: "选择技能" }),
    "技能553",
  );
  expect(screen.getByRole("option", { name: /技能553/ })).toBeVisible();
});

test("skill picker keeps keyboard navigation synchronized with its virtual window", async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  const completeLibrary = Array.from({ length: 553 }, (_, index) => ({
    basePower: 40,
    category: "physical",
    cost: 1,
    id: `skill-${index + 1}`,
    name: `技能${index + 1}`,
    type: "普通",
  }));

  render(
    <SkillPicker
      ariaLabel="选择技能"
      onSelect={onSelect}
      selected={completeLibrary[0]}
      skills={completeLibrary}
    />,
  );

  const picker = screen.getByRole("combobox", { name: "选择技能" });
  await user.click(picker);
  for (let index = 0; index < 30; index += 1) {
    await user.keyboard("{ArrowDown}");
  }
  expect(screen.getAllByRole("option").length).toBeLessThanOrEqual(24);
  await user.keyboard("{Enter}");
  expect(onSelect).toHaveBeenCalledWith("skill-31");
});

test("skill picker keeps its active descendant mounted after manual scrolling", async () => {
  const user = userEvent.setup();
  const onSelect = vi.fn();
  const completeLibrary = Array.from({ length: 553 }, (_, index) => ({
    basePower: 40,
    category: "physical",
    cost: 1,
    id: `skill-${index + 1}`,
    name: `技能${index + 1}`,
    type: "普通",
  }));

  render(
    <SkillPicker
      ariaLabel="选择技能"
      onSelect={onSelect}
      selected={completeLibrary[0]}
      skills={completeLibrary}
    />,
  );

  const picker = screen.getByRole("combobox", { name: "选择技能" });
  await user.click(picker);
  const listbox = screen.getByRole("listbox");
  Object.defineProperty(listbox, "scrollTop", {
    configurable: true,
    value: 100,
    writable: true,
  });
  fireEvent.scroll(listbox);
  expect(listbox.scrollTop).toBe(100);

  Object.defineProperty(listbox, "scrollTop", {
    configurable: true,
    value: 553 * 42 - 360,
    writable: true,
  });
  fireEvent.scroll(listbox);

  const activeId = picker.getAttribute("aria-activedescendant");
  expect(activeId).toBeTruthy();
  expect(document.getElementById(activeId)).toBeInTheDocument();

  await user.keyboard("{ArrowDown}{Enter}");
  expect(onSelect).toHaveBeenCalledWith("skill-547");
});

test("skill picker prioritizes learnable skills without hiding the rest", async () => {
  const user = userEvent.setup();
  render(
    <SkillPicker
      ariaLabel="选择技能"
      onSelect={vi.fn()}
      selected={skills[1]}
      skills={[
        { ...skills[1], learnable: false },
        { ...skills[0], learnable: true },
      ]}
    />,
  );

  await user.click(screen.getByRole("combobox", { name: "选择技能" }));

  const options = screen.getAllByRole("option");
  expect(options).toHaveLength(2);
  expect(options[0]).toHaveTextContent("风力冲击");
  expect(options[1]).toHaveTextContent("水之波纹");
});

test("skill picker shows real skill artwork and falls back to the element icon", async () => {
  const user = userEvent.setup();
  const skillWithIcon = {
    ...skills[0],
    iconUrl: "https://images.example.test/wind-impact.png",
  };
  const { container } = render(
    <SkillPicker
      ariaLabel="选择技能"
      onSelect={vi.fn()}
      selected={skillWithIcon}
      skills={[skillWithIcon, skills[1]]}
    />,
  );

  const selectedIcon = container.querySelector(".skill-picker__selected-icon");
  expect(selectedIcon).toHaveAttribute("src", skillWithIcon.iconUrl);

  await user.click(screen.getByRole("combobox", { name: "选择技能" }));
  const option = screen.getByRole("option", { name: /风力冲击/ });
  expect(option.querySelector(".skill-picker__option-icon")).toHaveAttribute(
    "src",
    skillWithIcon.iconUrl,
  );

  fireEvent.error(selectedIcon);
  expect(
    container.querySelector(
      ".skill-picker__selected-icon.skill-icon--fallback .element-icon",
    ),
  ).toHaveAttribute("src", "/assets/elements/wing.png");
});

test("skill picker labels S4 preview skills as parameter pending", async () => {
  const user = userEvent.setup();
  const pendingSkill = {
    basePower: null,
    calculationStatus: "pending-skill-data",
    category: null,
    cost: null,
    id: "preview-broadcast",
    name: "广播",
    type: null,
  };
  render(
    <SkillPicker
      ariaLabel="选择技能"
      onSelect={vi.fn()}
      selected={pendingSkill}
      skills={[pendingSkill]}
    />,
  );

  await user.click(screen.getByRole("combobox", { name: "选择技能" }));
  expect(screen.getByRole("option", { name: /广播/ }))
    .toHaveTextContent("参数待确认");
});

test("skill choices expose type category power cost and learnability", async () => {
  const user = userEvent.setup();
  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={80}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      selectedSkill={skills[0]}
      skills={[
        { ...skills[0], learnable: true },
        { ...skills[1], learnable: false },
      ]}
    />,
  );

  const picker = screen.getByRole("combobox", { name: "选择技能" });
  await user.clear(picker);
  await user.type(picker, "风力");
  const option = screen.getByRole("option", { name: /风力冲击/ });

  expect(within(option).getByText("物理")).toBeVisible();
  expect(within(option).getByText("威 80")).toBeVisible();
  expect(within(option).getByText("耗 1")).toBeVisible();
  expect(within(option).getByText("可学习")).toBeVisible();
  expect(within(option).getByRole("img")).toHaveAttribute(
    "src",
    "/assets/elements/wing.png",
  );
});

test("shows required trait conditions as explicit inputs", async () => {
  const user = userEvent.setup();
  const onTraitContextChange = vi.fn();
  render(
    <SingleSkillEditor
      attackerTrait={{
        conditionKey: "traitActivated",
        conditionLabel: "入场首回合",
        description: "入场首回合，获得物攻+100%。",
        name: "专注力",
      }}
      hitCount={1}
      manualPower={80}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      onTraitContextChange={onTraitContextChange}
      selectedSkill={skills[0]}
      skills={skills}
      traitContext={{ traitActivated: true }}
    />,
  );

  const condition = screen.getByRole("checkbox", { name: "入场首回合" });
  expect(condition).toBeChecked();
  await user.click(condition);
  expect(onTraitContextChange).toHaveBeenCalledWith("traitActivated", false);
});

test("Beast Flower trait renders all bloodlines and a separate entry trigger", async () => {
  const user = userEvent.setup();
  const onTraitContextChange = vi.fn();
  const trait = {
    description: "根据自己的血脉，入场时获得不同效果。",
    name: "稀兽花宝",
  };
  const inputs = getTraitEffectInputs(trait, "attacker");

  render(
    <SingleSkillEditor
      attackerTrait={{ ...trait, inputs }}
      hitCount={1}
      manualPower={80}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      onTraitContextChange={onTraitContextChange}
      selectedSkill={skills[0]}
      skills={skills}
      traitContext={{}}
    />,
  );

  const bloodline = screen.getByRole("combobox", { name: "血脉" });
  expect(within(bloodline).getAllByRole("option")).toHaveLength(19);
  expect(within(bloodline).getByRole("option", {
    name: "普通｜技能威力 +40",
  })).toBeVisible();
  expect(within(bloodline).getByRole("option", {
    name: "幻｜对方星陨 ×2",
  })).toBeVisible();

  await user.selectOptions(bloodline, "illusion");
  expect(onTraitContextChange).toHaveBeenCalledWith(
    expect.stringMatching(/^attackerTrait\.bloodlineType\.[a-f0-9]{8}$/),
    "illusion",
  );
  await user.click(screen.getByRole("checkbox", { name: "入场已触发" }));
  expect(onTraitContextChange).toHaveBeenCalledWith(
    expect.stringMatching(/^attackerTrait\.bloodlineActivated\.[a-f0-9]{8}$/),
    true,
  );
});

test("shows reviewed dynamic skill conditions as editable inputs", async () => {
  const onTraitContextChange = vi.fn();
  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={0}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      onTraitContextChange={onTraitContextChange}
      selectedSkill={{
        ...skills[1],
        basePower: null,
        ruleId: "mana_burst",
      }}
      skills={skills}
      traitContext={{}}
    />,
  );

  const energyInput = screen.getByRole("spinbutton", { name: "当前能量" });
  expect(energyInput).toHaveValue(10);
  expect(energyInput).not.toHaveAttribute("max");
  const selectSpy = vi.spyOn(energyInput, "select");
  fireEvent.focus(energyInput);
  expect(selectSpy).toHaveBeenCalledOnce();
  fireEvent.change(energyInput, { target: { value: "4" } });
  expect(onTraitContextChange).toHaveBeenLastCalledWith(
    expect.stringMatching(/^skill\.energy\.[a-f0-9]{8}$/),
    4,
  );
  fireEvent.change(energyInput, {
    target: { value: "99" },
  });
  expect(onTraitContextChange).toHaveBeenLastCalledWith(
    expect.stringMatching(/^skill\.energy\.[a-f0-9]{8}$/),
    99,
  );
});

test("shows the Wish Power target-status condition", async () => {
  const user = userEvent.setup();
  const onTraitContextChange = vi.fn();
  const wishPower = {
    basePower: 80,
    category: "dual",
    cost: 3,
    description: "目标使用状态技能时威力提升。",
    id: "wish-power-fire",
    name: "愿力冲击",
    type: "火",
  };

  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={80}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      onTraitContextChange={onTraitContextChange}
      selectedSkill={wishPower}
      skills={[wishPower]}
      traitContext={{}}
    />,
  );

  await user.click(
    screen.getByRole("checkbox", { name: "目标本回合使用状态技能" }),
  );
  expect(onTraitContextChange).toHaveBeenCalledWith(
    expect.stringMatching(/^skill\.enemyUsedStatusSkill\.[a-f0-9]{8}$/),
    true,
  );
});

test("shows every skill effect and calculates Head-on Blow from its condition", async () => {
  const user = userEvent.setup();
  const onTraitContextChange = vi.fn();
  const headOnBlow = {
    basePower: 80,
    category: "physical",
    cost: 3,
    description: "造成物伤，若敌方本回合更换精灵，本次技能威力+100。",
    id: "head-on-blow",
    name: "当头棒喝",
    ruleId: null,
    type: "普通",
  };

  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={80}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      onTraitContextChange={onTraitContextChange}
      result={{
        effectivePower: 180,
        formulaSteps: [
          {
            after: 180,
            before: 80,
            input: true,
            label: "敌方本回合换精灵",
            source: "reviewed-rule:boolean-power-add-v1",
          },
        ],
        status: "exact",
      }}
      selectedSkill={headOnBlow}
      skills={[headOnBlow]}
      traitContext={{ enemySwitchedThisTurn: true }}
    />,
  );

  expect(screen.getByText(headOnBlow.description)).toBeVisible();
  expect(
    screen.getByRole("spinbutton", { name: "静态威力" }),
  ).toHaveValue(180);
  expect(screen.getByLabelText("静态威力")).toBeVisible();
  expect(screen.getByText("80 + 100 = 180")).toBeVisible();
  const condition = screen.getByRole("checkbox", {
    name: "敌方本回合换精灵",
  });
  expect(condition).toBeChecked();
  await user.click(condition);
  expect(onTraitContextChange).toHaveBeenCalledWith(
    expect.stringMatching(/^skill\.enemySwitchedThisTurn\.[a-f0-9]{8}$/),
    false,
  );
});

test("shows known skill power even when final damage still needs support", () => {
  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={80}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      result={{
        reason: "特性伤害规则尚未验证",
        skillPower: 80,
        status: "unsupported",
      }}
      selectedSkill={skills[0]}
      skills={skills}
    />,
  );

  expect(screen.getByRole("spinbutton", { name: "静态威力" })).toHaveValue(80);
  expect(screen.queryByText("待输入")).not.toBeInTheDocument();
});

test("choice skills use a compact branch control and reveal only relevant conditions", async () => {
  const user = userEvent.setup();
  const onTraitContextChange = vi.fn();
  const friendship = {
    basePower: 70,
    category: "magical",
    cost: 2,
    description: "造成魔伤，选择：每次使用后威力永久+20或应对状态时本次技能威力+100%。",
    id: "friendship-overflow",
    name: "友谊满溢",
    type: "普通",
  };

  const { rerender } = render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={70}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      onTraitContextChange={onTraitContextChange}
      selectedSkill={friendship}
      skills={[friendship]}
      traitContext={{ friendshipMode: "growth", skillUseCount: 2 }}
    />,
  );

  expect(screen.getByRole("group", { name: "选择效果" })).toBeVisible();
  expect(screen.getByRole("button", { name: "威力成长" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("spinbutton", { name: "此前使用次数" })).toBeVisible();
  expect(
    screen.queryByRole("checkbox", { name: "触发应对" }),
  ).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "应对翻倍" }));
  expect(onTraitContextChange).toHaveBeenCalledWith(
    expect.stringMatching(/^skill\.friendshipMode\.[a-f0-9]{8}$/),
    "counter",
  );

  rerender(
    <SingleSkillEditor
      hitCount={1}
      manualPower={70}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      onTraitContextChange={onTraitContextChange}
      selectedSkill={friendship}
      skills={[friendship]}
      traitContext={{ friendshipMode: "counter" }}
    />,
  );

  expect(screen.getByRole("checkbox", { name: "触发应对" })).toBeVisible();
  expect(screen.getByRole("spinbutton", { name: "此前使用次数" })).toBeVisible();
});

test("explains a selected non-damage branch instead of calling it untriggered", () => {
  const flower = {
    basePower: 95,
    category: "magical",
    cost: 2,
    description: "造成魔伤，选择生命加威或应对回血。",
    id: "flower",
    name: "撒花",
    type: "草",
  };

  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={95}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      onTraitContextChange={vi.fn()}
      result={{
        effectivePower: 95,
        formulaSteps: [
          {
            after: 95,
            before: 95,
            input: true,
            label: "应对回血分支（伤害不变）",
            source: "reviewed-rule:flower-choice-v1",
          },
          {
            after: 95,
            before: 95,
            label: "基础威力",
            source: "skill",
          },
        ],
        status: "exact",
      }}
      selectedSkill={flower}
      skills={[flower]}
      traitContext={{ counterTriggered: true, flowerMode: "heal" }}
    />,
  );

  expect(screen.getByText("应对回血分支（伤害不变）")).toBeVisible();
  expect(screen.queryByText("当前条件未触发加成")).not.toBeInTheDocument();
});

test("four-skill choice controls stay compact and update their own slot context", async () => {
  const user = userEvent.setup();
  const onSkillContextChange = vi.fn();
  const testFlight = {
    ...skills[0],
    basePower: 20,
    description: "造成物伤，2连击。选择：每次使用后本技能威力永久+10或连击数永久+1。",
    id: "test-flight",
    name: "试飞",
    slotContext: { flightMode: "power", skillUseCount: 2 },
  };

  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerSkills={[testFlight, null, null, null]}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillContextChange={onSkillContextChange}
      onSkillSelect={vi.fn()}
      skills={[...skills, testFlight]}
    />,
  );

  const branch = screen.getByRole("combobox", {
    name: "攻击方技能1选择成长",
  });
  await user.selectOptions(branch, "hits");
  expect(onSkillContextChange).toHaveBeenCalledWith(
    "attacker",
    0,
    expect.stringMatching(/^skill\.flightMode\.[a-f0-9]{8}$/),
    "hits",
  );
});

test("展翅显示实际翼属性并让疾风涡轮选择同队前置翼技", async () => {
  const user = userEvent.setup();
  const onSkillContextChange = vi.fn();
  const normalAttack = {
    basePower: 55,
    category: "physical",
    cost: 2,
    id: "normal-strike",
    name: "先发制人",
    type: "普通",
  };
  const wingStatus = {
    basePower: 0,
    category: "status",
    cost: 2,
    id: "wing-status",
    name: "羽化加速",
    type: "翼",
  };
  const turbine = {
    basePower: 100,
    category: "physical",
    cost: 0,
    id: "gale-turbine",
    name: "疾风涡轮",
    slotContext: { galeTurbineCompanionSlot: "1" },
    type: "翼",
  };

  render(
    <FourSkillEditor
      attackerName="凡鹰"
      attackerResults={[
        { hpPercent: 10, totalDamage: 40, typeLabel: "翼" },
        { hpPercent: 10, totalDamage: 40, typeLabel: "水" },
        { reason: "非伤害技能不计算伤害", typeLabel: "翼" },
        { hpPercent: 30, totalDamage: 120, typeLabel: "翼" },
      ]}
      attackerSkills={[normalAttack, skills[1], wingStatus, turbine]}
      attackerTrait={{ description: "普通转翼。", inputs: [], name: "展翅" }}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillContextChange={onSkillContextChange}
      onSkillSelect={vi.fn()}
      skills={[...skills, normalAttack, wingStatus, turbine]}
    />,
  );

  expect(
    within(
      screen.getByRole("group", { name: "攻击方技能1，当前选中" }),
    ).getByText("翼·物"),
  ).toBeVisible();
  const companion = screen.getByRole("combobox", {
    name: "攻击方技能4前置翼技",
  });
  expect(within(companion).getByRole("option", { name: "1 · 先发制人" })).toBeVisible();
  expect(within(companion).getByRole("option", { name: "3 · 羽化加速" })).toBeVisible();
  expect(within(companion).queryByRole("option", { name: /水之波纹/ })).not.toBeInTheDocument();

  await user.selectOptions(companion, "3");
  expect(onSkillContextChange).toHaveBeenCalledWith(
    "attacker",
    3,
    "galeTurbineCompanionSlot",
    "3",
  );
});

test("Tundra displays an automatic carried-ice count instead of an editable stack", () => {
  const tundra = {
    description: "每携带1个冰系技能进入战斗，地系技能威力+10%。",
    name: "冻土",
  };
  const iceSkill = {
    ...skills[0],
    id: "ice-skill",
    name: "冰冻打击",
    type: "冰",
  };

  render(
    <FourSkillEditor
      attackerName="獾牙猪"
      attackerSkills={[iceSkill, skills[1], iceSkill, null]}
      attackerTrait={{
        automaticStack: getTraitAutomaticStack(tundra, "attacker"),
        description: tundra.description,
        inputs: getTraitEffectInputs(tundra, "attacker"),
        name: tundra.name,
      }}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={[...skills, iceSkill]}
    />,
  );

  expect(screen.getByLabelText("携带冰系技能数（自动读取）")).toHaveTextContent("2");
  expect(
    screen.queryByRole("spinbutton", { name: "携带冰系技能数" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("spinbutton", { name: "每层威力" })).toBeVisible();
});

test("supported Jal-family traits expose an explicit trigger only on choice skills", async () => {
  const user = userEvent.setup();
  const onSkillContextChange = vi.fn();
  const friendship = {
    basePower: 70,
    category: "magical",
    cost: 2,
    description:
      "造成魔伤，选择：每次使用后威力永久+20或应对状态时本次技能威力+100%。",
    id: "friendship-overflow",
    name: "友谊满溢",
    slotContext: { choiceTraitTriggered: false },
    type: "普通",
  };

  render(
    <FourSkillEditor
      attackerName="加益"
      attackerSkills={[friendship, skills[0], null, null]}
      attackerTrait={{ description: "额外执行另一选择。", name: "有求必应" }}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillContextChange={onSkillContextChange}
      onSkillSelect={vi.fn()}
      skills={[...skills, friendship]}
    />,
  );

  const trigger = screen.getByRole("checkbox", {
    name: "攻击方技能1触发特性",
  });
  expect(trigger).toBeVisible();
  expect(
    screen.queryByRole("checkbox", { name: "攻击方技能2触发特性" }),
  ).not.toBeInTheDocument();

  await user.click(trigger);
  expect(onSkillContextChange).toHaveBeenCalledWith(
    "attacker",
    0,
    "choiceTraitTriggered",
    true,
  );
});

test("acquired choice and Wing traits expose their slot controls beside native Moon Memory", () => {
  const friendship = {
    basePower: 70,
    category: "magical",
    cost: 2,
    description:
      "造成魔伤，选择：每次使用后威力永久+20或应对状态时本次技能威力+100%。",
    id: "friendship-moon-memory",
    name: "友谊满溢",
    slotContext: {},
    type: "普通",
  };
  const wingStatus = {
    basePower: 0,
    category: "status",
    cost: 2,
    id: "wing-status-moon-memory",
    name: "羽化加速",
    type: "翼",
  };
  const turbine = {
    basePower: 100,
    category: "physical",
    cost: 0,
    id: "gale-turbine-moon-memory",
    name: "疾风涡轮",
    slotContext: {},
    type: "翼",
  };

  render(
    <FourSkillEditor
      attackerName="银月狼王"
      attackerSkills={[friendship, wingStatus, turbine, null]}
      attackerTrait={{ description: "吞噬特性。", inputs: [], name: "铭记于月亮" }}
      attackerTraits={[
        { name: "铭记于月亮" },
        { name: "一意孤行" },
        { name: "展翅" },
      ]}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={[...skills, friendship, wingStatus, turbine]}
    />,
  );

  expect(screen.getByRole("checkbox", {
    name: "攻击方技能1触发特性",
  })).toBeVisible();
  expect(screen.getByRole("combobox", {
    name: "攻击方技能3前置翼技",
  })).toBeVisible();
});

test("four-skill rows expose one visible selection and select from the whole row", async () => {
  const user = userEvent.setup();
  const onSkillActivate = vi.fn();
  const onSkillFocus = vi.fn();

  render(
    <FourSkillEditor
      activeSide="attacker"
      activeSkillIndex={1}
      attackerName="音速犬"
      attackerSkills={[skills[0], skills[1], null, null]}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillActivate={onSkillActivate}
      onSkillFocus={onSkillFocus}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  const selectedRow = screen.getByRole("group", {
    name: "攻击方技能2，当前选中",
  });
  expect(selectedRow).toHaveClass("is-selected");
  expect(
    screen.getByRole("group", { name: "防御方技能1" }),
  ).not.toHaveClass("is-selected");

  await user.click(selectedRow);
  expect(onSkillFocus).toHaveBeenLastCalledWith("attacker", 1);
  expect(onSkillActivate).not.toHaveBeenCalled();

  await user.click(
    screen.getByRole("combobox", { name: "攻击方技能2" }),
  );
  expect(onSkillActivate).not.toHaveBeenCalled();

  await user.click(screen.getByRole("group", { name: "防御方技能1" }));
  expect(onSkillFocus).toHaveBeenLastCalledWith("defender", 0);
  expect(onSkillActivate).not.toHaveBeenCalled();
});

test("compact four-skill rows use the same mutually exclusive selection state", async () => {
  const user = userEvent.setup();
  const onSkillFocus = vi.fn();

  render(
    <CompactFourSkillEditor
      activeSide="defender"
      activeSkillIndex={0}
      attackerName="音速犬"
      attackerResults={[]}
      attackerSkillChoices={skills}
      attackerSkills={[skills[0], null, null, null]}
      defenderName="水灵"
      defenderResults={[]}
      defenderSkillChoices={skills}
      defenderSkills={[skills[1], null, null, null]}
      onSkillFocus={onSkillFocus}
      onSkillSelect={vi.fn()}
    />,
  );

  expect(
    screen.getByRole("group", { name: "防御方技能1，当前选中" }),
  ).toHaveClass("is-selected");
  expect(
    screen.getByRole("group", { name: "攻击方技能1" }),
  ).not.toHaveClass("is-selected");

  await user.click(screen.getByRole("group", { name: "攻击方技能1" }));
  expect(onSkillFocus).toHaveBeenLastCalledWith("attacker", 0);
});

test("compact four-skill editor displays the effective type returned by calculation", () => {
  const normalSkill = {
    ...skills[0],
    id: "normal-skill",
    name: "先发制人",
    type: "普通",
  };

  render(
    <CompactFourSkillEditor
      attackerName="凡鹰"
      attackerResults={[{
        hpPercent: 20,
        status: "exact",
        totalDamage: 80,
        typeLabel: "翼",
      }]}
      attackerSkillChoices={[normalSkill]}
      attackerSkills={[normalSkill, null, null, null]}
      defenderName="水灵"
      defenderResults={[]}
      defenderSkillChoices={skills}
      defenderSkills={[skills[1], null, null, null]}
      onSkillFocus={vi.fn()}
      onSkillSelect={vi.fn()}
    />,
  );

  const row = screen.getByRole("group", { name: "攻击方技能1，当前选中" });
  expect(within(row).getByTitle("翼")).toBeVisible();
  expect(within(row).queryByTitle("普通")).not.toBeInTheDocument();
});

test("compact single-skill editor displays the effective type returned by calculation", () => {
  const normalSkill = {
    ...skills[0],
    id: "normal-skill",
    name: "先发制人",
    type: "普通",
  };

  render(
    <CompactSingleSkillEditor
      attackName="凡鹰"
      defenseName="水灵"
      onSkillSelect={vi.fn()}
      result={{
        hpPercent: 20,
        status: "exact",
        totalDamage: 80,
        typeLabel: "翼",
      }}
      selectedSkill={normalSkill}
      skills={[normalSkill]}
    />,
  );

  expect(screen.getByTitle("翼")).toBeVisible();
  expect(screen.queryByTitle("普通")).not.toBeInTheDocument();
});

test("compact editors display the dynamically resolved skill cost", () => {
  const superconduct = {
    ...skills[0],
    cost: 3,
    id: "compact-superconduct",
    name: "超导",
  };
  const result = {
    hpPercent: 20,
    skillCost: 1,
    status: "exact",
    totalDamage: 80,
  };

  const { container } = render(
    <>
      <CompactFourSkillEditor
        attackerName="星云旅者"
        attackerResults={[result]}
        attackerSkillChoices={[superconduct]}
        attackerSkills={[superconduct, null, null, null]}
        defenderName="水灵"
        defenderResults={[]}
        defenderSkillChoices={skills}
        defenderSkills={[skills[1], null, null, null]}
        onSkillFocus={vi.fn()}
        onSkillSelect={vi.fn()}
      />
      <CompactSingleSkillEditor
        attackName="星云旅者"
        defenseName="水灵"
        onSkillSelect={vi.fn()}
        result={result}
        selectedSkill={superconduct}
        skills={[superconduct]}
      />
    </>,
  );

  expect(
    within(screen.getByRole("group", { name: "攻击方技能1，当前选中" }))
      .getByTitle("能耗 1"),
  ).toBeVisible();
  expect(
    within(container.querySelector(".compact-single-skill"))
      .getByTitle("能耗 1"),
  ).toBeVisible();
  expect(screen.queryByTitle("能耗 3")).not.toBeInTheDocument();
});

test("compact editors show the same dynamic power note", () => {
  const flashStrike = {
    ...skills[0],
    id: "compact-flash-strike",
    name: "闪击",
    ruleId: "speed_difference",
  };
  const result = {
    formulaSteps: [
      {
        after: 190,
        before: 111,
        input: { attacker: 254, defender: 143 },
        label: "速度差威力",
        source: "reviewed-rule:speed-defense-difference-v1",
      },
    ],
    hpPercent: 20,
    resolvedPower: 190,
    status: "exact",
    totalDamage: 80,
  };

  const fourModel = compactConditionModel(flashStrike, result, "攻击方技能1条件");
  const singleModel = compactConditionModel(flashStrike, result, "当前技能条件");
  render(
    <CompactConditionsHarness>{(onOpen, openKey) => <>
      <CompactFourSkillEditor
        attackerName="岚鸟"
        attackerResults={[result]}
        attackerSkillChoices={[flashStrike]}
        attackerSkills={[flashStrike, null, null, null]}
        defenderName="炮米花"
        defenderResults={[]}
        defenderSkillChoices={skills}
        defenderSkills={[skills[1], null, null, null]}
        onSkillFocus={vi.fn()}
        onSkillSelect={vi.fn()}
        conditionModels={{ attacker: [fourModel] }}
        onOpenConditions={onOpen}
        openConditionKey={openKey}
      />
      <CompactSingleSkillEditor
        attackName="岚鸟"
        defenseName="炮米花"
        onSkillSelect={vi.fn()}
        result={result}
        selectedSkill={flashStrike}
        skills={[flashStrike]}
        conditionModel={singleModel}
        onOpenConditions={onOpen}
        openConditionKey={openKey}
      />
    </>}</CompactConditionsHarness>,
  );

  expect(screen.queryByText("速度 254 − 143 = 111 → 威力 190")).not.toBeInTheDocument();
  expect(within(screen.getByRole("group", { name: "攻击方技能1，当前选中" })).getByRole("status")).toHaveTextContent("80");
  for (const label of ["攻击方技能1条件", "当前技能条件"]) {
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(within(screen.getByRole("dialog", { name: "闪击条件" })).getByText("速度 254 − 143 = 111 → 威力 190")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "关闭条件" }));
  }
});

test("four-skill editor explains adjacent displayed power for transmission skills", () => {
  const sixDegrees = {
    basePower: 30,
    category: "magical",
    cost: 4,
    id: "six-degrees-note",
    name: "六自由度",
    type: "机械",
  };
  const result = {
    formulaSteps: [
      {
        after: 80,
        before: 200,
        input: {
          left: { name: "传动状态", power: 0 },
          right: { name: "面板二百", power: 200 },
        },
        label: "相邻技能显示威力",
        source: "reviewed-rule:adjacent-displayed-power-v1",
      },
    ],
    hpPercent: 20,
    resolvedPower: 80,
    status: "exact",
    totalDamage: 80,
  };

  render(
    <FourSkillEditor
      attackerName="离心舞者"
      attackerResults={[result]}
      attackerSkillChoices={[sixDegrees]}
      attackerSkills={[sixDegrees, null, null, null]}
      defenderName="测试靶"
      defenderResults={[]}
      defenderSkillChoices={skills}
      defenderSkills={[skills[1], null, null, null]}
      onSkillFocus={vi.fn()}
      onSkillSelect={vi.fn()}
    />,
  );

  expect(
    screen.getByText("左 传动状态 0｜右 面板二百 200 → 威力 80"),
  ).toBeVisible();
});

test("four-skill editor allows missing adjacent displayed power to be entered manually", () => {
  const onSkillContextChange = vi.fn();
  const sixDegrees = {
    basePower: 30,
    category: "magical",
    cost: 4,
    id: "six-degrees-manual",
    name: "六自由度",
    type: "机械",
  };

  render(
    <FourSkillEditor
      attackerName="离心舞者"
      attackerResults={[{
        inputs: [
          { key: "adjacentLeftDisplayedPowerOverride", label: "左侧游戏内威力", min: 0, type: "number" },
        ],
        reason: "需要两侧相邻技能的当前显示威力",
        status: "needs_input",
      }]}
      attackerSkillChoices={[sixDegrees]}
      attackerSkills={[sixDegrees, null, null, null]}
      defenderName="测试靶"
      defenderResults={[]}
      defenderSkillChoices={skills}
      defenderSkills={[skills[1], null, null, null]}
      onSkillContextChange={onSkillContextChange}
      onSkillFocus={vi.fn()}
      onSkillSelect={vi.fn()}
    />,
  );

  fireEvent.change(
    screen.getByRole("spinbutton", { name: "攻击方技能1左侧游戏内威力" }),
    { target: { value: "120" } },
  );
  expect(onSkillContextChange).toHaveBeenCalledWith(
    "attacker",
    0,
    "adjacentLeftDisplayedPowerOverride",
    120,
  );
});

test("four-skill editor shows selectable direct trait damage above skill one", async () => {
  const user = userEvent.setup();
  const onTraitDamageFocus = vi.fn();
  const onTraitDamageHitCountChange = vi.fn();

  render(
    <FourSkillEditor
      activeDamageSource="trait"
      activeSide="attacker"
      attackerName="石冠王蜥"
      attackerSkillChoices={skills}
      attackerSkills={[skills[0], null, null, null]}
      attackerTraitDamage={{
        basePower: 50,
        hitCount: 1,
        name: "刺肤",
        result: { hpPercent: 12.5, status: "exact", totalDamage: 60 },
        typeLabel: "无·特性",
      }}
      defenderName="水灵"
      defenderSkillChoices={skills}
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      onTraitDamageFocus={onTraitDamageFocus}
      onTraitDamageHitCountChange={onTraitDamageHitCountChange}
    />,
  );

  const traitRow = screen.getByRole("group", {
    name: "攻击方特性伤害刺肤，当前选中",
  });
  expect(traitRow).toHaveClass("is-selected");
  expect(within(traitRow).getByText("无·特性")).toBeVisible();
  expect(within(traitRow).getByText("50")).toBeVisible();
  expect(within(traitRow).getByTitle("固定特性伤害")).toHaveTextContent("刺肤");
  expect(
    screen.getByRole("group", { name: "攻击方技能1" }),
  ).not.toHaveClass("is-selected");

  await user.click(traitRow);
  expect(onTraitDamageFocus).toHaveBeenCalledWith("attacker");
  fireEvent.change(
    within(traitRow).getByRole("spinbutton", { name: "攻击方刺肤连击次数" }),
    { target: { value: "3" } },
  );
  expect(onTraitDamageHitCountChange).toHaveBeenCalledWith("attacker", 3);
});

test("compact editor shows direct trait damage on either side without adding a skill slot", () => {
  render(
    <CompactFourSkillEditor
      activeDamageSource="trait"
      activeSide="defender"
      attackerName="音速犬"
      attackerResults={[]}
      attackerSkillChoices={skills}
      attackerSkills={[skills[0], null, null, null]}
      defenderName="石刺蜥"
      defenderResults={[]}
      defenderSkillChoices={skills}
      defenderSkills={[skills[1], null, null, null]}
      defenderTraitDamage={{
        basePower: 50,
        hitCount: 2,
        name: "刺肤",
        result: { hpPercent: 20, status: "exact", totalDamage: 90 },
        typeLabel: "无·特性",
      }}
      onSkillFocus={vi.fn()}
      onSkillSelect={vi.fn()}
      onTraitDamageFocus={vi.fn()}
    />,
  );

  expect(
    screen.getByRole("group", { name: "防御方特性伤害刺肤，当前选中" }),
  ).toBeVisible();
  expect(screen.getByTitle("固定特性伤害")).toHaveTextContent("刺肤威力 50");
  expect(screen.getAllByRole("combobox")).toHaveLength(8);
});

test("four-skill HP rules use a draft-safe percent or current-HP control", async () => {
  const user = userEvent.setup();
  const onHealthChange = vi.fn();
  const comet = {
    ...skills[1],
    basePower: 240,
    cost: 0,
    description:
      "造成魔伤，每失去5%生命，本次技能威力-10，使用后消耗全部生命。",
    id: "comet",
    name: "彗星",
    slotContext: { attackerHpPercent: 0 },
    type: "普通",
  };

  render(
    <FourSkillEditor
      attackerHealth={{ currentHp: 315, maxHp: 315 }}
      attackerName="黑猫密探"
      attackerSkills={[comet, null, null, null]}
      defenderHealth={{ currentHp: 428, maxHp: 428 }}
      defenderName="圣光迪莫"
      defenderSkills={[skills[1], null, null, null]}
      onHealthChange={onHealthChange}
      onSkillSelect={vi.fn()}
      skills={[...skills, comet]}
    />,
  );

  expect(
    screen.queryByRole("spinbutton", {
      name: "攻击方技能1自身生命百分比",
    }),
  ).not.toBeInTheDocument();

  const percent = screen.getByRole("spinbutton", {
    name: "攻击方生命百分比",
  });
  expect(percent).toHaveValue(100);
  await user.clear(percent);
  expect(onHealthChange).not.toHaveBeenCalled();
  await user.type(percent, "50");
  expect(onHealthChange).toHaveBeenLastCalledWith("attacker", 158);

  await user.click(screen.getByRole("button", { name: "按当前值输入" }));
  const currentHp = screen.getByRole("spinbutton", {
    name: "攻击方当前生命",
  });
  expect(currentHp).toHaveValue(315);
  expect(screen.getByText("/ 315")).toBeVisible();
  await user.clear(currentHp);
  await user.type(currentHp, "200");
  expect(onHealthChange).toHaveBeenLastCalledWith("attacker", 200);
});

test("four-skill editor exposes erosion stacks and trigger above the slots", () => {
  const trait = {
    description: "敌方每有1层中毒效果，自己获得连击数+1。",
    name: "侵蚀",
  };
  render(
    <FourSkillEditor
      attackerName="厉毒修萝"
      attackerSkills={[{ ...skills[0], description: "造成物伤，3连击。" }, null, null, null]}
      attackerTrait={{
        ...trait,
        inputs: getTraitEffectInputs(trait, "attacker"),
      }}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  expect(screen.getByRole("spinbutton", { name: "敌方中毒层数" })).toBeVisible();
  expect(screen.getByRole("checkbox", { name: "触发侵蚀" })).toBeVisible();
});

test("特性栏常驻显示吸血能力等级，恶魔男爵包含基础5层", () => {
  render(
    <FourSkillEditor
      attackerHealth={{ currentHp: 400, maxHp: 500, percent: 80 }}
      attackerLifestealPercent={110}
      attackerName="恶魔男爵"
      attackerSkills={[skills[0], null, null, null]}
      attackerTrait={{
        description: "入场时获得50%吸血，每过量回复5%生命转化为10%物攻。",
        inputs: [{
          contextKey: "attackerHpPercent",
          defaultValue: 100,
          label: "自身生命百分比",
          max: 100,
          min: 0,
          scope: "battle",
          type: "number",
        }],
        name: "贪得无厌",
      }}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  expect(screen.getByText("吸血 16层 · 160%" )).toBeVisible();
  expect(screen.getByRole("spinbutton", { name: "攻击方生命百分比" })).toBeVisible();
});

test("single-skill view includes lifesteal granted by an acquired Baron trait", () => {
  render(
    <SingleSkillEditor
      attackerLifestealPercent={10}
      attackerTrait={{ description: "吞噬特性。", inputs: [], name: "铭记于月亮" }}
      attackerTraits={[
        { name: "铭记于月亮" },
        { name: "贪得无厌" },
      ]}
      hitCount={1}
      onHitCountChange={vi.fn()}
      onSkillSelect={vi.fn()}
      result={{ status: "exact" }}
      selectedSkill={skills[0]}
      skills={skills}
    />,
  );

  expect(screen.getByText("吸血 6层 · 60%")).toBeVisible();
});

test("戏耍特性未获得吸血时也常驻显示0层", () => {
  render(
    <FourSkillEditor
      attackerName="小丑"
      attackerSkills={[skills[0], null, null, null]}
      attackerTrait={{ description: "实际回复转为真伤。", inputs: [], name: "戏耍" }}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  expect(screen.getByText("吸血 0层 · 0%")).toBeVisible();
});

test("four-skill editor labels every fixed-power bonus inside the disc-swap trait", () => {
  render(
    <FourSkillEditor
      attackerName="音碟吼"
      attackerSkills={[skills[0], null, null, null]}
      attackerTrait={{
        description: "指定音波技能增加固定基础威力。",
        inputs: [],
        name: "换碟",
        skillPowerBonuses: [
          { fixedPowerAdd: 15, skillName: "音波弹" },
          { fixedPowerAdd: 20, skillName: "音爆" },
          { fixedPowerAdd: 20, skillName: "金属噪音" },
          { fixedPowerAdd: 5, perHit: true, skillName: "午夜噪音" },
          { fixedPowerAdd: 20, skillName: "广播" },
        ],
      }}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  const trait = screen.getByLabelText("换碟技能加成");
  expect(within(trait).getByText("音波弹 +15")).toBeVisible();
  expect(within(trait).getByText("音爆 +20")).toBeVisible();
  expect(within(trait).getByText("金属噪音 +20")).toBeVisible();
  expect(within(trait).getByText("午夜噪音 每段+5")).toBeVisible();
  expect(within(trait).getByText("广播 +20")).toBeVisible();
});

test("four-skill editor reuses the HP switch for blame shift", () => {
  const trait = {
    description: "自己每失去25%生命，连击数+2。",
    name: "嫁祸",
  };
  render(
    <FourSkillEditor
      attackerHealth={{ currentHp: 300, maxHp: 400, percent: 75 }}
      attackerName="朔夜伊芙"
      attackerSkills={[{ ...skills[0], description: "造成物伤，3连击。" }, null, null, null]}
      attackerTrait={{
        ...trait,
        inputs: getTraitEffectInputs(trait, "attacker"),
      }}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  expect(screen.getByRole("spinbutton", { name: "攻击方生命百分比" })).toHaveValue(75);
  expect(screen.getByRole("checkbox", { name: "触发嫁祸" })).toBeVisible();
  expect(screen.queryByRole("spinbutton", { name: "自身生命百分比" })).not.toBeInTheDocument();
});

test("four-skill slots expose an attacker trait condition without blocking damage", async () => {
  const user = userEvent.setup();
  const onSkillContextChange = vi.fn();

  render(
    <FourSkillEditor
      attackerName="霜翼领主"
      attackerSkills={[skills[0], null, null, null]}
      attackerTrait={{
        conditionKey: "actedBeforeEnemy",
        conditionLabel: "先于敌方攻击",
        description: "若先于敌方攻击，本次技能威力+75%。",
        name: "破空",
      }}
      defenderName="风暴酷拉"
      defenderSkills={[skills[1], null, null, null]}
      onSkillContextChange={onSkillContextChange}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  const condition = screen.getByRole("checkbox", {
    name: "攻击方技能1先于敌方攻击",
  });
  expect(condition).not.toBeChecked();
  await user.click(condition);
  expect(onSkillContextChange).toHaveBeenCalledWith(
    "attacker",
    0,
    "actedBeforeEnemy",
    true,
  );
});

test("four-skill Color Dispersion exposes the mixed-blood target switch", async () => {
  const user = userEvent.setup();
  const onSkillContextChange = vi.fn();
  const colorDispersion = {
    ...skills[1],
    basePower: 80,
    description: "造成魔伤，对混血精灵造成伤害+50%。",
    id: "color-dispersion",
    name: "色散",
    type: "光",
  };

  render(
    <FourSkillEditor
      attackerName="绒光优优"
      attackerSkills={[colorDispersion, null, null, null]}
      defenderName="恶魔狼王"
      defenderSkills={[skills[1], null, null, null]}
      onSkillContextChange={onSkillContextChange}
      onSkillSelect={vi.fn()}
      skills={[...skills, colorDispersion]}
    />,
  );

  const condition = screen.getByRole("checkbox", {
    name: "攻击方技能1目标为混血精灵",
  });
  expect(condition).not.toBeChecked();
  await user.click(condition);
  expect(onSkillContextChange).toHaveBeenCalledWith(
    "attacker",
    0,
    expect.stringMatching(/^skill\.enemyIsMixedBloodline\.[a-f0-9]{8}$/),
    true,
  );
});

test("single-skill trait card exposes editable stacks and per-stack effect", async () => {
  const user = userEvent.setup();
  const onTraitContextChange = vi.fn();

  render(
    <SingleSkillEditor
      attackerTrait={{
        description:
          "己方精灵每完整使用1次选择技能，自己入场时获得物攻+40%。",
        inputs: [
          {
            defaultValue: 0,
            key: "attackerTraitStacks",
            label: "完整选择次数",
            max: 10,
            min: 0,
            scope: "direction",
            type: "number",
          },
          {
            defaultValue: 40,
            key: "attackerTraitEffect",
            label: "每层物攻",
            max: 500,
            min: 0,
            scope: "direction",
            suffix: "%",
            type: "number",
          },
        ],
        name: "猫精灵的礼物",
      }}
      hitCount={1}
      manualPower={80}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      onTraitContextChange={onTraitContextChange}
      selectedSkill={skills[0]}
      skills={skills}
      traitContext={{}}
    />,
  );

  await user.clear(
    screen.getByRole("spinbutton", { name: "完整选择次数" }),
  );
  await user.type(
    screen.getByRole("spinbutton", { name: "完整选择次数" }),
    "2",
  );
  expect(onTraitContextChange).toHaveBeenLastCalledWith(
    "attackerTraitStacks",
    2,
  );

  await user.clear(
    screen.getByRole("spinbutton", { name: "每层物攻" }),
  );
  await user.type(
    screen.getByRole("spinbutton", { name: "每层物攻" }),
    "50",
  );
  expect(onTraitContextChange).toHaveBeenLastCalledWith(
    "attackerTraitEffect",
    50,
  );
});

test("four-skill rows keep each skill power directly editable", async () => {
  const user = userEvent.setup();
  const onSkillPowerChange = vi.fn();

  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerResults={[
        { hitCount: 1, skillPower: 80, status: "exact", totalDamage: 100 },
      ]}
      attackerSkills={[skills[0], null, null, null]}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillPowerChange={onSkillPowerChange}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  const power = screen.getByRole("spinbutton", {
    name: "攻击方技能1静态威力",
  });
  await user.clear(power);
  await user.type(power, "123{Enter}");
  expect(onSkillPowerChange).toHaveBeenLastCalledWith(
    "attacker",
    0,
    { mode: "static", value: 123 },
  );
});

test("partially known S4 skills expose manual power without editable cost", async () => {
  const user = userEvent.setup();
  const onSkillPowerChange = vi.fn();
  const pendingSkill = {
    basePower: null,
    calculationStatus: "pending-skill-data",
    category: "magical",
    cost: null,
    id: "preview-broadcast",
    name: "广播",
    type: "机械",
  };

  render(
    <FourSkillEditor
      attackerName="测试精灵"
      attackerSkills={[pendingSkill, null, null, null]}
      defenderName="木桩"
      defenderSkills={[skills[1], null, null, null]}
      onSkillPowerChange={onSkillPowerChange}
      onSkillSelect={vi.fn()}
      skills={[...skills, pendingSkill]}
    />,
  );

  const power = screen.getByRole("spinbutton", { name: "攻击方技能1静态威力" });
  expect(screen.queryByRole("spinbutton", { name: "攻击方技能1能耗" }))
    .not.toBeInTheDocument();
  expect(power).toHaveValue(null);
  await user.type(power, "90{Enter}");
  expect(onSkillPowerChange).toHaveBeenLastCalledWith(
    "attacker",
    0,
    { mode: "static", value: 90 },
  );
});

test("single-skill editor keeps pending cost read-only and manual power editable", async () => {
  const user = userEvent.setup();
  const onManualPowerChange = vi.fn();
  const pendingSkill = {
    basePower: null,
    calculationStatus: "pending-skill-data",
    category: "magical",
    cost: null,
    id: "preview-broadcast",
    name: "广播",
    type: "机械",
  };

  render(
    <SingleSkillEditor
      hitCount={1}
      onHitCountChange={vi.fn()}
      onManualPowerChange={onManualPowerChange}
      onSkillSelect={vi.fn()}
      selectedSkill={pendingSkill}
      skills={[pendingSkill]}
    />,
  );

  expect(screen.getByText("魔法")).toBeVisible();
  expect(screen.getByText("机械")).toBeVisible();
  expect(screen.getByText("能耗 —")).toBeVisible();
  expect(screen.queryByRole("spinbutton", { name: "技能能耗" }))
    .not.toBeInTheDocument();
  const power = screen.getByRole("spinbutton", { name: "静态威力" });
  await user.type(power, "90{Enter}");
  expect(onManualPowerChange).toHaveBeenLastCalledWith(90);
});

test("单技能显示威力模式提供一个可编辑输入框", () => {
  render(
    <SingleSkillEditor
      hitCount={1}
      manualPower={80}
      onHitCountChange={vi.fn()}
      onManualPowerChange={vi.fn()}
      onSkillSelect={vi.fn()}
      powerDisplayMode="panel"
      result={{
        actualPower: 80,
        panelPower: 240,
        status: "exact",
      }}
      selectedSkill={skills[0]}
      skills={skills}
    />,
  );

  expect(screen.getByRole("spinbutton", { name: "显示威力" })).toHaveValue(240);
  expect(screen.queryByRole("spinbutton", { name: "静态威力" })).not.toBeInTheDocument();
});

test("四技能显示威力模式可编辑并保存兼容的 panel 覆盖值", async () => {
  const user = userEvent.setup();
  const onSkillPowerChange = vi.fn();
  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerResults={[
        {
          panelPower: 240,
          actualPower: 80,
          hitCount: 1,
          skillPower: 80,
          status: "exact",
          totalDamage: 100,
        },
      ]}
      attackerSkills={[skills[0], null, null, null]}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillPowerChange={onSkillPowerChange}
      onSkillSelect={vi.fn()}
      powerDisplayMode="panel"
      skills={skills}
    />,
  );

  const input = screen.getByRole("spinbutton", {
    name: "攻击方技能1显示威力",
  });
  expect(input).toHaveValue(240);
  await user.clear(input);
  await user.type(input, "281{Enter}");
  expect(onSkillPowerChange).toHaveBeenLastCalledWith(
    "attacker",
    0,
    { mode: "panel", value: 281 },
  );
});

test("difference-table skills show the resolved table power before trait multipliers", () => {
  const flashStrike = {
    ...skills[0],
    basePower: 60,
    id: "flash-strike",
    name: "闪击",
    ruleId: "speed_difference",
  };

  render(
    <FourSkillEditor
      attackerName="岚鸟"
      attackerResults={[
        {
          formulaSteps: [
            {
              after: 190,
              before: 111,
              input: { attacker: 254, defender: 143 },
              label: "速度差威力",
              source: "reviewed-rule:speed-defense-difference-v1",
            },
          ],
          hitCount: 1,
          resolvedPower: 190,
          skillPower: 285,
          status: "exact",
          totalDamage: 722,
        },
      ]}
      attackerSkills={[flashStrike, null, null, null]}
      defenderName="炮米花"
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={[...skills, flashStrike]}
    />,
  );

  expect(
    screen.getByRole("spinbutton", { name: "攻击方技能1静态威力" }),
  ).toHaveValue(190);
  expect(
    screen.getByText("速度 254 − 143 = 111 → 威力 190"),
  ).toBeVisible();
});

test("听桥技能行标明反弹来源技能和继承的显示威力", () => {
  const listenBridge = {
    basePower: 0,
    category: "defense",
    cost: 4,
    description:
      "减伤60%，应对攻击：对敌方造成武系物理伤害，威力与被应对技能相等。",
    id: "listen-bridge",
    name: "听桥",
    type: "武",
  };

  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerResults={[]}
      attackerSkills={[skills[0], null, null, null]}
      defenderName="水灵"
      defenderResults={[
        {
          hitCount: 1,
          hpPercent: 25,
          reflectedPower: 150,
          reflectedSourceSkillName: "风力冲击",
          skillPower: 150,
          status: "exact",
          totalDamage: 100,
        },
      ]}
      defenderSkills={[listenBridge, null, null, null]}
      onSkillSelect={vi.fn()}
      skills={[...skills, listenBridge]}
    />,
  );

  expect(
    screen.getByText("反弹「风力冲击」· 继承显示威力 150"),
  ).toBeVisible();
  expect(
    screen.getByRole("spinbutton", { name: "防御方技能1静态威力" }),
  ).toHaveValue(150);
});

test("four-skill editor exposes four independent slots on both sides", async () => {
  const user = userEvent.setup();
  const onSkillFocus = vi.fn();
  const onSkillHitCountChange = vi.fn();
  const onSkillSelect = vi.fn();

  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerResults={[
        { effectivePower: 120, hitCount: 2, totalDamage: 345 },
      ]}
      attackerSkills={[skills[0], null, null, null]}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillFocus={onSkillFocus}
      onSkillHitCountChange={onSkillHitCountChange}
      onSkillSelect={onSkillSelect}
      skills={skills}
    />,
  );

  expect(screen.getAllByRole("combobox")).toHaveLength(8);
  expect(screen.getByText("音速犬")).toBeVisible();
  expect(screen.getByText("水灵")).toBeVisible();
  expect(screen.getByText("345伤害")).toBeVisible();
  expect(
    screen.getByRole("spinbutton", { name: "攻击方技能1连击次数" }),
  ).toHaveValue(2);

  await user.type(
    screen.getByRole("combobox", { name: "攻击方技能2" }),
    "水之",
  );
  await user.click(screen.getByRole("option", { name: /水之波纹/ }));
  expect(onSkillFocus).toHaveBeenCalledWith("attacker", 1);
  expect(onSkillSelect).toHaveBeenCalledWith("attacker", 1, "water-bomb");
  fireEvent.change(
    screen.getByRole("spinbutton", { name: "攻击方技能1连击次数" }),
    { target: { value: "3" } },
  );
  expect(onSkillHitCountChange).toHaveBeenLastCalledWith("attacker", 0, 3);
  fireEvent.focus(
    screen.getByRole("spinbutton", { name: "攻击方技能1连击次数" }),
  );
  expect(onSkillFocus).toHaveBeenCalledWith("attacker", 0);
});

test.each([
  ["非伤害技能不计算伤害", false],
  ["需要更多输入", true],
  ["特性伤害规则尚未验证", true],
])("精简技能的%s只在需要处理时显示警告", (reason, needsWarning) => {
  const statusSkill = { ...skills[0], category: "status", basePower: 0 };
  const { container } = render(<CompactFourSkillEditor
    attackerName="音速犬"
    attackerResults={[{ status: "unsupported", reason, totalDamage: null, hpPercent: null }]}
    attackerSkills={[statusSkill, null, null, null]}
    attackerSkillChoices={[statusSkill]}
    defenderName="水灵"
    defenderSkills={[null, null, null, null]}
    defenderSkillChoices={[statusSkill]}
    onSkillFocus={vi.fn()}
    onSkillSelect={vi.fn()}
  />);
  const preview = container.querySelector(".compact-skill__result");
  expect(preview).toHaveTextContent("—");
  expect(preview).toHaveAttribute("title", reason);
  expect(Boolean(preview.querySelector("svg"))).toBe(needsWarning);
});

test("four-skill editor previews each side's damage and target HP share", () => {
  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerResults={[
        {
          hpPercent: 55.3,
          status: "exact",
          totalDamage: 240,
        },
      ]}
      attackerSkills={[skills[0], null, null, null]}
      defenderName="水灵"
      defenderResults={[
        {
          hpPercent: 28.6,
          status: "exact",
          totalDamage: 90,
        },
      ]}
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  expect(
    screen.getByLabelText("攻击方风力冲击攻击水灵：240伤害，55.3% HP"),
  ).toHaveTextContent("55.3%240伤害");
  expect(
    screen.getByLabelText("攻击方风力冲击攻击水灵：240伤害，55.3% HP"),
  ).toHaveAttribute("data-tone", "danger");
  expect(
    screen.getByLabelText("防御方水之波纹攻击音速犬：90伤害，28.6% HP"),
  ).toHaveTextContent("28.6%90伤害");
  expect(
    screen.getByLabelText("防御方水之波纹攻击音速犬：90伤害，28.6% HP"),
  ).toHaveAttribute("data-tone", "warning");
  expect(screen.getAllByText("伤害占比")).toHaveLength(2);
});

test.each([
  [372, [], true, "102.5"],
  [360, [], true, "99.7"],
  [372, ["冰"], true, "87.5"],
  [372, [], false, "87.5"],
].flatMap((scenario) => [
  [...scenario, "具体版", FourSkillEditor],
  [...scenario, "精简版", CompactFourSkillEditor],
]))("寒潮%d伤害、属性%j、异常结算%s：覆盖%s%%，%s保留直伤", (damage, types, enabled, percent, _variant, Editor) => {
  const chill = { ...skills[1], id: "cold-wave", name: "寒潮", type: "冰" };
  const settlement = calculateNegativeStatusSettlement({
    enabled,
    defender: { maxHp: 425, currentHp: 425, types },
    directDamage: damage,
    applications: { freeze: 3 },
  });
  const { container } = render(<Editor
    attackerName="圣代甜甜（樱桃巧克力口味）"
    attackerResults={[{
      hpPercent: damage / 425 * 100,
      status: "exact",
      totalDamage: damage,
      negativeStatusSettlement: settlement,
    }]}
    attackerSkills={[chill, null, null, null]}
    attackerSkillChoices={[chill]}
    defenderName="寂灭骨龙"
    defenderSkills={[null, null, null, null]}
    defenderSkillChoices={[chill]}
    onSkillSelect={vi.fn()}
    skills={[chill]}
  />);
  const preview = container.querySelector(".skill-slot__damage, .compact-skill__result");
  expect(preview).toHaveTextContent(`${percent}%`);
  expect(preview).toHaveTextContent(String(damage));
  const directWidth = Math.min(100, damage / 425 * 100);
  expect(Number.parseFloat(preview.querySelector(".damage-coverage__direct").style.width))
    .toBeCloseTo(directWidth, 5);
  const freeze = preview.querySelector(".damage-coverage__freeze");
  if (enabled && !types.includes("冰")) {
    expect(Number.parseFloat(freeze.style.width)).toBeCloseTo(Math.min(15, 100 - directWidth), 5);
  } else {
    expect(freeze).toBeNull();
  }
});

test("mobile four-skill editor switches between four attack and defense slots", async () => {
  vi.stubGlobal(
    "matchMedia",
    vi.fn().mockReturnValue({
      addEventListener: vi.fn(),
      addListener: vi.fn(),
      dispatchEvent: vi.fn(),
      matches: true,
      media: "(max-width: 620px)",
      onchange: null,
      removeEventListener: vi.fn(),
      removeListener: vi.fn(),
    }),
  );
  const user = userEvent.setup();
  const onSkillFocus = vi.fn();

  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerSkills={[skills[0], null, null, null]}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillFocus={onSkillFocus}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  expect(screen.getAllByRole("combobox")).toHaveLength(4);
  expect(screen.getByRole("button", { name: "攻击" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(screen.getByRole("combobox", { name: "攻击方技能1" })).toHaveValue(
    "风力冲击",
  );

  await user.click(screen.getByRole("button", { name: "防御" }));
  expect(screen.getAllByRole("combobox")).toHaveLength(4);
  expect(screen.getByRole("combobox", { name: "防御方技能1" })).toHaveValue(
    "水之波纹",
  );
  expect(
    screen.queryByRole("combobox", { name: "攻击方技能1" }),
  ).not.toBeInTheDocument();
  expect(onSkillFocus).toHaveBeenCalledWith("defender", 0);

  vi.unstubAllGlobals();
});

test("dazzling loadouts render seven slots and a two-line Refraction preview", () => {
  const refraction = {
    basePower: 50,
    category: "magical",
    cost: 4,
    description: "造成魔伤，携带其他系别技能会给本技能带来不同效果。",
    id: "refraction",
    name: "折射",
    type: "光",
  };
  const normal = { ...skills[0], id: "normal", name: "追打", type: "普通" };
  const wing = { ...skills[0], id: "wing", name: "回旋风暴", type: "翼" };
  const seven = [refraction, normal, wing, null, null, null, null];

  render(
    <FourSkillEditor
      attackerName="彩虹独角兽"
      attackerSkills={seven}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={[...skills, refraction, normal, wing]}
    />,
  );

  expect(screen.getByRole("combobox", { name: "攻击方技能7" })).toBeVisible();
  expect(screen.getByTitle(/^本次可得：/))
    .toHaveTextContent("普·威力+10 翼·连击+1");
});

test("compact dazzling loadouts keep seven rows and the Refraction preview", () => {
  const refraction = {
    basePower: 50,
    category: "magical",
    cost: 4,
    description: "造成魔伤，携带其他系别技能会给本技能带来不同效果。",
    id: "refraction",
    name: "折射",
    type: "光",
  };
  const normal = { ...skills[0], id: "normal", name: "追打", type: "普通" };
  const seven = [refraction, normal, null, null, null, null, null];
  const result = { status: "exact", totalDamage: 80, hpPercent: 20 };
  const model = { ...compactConditionModel(refraction, result, "攻击方技能1条件", seven),
    nextHint: buildRefractionHint({ carriedSkills: seven, selectedSkill: refraction }) };

  render(
    <CompactConditionsHarness>{(onOpen, openKey) => <CompactFourSkillEditor
      attackerName="彩虹独角兽"
      attackerResults={[result]}
      attackerSkillChoices={[...skills, refraction, normal]}
      attackerSkills={seven}
      defenderName="水灵"
      defenderResults={[]}
      defenderSkillChoices={skills}
      defenderSkills={[skills[1], null, null, null]}
      onSkillFocus={vi.fn()}
      onSkillSelect={vi.fn()}
      conditionModels={{ attacker: [model] }}
      onOpenConditions={onOpen}
      openConditionKey={openKey}
    />}</CompactConditionsHarness>,
  );

  expect(screen.getByRole("combobox", { name: "攻击方技能7" })).toBeVisible();
  expect(screen.getAllByRole("group", { name: /^攻击方技能\d/ })).toHaveLength(7);
  expect(within(screen.getByRole("group", { name: "攻击方技能1，当前选中" })).getByRole("status")).toHaveTextContent("80");
  expect(screen.queryByText("本次可得：普·威力+10")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "攻击方技能1条件" }));
  expect(within(screen.getByRole("dialog", { name: "折射条件" })).getByText("本次可得：普·威力+10")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "关闭条件" }));
  expect(screen.getByRole("combobox", { name: "攻击方技能7" })).toBeVisible();
});

test("four-skill slots expose their own dynamic rule context", async () => {
  const onSkillContextChange = vi.fn();
  const manaBurst = {
    ...skills[1],
    basePower: null,
    id: "mana-burst",
    name: "魔能爆",
    ruleId: "mana_burst",
    slotContext: {},
  };

  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerSkills={[manaBurst, null, null, null]}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillContextChange={onSkillContextChange}
      onSkillSelect={vi.fn()}
      skills={[...skills, manaBurst]}
    />,
  );

  expect(
    screen.getByRole("spinbutton", { name: "攻击方技能1当前能量" }),
  ).toHaveValue(10);
  const energyInput = screen.getByRole("spinbutton", {
    name: "攻击方技能1当前能量",
  });
  expect(energyInput).not.toHaveAttribute("max");
  const selectSpy = vi.spyOn(energyInput, "select");
  fireEvent.focus(energyInput);
  expect(selectSpy).toHaveBeenCalledOnce();
  fireEvent.change(energyInput, { target: { value: "5" } });
  expect(onSkillContextChange).toHaveBeenLastCalledWith(
    "attacker",
    0,
    expect.stringMatching(/^skill\.energy\.[a-f0-9]{8}$/),
    5,
  );
  fireEvent.change(energyInput, { target: { value: "99" } });
  expect(onSkillContextChange).toHaveBeenLastCalledWith(
    "attacker",
    0,
    expect.stringMatching(/^skill\.energy\.[a-f0-9]{8}$/),
    99,
  );
});

test("four-skill slots expose weight tiers and pressure valve use count", async () => {
  const user = userEvent.setup();
  const onSkillContextChange = vi.fn();
  const weightPressure = snapshot.skills.find(
    (skill) => skill.name === "吨位压制",
  );
  const pressureValve = snapshot.skills.find(
    (skill) => skill.name === "减压阀",
  );

  render(
    <FourSkillEditor
      attackerName="测试精灵"
      attackerSkills={[weightPressure, pressureValve, null, null]}
      defenderName="木桩"
      defenderSkills={[skills[1], null, null, null]}
      onSkillContextChange={onSkillContextChange}
      onSkillSelect={vi.fn()}
      skills={[...skills, weightPressure, pressureValve]}
    />,
  );

  const tier = screen.getByRole("combobox", {
    name: "攻击方技能1敌方体重挡位",
  });
  expect(tier).toHaveValue("30~59");
  await user.selectOptions(tier, "120+");
  expect(onSkillContextChange).toHaveBeenCalledWith(
    "attacker",
    0,
    expect.stringMatching(/^skill\.targetWeightTier\.[a-f0-9]{8}$/),
    "120+",
  );

  const uses = screen.getByRole("spinbutton", {
    name: "攻击方技能2已使用次数",
  });
  expect(uses).toHaveValue(0);
  await user.type(uses, "3");
  expect(onSkillContextChange).toHaveBeenLastCalledWith(
    "attacker",
    1,
    expect.stringMatching(/^skill\.pressureValveUseCount\.[a-f0-9]{8}$/),
    3,
  );
});

test("Sweet Trap accepts current energy above ten and caps it at ninety-nine", () => {
  const onSkillContextChange = vi.fn();
  const sweetTrap = {
    basePower: 50,
    category: "magical",
    cost: 4,
    description: "造成魔伤，自己每有1能量，本次技能威力+10。",
    id: "sweet-trap",
    name: "甜蜜陷阱",
    slotContext: { energy: 10 },
    type: "草",
  };

  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerSkills={[sweetTrap, null, null, null]}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillContextChange={onSkillContextChange}
      onSkillSelect={vi.fn()}
      skills={[...skills, sweetTrap]}
    />,
  );

  const energy = screen.getByRole("spinbutton", {
    name: "攻击方技能1当前能量",
  });
  expect(energy).toHaveAttribute("max", "99");

  fireEvent.change(energy, { target: { value: "11" } });
  expect(onSkillContextChange).toHaveBeenLastCalledWith(
    "attacker",
    0,
    expect.stringMatching(/^skill\.energy\.[a-f0-9]{8}$/),
    11,
  );

  fireEvent.change(energy, { target: { value: "100" } });
  expect(onSkillContextChange).toHaveBeenLastCalledWith(
    "attacker",
    0,
    expect.stringMatching(/^skill\.energy\.[a-f0-9]{8}$/),
    99,
  );
});

test("four-skill slots keep each selected skill effect visible", () => {
  const headOnBlow = {
    ...skills[0],
    description: "造成物伤，若敌方本回合更换精灵，本次技能威力+100。",
    id: "head-on-blow",
    name: "当头棒喝",
  };

  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerSkills={[headOnBlow, null, null, null]}
      defenderName="水灵"
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={[...skills, headOnBlow]}
    />,
  );

  expect(screen.getByText(headOnBlow.description)).toBeVisible();
});

test("negative-status branch controls only appear while settlement is enabled", () => {
  const heavenFire = snapshot.skills.find((skill) => skill.name === "天火");
  const { rerender } = render(
    <SingleSkillEditor
      hitCount={1}
      onHitCountChange={vi.fn()}
      onPowerOverrideChange={vi.fn()}
      onSkillSelect={vi.fn()}
      result={{ status: "exact" }}
      selectedSkill={heavenFire}
      skills={[heavenFire]}
    />,
  );

  expect(screen.queryByRole("checkbox", { name: "应对防御" }))
    .not.toBeInTheDocument();

  rerender(
    <SingleSkillEditor
      hitCount={1}
      negativeStatusEnabled
      onHitCountChange={vi.fn()}
      onPowerOverrideChange={vi.fn()}
      onSkillSelect={vi.fn()}
      result={{ status: "exact" }}
      selectedSkill={heavenFire}
      skills={[heavenFire]}
    />,
  );

  expect(screen.getByRole("checkbox", { name: "应对防御" })).toBeVisible();
});

test("four-skill sides use their own learnability labels", async () => {
  const user = userEvent.setup();

  render(
    <FourSkillEditor
      attackerName="音速犬"
      attackerSkillChoices={[
        { ...skills[0], learnable: true },
        { ...skills[1], learnable: false },
      ]}
      attackerSkills={[skills[0], null, null, null]}
      defenderName="水灵"
      defenderSkillChoices={[
        { ...skills[0], learnable: false },
        { ...skills[1], learnable: true },
      ]}
      defenderSkills={[skills[1], null, null, null]}
      onSkillSelect={vi.fn()}
      skills={skills}
    />,
  );

  const attackerPicker = screen.getByRole("combobox", {
    name: "攻击方技能1",
  });
  await user.clear(attackerPicker);
  await user.type(attackerPicker, "水之");
  expect(
    within(screen.getByRole("option", { name: /水之波纹/ })).getByText(
      "不可学习",
    ),
  ).toBeVisible();

  await user.keyboard("{Escape}");
  const defenderPicker = screen.getByRole("combobox", {
    name: "防御方技能1",
  });
  await user.clear(defenderPicker);
  await user.type(defenderPicker, "水之");
  expect(
    within(screen.getByRole("option", { name: /水之波纹/ })).getByText(
      "可学习",
    ),
  ).toBeVisible();
});

test("advanced settings stay collapsed until requested", async () => {
  const user = userEvent.setup();
  const onMarkChange = vi.fn();
  const onWeatherChange = vi.fn();

  render(
    <AdvancedOptions
      finalMultiplier={1}
      onFinalMultiplierChange={vi.fn()}
      onWeatherChange={onWeatherChange}
      onReductionChange={vi.fn()}
      onMarkChange={onMarkChange}
      rainTurns={0}
      weather="none"
      reductionPercent={0}
      result={{
        additionalDamage: 0,
        effectivePower: 37,
        formulaSteps: [
          {
            after: 37.5,
            before: 30,
            input: 1.25,
            label: "本系",
          },
          {
            after: 37,
            before: 37.5,
            input: { method: "floor" },
            label: "显示威力",
          },
          {
            after: 47,
            before: 8264.63,
            input: {
              attackerStat: 246,
              calculationPower: 37.5,
              coefficient: 37 / 41,
              defenderDefense: 175,
              displayedPower: 37,
              roundedNumerator: 8265,
              unroundedNumerator: 8264.63,
              unroundedOneHit: 47.228,
            },
            label: "等级系数与攻防比",
          },
          {
            after: 141,
            before: 47,
            input: {
              damageReductionMultiplier: 1,
              finalDamageMultiplier: 1,
              hitCount: 3,
              oneHitAfterFinal: 47,
            },
            label: "减伤、连击与最终倍率",
          },
        ],
        hitCount: 3,
        mainDamage: 141,
        skillName: "光之矛",
        status: "exact",
        totalDamage: 141,
      }}
      marks={{
        attacker: {
          negative: { id: null, stacks: 0 },
          positive: { id: "tailwind", stacks: 2 },
        },
        defender: {
          negative: { id: "starfall", stacks: 3 },
          positive: { id: null, stacks: 0 },
        },
      }}
    />,
  );

  expect(
    screen.queryByRole("spinbutton", { name: "防御方当前生命" }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "高级选项" }));
  expect(
    screen.queryByRole("spinbutton", { name: "防御方当前生命" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("spinbutton", { name: "最终伤害倍率" })).toHaveValue(1);
  expect(screen.getByText("伤害计算过程")).toBeVisible();
  expect(screen.getAllByText("静态威力").length).toBeGreaterThan(0);
  expect(screen.getAllByText("显示威力").length).toBeGreaterThan(0);
  expect(screen.getByText("每段伤害")).toBeVisible();
  expect(screen.getByText("总伤害")).toBeVisible();
  expect(screen.getByText("37/41")).toBeVisible();
  expect(screen.getAllByText("四舍五入")).toHaveLength(1);
  expect(screen.queryByText("取整")).not.toBeInTheDocument();
  expect(screen.getAllByText("向下取整")).toHaveLength(2);
  expect(screen.getByText("8265")).toBeVisible();
  expect(screen.getByText("37/41")).toBeVisible();
  expect(screen.queryByText("0.902439")).not.toBeInTheDocument();
  expect(screen.getAllByText("47")).toHaveLength(2);
  expect(screen.getByText("141")).toBeVisible();
  expect(screen.queryByText(/先算技能威力/)).not.toBeInTheDocument();
  expect(screen.queryByText(/读取攻击数值/)).not.toBeInTheDocument();
  expect(screen.queryByText(/round\(/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/floor\(/i)).not.toBeInTheDocument();
  expect(screen.queryByText("×1")).not.toBeInTheDocument();
  expect(document.querySelectorAll(".formula-audit__row")).toHaveLength(4);
  const weather = screen.getByRole("combobox", { name: "天气" });
  expect(weather).toHaveValue("none");
  expect(
    screen.queryByRole("spinbutton", { name: "雨天剩余回合" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByText(/雨天剩余.*回合/)).not.toBeInTheDocument();
  await user.selectOptions(weather, "rain");
  expect(onWeatherChange).toHaveBeenLastCalledWith("rain");
  const attackerMarks = screen.getByRole("group", { name: "进攻方印记" });
  const defenderMarks = screen.getByRole("group", { name: "防御方印记" });
  expect(
    within(attackerMarks).getByRole("combobox", { name: "进攻方正面印记" }),
  ).toHaveValue("tailwind");
  expect(
    within(defenderMarks).getByRole("combobox", { name: "防御方负面印记" }),
  ).toHaveValue("starfall");
  const starfall = within(defenderMarks).getByRole("spinbutton", {
    name: "防御方星陨层数",
  });
  fireEvent.change(starfall, { target: { value: "4" } });
  expect(onMarkChange).toHaveBeenLastCalledWith(
    "defender",
    "negative",
    { id: "starfall", stacks: 4 },
  );
});

test("advanced settings exposes normal and countered reassembly damage", async () => {
  const user = userEvent.setup();
  const onMarkChange = vi.fn();
  render(
    <AdvancedOptions
      finalMultiplier={1}
      marks={{
        attacker: {
          negative: { id: null, stacks: 0 },
          positive: { id: "reassembly", stacks: 1 },
        },
        defender: {
          negative: { id: null, stacks: 0 },
          positive: { id: null, stacks: 0 },
        },
      }}
      onFinalMultiplierChange={vi.fn()}
      onMarkChange={onMarkChange}
      onReductionChange={vi.fn()}
      reductionPercent={0}
      result={null}
    />,
  );

  await user.click(screen.getByRole("button", { name: "高级选项" }));
  const effect = screen.getByRole("spinbutton", { name: "进攻方重组层数" });
  expect(effect).toHaveValue(1);
  fireEvent.change(effect, { target: { value: "3" } });
  expect(onMarkChange).toHaveBeenLastCalledWith(
    "attacker",
    "positive",
    { id: "reassembly", stacks: 3 },
  );
});

test("advanced settings configure bloodline magic without applying placeholders", async () => {
  const user = userEvent.setup();
  const onBloodlineMagicChange = vi.fn();

  render(
    <AdvancedOptions
      bloodlineMagicId="photosynthetic-healing"
      bloodlineMagicTriggered={false}
      finalMultiplier={1}
      onBloodlineMagicChange={onBloodlineMagicChange}
      onFinalMultiplierChange={vi.fn()}
      onMarkChange={vi.fn()}
      onRainTurnsChange={vi.fn()}
      onReductionChange={vi.fn()}
      rainTurns={0}
      reductionPercent={0}
      result={null}
    />,
  );

  await user.click(screen.getByRole("button", { name: "高级选项" }));
  expect(screen.getByRole("combobox", { name: "血脉魔法" })).toHaveValue(
    "photosynthetic-healing",
  );
  expect(screen.getByText(/立即回复最大生命的15%/)).toBeVisible();

  await user.click(screen.getByRole("checkbox", { name: "使用光合治愈" }));
  expect(onBloodlineMagicChange).toHaveBeenCalledWith(
    "photosynthetic-healing",
    true,
  );

  await user.selectOptions(
    screen.getByRole("combobox", { name: "血脉魔法" }),
    "throttling",
  );
  expect(onBloodlineMagicChange).toHaveBeenLastCalledWith("throttling", false);
});

test("advanced settings edit both sides' negative-status stacks only when enabled", async () => {
  const user = userEvent.setup();
  const onNegativeStatusChange = vi.fn();
  const onWeatherChange = vi.fn();

  render(
    <AdvancedOptions
      finalMultiplier={1}
      negativeStatusEnabled
      negativeStatuses={{
        attacker: { burn: 0, electrified: 0, freeze: 0, parasitism: 0, poison: 0 },
        defender: { burn: 2, electrified: 1, freeze: 1, parasitism: 0, poison: 3 },
      }}
      onFinalMultiplierChange={vi.fn()}
      onMarkChange={vi.fn()}
      onNegativeStatusChange={onNegativeStatusChange}
      onRainTurnsChange={vi.fn()}
      onWeatherChange={onWeatherChange}
      onReductionChange={vi.fn()}
      rainTurns={0}
      weather="none"
      reductionPercent={0}
      result={null}
    />,
  );

  await user.click(screen.getByRole("button", { name: "高级选项" }));
  const region = screen.getByRole("region", { name: "负面状态层数" });
  expect(within(region).getByText("行动前已有层数；攻击自动预览，状态技能需使用。"))
    .toBeVisible();
  expect(within(region).getByRole("spinbutton", { name: "防御方中毒层数" }))
    .toHaveValue(3);
  expect(within(region).getByRole("spinbutton", { name: "防御方引电层数" }))
    .toHaveValue(1);
  await user.selectOptions(screen.getByRole("combobox", { name: "天气" }), "thunder");
  expect(onWeatherChange).toHaveBeenCalledWith("thunder");
  await user.click(within(region).getByRole("button", { name: "防御方中毒加一层" }));
  expect(onNegativeStatusChange).toHaveBeenLastCalledWith("defender", "poison", 4);
  fireEvent.change(
    within(region).getByRole("spinbutton", { name: "进攻方冻结层数" }),
    { target: { value: "8" } },
  );
  expect(onNegativeStatusChange).toHaveBeenLastCalledWith("attacker", "freeze", "8");
});

test("formula audit explains standalone photosynthetic healing damage", async () => {
  const user = userEvent.setup();

  render(
    <AdvancedOptions
      finalMultiplier={1}
      onFinalMultiplierChange={vi.fn()}
      onMarkChange={vi.fn()}
      onRainTurnsChange={vi.fn()}
      onReductionChange={vi.fn()}
      rainTurns={0}
      reductionPercent={0}
      result={{
        formulaSteps: [
          { after: 75, label: "血脉魔法回复" },
          {
            after: 225,
            before: 75,
            input: { ticks: 3 },
            label: "血脉魔法后续回复",
          },
          {
            input: { actualHealing: 60, requestedHealing: 75 },
            label: "戏耍特性伤害",
          },
        ],
        skillName: "戏耍·光合治愈",
        sourceKind: "bloodline",
        totalDamage: 60,
      }}
    />,
  );

  await user.click(screen.getByRole("button", { name: "高级选项" }));
  expect(screen.getByText("戏耍·光合治愈")).toBeVisible();
  expect(screen.getAllByText("光合治愈")).toHaveLength(2);
  expect(screen.getByText("戏耍真伤")).toBeVisible();
  expect(screen.getByText("最大生命 × 15%（立即）")).toBeVisible();
  expect(screen.getByText("后续回复")).toBeVisible();
  expect(screen.getByText("每回合结束回复")).toBeVisible();
  expect(screen.getByText("回合数")).toBeVisible();
  expect(screen.getByText("名义合计（未扣溢出）")).toBeVisible();
  expect(screen.getByText("3")).toBeVisible();
  expect(screen.getByText("225")).toBeVisible();
});

test("formula audit places defense-skill reduction after defense division", async () => {
  const user = userEvent.setup();

  render(
    <AdvancedOptions
      finalMultiplier={1}
      onFinalMultiplierChange={vi.fn()}
      onMarkChange={vi.fn()}
      onRainTurnsChange={vi.fn()}
      onReductionChange={vi.fn()}
      rainTurns={0}
      reductionPercent={50}
      result={{
        additionalDamage: 0,
        effectivePower: 110,
        formulaSteps: [
          {
            after: 18,
            before: 7941.463414634146,
            input: {
              attackerStat: 80,
              calculationPower: 110,
              coefficient: 37 / 41,
              damageReductionMultiplier: 0.5,
              defenderDefense: 209,
              displayedPower: 110,
              roundedNumerator: 7941,
              unroundedNumerator: 7941.463414634146,
              unroundedOneHit: 18.997607655502392,
            },
            label: "等级系数与攻防比",
          },
          {
            after: 18,
            before: 18,
            input: {
              damageReductionMultiplier: 0.5,
              finalDamageMultiplier: 1,
              hitCount: 1,
              oneHitAfterFinal: 18,
            },
            label: "减伤、连击与最终倍率",
          },
        ],
        hitCount: 1,
        mainDamage: 18,
        skillName: "测试技能",
        status: "exact",
        totalDamage: 18,
      }}
    />,
  );

  await user.click(screen.getByRole("button", { name: "高级选项" }));
  const row = screen.getByText("每段伤害").closest(".formula-audit__row");

  expect(row.textContent).toMatch(
    /伤害分子7941÷物防209×伤害保留0\.5→向下取整/,
  );
});


test.each(["en", "ja"])("%s canonical S3 trait/skill controls display translated labels without changing input keys", (locale) => {
  clearMissingCalculatorTexts();
  const labels = [];
  for (const trait of globalSnapshot.traits) {
    for (const role of ["attacker", "defender"]) {
      for (const input of getTraitEffectInputs(trait, role)) {
        labels.push(input.label, input.suffix, ...(input.options ?? []).map((option) => option.label));
      }
    }
  }
  for (const skill of globalSnapshot.skills) {
    for (const input of dynamicInputsForSkill(skill, { includeStatusEffects: true, includeNegativeStatusEffects: true })) {
      labels.push(input.label, input.suffix, ...(input.options ?? []).map((option) => option.label));
    }
  }
  for (const label of labels.filter(Boolean)) translateCalculatorText(label, locale);
  expect(getMissingCalculatorTexts(), JSON.stringify(getMissingCalculatorTexts())).toEqual([]);
  const skill = globalSnapshot.skills.find(({ name }) => name === "闪光");
  const trait = globalSnapshot.traits.find(({ name }) => name === "最好的伙伴");
  const change = vi.fn();
  const canonicalName = skill.name;
  const { container } = render(<RuntimeProvider serverId="global" locale={locale}><LocaleProvider locale={locale}>
    <SingleSkillEditor selectedSkill={skill} skills={[skill]} hitCount={1}
      attackerTrait={{ ...trait, inputs: getTraitEffectInputs(trait, "attacker") }}
      traitContext={{ attackerTraitStacks: 2 }} onTraitContextChange={change}
      onHitCountChange={vi.fn()} onSkillSelect={vi.fn()} />
  </LocaleProvider></RuntimeProvider>);
  expect(container.textContent).toContain(getGlobalEntityText("trait", trait, "name", locale));
  expect(container.textContent).toContain(getGlobalEntityText("skill", skill, "description", locale));
  const input = getTraitEffectInputs(trait, "attacker").find((entry) => entry.type === "number");
  fireEvent.change(screen.getByRole("spinbutton", { name: translateCalculatorText(input.label, locale) }), { target: { value: "3" } });
  expect(change).toHaveBeenCalledWith(input.id ?? input.key, 3);
  expect(skill.name).toBe(canonicalName);
  expect(container.textContent).not.toContain("最好的伙伴");
  expect(container.textContent).not.toContain("Translation unavailable");
});
