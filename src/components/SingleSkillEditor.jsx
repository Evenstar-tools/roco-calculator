import { useCalculatorLocale } from "../i18n/calculator-text.js";
import { SkillUsageSummary, UsageCountActions } from "./SkillUsageSummary.jsx";
import { CaretDown, CaretUp, Lightning, Shield, Sword } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { getElementToneStyle } from "../domain/element-colors.js";
import { getDefaultHitCount, getSkillEffectInputs } from "../domain/skill-effects.js";
import { usesAbsolutePowerRule } from "../domain/skill-rules.js";
import { getSkillStatusEffectInputs } from "../domain/skill-status-effects.js";
import { getNegativeStatusInputs } from "../domain/negative-status-rules.js";
import { resolveLifestealCapability } from "../domain/baron-greed.js";
import { getChoiceTraitInput, supportsChoiceTrait } from "../domain/choice-skill-sequence.js";
import { HealthInput } from "./HealthInput.jsx";
import { PowerDraftInput } from "./PowerDraftInput.jsx";
import { SkillPicker } from "./SkillPicker.jsx";
import { hasBattleLevelInput, S5PreviewTraitSummary } from "./S5PreviewTraitSummary.jsx";
import { getS5PreviewTraitPresentation } from "../features/s5-preview/trait-presentation.js";

const CATEGORY_LABELS = {
  defense: "防御",
  dual: "双攻",
  magical: "魔法",
  physical: "物理",
  status: "状态",
};

export function displayedSkillPower(skill, result) {
  if (result?.staticPower != null && result.staticPower !== "" && Number.isFinite(Number(result.staticPower))) {
    return Number(result.staticPower);
  }
  if (result?.actualPower != null && result.actualPower !== "" && Number.isFinite(Number(result.actualPower))) {
    return Number(result.actualPower);
  }
  if (
    usesAbsolutePowerRule(skill) && result?.resolvedPower != null && result.resolvedPower !== "" &&
    Number.isFinite(Number(result?.resolvedPower))
  ) {
    return Number(result.resolvedPower);
  }
  return result?.skillPower ?? result?.effectivePower;
}

function toNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function dynamicInputsForSkill(
  skill,
  {
    includeNegativeStatusEffects = false,
    includeStatusEffects = false,
  } = {},
) {
  const inputs = [
    ...getSkillEffectInputs(skill),
    ...(includeStatusEffects ? getSkillStatusEffectInputs(skill) : []),
    ...(includeNegativeStatusEffects ? getNegativeStatusInputs(skill) : []),
  ];
  return inputs.filter(
    (input, index) =>
      inputs.findIndex((candidate) => candidate.id === input.id) === index,
  );
}

export function mergeDynamicInputs(...inputGroups) {
  const inputs = inputGroups.flat().filter(Boolean);
  return inputs.filter(
    (input, index) =>
      inputs.findIndex(
        (candidate) =>
          (candidate.contextKey ?? candidate.id ?? candidate.key) ===
          (input.contextKey ?? input.id ?? input.key),
      ) === index,
  );
}

export function withoutTraitLinkedSkillInputs(inputs, traits = []) {
  const mechanics = new Set(traits.map(trait => trait?.previewIdentity?.mechanicKey));
  return inputs.filter(input => {
    const key = input.contextKey ?? input.key;
    return !(key === "s5EnergySpentBeforeUse" && mechanics.has("underground-silver-dragon") ||
      key === "s5OverchargeChargeCount" && mechanics.has("gold-vein-dragon"));
  });
}

function dynamicInputId(input) {
  return input.id ?? input.key;
}

function dynamicInputContextKey(input) {
  return input.contextKey ?? input.key;
}

export function clampDynamicInput(input, value) {
  const numeric = toNumber(value);
  return Math.min(
    input.max ?? Number.POSITIVE_INFINITY,
    Math.max(input.min ?? Number.NEGATIVE_INFINITY, numeric),
  );
}

export function dynamicInputValue(input, context = {}) {
  const storedValue = context[dynamicInputId(input)] ??
    context[dynamicInputContextKey(input)] ??
    input.defaultValue;
  if (!Array.isArray(input.derivedTrueIds)) return storedValue;
  const selectedCount = input.derivedTrueIds.filter(
    (id) => context[id] === true,
  ).length;
  const numericStored = Number(storedValue);
  return Math.max(
    Number.isFinite(numericStored) ? numericStored : 0,
    selectedCount,
  );
}

export function BurstSourceControls({
  ariaPrefix = "",
  context = {},
  inputs = [],
  onChange,
  onFocus,
}) {
  const { tc } = useCalculatorLocale();
  const sources = inputs.filter((input) => input.burstSource);
  if (sources.length === 0) return null;
  const groups = ["特性", "技能", "印记"];
  const selectedCount = sources.filter((input) =>
    Boolean(dynamicInputValue(input, context)),
  ).length;
  return (
    <details
      className="burst-source-controls"
      onClick={(event) => event.stopPropagation()}
    >
      <summary aria-label={tc("{v0}选择迸发来源", { v0: ariaPrefix })}>
        <span>{tc("迸发来源")}</span>
        <strong>{selectedCount > 0 ? tc("已选 {v0}", { v0: selectedCount }) : tc("未选")}</strong>
      </summary>
      <div
        aria-label={tc("{v0}迸发来源", { v0: ariaPrefix })}
        className="burst-source-controls__menu"
        data-hint={tc("悬停或聚焦选项查看效果。")}
        role="group"
      >
        {groups.map((group) => {
          const groupSources = sources.filter(
            (input) => input.burstGroup === group,
          );
          if (groupSources.length === 0) return null;
          return (
            <fieldset key={group}>
              <legend>{tc(group)}</legend>
              {groupSources.map((input) => (
                <label
                  data-description={tc(input.burstDescription)}
                  key={dynamicInputId(input)}
                  title={tc(input.burstDescription)}
                >
                  <input
                    aria-label={tc("{v0}{v1}（迸发来源）", { v0: ariaPrefix, v1: input.label })}
                    checked={Boolean(dynamicInputValue(input, context))}
                    onChange={(event) =>
                      onChange?.(dynamicInputId(input), event.target.checked)
                    }
                    onFocus={onFocus}
                    type="checkbox"
                  />
                  <span>{tc(input.label)}</span>
                </label>
              ))}
            </fieldset>
          );
        })}
        <small>{tc("勾选此前已生效的迸发；种类数取已选项与手动值中的较大值。")}</small>
      </div>
    </details>
  );
}

export function DraftNumberInput({
  ariaLabel,
  className,
  disabled = false,
  inputMode,
  max,
  min = 0,
  onCommit,
  step,
  value,
}) {
  const { tc } = useCalculatorLocale();
  const [draft, setDraft] = useState(String(value ?? ""));
  const [isEditing, setIsEditing] = useState(false);
  const stepSize = Number(step) > 0 ? Number(step) : 1;
  const stepped = stepSize > 1;
  const current = stepped && draft === "" ? toNumber(value) : toNumber(draft, toNumber(value));

  function adjust(direction) {
    const next = current + direction * stepSize;
    const normalized = Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min, next));
    setDraft(String(normalized));
    onCommit?.(normalized);
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 非编辑态跟外部数值，渲染期写入会冲掉草稿
    if (!isEditing) setDraft(String(value ?? ""));
  }, [isEditing, value]);

  const input = (
    <input
      aria-label={tc(ariaLabel)}
      className={className}
      disabled={disabled}
      inputMode={inputMode}
      max={max}
      min={min}
      onBlur={() => {
        setIsEditing(false);
        if (draft === "") setDraft(String(value ?? ""));
      }}
      onChange={(event) => {
        setDraft(event.target.value);
        if (event.target.value !== "") {
          const normalized = Math.min(
            max ?? Number.POSITIVE_INFINITY,
            Math.max(min, toNumber(event.target.value)),
          );
          onCommit?.(normalized);
        }
      }}
      onKeyDown={(event) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
        event.preventDefault();
        adjust(event.key === "ArrowUp" ? 1 : -1);
      }}
      onFocus={() => setIsEditing(true)}
      step={stepped ? 1 : step}
      type="number"
      value={draft}
    />
  );
  if (!stepped) return input;
  return (
    <span className="draft-number-stepper">
      {tc(input)}
      <span className="draft-number-stepper__buttons">
        {[1, -1].map((direction) => {
          const Icon = direction === 1 ? CaretUp : CaretDown;
          return <button
            aria-label={tc(`${ariaLabel}${direction === 1 ? "增加" : "减少"}${stepSize}`)}
            disabled={disabled || (direction < 0 ? current <= min : current >= (max ?? Number.POSITIVE_INFINITY))}
            key={direction}
            onClick={() => adjust(direction)}
            onPointerDown={(event) => event.preventDefault()}
            type="button"
          ><Icon aria-hidden="true" size={10} weight="fill" /></button>;
        })}
      </span>
    </span>
  );
}

export function TraitInputs({
  context = {},
  inputs = [],
  onChange,
  scope,
}) {
  const { tc } = useCalculatorLocale();
  const selectionToggles = new Map(inputs.filter(input => input.selectionToggleKey)
    .map(input => [input.id, inputs.find(toggle => toggle.contextKey === input.selectionToggleKey)]));
  const combinedToggleIds = new Set([...selectionToggles.values()].filter(Boolean).map(dynamicInputId));
  return inputs
    .filter((input) => !input.hidden && !combinedToggleIds.has(dynamicInputId(input)) && (!scope || input.scope === scope))
    .filter((input) => isDynamicInputVisible(input, context))
    .map((input) =>
      input.action ? (
        <button
          className="trait-turn-end"
          disabled={input.action === "s5-dream-turn-end" && context.weatherDream !== true}
          key={dynamicInputId(input)}
          onClick={() => onChange?.(dynamicInputId(input), true)}
          type="button"
        >
          {tc(input.label)}
        </button>
      ) : input.type === "choice" || input.selectOptions ? (
        <label className={`trait-choice${input.selectionToggleKey ? " trait-choice--dice" : ""}`} key={dynamicInputId(input)}>
          <span>{tc(input.label)}</span>
          <select
            aria-label={tc(input.label)}
            onChange={(event) =>
              {
                const toggle = selectionToggles.get(input.id);
                const active = event.target.value !== "";
                if (active || !toggle) onChange?.(dynamicInputId(input), input.type === "number" ? Number(event.target.value) : event.target.value);
                if (toggle && Boolean(dynamicInputValue(toggle, context)) !== active) onChange?.(dynamicInputId(toggle), active);
              }
            }
            value={selectionToggles.get(input.id) && !dynamicInputValue(selectionToggles.get(input.id), context)
              ? "" : dynamicInputValue(input, context) ?? ""}
          >
            {selectionToggles.has(input.id) ? <option value="">{tc("未掷骰")}</option> : null}
            {(input.selectOptions ?? input.options).map((option) => (
              <option key={option.value} value={option.value}>
                {tc(option.label)}
              </option>
            ))}
          </select>
        </label>
      ) : input.type === "boolean" ? (
        <label className="trait-condition" key={dynamicInputId(input)}>
          <input
            checked={Boolean(dynamicInputValue(input, context))}
            onChange={(event) =>
              onChange?.(dynamicInputId(input), event.target.checked)
            }
            type="checkbox"
          />
          <span>{tc(input.label)}</span>
        </label>
      ) : (
        <label className="trait-number" key={dynamicInputId(input)}>
          <span>{tc(input.label)}</span>
          <DraftNumberInput
            ariaLabel={tc(input.label)}
            inputMode="numeric"
            max={input.max}
            min={input.min}
            onCommit={(value) => onChange?.(dynamicInputId(input), value)}
            step={input.step ?? 1}
            value={dynamicInputValue(input, context)}
          />
          {input.suffix ? <small>{tc(input.suffix)}</small> : null}
        </label>
      ),
    );
}

export function TraitAutomaticStack({ automaticStack, skills = [] }) {
  const { tc } = useCalculatorLocale();
  if (!automaticStack) return null;
  const matchingTypes = new Set(automaticStack.skillTypes ?? []);
  const value = skills.filter((skill) => matchingTypes.has(skill?.type)).length;
  return (
    <span className="trait-number trait-number--automatic">
      <span>{tc(automaticStack.label)}</span>
      <output aria-label={tc("{v0}（自动读取）", { v0: automaticStack.label })}>{tc(value)}</output>
    </span>
  );
}

export function isDynamicInputVisible(input, context = {}) {
  const condition = input.visibleWhen ?? input.when;
  if (!condition) return true;
  const controllingValue =
    context[condition.id ?? condition.key] ??
    context[condition.contextKey ?? condition.key] ??
    condition.defaultValue;
  return controllingValue === condition.equals;
}

export function describeResolution(result, { includePanel = false } = {}) {
  // 复用结算中的特性明细；锁定显示威力时没有这笔增益。
  if (result?.skillName === "广播") {
    if (result.powerSource === "manual-panel" || result.powerSource === "legacy-displayed") return null;
    const gain = result.gainSources?.traitFixed?.find(item => item.name === "换碟");
    if (gain?.amount > 0 && Number.isFinite(result.actualPower)) {
      const panel = includePanel && result.powerSource === "automatic" &&
        Number.isFinite(result.panelPower) && result.panelPower !== result.actualPower
        ? ` · 面板 ${result.panelPower}` : "";
      return `换碟 +${gain.amount} · 威力 ${result.actualPower}${panel}`;
    }
  }
  const steps = result?.formulaSteps ?? [];
  // 手填显示威力会跳过基础威力，伤害结算后的星陨追加段不能用来解释技能威力。
  const end = steps.findIndex(
    ({ label, source }) => String(label).endsWith("基础威力") || source === "damage-formula-v1",
  );
  const skillRuleSteps = end >= 0 ? steps.slice(0, end) : steps;
  const step = skillRuleSteps.find(
    ({ before, after, source }) =>
      String(source).startsWith("reviewed-rule:") &&
      Number.isFinite(Number(before)) &&
      Number.isFinite(Number(after)) &&
      Number(before) !== Number(after),
  );
  if (!step) {
    const unchangedBranch = skillRuleSteps.find(
      ({ label, source }) =>
        String(source).startsWith("reviewed-rule:") &&
        String(label).includes("伤害不变"),
    );
    return unchangedBranch?.label ?? null;
  }

  const before = Number(step.before);
  const after = Number(step.after);
  const source = String(step.source);
  if (result?.skillName === "雷暴" && step.label === "迸发种类威力加成") {
    const sourceAdds = result.staticPowerSourceAdds ?? {};
    const additions = [
      after - before,
      Number(sourceAdds.inheritedBurst) || 0,
      Number(sourceAdds.mark) || 0,
    ].filter((value) => value !== 0);
    return `${before}${additions.map((value) => ` + ${value}`).join("")} = ${result.staticPower}`;
  }
  if (source.includes("blazing-wave")) {
    return String(step.label);
  }
  if (
    source.includes("speed-defense-difference") &&
    Number.isFinite(Number(step.input?.attacker)) &&
    Number.isFinite(Number(step.input?.defender))
  ) {
    const metric = String(step.label).startsWith("物防") ? "物防" : "速度";
    return `${metric} ${Number(step.input.attacker)} − ${Number(step.input.defender)} = ${before} → 威力 ${after}`;
  }
  if (
    source.includes("adjacent-displayed-power") &&
    step.input?.left &&
    step.input?.right
  ) {
    return `左 ${step.input.left.name} ${Number(step.input.left.power)}｜右 ${step.input.right.name} ${Number(step.input.right.power)} → 威力 ${after}`;
  }
  if (source.includes("mana-burst")) {
    return `${Number(step.input)} 能量 → 威力 ${after}`;
  }
  if (source.includes("hit-count")) {
    return `${before} 连击 → ${after} 连击`;
  }
  if (
    source.includes("multiplier") ||
    source.includes("exponential")
  ) {
    const multiplier = before === 0 ? 0 : after / before;
    return `${before} × ${Number(multiplier.toFixed(2))} = ${after}`;
  }
  const difference = after - before;
  return `${before} ${difference >= 0 ? "+" : "−"} ${Math.abs(difference)} = ${after}`;
}

export function SingleSkillEditor({
  canActivateSkill = false,
  skillActivationLabel = "使用技能",
  onSkillActivate,
  attackerHealth,
  attackerLifestealPercent = 0,
  attackerTrait,
  attackerTraits = [],
  carriedSkills = [],
  defenderHealth,
  defenderTrait,
  hitCount,
  manualPower,
  onHitCountChange,
  onAttackerHealthChange,
  onAttackerHealthInputModeChange,
  onAttackerHealthPercentChange,
  onDefenderHealthChange,
  onDefenderHealthInputModeChange,
  onDefenderHealthPercentChange,
  onManualPowerChange,
  onPowerOverrideChange,
  onSkillSelect,
  onTraitContextChange,
  result,
  selectedSkill,
  skills,
  powerDisplayMode = "static",
  negativeStatusEnabled = false,
  powerOverride,
  powerMode: _powerMode = "base",
  traitContext = {},
}) {
  const { tc, typeLabel, entityName, entityDescription } = useCalculatorLocale();
  const [hitDraft, setHitDraft] = useState(String(hitCount));
  const normalizedPowerDisplayMode =
    powerDisplayMode === "panel" ? "panel" : "static";
  const hasUnifiedPowerOverride = powerOverride !== undefined;
  const activePowerOverride = hasUnifiedPowerOverride
    ? powerOverride
    : null;
  const choiceTraitInput = (attackerTraits.length ? attackerTraits : [attackerTrait])
    .some((trait) => supportsChoiceTrait(trait?.displayName ?? trait?.name)) ? getChoiceTraitInput(selectedSkill) : null;
  const dynamicInputs = withoutTraitLinkedSkillInputs(mergeDynamicInputs(
    dynamicInputsForSkill(selectedSkill, {
      includeNegativeStatusEffects: negativeStatusEnabled,
      includeStatusEffects: true,
    }),
    result?.inputs ?? [],
    choiceTraitInput ? [choiceTraitInput] : [],
  ), attackerTraits);
  const editableHitCountInput = dynamicInputs.find(
    (input) => input.drivesHitCount === true,
  );
  const hitCountMaximum = editableHitCountInput
    ? editableHitCountInput.max ?? Number.POSITIVE_INFINITY
    : 99;
  const attackPresentation = getS5PreviewTraitPresentation(attackerTrait, "attacker");
  const defensePresentation = getS5PreviewTraitPresentation(defenderTrait, "defender");
  const showAttackerTrait = attackerTrait && attackPresentation?.visible !== false;
  const showDefenderTrait = defenderTrait && defensePresentation?.visible !== false;
  const attackerTraitInputs = attackPresentation?.inputs ?? attackerTrait?.inputs ??
    (attackerTrait?.conditionKey
      ? [{
          defaultValue: false,
          key: attackerTrait.conditionKey,
          label: attackerTrait.conditionLabel,
          type: "boolean",
        }]
      : []);
  const defenderTraitInputs = defensePresentation?.inputs ?? defenderTrait?.inputs ??
    (defenderTrait?.conditionKey
      ? [{
          defaultValue: false,
          key: defenderTrait.conditionKey,
          label: defenderTrait.conditionLabel,
          type: "boolean",
        }]
      : []);
  const hasAttackerHpRule =
    dynamicInputs.some(
      (input) => dynamicInputContextKey(input) === "attackerHpPercent",
    ) ||
    attackerTraitInputs.some(
      (input) => dynamicInputContextKey(input) === "attackerHpPercent",
    );
  const hasDefenderHpRule =
    dynamicInputs.some(
      (input) => dynamicInputContextKey(input) === "defenderHpPercent",
    ) ||
    defenderTraitInputs.some(
      (input) => dynamicInputContextKey(input) === "defenderHpPercent",
    );
  const positionTraitStep = result?.formulaSteps?.find((step) => step.label === "向心力");
  const resolutionSummary = describeResolution(result) ||
    (positionTraitStep ? `向心力：威力 +${positionTraitStep.after}` : "");
  const effectiveAttackerTraits = attackerTraits.length > 0
    ? attackerTraits
    : attackerTrait
      ? [attackerTrait]
      : [];
  const lifesteal = resolveLifestealCapability({
    persistentLifestealPercent: attackerLifestealPercent,
    traits: effectiveAttackerTraits,
  });
  const showsLifestealCapability =
    lifesteal.percent > 0 ||
    effectiveAttackerTraits.some((trait) =>
      ["戏耍", "贪得无厌"].includes(trait?.displayName ?? trait?.name)
    );
  const effectiveType = result?.typeLabel ?? selectedSkill.type;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 命中次数随技能切换，渲染期写入会丢掉半成品输入
    setHitDraft(String(hitCount));
  }, [hitCount]);

  return (
    <div className="single-skill-editor">
      <div className="skill-parameter-row">
        <div className="field-group field-group--skill">
          <SkillPicker
            ariaLabel={tc("选择技能")}
            onSelect={onSkillSelect}
            selected={selectedSkill}
            skills={skills}
          />
        </div>

        <label className="skill-effect-card__power-input single-skill-power">
          <small>{normalizedPowerDisplayMode === "panel" ? tc("显示威力") : tc("静态威力")}</small>
          <PowerDraftInput
            key={`${selectedSkill?.id}-${normalizedPowerDisplayMode}`}
            ariaLabel={normalizedPowerDisplayMode === "panel" ? tc("显示威力") : tc("静态威力")}
            isManual={Boolean(activePowerOverride) || result?.powerSource === "legacy-displayed" || result?.powerSource === "manual-panel"}
            mode={normalizedPowerDisplayMode}
            onClear={() => onPowerOverrideChange?.(null)}
            onCommit={(value) => {
              if (hasUnifiedPowerOverride) onPowerOverrideChange?.({ mode: normalizedPowerDisplayMode, value });
              else onManualPowerChange?.(value);
            }}
            value={normalizedPowerDisplayMode === "panel"
              ? result?.panelPower ?? result?.effectivePower ?? manualPower ?? selectedSkill?.basePower
              : result?.staticPower ?? displayedSkillPower(selectedSkill, result) ?? manualPower ?? selectedSkill?.basePower}
          />
        </label>
        <div className="skill-facts" aria-label={tc("技能属性")}>
          <span className="skill-fact">
            {selectedSkill.category ? <Sword aria-hidden="true" size={17} weight="fill" /> : null}
            {tc(CATEGORY_LABELS[selectedSkill.category] ?? selectedSkill.category ?? "—")}
          </span>
          <span
            className={`type-chip${effectiveType ? ` type-chip--${effectiveType}` : ""}`}
            style={getElementToneStyle(effectiveType)}
          >
            {typeLabel(effectiveType ?? "—")}
          </span>
          <span className="skill-fact">
            <Lightning aria-hidden="true" size={17} weight="fill" />{tc("能耗 ")}{tc(result?.skillCost ?? selectedSkill.cost ?? "—")}
          </span>
        </div>
      </div>

      <div aria-label={tc("技能效果与实时解算")} className="skill-effect-card">
        <div className="skill-effect-card__copy">
          <Lightning aria-hidden="true" size={16} weight="fill" />
          <p>{selectedSkill.description ? entityDescription("skill", selectedSkill) : tc("无额外效果。")}</p>
        </div>
        <SkillUsageSummary result={result} />
        {canActivateSkill ? <button type="button" className="skill-follow-up" onClick={onSkillActivate}>
          {tc(skillActivationLabel)}
        </button> : null}
        {dynamicInputs.length > 0 || hasAttackerHpRule || hasDefenderHpRule ? (
          <div aria-label={tc("动态技能条件")} className="skill-effect-card__conditions">
            {hasAttackerHpRule && attackerHealth ? (
              <HealthInput
                currentHp={attackerHealth.currentHp}
                defaultMode="percent"
                label="攻击方"
                maxHp={attackerHealth.maxHp}
                onCurrentHpChange={onAttackerHealthChange}
                onInputModeChange={onAttackerHealthInputModeChange}
                onPercentChange={onAttackerHealthPercentChange}
                percentValue={attackerHealth.percent}
              />
            ) : null}
            {hasDefenderHpRule && defenderHealth ? (
              <HealthInput
                currentHp={defenderHealth.currentHp}
                defaultMode="percent"
                label="防御方"
                maxHp={defenderHealth.maxHp}
                onCurrentHpChange={onDefenderHealthChange}
                onInputModeChange={onDefenderHealthInputModeChange}
                onPercentChange={onDefenderHealthPercentChange}
                percentValue={defenderHealth.percent}
              />
            ) : null}
            <BurstSourceControls
              context={traitContext}
              inputs={dynamicInputs}
              onChange={onTraitContextChange}
            />
            {dynamicInputs
              .filter(
                (input) =>
                  (dynamicInputContextKey(input) !== "attackerHpPercent" || !attackerHealth) &&
                  (dynamicInputContextKey(input) !== "defenderHpPercent" || !defenderHealth),
              )
              .filter((input) =>
                isDynamicInputVisible(input, traitContext),
              )
              .filter((input) => !input.burstSource)
              .map((input) =>
              input.type === "choice" ? (
                <div
                  aria-label={tc(input.label)}
                  className="skill-condition-choice"
                  key={dynamicInputId(input)}
                  role="group"
                >
                  {input.options.map((option) => (
                    <button
                      aria-pressed={
                        dynamicInputValue(input, traitContext) ===
                        option.value
                      }
                      key={option.value}
                      onClick={() =>
                        onTraitContextChange?.(dynamicInputId(input), option.value)
                      }
                      type="button"
                    >
                      {tc(option.label)}
                    </button>
                  ))}
                </div>
              ) : input.type === "boolean" ? (
                <label className="skill-condition-toggle" key={dynamicInputId(input)}>
                  <input
                    checked={Boolean(
                      dynamicInputValue(input, traitContext),
                    )}
                    onChange={(event) =>
                      onTraitContextChange?.(dynamicInputId(input), event.target.checked)
                    }
                    type="checkbox"
                  />
                  <span>{tc(input.label)}</span>
                </label>
              ) : (
                <label className="skill-condition-number" key={dynamicInputId(input)}>
                  <span>{tc(input.label)}</span>
                  <input
                    aria-label={tc(input.label)}
                    max={input.max}
                    min={input.min}
                    onFocus={(event) => {
                      if (dynamicInputContextKey(input) === "energy") {
                        event.currentTarget.select();
                      }
                    }}
                    onChange={(event) => {
                      if (event.target.value !== "") {
                        onTraitContextChange?.(
                          dynamicInputId(input),
                          clampDynamicInput(input, event.target.value),
                        );
                      }
                    }}
                    type="number"
                    value={
                      (dynamicInputContextKey(input) === "actualSkillCost" ? result?.effectiveCostInput : undefined) ?? dynamicInputValue(input, traitContext) ?? ""
                    }
                  />
                  <UsageCountActions input={input} value={dynamicInputValue(input, traitContext)} onChange={(value) => onTraitContextChange?.(dynamicInputId(input), value)} />
                </label>
              ),
            )}
          </div>
        ) : null}
        <div className="skill-effect-card__power" aria-label={tc("技能威力")}>
          {resolutionSummary ? (
            <span className="skill-effect-card__formula">
              {tc(resolutionSummary)}
            </span>
          ) : dynamicInputs.length > 0 && result?.status === "exact" ? (
            <span className="skill-effect-card__formula">{tc("当前条件未触发加成 ")}</span>
          ) : null}
          {activePowerOverride?.mode === "static" ||
          activePowerOverride?.mode === "actual" ? (
            <span className="skill-effect-card__formula">{tc("静态威力已手动填写")}</span>
          ) : null}
        </div>
      </div>

      <details className="manual-skill-settings">
        <summary>{tc("手动调整")}</summary>
        <div className="manual-parameter-grid">
          <div className="field-group manual-hit-field">
            <span>{tc("连击次数")}</span>
            <button className="manual-hit-reset" type="button" onClick={() => {
              const value = selectedSkill?.name === "传感器" && result?.automaticHitCount !== undefined
                ? result.automaticHitCount
                : Math.min(hitCountMaximum, getDefaultHitCount(selectedSkill) + (Number(result?.automaticHitCountAdd) || 0));
              setHitDraft(String(value));
              if (selectedSkill?.name === "传感器") onHitCountChange(value, { reset: true });
              else onHitCountChange(value);
            }}>{tc("恢复默认")}</button>
            <div className="manual-hit-stepper">
            <button type="button" aria-label={tc("减少连击次数")} disabled={Number(hitDraft) <= 1} onClick={() => {
              const value = Math.max(1, Math.floor(toNumber(hitDraft, hitCount)) - 1);
              setHitDraft(String(value)); onHitCountChange(value);
            }}>−</button>
            <input
              aria-label={tc("连击次数")}
              max={Number.isFinite(hitCountMaximum) ? hitCountMaximum : undefined}
              min="1"
              onChange={(event) => {
                setHitDraft(event.target.value);
                if (event.target.value !== "") {
                  onHitCountChange(
                    Math.min(
                      hitCountMaximum,
                      Math.max(1, Math.floor(toNumber(event.target.value, 1))),
                    ),
                  );
                }
              }}
              onBlur={() => {
                const normalized = Math.min(
                  hitCountMaximum,
                  Math.max(1, Math.floor(toNumber(hitDraft, hitCount))),
                );
                setHitDraft(String(normalized));
                onHitCountChange(normalized);
              }}
              type="number"
              value={hitDraft}
            />
            <button type="button" aria-label={tc("增加连击次数")} disabled={Number(hitDraft) >= hitCountMaximum} onClick={() => {
              const value = Math.min(hitCountMaximum, Math.max(1, Math.floor(toNumber(hitDraft, hitCount))) + 1);
              setHitDraft(String(value)); onHitCountChange(value);
            }}>+</button>
            </div>
          </div>
        </div>
      </details>

      {showAttackerTrait || showDefenderTrait ? (
        <div className="trait-grid">
          {showAttackerTrait ? (
            <article className="trait-card trait-card--attack">
              <header>
                <Sword aria-hidden="true" size={17} weight="fill" />{tc("攻击特性 ")}</header>
              <strong>{entityName("trait", attackerTrait)}</strong>
              <p>{entityDescription("trait", attackerTrait)}</p>
              <div className="trait-inputs">
                {showsLifestealCapability ? (
                  <small className="trait-capability-note">{tc("吸血 ")}{tc(lifesteal.levels)}{tc("层 · ")}{tc(lifesteal.percent)}%
                  </small>
                ) : null}
                <TraitAutomaticStack
                  automaticStack={attackerTrait.automaticStack}
                  skills={carriedSkills}
                />
                <TraitInputs
                  context={traitContext}
                  inputs={attackerTraitInputs.filter(
                    (input) =>
                      dynamicInputContextKey(input) !== "attackerHpPercent" ||
                      !attackerHealth,
                  )}
                  onChange={onTraitContextChange}
                />
                <S5PreviewTraitSummary trait={attackerTrait} role="attacker" context={traitContext} levelInputShown={hasBattleLevelInput(attackerTraitInputs)} />
              </div>
            </article>
          ) : null}
          {showDefenderTrait ? (
            <article className="trait-card trait-card--defense">
              <header>
                <Shield aria-hidden="true" size={17} weight="fill" />{tc("防御特性 ")}</header>
              <strong>{entityName("trait", defenderTrait)}</strong>
              <p>{entityDescription("trait", defenderTrait)}</p>
              <div className="trait-inputs">
                <TraitInputs
                  context={traitContext}
                  inputs={defenderTraitInputs.filter(
                    (input) =>
                      dynamicInputContextKey(input) !== "defenderHpPercent" ||
                      !defenderHealth,
                  )}
                  onChange={onTraitContextChange}
                />
                <S5PreviewTraitSummary trait={defenderTrait} role="defender" context={traitContext} levelInputShown={hasBattleLevelInput(defenderTraitInputs)} />
              </div>
            </article>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
