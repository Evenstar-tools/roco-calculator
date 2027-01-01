import { useCalculatorLocale } from "../i18n/calculator-text.js";
import { DamageSourceTable } from "./DamageSourceTable.jsx";
import { displayLevelCoefficient, displayNumber } from "./formula-format.js";
import { isTigerTrait } from "../domain/s6-tiger.js";
import { variableHitGroups } from "../domain/result-presentation.js";
import { snapToInteger } from "../domain/damage.js";
import { gainLabels, gainTermLabel, sourceLabel } from "../domain/gain-provenance.js";
import { CaretDown, SlidersHorizontal } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { StatusHelpButton, StatusReference } from "./StatusReference.jsx";
import {
  MARK_DEFINITIONS,
  markDefinition,
} from "../domain/marks.js";
import {
  BLOODLINE_MAGIC_OPTIONS,
  getBloodlineMagicOption,
} from "../domain/bloodline-magic.js";
import {
  NEGATIVE_STATUS_DEFINITIONS,
  NEGATIVE_STATUS_KEYS,
  normalizeNegativeStatusSide,
} from "../domain/negative-status.js";

function numericValue(value, fallback = 0) {
  const next = Number(value);
  return Number.isFinite(next) ? next : fallback;
}

function stepByLabel(result, label) {
  return result?.formulaSteps?.find((step) => step.label === label);
}

const ATTACK_STAT_LABELS = {
  magicalAttack: "魔攻",
  physicalAttack: "物攻",
};

export function buildFormulaAudit(result) {
  if (!result || result.status !== "exact") return null;

  const attackPanel = stepByLabel(result, "攻击面板");
  const basePower = stepByLabel(result, "基础威力");
  const manualPower = stepByLabel(result, "手动显示威力") ?? stepByLabel(result, "手动静态威力");
  const fixedPower = stepByLabel(result, "固定威力增加");
  const traitFixedPower = stepByLabel(result, "特性固定威力");
  const percentPower = stepByLabel(result, "技能威力百分比") ?? stepByLabel(result, "外部威力加成");
  const sameType = stepByLabel(result, "本系");
  const type = stepByLabel(result, "属性克制");
  const levels = stepByLabel(result, "攻防等级");
  const other = stepByLabel(result, "其他威力乘区");
  const displayPower = stepByLabel(result, "显示威力");
  const damage = stepByLabel(result, "等级系数与攻防比");
  const settlement = stepByLabel(result, "减伤、连击与最终倍率");
  const additional = stepByLabel(result, "星陨追加伤害");
  const damageInput = damage?.input ?? {};
  const settlementInput = settlement?.input ?? {};

  const powerFactors = [
    { label: "本系", value: sameType?.input },
    { label: "克制倍率", value: type?.before ? type.after / type.before : 1 },
    { label: "能力等级", value: levels?.input },
    { label: "其他", value: other?.input },
  ].filter((item) => Number.isFinite(Number(item.value)));

  const primaryPower = basePower ?? manualPower ?? stepByLabel(result, "继承显示威力");
  const primaryIndex = result.formulaSteps?.indexOf(primaryPower) ?? -1;
  const percentIndex = result.formulaSteps?.indexOf(percentPower) ?? -1;
  const fixedSteps = (primaryIndex < 0 ? [] : result.formulaSteps ?? [])
    .slice(primaryIndex + 1, percentIndex < 0 ? undefined : percentIndex)
    .filter((step) => /固定威力|血脉/u.test(step.label) || (
      percentIndex >= 0 && Number.isFinite(Number(step.before)) && Number.isFinite(Number(step.after))
    ))
    .map((step) => ({
      label: step.label,
      amount: Number.isFinite(Number(step.before)) && Number.isFinite(Number(step.after))
        ? Number(step.after) - Number(step.before)
        : Number(step.input) || 0,
    }))
    .filter(({ amount }) => amount !== 0);
  const hasPercentStep = Number.isFinite(Number(percentPower?.before)) &&
    Number.isFinite(Number(percentPower?.after)) && Array.isArray(percentPower?.input);
  const effectivePercentAdds = hasPercentStep
    ? percentPower.input.reduce((sum, value) => sum + (Number(value) || 0), 0)
    : 0;
  const percentRaw = hasPercentStep ? snapToInteger(percentPower.before * (1 + effectivePercentAdds)) : null;
  const hitCount = Math.max(
    1,
    Math.floor(Number(settlementInput.hitCount ?? result.hitCount) || 1),
  );
  const additionalDamage = Number(result.additionalDamage) || 0;
  const reassemblyDamage = Number(result.reassemblyDamage) || 0;
  const traitDamage = Number(result.traitDamage) || 0;

  return {
    skillName: result.skillName,
    attackLabel: ATTACK_STAT_LABELS[attackPanel?.input] ?? "攻击",
    defenseLabel:
      attackPanel?.input === "magicalAttack" ? "魔防" : "物防",
    power: {
      manual: stepByLabel(result, "手动静态威力")?.label,
      manualPanel: stepByLabel(result, "手动显示威力")?.label,
      staticIsSummary: Boolean(stepByLabel(result, "手动显示威力") && !basePower),
      base: primaryPower?.before ?? primaryPower?.input,
      conditional: primaryPower?.after,
      fixed: Number(fixedPower?.input) || 0,
      inheritedBurstFixed:
        Number(result.staticPowerSourceAdds?.inheritedBurst) || 0,
      markFixed: Number(result.staticPowerSourceAdds?.mark) || 0,
      traitFixed: Number(traitFixedPower?.input) || 0,
      static: result.staticPower ?? sameType?.before ?? displayPower?.before ??
        (manualPower?.label === "手动静态威力" ? manualPower.after : undefined),
      effective: sameType?.before ?? displayPower?.before ?? manualPower?.after,
      fixedSteps: stepByLabel(result, "手动显示威力") ? [] : fixedSteps,
      percentBefore: percentPower?.before,
      percentAfter: percentPower?.after,
      percentInputs: percentPower?.input ?? [],
      percentAdds: effectivePercentAdds,
      percentRaw: hasPercentStep && Math.floor(percentRaw) === Number(percentPower.after) ? percentRaw : null,
      hasPercentStep,
      hasPrimary: primaryIndex >= 0,
    },
    formulaPower: {
      factors: powerFactors,
      internal: displayPower?.before ?? manualPower?.after ?? damageInput.calculationPower,
      displayed: damageInput.displayedPower ?? displayPower?.after ?? result.displayPower ?? result.effectivePower,
    },
    numerator: {
      attack: damageInput.attackerStat,
      power: damageInput.calculationPower ?? displayPower?.before,
      coefficient: damageInput.coefficient,
      level: damageInput.level,
      beforeRound: damageInput.unroundedNumerator ?? damage?.before,
      afterRound: damageInput.roundedNumerator,
    },
    oneHit: {
      numerator: damageInput.roundedNumerator,
      defense: damageInput.defenderDefense,
      reduction: damageInput.damageReductionMultiplier ?? 1,
      beforeFloor: damageInput.unroundedOneHit,
      afterFloor: damage?.after,
    },
    total: {
      oneHit: damage?.after,
      finalMultiplier: settlementInput.finalDamageMultiplier ?? 1,
      oneHitAfterFinal:
        settlementInput.oneHitAfterFinal ?? settlement?.before,
      hitCount,
      additionalDamage,
      reassemblyDamage,
      traitDamage,
      value: result.totalDamage,
    },
    additional,
  };
}

function AuditChip({ label, muted = false, tone = "neutral", value }) {
  const { tc } = useCalculatorLocale();
  return (
    <span
      className="formula-audit__chip"
      data-muted={muted ? "true" : undefined}
      data-tone={tone}
    >
      <small>{tc(label)}</small>
      {tc(value)}
    </span>
  );
}

function FormulaRow({ children, title, tone }) {
  const { tc } = useCalculatorLocale();
  return (
    <div className="formula-audit__row" data-tone={tone}>
      <strong>{tc(title)}</strong>
      <div className="formula-audit__expression">{tc(children)}</div>
    </div>
  );
}

function Operator({ children }) {
  const { tc } = useCalculatorLocale();
  return <span className="formula-audit__operator">{tc(children)}</span>;
}

function powerPercentExpression(power, sources = []) {
  const namedTotal = sources.reduce((sum, source) => sum + Number(source.amount), 0);
  const terms = Math.abs(namedTotal - power.percentAdds) < 1e-8
    ? sources
    : power.percentInputs.map((amount) => ({ amount: Number(amount), name: "" }));
  return `（1${terms.filter((source) => source.amount !== 0).map((source) =>
    ` ${source.amount < 0 ? "−" : "+"} ${displayNumber(Math.abs(source.amount) * 100)}%${source.name ? `（${sourceLabel(source)}）` : ""}`
  ).join("")}）`;
}

function fixedPowerLabel(step, gains) {
  const sources = step.label === "固定威力增加" ? gains.fixed
    : step.label === "特性固定威力" ? gains.traitFixed : null;
  if (sources?.length && Math.abs(sources.reduce((sum, source) => sum + source.amount, 0) - step.amount) < 1e-8) {
    return gainLabels(sources);
  }
  return step.label;
}

function HitFormula({ title, attackLabel, defenseLabel, reductionLabel, attack, power, coefficient, level,
  numerator, defense, reduction, oneHit, finalMultiplier = 1, result = oneHit }) {
  const { tc } = useCalculatorLocale();
  return (
    <FormulaRow title={title} tone="one-hit">
      <AuditChip label={attackLabel} tone="one-hit" value={displayNumber(attack)} />
      <Operator>×</Operator>
      <AuditChip label="威力" tone="one-hit" value={displayNumber(power)} />
      <Operator>×</Operator>
      <AuditChip label="等级系数" tone="one-hit" value={displayLevelCoefficient(coefficient, level)} />
      <Operator>→</Operator>
      <span className="formula-audit__rounding">{tc("四舍五入")}</span>
      <AuditChip label="伤害分子" tone="one-hit" value={displayNumber(numerator)} />
      <Operator>÷</Operator>
      <AuditChip label={defenseLabel} tone="one-hit" value={displayNumber(defense)} />
      {Number(reduction) !== 1 && <>
        <Operator>×</Operator>
        <AuditChip label={reductionLabel || "伤害保留"} tone="one-hit" value={displayNumber(reduction)} />
      </>}
      <Operator>→</Operator>
      <span className="formula-audit__rounding">{tc("向下取整")}</span>
      {Number(finalMultiplier) !== 1 && <>
        <AuditChip label="减伤后" tone="one-hit" value={displayNumber(oneHit)} />
        <Operator>×</Operator>
        <AuditChip label="最终倍率" tone="one-hit" value={displayNumber(finalMultiplier)} />
        <Operator>→</Operator>
        <span className="formula-audit__rounding">{tc("向下取整")}</span>
      </>}
      <AuditChip label="结果" tone="result" value={displayNumber(result)} />
    </FormulaRow>
  );
}

function PhantomFormula({ step, prefix = "" }) {
  const { stacks, power, typeMultiplier, basePower, multiplier, stab, excludesRain, hitFormula: hit } = step.input;
  const reassembly = multiplier != null;
  const name = reassembly ? "重组" : "星陨";
  const magical = hit.category === "magical";
  return <>
    <FormulaRow title={prefix + name + "威力"} tone="display">
      {reassembly ? <>
        <AuditChip label={excludesRain ? "本招威力（不含雨天）" : "本招威力"} value={displayNumber(basePower)} tone="display" />
        <Operator>×</Operator>
        <AuditChip label={multiplier === 3 ? "应对防御" : "重组"} value={multiplier * 100 + "%"} tone="display" />
        {stab !== 1 && <>
          <Operator>×</Operator>
          <AuditChip label="幻系本系" value={displayNumber(stab)} tone="display" />
        </>}
      </> : <>
        <AuditChip label="星陨层数" value={stacks} tone="display" />
        <Operator>→</Operator>
        <AuditChip label="层数公式" value={`${stacks}² + 24 × ${stacks} − 24`} tone="display" />
      </>}
      <Operator>=</Operator>
      <AuditChip label="幻系威力" value={displayNumber(power)} tone="display" />
      <Operator>×</Operator>
      <AuditChip label="幻系克制" value={displayNumber(typeMultiplier)} tone="display" />
      {hit.attackDefenseLevelMultiplier !== 1 && <>
        <Operator>×</Operator>
        <AuditChip label="能力等级" value={displayNumber(hit.attackDefenseLevelMultiplier)} tone="display" />
      </>}
      {hit.otherPowerMultiplier !== 1 && <>
        <Operator>×</Operator>
        <AuditChip label="其他倍率" value={displayNumber(hit.otherPowerMultiplier)} tone="display" />
      </>}
      <Operator>=</Operator>
      <AuditChip label="结算威力" value={displayNumber(hit.calculationPower)} tone="result" />
    </FormulaRow>
    <HitFormula
      title={prefix + name + "伤害"} attackLabel={magical ? "魔攻" : "物攻"} defenseLabel={magical ? "魔防" : "物防"}
      attack={hit.attackerStat} defense={hit.defenderDefense} power={hit.calculationPower}
      coefficient={hit.coefficient} level={hit.level} numerator={hit.numerator}
      reduction={hit.damageReductionMultiplier} oneHit={hit.oneHit}
      finalMultiplier={hit.finalDamageMultiplier} result={step.after}
    />
  </>;
}

function TigerFormula({ strike }) {
  const { tc } = useCalculatorLocale();
  const hit = strike.hitFormula;
  return <>
    <FormulaRow title={strike.name} tone="display">
      <AuditChip label={strike.manualCost ? "敌方总能耗（手动）" : strike.afterIce ? "敌方总能耗（加费后）" : "敌方总能耗"} tone="display" value={strike.cost} />
      <Operator>×</Operator>
      <AuditChip label="系数" tone="display" value={strike.factor} />
      <Operator>=</Operator>
      <AuditChip label="每次基础威力" tone="display" value={strike.basePower} />
      {strike.momentumPercent > 0 && <>
        <Operator>×</Operator>
        <AuditChip label="蓄势试算" tone="display" value={`(1 + ${strike.momentumPercent}%)`} />
        <Operator>→</Operator>
        <span className="formula-audit__rounding">{tc("向下取整")}</span>
        <AuditChip label="加成后威力" tone="display" value={strike.power} />
      </>}
      {hit && <>
        <Operator>×</Operator>
        <AuditChip label="本系" tone="display" value={displayNumber(strike.stab)} />
        <Operator>×</Operator>
        <AuditChip label="克制倍率" tone="display" value={displayNumber(strike.typeMultiplier)} />
        <Operator>=</Operator>
        <AuditChip label="冰系物伤威力" tone="result" value={displayNumber(hit.calculationPower)} />
      </>}
      <small className="formula-audit__note">
        {tc("附伤单独结算，不受本招威力 −30% 和连击次数影响。")}
        {tc(strike.momentumEnabled
          ? "已开启蓄势试算，每层 +30%。印记增伤待实测。"
          : "未计入蓄势等威力印记，印记增伤待实测。")}
      </small>
    </FormulaRow>
    {hit && <HitFormula
      title="每次附伤" attackLabel="物攻" defenseLabel="物防"
      attack={strike.attackerStat} defense={strike.defenderDefense}
      power={hit.calculationPower} coefficient={hit.coefficient} level={hit.level}
      numerator={hit.numerator} reduction={hit.damageReductionMultiplier} oneHit={hit.oneHit}
      finalMultiplier={hit.finalDamageMultiplier} result={strike.hitDamages[0]}
    />}
  </>;
}

export function FormulaAudit({ result, bySource = false }) {
  const { tc, entityName } = useCalculatorLocale();
  if (result?.sourceKind === "bloodline") {
    const healingStep = result.formulaSteps?.find(
      (step) => step.label === "血脉魔法回复",
    );
    const endTurnStep = result.formulaSteps?.find(
      (step) => step.label === "血脉魔法后续回复",
    );
    const traitStep = result.formulaSteps?.find(
      (step) => step.label === "戏耍特性伤害",
    );
    const endTurnTicks =
      Number(endTurnStep?.input?.ticks) ||
      (Number(endTurnStep?.before) > 0
        ? Math.round(Number(endTurnStep.after) / Number(endTurnStep.before))
        : 3);
    const actualHealing = Number(traitStep?.input?.actualHealing) || 0;
    const requestedHealing = Number(traitStep?.input?.requestedHealing) || 0;

    return (
      <section className="formula-audit">
        <header>
          <strong>{tc("伤害计算过程")}</strong>
          <span>{tc(result.skillName)}</span>
        </header>
        <FormulaRow title={tc("光合治愈")} tone="power">
          <AuditChip
            label="最大生命 × 15%（立即）"
            tone="power"
            value={displayNumber(healingStep?.after ?? requestedHealing)}
          />
          <Operator>→</Operator>
          <AuditChip
            label="实际回复"
            tone="result"
            value={displayNumber(actualHealing)}
          />
        </FormulaRow>
        {endTurnStep ? (
          <FormulaRow title={tc("后续回复")} tone="power">
            <AuditChip
              label="每回合结束回复"
              tone="power"
              value={displayNumber(endTurnStep.before)}
            />
            <Operator>×</Operator>
            <AuditChip
              label="回合数"
              tone="power"
              value={displayNumber(endTurnTicks)}
            />
            <Operator>=</Operator>
            <AuditChip
              label="名义合计（未扣溢出）"
              tone="result"
              value={displayNumber(endTurnStep.after)}
            />
          </FormulaRow>
        ) : null}
        <FormulaRow title={tc("戏耍真伤")} tone="total">
          <AuditChip label="实际回复" tone="total" value={displayNumber(actualHealing)} />
          <Operator>=</Operator>
          <AuditChip label="结果" tone="result" value={displayNumber(result.totalDamage)} />
        </FormulaRow>
      </section>
    );
  }

  const casts = result?.casts;
  const firstCast = casts?.[0] ?? result;
  const audit = buildFormulaAudit(firstCast);
  if (!audit) {
    return (
      <section className="formula-audit">
        <header>
          <strong>{tc("伤害计算过程")}</strong>
          <span>{tc(result?.reason ?? "选择技能后显示")}</span>
        </header>
      </section>
    );
  }

  const power = audit.power;
  const numerator = audit.numerator;
  const oneHit = audit.oneHit;
  const total = audit.total;
  const phantomSteps = (firstCast.formulaSteps ?? []).filter(step =>
    (step.source === "reviewed-rule:starfall-v1" || step.source === "reviewed-rule:reassembly-v1") &&
    step.input?.hitFormula);
  const counter = stepByLabel(firstCast, "引力偏转 · 星陨魔伤");
  const sequence = firstCast.choiceTraitSequence;
  const hitGroups = variableHitGroups(firstCast);
  const tiger = firstCast.traitSettlements?.find(isTigerTrait);
  const otherTraitDamage = total.traitDamage - (tiger?.damage ?? 0);
  // 只合并能与记录逐段对齐的伤害。变攻连击和特殊真伤保留原有结算说明。
  const showTable = bySource && !hitGroups && !sequence && !otherTraitDamage && (!tiger || tiger.hitFormula) &&
    (counter ? phantomSteps.length > 0 :
      Number.isFinite(numerator.afterRound) && Number.isFinite(firstCast.mainDamage) &&
      firstCast.hitDamages?.every(value => value === total.oneHitAfterFinal)) &&
    firstCast.mainDamage + phantomSteps.reduce((sum, step) => sum + step.after, 0) + total.traitDamage === total.value;
  if (!showTable && phantomSteps.length && (counter || sequence)) {
    return (
      <section className="formula-audit">
        <header>
          <strong>{tc("伤害计算过程")}</strong>
          <span>{tc(firstCast.skillName)}</span>
        </header>
        {phantomSteps.map((step, index) => (
          <PhantomFormula key={index} step={step} prefix={sequence ? step.label.split(" · ")[0] + " · " : ""} />
        ))}
        {sequence && <FormulaRow title="分段合计" tone="total">{sequence.text}</FormulaRow>}
      </section>
    );
  }
  const gains = firstCast.gainSources ?? result.gainSources ?? {};
  const percentSources = [...(power.manual ? [] : gains.staticPercent ?? []), ...(gains.powerPercent ?? [])];
  const factors = audit.formulaPower.factors.filter((factor) => Math.abs(Number(factor.value) - 1) > 1e-10);
  // 一层蓄势恰好抵消本招的减威力，仍要展示两项来源。
  const showPercent = power.hasPercentStep && (
    power.percentAdds !== 0 || (tiger && power.percentInputs.some(amount => Number(amount) !== 0))
  );
  const expandPower = !power.manualPanel && (Number.isFinite(Number(power.conditional)) && Number(power.conditional) !== Number(power.base) || power.fixedSteps.length > 0 || (
    showPercent || (power.hasPercentStep && Number(power.percentBefore) !== Number(power.percentAfter))
  ));
  const simpleDisplay = power.manualPanel || (!expandPower && factors.length === 0 &&
    Number(power.effective) === Number(audit.formulaPower.displayed));
  const redundantTotal = Number(total.finalMultiplier) === 1 && total.hitCount === 1 &&
    total.additionalDamage === 0 && total.reassemblyDamage === 0 && total.traitDamage === 0 &&
    total.value != null && oneHit.afterFloor != null && Number.isFinite(Number(total.value)) &&
    Number.isFinite(Number(oneHit.afterFloor)) && Number(total.value) === Number(oneHit.afterFloor);
  const recordedPower = Number(power.conditional ?? power.base ?? power.percentBefore) +
    power.fixedSteps.reduce((sum, step) => sum + step.amount, 0);
  const powerChainMatches = Math.abs(recordedPower - Number(power.hasPercentStep ? power.percentBefore : power.effective)) < 1e-8;
  const expandedPowerIsFinal = expandPower && factors.length === 0 &&
    Number(power.hasPercentStep ? power.percentAfter : power.effective) === Number(audit.formulaPower.displayed) &&
    Number(audit.formulaPower.internal) === Number(audit.formulaPower.displayed);

  return (
    <section className="formula-audit" data-by-source={showTable || undefined}>
      <header>
        <strong>{tc("伤害计算过程")}</strong>
        <span>{entityName("skill", { name: audit.skillName })}</span>
      </header>

      {!showTable && power.static != null && <FormulaRow title={tc("静态威力")} tone="power">
        <AuditChip label={power.manual ? "手动" : "技能"} tone="power" value={displayNumber(power.static)} />
      </FormulaRow>}

      {(!showTable || (!counter && expandPower)) && <FormulaRow title={tc("显示威力")} tone="display">
        {simpleDisplay ? (
          <AuditChip label={power.manualPanel ? "手动" : "自动"} tone="result" value={displayNumber(audit.formulaPower.displayed)} />
        ) : <>
        {expandPower ? <>
          <AuditChip label={power.manual ? "手动静态" : power.hasPrimary ? "基础" : "加成基数"} tone="display" value={displayNumber(power.base ?? power.percentBefore)} />
          {Number.isFinite(Number(power.conditional)) && Number(power.conditional) !== Number(power.base) ? <>
            <Operator>→</Operator>
            <AuditChip label={gainTermLabel("条件后", gains.condition)} tone="display" value={displayNumber(power.conditional)} />
          </> : null}
          {power.fixedSteps.map((step, index) => <span className="formula-audit__term" key={`${step.label}-${index}`}>
            <Operator>{step.amount < 0 ? tc("−") : tc("+")}</Operator>
            <AuditChip label={fixedPowerLabel(step, gains)} tone="display" value={displayNumber(Math.abs(step.amount))} />
          </span>)}
          {showPercent ? <>
            {power.fixedSteps.length || !powerChainMatches ? <>
              <Operator>{powerChainMatches ? tc("=") : tc("→")}</Operator>
              <AuditChip label="加成基数" tone="display" value={displayNumber(power.percentBefore)} />
            </> : null}
            <Operator>×</Operator>
            <AuditChip label="同区加成" tone="display" value={powerPercentExpression(power, percentSources)} />
          </> : null}
          {power.percentRaw !== null && Number(power.percentRaw) !== Number(power.percentAfter) ? <>
            <Operator>=</Operator>
            <AuditChip label="未取整" tone="display" value={displayNumber(power.percentRaw)} />
          </> : null}
          {power.hasPercentStep ? <>
            <Operator>→</Operator>
            <span className="formula-audit__rounding">{tc("向下取整")}</span>
            <AuditChip label={expandedPowerIsFinal ? "显示威力" : "加成后威力"} tone={expandedPowerIsFinal ? "result" : "display"} value={displayNumber(power.percentAfter)} />
          </> : <>
            <Operator>{powerChainMatches ? tc("=") : tc("→")}</Operator>
            <AuditChip label={expandedPowerIsFinal ? "显示威力" : "加成后威力"} tone={expandedPowerIsFinal ? "result" : "display"} value={displayNumber(power.effective)} />
          </>}
        </> : <AuditChip label="加成后威力" tone="display" value={displayNumber(power.effective)} />}
        {factors.map((factor) => (
            <span className="formula-audit__term" key={factor.label}>
              <Operator>×</Operator>
            <AuditChip
              label={factor.label}
              tone="display"
              value={displayNumber(factor.value)}
            />
            </span>
          ))}
        {!expandedPowerIsFinal && <>
        {Number(audit.formulaPower.internal) !== Number(audit.formulaPower.displayed) ? <>
          <Operator>=</Operator>
          <AuditChip label="未取整" tone="display" value={displayNumber(audit.formulaPower.internal)} />
          <Operator>→</Operator>
          <span className="formula-audit__rounding">{tc("向下取整")}</span>
        </> : <Operator>=</Operator>}
        <AuditChip label="显示威力" tone="result" value={displayNumber(audit.formulaPower.displayed)} />
        </>}
        </>}
      </FormulaRow>}

      {showTable ? <DamageSourceTable result={firstCast} audit={audit} steps={phantomSteps}
        expanded={expandPower} counter={counter} casts={casts} /> : <>
      <HitFormula
        title={hitGroups ? "首段伤害" : tiger || phantomSteps.length ? "本招每段" : "每段伤害"}
        finalMultiplier={hitGroups ? total.finalMultiplier : 1}
        result={hitGroups ? total.oneHitAfterFinal : oneHit.afterFloor}
        attackLabel={gainTermLabel(audit.attackLabel, gains.attack, "层")}
        defenseLabel={gainTermLabel(audit.defenseLabel, gains.defense, "层")}
        reductionLabel={gains.reduction?.some(g => g.name === "定向保护") ? "承伤倍率" : gainLabels(gains.reduction)}
        attack={numerator.attack} power={numerator.power}
        coefficient={numerator.coefficient} level={numerator.level} numerator={numerator.afterRound}
        defense={oneHit.defense} reduction={oneHit.reduction} oneHit={oneHit.afterFloor}
      />
      {phantomSteps.map((step, index) => <PhantomFormula step={step} key={index} />)}
      {tiger && <TigerFormula strike={tiger} />}

      {!redundantTotal && <FormulaRow title={tc(casts ? "首次伤害" : "总伤害")} tone="total">
        {hitGroups ? hitGroups.map(({ label, value }, index) => (
          <span key={label} className="formula-audit__term">
            {index > 0 && <Operator>+</Operator>}
            <AuditChip label={label} tone="total" value={value} />
          </span>
        )) : <>
        <AuditChip label={tiger || phantomSteps.length ? (total.hitCount > 1 ? "本招每段" : "本招") : "每段"} tone="total" value={displayNumber(oneHit.afterFloor)} />
        {Number(total.finalMultiplier) !== 1 ? (
          <>
            <Operator>×</Operator>
            <AuditChip label={gainLabels(gains.final) || "最终倍率"} tone="total" value={displayNumber(total.finalMultiplier)} />
            <Operator>→</Operator>
            <span className="formula-audit__rounding">{tc("向下取整")}</span>
            <AuditChip label="结算后每段" tone="total" value={displayNumber(total.oneHitAfterFinal)} />
          </>
        ) : null}
        {total.hitCount > 1 ? (
          <>
            <Operator>×</Operator>
            <AuditChip label={gainTermLabel(gainTermLabel("段数", gains.hits), (gains.hitPercent ?? []).map((source) => ({ ...source, amount: source.amount * 100 })), "%")} tone="total" value={total.hitCount} />
          </>
        ) : null}
        </>}
        {total.additionalDamage > 0 ? (
          <>
            <Operator>+</Operator>
            <AuditChip label="星陨追加" tone="total" value={displayNumber(total.additionalDamage)} />
          </>
        ) : null}
        {total.reassemblyDamage > 0 ? (
          <>
            <Operator>+</Operator>
            <AuditChip
              label="重组追加"
              tone="total"
              value={displayNumber(total.reassemblyDamage)}
            />
          </>
        ) : null}
        {tiger && tiger.damage > 0 && <>
          <Operator>+</Operator>
          <AuditChip label={tiger.name} tone="total" value={displayNumber(tiger.hitDamages[0])} />
          {tiger.hitDamages.length > 1 && <>
            <Operator>×</Operator>
            <AuditChip label="追加次数" tone="total" value={tiger.hitDamages.length} />
          </>}
        </>}
        {otherTraitDamage > 0 ? (
          <>
            <Operator>+</Operator>
            <AuditChip
              label={stepByLabel(firstCast, "戏耍特性伤害") ? "戏耍真伤" : "特性附伤"}
              tone="total"
              value={displayNumber(otherTraitDamage)}
            />
          </>
        ) : null}
        <Operator>=</Operator>
        <AuditChip label="结果" tone="result" value={displayNumber(total.value)} />
      </FormulaRow>}
      </>}
      {casts && <FormulaRow title={result.castLabel === "伏击" ? "伏击合计" : "多次合计"} tone="total">
        <AuditChip label="第一次" tone="total" value={displayNumber(casts[0].totalDamage)} />
        <Operator>+</Operator>
        <AuditChip label={casts.length === 2 ? "第二次" : "后续 " + (casts.length - 1) + " 次"} tone="total"
          value={displayNumber(result.totalDamage - casts[0].totalDamage)} />
        <Operator>=</Operator>
        <AuditChip label="结果" tone="result" value={displayNumber(result.totalDamage)} />
      </FormulaRow>}
    </section>
  );
}

function MarkSlot({
  label,
  onChange,
  onOpenStarfall,
  polarity,
  sideLabel,
  value,
}) {
  const { tc, markLabel } = useCalculatorLocale();
  const selected = markDefinition(value?.id);
  const stacks = selected ? Math.max(0, Number(value?.stacks) || 0) : 0;
  const dragonBite = selected?.id === "dragon-bite";
  const triggerCount = Math.min(99, Math.max(0, Math.floor(Number(value?.triggerCount) || 0)));
  const changeTriggers = (count) => onChange({
    ...value,
    triggerCount: Math.min(99, Math.max(0, Math.floor(numericValue(count)))),
  });
  const stackLabel = selected
    ? `${sideLabel}${selected.name}层数`
    : `${sideLabel}${label}层数`;

  return (
    <div className="mark-slot">
      <label>
        <span>{tc(label)}</span>
        <select
          aria-label={tc("{v0}{v1}印记", { v0: sideLabel, v1: label })}
          onChange={(event) =>
            onChange({
              id: event.target.value || null,
              stacks: event.target.value ? Math.max(1, stacks) : 0,
            })
          }
          value={value?.id ?? ""}
        >
          <option value="">{tc("无")}</option>
          {MARK_DEFINITIONS[polarity].map((mark) => (
            <option key={mark.id} value={mark.id}>
              {markLabel(mark.name)}
            </option>
          ))}
        </select>
      </label>
      <label className="mark-slot__stacks">
        <span>{tc("层")}</span>
        <input
          aria-label={tc(stackLabel)}
          disabled={!selected}
          max="99"
          min="0"
          onChange={(event) =>
            onChange({
              ...value,
              id: value?.id ?? null,
              stacks: Math.min(
                99,
                Math.max(0, Math.floor(numericValue(event.target.value))),
              ),
            })
          }
          step="1"
          type="number"
          value={stacks}
        />
      </label>
      {dragonBite ? (
        <div className="mark-slot__triggers">
          <label htmlFor={`${sideLabel}-dragon-bite-triggers`}>{tc("已触发次数")}</label>
          <div className="mark-trigger-stepper">
            <button type="button" aria-label={tc("{v0}减少龙噬触发次数", { v0: sideLabel })}
              disabled={stacks === 0 || triggerCount === 0} onClick={() => changeTriggers(triggerCount - 1)}>−</button>
            <input id={`${sideLabel}-dragon-bite-triggers`} aria-label={tc("{v0}龙噬触发次数", { v0: sideLabel })}
              type="number" min="0" max="99" step="1" value={triggerCount} disabled={stacks === 0}
              onChange={(event) => changeTriggers(event.target.value)} />
            <button type="button" aria-label={tc("{v0}增加龙噬触发次数", { v0: sideLabel })}
              disabled={stacks === 0 || triggerCount === 99} onClick={() => changeTriggers(triggerCount + 1)}>+</button>
          </div>
          <span>{tc("双攻 +")}{stacks > 0 ? tc(triggerCount * 40) : tc(0)}%</span>
        </div>
      ) : null}
      <small>{tc(selected?.summary ?? "未设置")}</small>
      {selected?.id === "starfall" && onOpenStarfall ? <button type="button" className="starfall-mark-entry" onClick={onOpenStarfall}>{tc("星陨斩杀线")}</button> : null}
    </div>
  );
}

function SideMarks({ label, marks, onChange, onHelp, onOpenStarfall, side, tone }) {
  const { tc } = useCalculatorLocale();
  return (
    <fieldset
      aria-label={tc("{v0}印记", { v0: label })}
      className="mark-side"
      data-tone={tone}
    >
      <legend>{tc(label)}{tc("印记")}<StatusHelpButton label={`查看${label}印记说明`} onClick={onHelp} /></legend>
      <div className="mark-side__fields">
        <MarkSlot
          label="正面"
          onChange={(value) => onChange(side, "positive", value)}
          polarity="positive"
          sideLabel={label}
          value={marks?.positive}
        />
        <MarkSlot
          label="负面"
          onOpenStarfall={onOpenStarfall}
          onChange={(value) => onChange(side, "negative", value)}
          polarity="negative"
          sideLabel={label}
          value={marks?.negative}
        />
      </div>
    </fieldset>
  );
}

function NegativeStatusSide({ label, onChange, side, value }) {
  const { tc } = useCalculatorLocale();
  const normalized = normalizeNegativeStatusSide(value);
  return (
    <fieldset className="negative-status-side">
      <legend>{tc(label)}</legend>
      <div className="negative-status-side__grid">
        {NEGATIVE_STATUS_KEYS.map((key) => (
          <label key={key}>
            <span>{tc(NEGATIVE_STATUS_DEFINITIONS[key].label)}</span>
            <span className="negative-status-stepper">
              <button
                aria-label={tc("{v0}{v1}减一层", { v0: label, v1: NEGATIVE_STATUS_DEFINITIONS[key].label })}
                disabled={normalized[key] <= 0}
                onClick={() => onChange(side, key, normalized[key] - 1)}
                type="button"
              >
                −
              </button>
              <input
                aria-label={tc("{v0}{v1}层数", { v0: label, v1: NEGATIVE_STATUS_DEFINITIONS[key].label })}
                max={key === "electrified" ? "2" : "99"}
                min="0"
                onChange={(event) => onChange(side, key, event.target.value)}
                type="number"
                value={normalized[key]}
              />
              <button
                aria-label={tc("{v0}{v1}加一层", { v0: label, v1: NEGATIVE_STATUS_DEFINITIONS[key].label })}
                disabled={normalized[key] >= (key === "electrified" ? 2 : 99)}
                onClick={() => onChange(side, key, normalized[key] + 1)}
                type="button"
              >
                +
              </button>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AdvancedOptions({
  bySource = false,
  bloodlineMagicId = "none",
  bloodlineMagicTriggered = false,
  finalMultiplier,
  marks,
  negativeStatusEnabled = false,
  negativeStatuses,
  locateAdvancedTopRequest = null,
  onBloodlineMagicChange = () => {},
  onAdvancedTopLocated = () => {},
  onFinalMultiplierChange,
  onMarkChange,
  onOpenStarfall,
  starfallTargetSide,
  onNegativeStatusChange = () => {},
  onOpenChange,
  onWeatherChange = () => {},
  onReductionChange,
  rainTurns,
  reductionPercent,
  result,
  weather = rainTurns > 0 ? "rain" : "none",
  open: controlledOpen,
}) {
  const { tc } = useCalculatorLocale();
  const [internalOpen, setInternalOpen] = useState(false);
  const [referenceGroup, setReferenceGroup] = useState(null);
  const advancedOptionsRef = useRef(null);
  const advancedToggleRef = useRef(null);
  const consumedAdvancedTopRequestRef = useRef(null);
  const open = controlledOpen ?? internalOpen;
  const bloodlineMagic = getBloodlineMagicOption(bloodlineMagicId);
  const conditions = [];
  const weatherLabel = { rain: "雨天", thunder: "雷鸣", sandstorm: "沙暴", blizzard: "暴风雪", dream: "霞光梦境" }[weather];
  if (weatherLabel) conditions.push(weatherLabel);
  if (reductionPercent > 0) conditions.push(`减伤 ${reductionPercent}%`);
  if (finalMultiplier != null && Number(finalMultiplier) !== 1) conditions.push(`伤害 ×${finalMultiplier}`);
  if (bloodlineMagic.id !== "none") conditions.push(`${bloodlineMagic.name}${bloodlineMagicTriggered ? "" : "（未使用）"}`);
  for (const [side, label] of [["attacker", "进攻"], ["defender", "防御"]]) {
    for (const value of Object.values(marks?.[side] ?? {})) {
      const mark = markDefinition(value?.id);
      if (mark && value.stacks > 0) conditions.push(`${label}${mark.name} ${value.stacks}层`);
    }
    if (negativeStatusEnabled) {
      const statuses = normalizeNegativeStatusSide(negativeStatuses?.[side]);
      for (const key of NEGATIVE_STATUS_KEYS) {
        if (statuses[key] > 0) conditions.push(`${label}${NEGATIVE_STATUS_DEFINITIONS[key].label} ${statuses[key]}层`);
      }
    }
  }
  const conditionSummary = conditions.slice(0, 2).join(" · ") + (conditions.length > 2 ? ` +${conditions.length - 2}` : "");

  function setOpen(value) {
    if (controlledOpen === undefined) setInternalOpen(value);
    onOpenChange?.(value);
  }

  useEffect(() => {
    if (
      !open ||
      locateAdvancedTopRequest === null ||
      locateAdvancedTopRequest === consumedAdvancedTopRequestRef.current
    ) return;
    consumedAdvancedTopRequestRef.current = locateAdvancedTopRequest;
    advancedOptionsRef.current?.scrollIntoView?.({ block: "start" });
    advancedToggleRef.current?.focus();
    onAdvancedTopLocated(locateAdvancedTopRequest);
  }, [locateAdvancedTopRequest, onAdvancedTopLocated, open]);

  return (
    <section
      className={`advanced-options${open ? " is-open" : ""}`}
      ref={advancedOptionsRef}
    >
      <button
        aria-expanded={open}
        aria-label={tc("高级选项")}
        aria-description={!open && conditions.length ? tc("已配置：{v0}；是否生效以计算结果为准", { v0: conditions.join("、") }) : tc(undefined)}
        className="advanced-options__toggle"
        onClick={() => setOpen(!open)}
        ref={advancedToggleRef}
        type="button"
      >
        <span>
          <SlidersHorizontal aria-hidden="true" size={19} />{tc("高级选项 ")}{!open && conditionSummary ? (
            <small className="advanced-options__summary" title={tc("已配置：{v0}；是否生效以计算结果为准", { v0: conditions.join("、") })}>
              {tc(conditionSummary)}
            </small>
          ) : null}
        </span>
        <CaretDown aria-hidden="true" size={16} weight="bold" />
      </button>

      {open ? (
        <div className="advanced-options__content">
          <div className="advanced-options__common">
            <label className="field-group">
              <span>{tc("天气")}</span>
              <select
                aria-label={tc("天气")}
                onChange={(event) => onWeatherChange(event.target.value)}
                value={weather}
              >
                <option value="none">{tc("无天气")}</option>
                <option value="rain">{tc("雨天 · 水系威力 +75%")}</option>
                <option value="thunder">{tc("雷鸣 · 回合末引电 +1")}</option>
                <option value="sandstorm">{tc("沙暴 · 地系能耗减半")}</option>
                <option value="blizzard">{tc("暴风雪 · 联动技能与特性")}</option>
                <option value="dream">{tc("霞光梦境 · 速度较慢者先行动")}</option>
              </select>
              {weather === "dream" ? <small>{tc("同先制度下速度较慢者先行动；同速仍需判定。")}</small> : null}
            </label>
            <label className="field-group">
              <span>{tc("防御技能减伤")}</span>
              <span className="input-with-unit">
                <input
                  aria-label={tc("防御技能减伤")}
                  max="100"
                  min="0"
                  onChange={(event) => onReductionChange(numericValue(event.target.value))}
                  type="number"
                  value={reductionPercent}
                />
                <span>%</span>
              </span>
            </label>
            <label className="field-group">
              <span>{tc("最终伤害倍率")}</span>
              <input
                aria-label={tc("最终伤害倍率")}
                min="0"
                onChange={(event) => onFinalMultiplierChange(numericValue(event.target.value, 1))}
                step="0.05"
                type="number"
                value={finalMultiplier}
              />
            </label>
            <fieldset className="bloodline-magic-field">
              <legend>{tc("血脉魔法 ")}<small>{tc("给进攻方使用")}</small>
              </legend>
              <div className="bloodline-magic-field__controls">
                <select
                  aria-label={tc("血脉魔法")}
                  onChange={(event) =>
                    onBloodlineMagicChange(event.target.value, false)
                  }
                  value={bloodlineMagic.id}
                >
                  {BLOODLINE_MAGIC_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {tc(option.name)}
                    </option>
                  ))}
                </select>
                <label className="bloodline-magic-field__trigger">
                  <input
                    aria-label={tc("使用{v0}", { v0: bloodlineMagic.name })}
                    checked={bloodlineMagicTriggered && bloodlineMagic.id !== "none"}
                    disabled={bloodlineMagic.id === "none"}
                    onChange={(event) =>
                      onBloodlineMagicChange(
                        bloodlineMagic.id,
                        event.target.checked,
                      )
                    }
                    type="checkbox"
                  />{tc("使用 ")}</label>
              </div>
              <small>
                {bloodlineMagic.implemented ? tc(bloodlineMagic.note) : bloodlineMagic.id === "none" ? tc("未使用血脉魔法") : tc("暂不参与伤害计算")}
              </small>
            </fieldset>
          </div>
          <div className="mark-config">
            <SideMarks
              label="进攻方"
              marks={marks?.attacker}
              onOpenStarfall={starfallTargetSide === "attacker" ? onOpenStarfall : undefined}
              onChange={onMarkChange}
              onHelp={() => setReferenceGroup("negative")}
              side="attacker"
              tone="attack"
            />
            <SideMarks
              label="防御方"
              marks={marks?.defender}
              onOpenStarfall={starfallTargetSide === "defender" ? onOpenStarfall : undefined}
              onChange={onMarkChange}
              onHelp={() => setReferenceGroup("negative")}
              side="defender"
              tone="defense"
            />
          </div>
          {negativeStatusEnabled ? (
            <section aria-label={tc("负面状态层数")} className="negative-status-config">
              <header>
                <strong>{tc("负面状态")}<StatusHelpButton label="查看负面状态说明" onClick={() => setReferenceGroup("status")} /></strong>
                <small>{tc("行动前已有层数；攻击自动预览，状态技能需使用。")}</small>
              </header>
              <div>
                <NegativeStatusSide
                  label="进攻方"
                  onChange={onNegativeStatusChange}
                  side="attacker"
                  value={negativeStatuses?.attacker}
                />
                <NegativeStatusSide
                  label="防御方"
                  onChange={onNegativeStatusChange}
                  side="defender"
                  value={negativeStatuses?.defender}
                />
              </div>
            </section>
          ) : null}
          <FormulaAudit result={result} bySource={bySource} />
        </div>
      ) : null}
      {referenceGroup && <StatusReference initialGroup={referenceGroup} onClose={() => setReferenceGroup(null)} />}
    </section>
  );
}
