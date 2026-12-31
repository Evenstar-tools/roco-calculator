import { gainLabels, gainTermLabel } from "../shared/domain/gain-provenance.js";
import { Text, View } from "@tarojs/components";
import {
  buildResultFormulaAudit,
  displayDamageCoefficient,
  displayFormulaNumber,
  displayLevelCoefficient,
} from "../view-models/formula-audit.js";

function FormulaChip({ label, tone = "neutral", value, operator, rounding }) {
  return (
    <View className={`result-formula__chip result-formula__chip--${tone}${rounding ? " is-rounded" : ""}`}>
      {operator ? <Text className="result-formula__operator">{operator}</Text> : null}
      {rounding ? <Text className="result-formula__rounding">{rounding}</Text> : null}
      {label ? <Text className="result-formula__chip-label">{label}</Text> : null}
      <Text className="result-formula__chip-value">{value}</Text>
    </View>
  );
}

function FormulaRow({ children, title, tone }) {
  return (
    <View className={`result-formula__row result-formula__row--${tone}`}>
      <Text className="result-formula__row-title">{title}</Text>
      <View className="result-formula__expression">{children}</View>
    </View>
  );
}

function percentExpression(power, gains) {
  const sources = [...(power.manual ? [] : gains.staticPercent ?? []), ...(gains.powerPercent ?? [])]
    .filter(({ amount }) => Number.isFinite(Number(amount)) && Number(amount) !== 0);
  const recordedTotal = sources.reduce((sum, { amount }) => sum + Number(amount), 0);
  const terms = Math.abs(recordedTotal - power.percentAdds) < 1e-8
    ? sources
    : power.percentValues.map((amount) => ({ amount }));
  return `(1${terms.filter(({ amount }) => Number(amount) !== 0).map(({ amount, name }) =>
    ` ${Number(amount) > 0 ? "+" : "−"} ${name ?? ""}${displayFormulaNumber(Math.abs(Number(amount)) * 100)}%`
  ).join("")})`;
}

function fixedStepLabel(step, gains) {
  if (step.label === "固定威力增加") {
    const sources = gains.fixed ?? [];
    const recordedTotal = sources.reduce((sum, { amount }) => sum + Number(amount), 0);
    return Math.abs(recordedTotal - step.amount) < 1e-8 ? gainLabels(sources) || "技能固定" : "技能固定";
  }
  if (step.label === "印记固定威力") return "印记固定";
  if (step.label === "特性固定威力") {
    const sources = gains.traitFixed ?? [];
    const recordedTotal = sources.reduce((sum, { amount }) => sum + Number(amount), 0);
    return Math.abs(recordedTotal - step.amount) < 1e-8 ? gainLabels(sources) || "特性固定" : "特性固定";
  }
  return step.label;
}

function BloodlineFormulaAudit({ audit }) {
  const bloodline = audit.bloodline;
  return (
    <View aria-label="伤害计算过程" className="result-formula">
      <FormulaRow title="立即回复" tone="power">
        <FormulaChip
          label="最大生命 × 15%"
          tone="power"
          value={displayFormulaNumber(bloodline.immediateHealing)}
        />
        <FormulaChip operator="→"
          label="实际回复"
          tone="result"
          value={displayFormulaNumber(bloodline.actualHealing)}
        />
      </FormulaRow>
      <FormulaRow title="后续回复" tone="power">
        <FormulaChip
          label="每回合结束回复"
          tone="power"
          value={displayFormulaNumber(bloodline.perTurnHealing)}
        />
        <FormulaChip operator="×"
          label="回合数"
          tone="power"
          value={displayFormulaNumber(bloodline.endTurnTicks)}
        />
        <FormulaChip operator="="
          label="名义合计（未扣溢出）"
          tone="result"
          value={displayFormulaNumber(bloodline.nominalEndTurnTotal)}
        />
      </FormulaRow>
      <FormulaRow title="戏耍真伤" tone="total">
        <FormulaChip
          label="实际立即回复"
          tone="total"
          value={displayFormulaNumber(bloodline.actualHealing)}
        />
        <FormulaChip operator="="
          label="真伤"
          tone="result"
          value={displayFormulaNumber(bloodline.damage)}
        />
      </FormulaRow>
    </View>
  );
}

export default function ResultFormulaAudit({ result }) {
  const audit = buildResultFormulaAudit(result);
  if (!audit) return null;
  if (audit.kind === "bloodline") {
    return <BloodlineFormulaAudit audit={audit} />;
  }

  const power = audit.power;
  const numerator = audit.numerator;
  const oneHit = audit.oneHit;
  const total = audit.total;
  const gains = result.gainSources ?? {};
  const factors = audit.formulaPower.factors.filter((factor) => Math.abs(Number(factor.value) - 1) > 1e-10);
  const hasCondition = Number.isFinite(Number(power.conditional)) && Number(power.conditional) !== Number(power.base);
  const hasPercent = power.hasPercentStep && (power.percentValues.some((value) => Number(value) !== 0) ||
    power.percentRaw !== null && Number(power.percentRaw) !== Number(power.percentAfter));
  const hasPowerStages = !power.manualPanel && (hasCondition || power.fixedSteps.length > 0 || hasPercent);
  const displayNeedsRounding = Number(audit.formulaPower.internal) !== Number(audit.formulaPower.displayed);
  const percentRounding = power.percentRaw === null ? "规则结算"
    : Number(power.percentRaw) === Number(power.percentAfter) ? "" : "向下取整";
  const simpleTotal = total.hitCount === 1 && Number(total.finalMultiplier) === 1 &&
    total.additionalDamage === 0 && total.reassemblyDamage === 0 && total.traitDamage === 0;
  const recordedPower = Number(power.conditional ?? power.base ?? power.percentBefore) +
    power.fixedSteps.reduce((sum, step) => sum + step.amount, 0);
  const powerChainMatches = Math.abs(recordedPower - Number(power.hasPercentStep ? power.percentBefore : power.effective)) < 1e-8;
  const showBeforeFactors = hasPowerStages && !hasPercent && (factors.length > 0 || displayNeedsRounding);

  return (
    <View aria-label="伤害计算过程" className="result-formula">

      <FormulaRow title="静态威力" tone="power">
        <FormulaChip
          label={power.manual && !power.manualPanel ? "手动" : "规则值"}
          tone="power"
          value={displayFormulaNumber(power.staticValue ?? power.base ?? power.effective)}
        />
      </FormulaRow>

      <FormulaRow title="显示威力" tone="display">
        <FormulaChip
          label={power.manualPanel || (hasPowerStages ? power.manual ? "手动静态" : power.hasPrimary ? "基础" : "加成基数" : factors.length || displayNeedsRounding ? "加成后威力" : null)}
          tone={hasPowerStages || factors.length || displayNeedsRounding ? "display" : "result"}
          value={displayFormulaNumber(power.manualPanel ? power.effective : hasPowerStages ? power.base ?? power.percentBefore : factors.length || displayNeedsRounding ? power.effective : audit.formulaPower.displayed)}
        />
        {hasPowerStages && hasCondition ? (
          <>
            <FormulaChip operator="→"
              label={gainTermLabel("条件后", gains.condition)}
              tone="power"
              value={displayFormulaNumber(power.conditional)}
            />
          </>
        ) : null}
        {hasPowerStages && power.fixedSteps.map((step, index) => (
            <View className="result-formula__term" key={`${step.label}-${index}`}>
              <FormulaChip operator={step.amount > 0 ? "+" : "−"}
                label={fixedStepLabel(step, gains)}
                tone="power"
                value={displayFormulaNumber(Math.abs(step.amount))}
              />
            </View>
        ))}
        {hasPowerStages && (power.fixedSteps.length > 0 || !powerChainMatches) && power.hasPercentStep ? (
          <>
            <FormulaChip operator={powerChainMatches ? "=" : "→"} label="加成基数" tone="display" value={displayFormulaNumber(power.percentBefore)} />
          </>
        ) : null}
        {hasPercent ? (
          <>
            <FormulaChip operator="×"
              label="同区加成"
              tone="power"
              value={percentExpression(power, gains)}
            />
            {percentRounding === "向下取整" ?
              <FormulaChip operator="=" label="未取整" tone="display" value={displayFormulaNumber(power.percentRaw)} /> : null}
            <FormulaChip operator={percentRounding ? "→" : "="} rounding={percentRounding} label={factors.length || displayNeedsRounding ? "加成后威力" : "显示威力"} tone={factors.length || displayNeedsRounding ? "display" : "result"} value={displayFormulaNumber(power.percentAfter)} />
          </>
        ) : null}
        {showBeforeFactors ? (
          <>
            <FormulaChip operator={powerChainMatches ? "=" : "→"} label="加成后威力" tone="display" value={displayFormulaNumber(power.effective)} />
          </>
        ) : null}
        {factors.map((factor) => (
            <View className="result-formula__term" key={factor.label}>
              <FormulaChip operator="×"
                label={factor.label === "克制" ? "克制倍率" : factor.label}
                tone="display"
                value={displayFormulaNumber(factor.value)}
              />
            </View>
          ))}
        {displayNeedsRounding ? (
          <>
            {!(showBeforeFactors && factors.length === 0) ? <>
            <FormulaChip operator="=" label="未取整" tone="display" value={displayFormulaNumber(audit.formulaPower.internal)} />
            </> : null}
          </>
        ) : null}
        {(hasPowerStages && !hasPercent || factors.length > 0 || displayNeedsRounding) && !power.manualPanel ? (
          <>
            <FormulaChip operator={displayNeedsRounding || (hasPowerStages && !hasPercent && factors.length === 0 && !powerChainMatches) ? "→" : "="}
              rounding={displayNeedsRounding ? "向下取整" : null} label="显示威力" tone="result" value={displayFormulaNumber(audit.formulaPower.displayed)} />
          </>
        ) : null}
      </FormulaRow>

      <FormulaRow title="每段伤害" tone="one-hit">
        <FormulaChip
          label={gainTermLabel(audit.attackLabel, gains.attack, "层")}
          tone="one-hit"
          value={displayFormulaNumber(numerator.attack)}
        />
        <FormulaChip operator="×"
          label="威力"
          tone="one-hit"
          value={displayFormulaNumber(numerator.power)}
        />
        <FormulaChip operator="×"
          label="等级系数"
          tone="one-hit"
          value={displayLevelCoefficient(numerator.coefficient, numerator.level)}
        />
        <FormulaChip operator="→" rounding="四舍五入"
          label="伤害分子"
          tone="one-hit"
          value={displayFormulaNumber(numerator.afterRound)}
        />
        <FormulaChip operator="÷"
          label={gainTermLabel(audit.defenseLabel, gains.defense, "层")}
          tone="one-hit"
          value={displayFormulaNumber(oneHit.defense)}
        />
        {Number(oneHit.reduction) !== 1 ? (
          <>
            <FormulaChip operator="×"
              label={gainLabels(gains.reduction) || "伤害保留"}
              tone="one-hit"
              value={displayFormulaNumber(oneHit.reduction)}
            />
          </>
        ) : null}
        <FormulaChip operator="→" rounding="向下取整"
          label="结果"
          tone="result"
          value={displayFormulaNumber(oneHit.afterFloor)}
        />
      </FormulaRow>

      <FormulaRow title="总伤害" tone="total">
        {simpleTotal ? <FormulaChip label="1段" tone="result" value={displayFormulaNumber(total.value)} /> : <>
        <FormulaChip
          label="每段"
          tone="total"
          value={displayFormulaNumber(oneHit.afterFloor)}
        />
        {Number(total.finalMultiplier) !== 1 ? (
          <>
            <FormulaChip operator="×"
              label={gainLabels(gains.final) || "最终倍率"}
              tone="total"
              value={displayFormulaNumber(total.finalMultiplier)}
            />
            <FormulaChip operator="→" rounding="向下取整"
              label="结算后每段"
              tone="total"
              value={displayFormulaNumber(total.oneHitAfterFinal)}
            />
          </>
        ) : null}
        {total.hitCount > 1 ? (
          <>
            <FormulaChip operator="×" label={gainTermLabel("段数", gains.hits)} tone="total" value={total.hitCount} />
          </>
        ) : null}
        {total.additionalDamage > 0 ? (
          <>
            <FormulaChip operator="+"
              label="星陨追加"
              tone="total"
              value={displayFormulaNumber(total.additionalDamage)}
            />
          </>
        ) : null}
        {total.reassemblyDamage > 0 ? (
          <>
            <FormulaChip operator="+"
              label="重组追加"
              tone="total"
              value={displayFormulaNumber(total.reassemblyDamage)}
            />
          </>
        ) : null}
        {total.traitDamage > 0 ? (
          <>
            <FormulaChip operator="+" label="特性追加" tone="total" value={displayFormulaNumber(total.traitDamage)} />
          </>
        ) : null}
        <FormulaChip operator="="
          label="结果"
          tone="result"
          value={displayFormulaNumber(total.value)}
        />
        </>}
      </FormulaRow>
    </View>
  );
}
