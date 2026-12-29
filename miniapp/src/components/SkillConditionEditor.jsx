import { isRandomPower, requiresSkillPower } from "../view-models/skill-filters.js";
import SkillUsageSummary from "./SkillUsageSummary.jsx";
import { useEffect, useState } from "react";
import { Button, Input, Text, View } from "@tarojs/components";
import { ConditionField } from "./ConditionField.jsx";
import {
  getStatusSkillTriggerPreview,
  hasStatusHitCountCoefficient,
  isPureStatusSkill,
} from "../shared/domain/skill-status-effects.js";
import {
  getDefaultHitCount,
  getEditableHitCountInput,
} from "../shared/domain/skill-effects.js";
import { getVisibleSkillInputs } from "../view-models/skills.js";

function eventValue(event) {
  return event?.detail?.value ?? event?.target?.value ?? "";
}

function numericValue(event, minimum = 0, maximum) {
  const numeric = Number(eventValue(event));
  const safe = Number.isFinite(numeric) ? numeric : minimum;
  return Math.min(
    maximum ?? Number.POSITIVE_INFINITY,
    Math.max(minimum, safe),
  );
}

function StatusCountField({
  decreaseLabel,
  increaseLabel,
  inputLabel,
  label,
  onChange,
  status,
  value,
}) {
  const safeValue = Math.min(99, Math.max(1, Math.floor(Number(value) || 1)));
  return (
    <View className="condition-editor__field condition-editor__field--number">
      <View className="condition-editor__field-heading">
        <Text className="condition-editor__label">{label}</Text>
        <Text className="condition-editor__power-status">{status}</Text>
      </View>
      <View className="condition-editor__number-stepper">
        <Button
          aria-label={decreaseLabel}
          className={safeValue <= 1
            ? "condition-editor__step-button condition-editor__step-button--disabled"
            : "condition-editor__step-button"}
          disabled={safeValue <= 1}
          onClick={() => onChange(safeValue - 1)}
        >
          −
        </Button>
        <Input
          aria-label={inputLabel}
          className="condition-editor__input"
          inputMode="numeric"
          min="1"
          max="99"
          onInput={(event) => onChange(Math.min(
            99,
            Math.max(1, Math.floor(numericValue(event, 1, 99))),
          ))}
          type="number"
          value={safeValue}
        />
        <Button
          aria-label={increaseLabel}
          className="condition-editor__step-button"
          disabled={safeValue >= 99}
          onClick={() => onChange(safeValue + 1)}
        >
          +
        </Button>
      </View>
    </View>
  );
}

const BURST_GROUPS = ["特性", "技能", "印记"];

function BurstSourceSelector({ context, inputs, onChange }) {
  const [open, setOpen] = useState(false);
  const [activeGroup, setActiveGroup] = useState(BURST_GROUPS[0]);
  const selectedCount = inputs.filter((input) =>
    (context[input.contextKey ?? input.key] ?? input.defaultValue) === true
  ).length;
  const groups = BURST_GROUPS.map((group) => ({
    inputs: inputs.filter((input) => input.burstGroup === group),
    label: group,
  })).filter((group) => group.inputs.length > 0);
  const visibleGroup = groups.find((group) => group.label === activeGroup)
    ?? groups[0];
  return (
    <View className="condition-editor__burst-sources">
      <Button
        aria-expanded={open}
        aria-label="选择迸发来源"
        className="condition-editor__burst-summary"
        hoverClass="condition-editor__burst-summary--pressed"
        onClick={() => setOpen((value) => !value)}
      >
        <View className="condition-editor__burst-summary-copy">
          <Text className="condition-editor__burst-title">迸发来源</Text>
          <Text className="condition-editor__burst-count">
            已选 {selectedCount}/{inputs.length}
          </Text>
        </View>
        <Text className="condition-editor__burst-chevron">{open ? "⌃" : "⌄"}</Text>
      </Button>
      {open ? (
        <View aria-label="迸发来源" className="condition-editor__burst-panel">
          <View aria-label="迸发来源分类" className="condition-editor__burst-tabs">
            {groups.map((group) => {
              const groupSelectedCount = group.inputs.filter((input) =>
                (context[input.contextKey ?? input.key] ?? input.defaultValue) === true
              ).length;
              const active = visibleGroup?.label === group.label;
              return (
                <Button
                  aria-label={`查看${group.label}迸发来源`}
                  aria-pressed={active}
                  className={active
                    ? "condition-editor__burst-tab condition-editor__burst-tab--active"
                    : "condition-editor__burst-tab"}
                  key={group.label}
                  onClick={() => setActiveGroup(group.label)}
                >
                  <Text>{group.label}</Text>
                  {groupSelectedCount > 0 ? <Text>{groupSelectedCount}</Text> : null}
                </Button>
              );
            })}
          </View>
          {visibleGroup ? (
            <View className="condition-editor__burst-group" key={visibleGroup.label}>
              <View className="condition-editor__burst-list">
                  {visibleGroup.inputs.map((input) => {
                    const key = input.contextKey ?? input.key;
                    const active = (context[key] ?? input.defaultValue) === true;
                    return (
                      <Button
                        aria-label={input.label}
                        aria-pressed={active}
                        className={active
                          ? "condition-editor__burst-source condition-editor__burst-source--active"
                          : "condition-editor__burst-source"}
                        key={key}
                        onClick={() => onChange({ ...context, [key]: !active })}
                      >
                        <View className="condition-editor__burst-source-copy">
                          <Text className="condition-editor__burst-source-name">
                            {input.label}
                          </Text>
                          <Text className="condition-editor__burst-source-description">
                            {input.burstDescription}
                          </Text>
                        </View>
                        <Text className="condition-editor__burst-source-state">
                          {active ? "✓" : ""}
                        </Text>
                      </Button>
                    );
                  })}
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export default function SkillConditionEditor({
  collapsible = false,
  context,
  direction,
  feedback,
  onApply,
  onContextChange,
  onDirectionChange,
  presentation,
  result,
  skill,
  statusActivation,
}) {
  const inputs = presentation?.inputs ?? getVisibleSkillInputs(skill, context);
  const burstInputs = inputs.filter((input) => input.burstSource === true);
  const linkedEnergy = Number.isInteger(presentation?.linkedEnemyEnergy)
    && inputs.some((input) => (input.contextKey ?? input.key) === "enemyEnergy");
  const regularInputs = inputs.filter((input) => input.burstSource !== true
    && !(linkedEnergy && (input.contextKey ?? input.key) === "enemyEnergy"));
  const pureStatusSkill = isPureStatusSkill(skill);
  const randomPower = isRandomPower(skill);
  const staticOnly = requiresSkillPower(skill) && !randomPower;
  const powerOverride = result?.powerSource === "legacy-displayed"
    ? { mode: "panel", value: result.panelPower }
    : direction.overrides?.powerOverride;
  const savedMode = powerOverride?.mode;
  const resetLegacy = result?.powerSource === "legacy-displayed" || direction.overrides?.powerMode === "displayed"
    ? { powerMode: "base", displayedPower: null }
    : null;
  const defaultMode = !staticOnly && savedMode === "panel" ? "panel" : "static";
  const [manualOpen, setManualOpen] = useState(false);
  const [powerMode, setPowerMode] = useState(defaultMode);

  useEffect(() => {
    setPowerMode(defaultMode);
  }, [defaultMode, savedMode, skill?.id]);

  const manualPower = powerOverride?.mode === powerMode
    ? powerOverride.value
    : null;
  const automaticPower = powerMode === "panel"
    ? result?.panelPower ?? result?.effectivePower
    : result?.staticPower ?? result?.skillPower ?? skill?.basePower;
  const powerValue = manualPower ?? automaticPower ?? "";
  const powerLabel = powerMode === "panel" ? "显示威力" : "静态威力";
  const basePower = skill?.basePower === null || skill?.basePower === undefined
    ? null
    : Math.max(0, Number(skill.basePower) || 0);
  const editableHitCountInput = getEditableHitCountInput(skill);
  const resolvedHitCountMaximum = editableHitCountInput
    ? editableHitCountInput.max ?? Number.POSITIVE_INFINITY
    : 99;
  const resolvedHitCount = Math.min(
    resolvedHitCountMaximum,
    Math.max(
      1,
      Math.floor(
        Number(result?.hitCount ?? getDefaultHitCount(skill)) || 1,
      ),
    ),
  );
  const defaultHitCount = skill?.name === "传感器" && result?.automaticHitCount !== undefined
    ? result.automaticHitCount
    : Math.min(resolvedHitCountMaximum, getDefaultHitCount(skill) +
        (editableHitCountInput ? Number(result?.automaticHitCountAdd) || 0 : 0));
  const configuredHitCount = Number(direction?.hitCount);
  const hitCount = editableHitCountInput || skill?.name === "传感器"
    ? resolvedHitCount
    : Number.isFinite(configuredHitCount) && configuredHitCount >= 1
      ? Math.min(99, Math.floor(configuredHitCount))
      : resolvedHitCount;
  const statusHitCountConfigurable = hasStatusHitCountCoefficient(skill);
  const storedStatusTriggerCount = Number(direction?.statusTriggerCount);
  const statusTriggerCount = Number.isFinite(storedStatusTriggerCount) &&
      storedStatusTriggerCount >= 1
    ? Math.min(99, Math.floor(storedStatusTriggerCount))
    : statusHitCountConfigurable
      ? 1
      : hitCount;
  const statusPreview = pureStatusSkill
    ? getStatusSkillTriggerPreview(skill, {
        context: { ...context, choiceTrait: presentation?.choiceTrait },
        hitCount,
        triggerCount: statusTriggerCount,
      })
    : null;
  const statusEffectHint = [
    statusPreview?.cumulativeEffect === "待满足触发条件" ? null : statusPreview?.cumulativeEffect,
    presentation?.negativeStatusEffectHint,
  ].filter(Boolean).join(" · ") || statusPreview?.cumulativeEffect || "当前规则暂未收录可结算效果";
  const updateStatusTriggerCount = (count) => {
    if (statusActivation?.onTriggerCountChange) {
      statusActivation.onTriggerCountChange(count);
      return;
    }
    onDirectionChange({ statusTriggerCount: count });
  };
  const updateStatusHitCount = (count) => {
    if (statusActivation?.onHitCountChange) {
      statusActivation.onHitCountChange(count);
      return;
    }
    onDirectionChange({ hitCount: count });
  };
  const updateDamageHitCount = (count, { reset = false } = {}) => {
    const normalized = Math.max(1, Math.floor(Number(count) || 1));
    if (!editableHitCountInput) {
      onDirectionChange({
        hitCount: normalized,
        ...(skill?.name === "传感器" ? {
          overrides: { hitCount: reset ? null : Math.max(1, normalized - (Number(result?.automaticHitCountAdd) || 0)) },
        } : {}),
      });
      return;
    }
    const automaticHitCountAdd = Math.floor(
      Number(result?.automaticHitCountAdd) || 0,
    );
    const baseHitCount = Math.max(
      editableHitCountInput.min ?? 1,
      normalized - automaticHitCountAdd,
    );
    onContextChange({
      ...context,
      [editableHitCountInput.contextKey]: baseHitCount,
    });
  };

  function updateInput(input, value) {
    const key = input.contextKey ?? input.key ?? input.id;
    const next = { ...context, [key]: value };
    if (key === "betMode") {
      next[input.id] = value;
      onContextChange(next, key);
    } else {
      onContextChange(next);
    }
  }

  return (
    <View aria-label="技能条件" className="condition-editor">
      {presentation?.description || presentation?.effectHint || presentation?.usageSummary ? (
        <View className="condition-editor__skill-note">
          {presentation.description ? (
            <Text className="condition-editor__skill-description">
              {presentation.description}
            </Text>
          ) : null}
          <SkillUsageSummary summary={presentation.usageSummary} usage={presentation.usage} nextHint={presentation.effectHint} details={presentation.usageDetails} />
          {presentation.effectHint && !presentation.usageSummary ? (
            <Text className={presentation.usageSummary ? "skill-usage__next" : "condition-editor__skill-effect"}>
              {presentation.effectHint}
            </Text>
          ) : null}
        </View>
      ) : null}
      {linkedEnergy ? (
        <Text className="condition-editor__skill-effect">敌方能量 {presentation.linkedEnemyEnergy} · 回合联动</Text>
      ) : null}
      {regularInputs.map((input, index) => (
        <View key={input.id ?? input.contextKey ?? input.key}>
        <ConditionField
          input={input}
          onChange={(value) => updateInput(input, value)}
          value={
            ((input.contextKey ?? input.key) === "actualSkillCost" ? result?.effectiveCostInput : undefined) ??
            context[input.contextKey ?? input.key ?? input.id] ??
            context[input.id] ??
            input.defaultValue
          }
        />
          {burstInputs.length > 0 && index === 0 ? (
            <BurstSourceSelector
              context={context}
              inputs={burstInputs}
              onChange={onContextChange}
            />
          ) : null}
        </View>
      ))}
      {pureStatusSkill ? (
        <View aria-label="状态触发与效果预览" className="condition-editor__status-trigger">
          <View className="condition-editor__status-heading">
            <View className="condition-editor__status-copy">
              <Text className="condition-editor__label">状态效果</Text>
              <Text className="condition-editor__status-help">
                不直接造成伤害
              </Text>
            </View>
            {statusActivation?.available ? (
              <Button
                aria-label={statusActivation.repeatableUse ? "使用技能" : statusActivation.negativeStatus
                  ? statusActivation.active ? "取消使用状态技能" : "使用状态技能"
                  : statusActivation.active ? "取消状态触发" : "触发状态技能"}
                aria-pressed={!statusActivation.repeatableUse && statusActivation.active === true}
                className={statusActivation.active && !statusActivation.repeatableUse
                  ? "condition-editor__status-toggle condition-editor__status-toggle--active"
                  : "condition-editor__status-toggle"}
                onClick={statusActivation.onToggle}
              >
                {statusActivation.repeatableUse ? "使用技能" : statusActivation.negativeStatus
                  ? statusActivation.active ? "已使用" : "使用"
                  : statusActivation.active ? "已触发" : "触发"}
              </Button>
            ) : null}
          </View>
          {statusPreview?.repeatable ? (
            <View aria-label="状态触发次数与累计效果" className="condition-editor__manual-fields">
              <StatusCountField
                decreaseLabel="减少状态触发次数"
                increaseLabel="增加状态触发次数"
                inputLabel="状态触发次数"
                label="触发次数"
                onChange={updateStatusTriggerCount}
                status="默认 1 次"
                value={statusTriggerCount}
              />
              {statusPreview.hitCountConfigurable ? (
                <StatusCountField
                  decreaseLabel="减少每次连击数"
                  increaseLabel="增加每次连击数"
                  inputLabel="每次连击数"
                  label="每次连击数"
                  onChange={updateStatusHitCount}
                  status={`默认 ${statusPreview.defaultHitCount} 连击`}
                  value={hitCount}
                />
              ) : null}
              <View className={statusPreview.hitCountConfigurable
                ? "condition-editor__field condition-editor__field--preview condition-editor__field--cumulative"
                : "condition-editor__field condition-editor__field--preview"}
              >
                <View className="condition-editor__field-heading">
                  <Text className="condition-editor__label">{statusActivation?.repeatableUse ? "本次效果" : (statusActivation?.active ?? result?.usageSummary?.count > 0) ? "累计效果" : "触发后预览"}</Text>
                  <Text className="condition-editor__power-status">
                    {statusPreview.hitCountConfigurable
                      ? `${statusTriggerCount} 次 × ${hitCount} 连击`
                      : `${statusTriggerCount} 次`}
                  </Text>
                </View>
                <View className="condition-editor__status-preview">
                  <Text>{statusEffectHint}</Text>
                </View>
              </View>
            </View>
          ) : (
            <View className="condition-editor__status-preview condition-editor__status-preview--single">
              <Text className="condition-editor__label">触发效果</Text>
              <Text>{statusEffectHint}</Text>
            </View>
          )}
          {statusPreview?.repeatable ? (
            <Text className="condition-editor__status-unit-effect">
              每次触发{statusPreview.hitCountConfigurable
                ? `（${hitCount} 连击）`
                : ""}：{statusPreview.unitEffect}
            </Text>
          ) : null}
        </View>
      ) : (
      <>
        {collapsible ? (
          <Button className="power-summary" aria-expanded={manualOpen} hoverClass="button-hover"
            onClick={() => setManualOpen(!manualOpen)}>
            <Text>威力与连击</Text>
            <Text>{randomPower && !powerOverride ? "本次威力待填" : !powerOverride && result?.discSwapSummary
              ? result.discSwapSummary
              : `${powerOverride ? powerLabel : "威力自动"} ${powerValue === "" ? "—" : powerValue}`} · {hitCount} 连击 {manualOpen ? "⌃" : "⌄"}</Text>
          </Button>
        ) : null}
        {!collapsible || manualOpen ? (
      <View className="condition-editor__manual">
        <View aria-label="威力口径" className="condition-editor__power-modes">
          {(staticOnly
            ? [["static", "静态威力"]]
            : [["static", "静态威力"], ["panel", "显示威力"]]
          ).map(([mode, label]) => (
            <Button
              aria-pressed={powerMode === mode}
              className={powerMode === mode
                ? "condition-editor__power-mode condition-editor__power-mode--active"
                : "condition-editor__power-mode"}
              key={mode}
              onClick={() => setPowerMode(mode)}
            >
              {label}
            </Button>
          ))}
        </View>
        <View aria-label="基础技能参数" className="condition-editor__base-reference">
          <Text>基础威力 {randomPower ? "随机" : basePower ?? "待补"}</Text>
          <Text>技能默认 {defaultHitCount} 连击</Text>
        </View>
        <View aria-label="威力与连击参数" className="condition-editor__manual-fields">
          <View className="condition-editor__field condition-editor__field--number">
            <View className="condition-editor__field-heading condition-editor__power-heading">
              <Text className="condition-editor__label">{powerLabel}</Text>
              {powerOverride ? (
                <Button
                  aria-label="恢复自动威力"
                  className="condition-editor__power-reset"
                  onClick={() => onDirectionChange({
                    overrides: {
                      basePower: undefined,
                      ...resetLegacy,
                      powerOverride: null,
                    },
                  })}
                >
                  恢复自动
                </Button>
              ) : (
                <Text className="condition-editor__power-status">自动</Text>
              )}
            </View>
            <Input
              aria-label={powerLabel}
              className="condition-editor__input"
              inputMode="numeric"
              min="0"
              max="9999"
              onInput={(event) => {
                const raw = eventValue(event);
                const invalidPanel = skill?.name === "广播" && powerMode === "panel" &&
                  (!/^\d+$/u.test(raw) || Number(raw) > 9999);
                onDirectionChange({
                  overrides: {
                    basePower: undefined,
                    ...resetLegacy,
                    powerOverride: raw === "" || invalidPanel
                      ? null
                      : {
                          mode: powerMode,
                          value: Math.round(numericValue(event, 0, 9999)),
                        },
                  },
                });
              }}
              type="number"
              value={powerValue}
            />
          </View>
          <View className="condition-editor__field condition-editor__field--number">
            <View className="condition-editor__field-heading">
              <Text className="condition-editor__label">伤害连击数</Text>
              <Button className="condition-editor__power-reset" aria-label="恢复默认连击数" onClick={() => updateDamageHitCount(defaultHitCount, { reset: true })}>恢复默认</Button>
            </View>
            <View className="condition-editor__number-stepper">
            <Button className="condition-editor__step-button" aria-label="减少连击数" disabled={hitCount <= 1} onClick={() => updateDamageHitCount(hitCount - 1)}>−</Button>
            <Input
              aria-label="连击数"
              className="condition-editor__input"
              inputMode="numeric"
              min="1"
              max={resolvedHitCountMaximum}
              onInput={(event) => updateDamageHitCount(numericValue(event, 1, resolvedHitCountMaximum))}
              type="number"
              value={hitCount}
            />
            <Button className="condition-editor__step-button" aria-label="增加连击数" disabled={hitCount >= resolvedHitCountMaximum} onClick={() => updateDamageHitCount(hitCount + 1)}>+</Button>
            </View>
          </View>
        </View>
      </View>
        ) : null}
      </>
      )}
      {onApply ? (
        <View className="condition-editor__activation">
          <Button
            aria-label="应用当前技能状态"
            className="condition-editor__apply"
            hoverClass="button-hover"
            onClick={onApply}
          >
            应用技能
          </Button>
          {feedback ? (
            <Text aria-live="polite" className="condition-editor__feedback">
              {feedback}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
