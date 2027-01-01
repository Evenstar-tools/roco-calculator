import { displayLevelCoefficient as ratio, displayNumber as fmt } from "./formula-format.js";
import { gainLabels, gainTermLabel } from "../domain/gain-provenance.js";
import { isTigerTrait } from "../domain/s6-tiger.js";

function factor(name, value) {
  return name + " ×" + fmt(value);
}

function MainPower({ audit, expanded }) {
  const { power, formulaPower } = audit;
  if (power.manualPanel && power.static == null) return <>手动显示威力 {fmt(formulaPower.displayed)}</>;
  const factors = formulaPower.factors.filter(item => item.value !== 1);
  const label = power.manual ? "手动静态" : "静态威力";
  return <>
    {label} {fmt(power.static)}
    {!power.manualPanel && !expanded && factors.length > 0 &&
      <small>{factors.map(item => factor(item.label, item.value)).join(" · ")}</small>}
    <small>{power.manualPanel ? "手动显示威力" : "显示威力"} {fmt(formulaPower.displayed)}</small>
  </>;
}

function PhantomPower({ input }) {
  const { stacks, basePower, power, multiplier, stab, excludesRain, typeMultiplier, hitFormula } = input;
  const factors = [factor(typeMultiplier < 1 ? "幻系抵抗" : typeMultiplier > 1 ? "幻系克制" : "幻系", typeMultiplier)];
  if (hitFormula.attackDefenseLevelMultiplier !== 1) factors.push(factor("能力等级", hitFormula.attackDefenseLevelMultiplier));
  if (hitFormula.otherPowerMultiplier !== 1) factors.push(factor("其他", hitFormula.otherPowerMultiplier));
  return <>
    {multiplier != null ? <>
      {fmt(basePower)} × {multiplier * 100}%{stab !== 1 && <> × {fmt(stab)}</>}
      {excludesRain && <small>不含雨天加成</small>}
    </> : <>{stacks}² + 24 × {stacks} − 24</>} = {fmt(power)}
    <small>{stab && stab !== 1 ? factor("本系", stab) + " · " : ""}{factors.join(" · ")}</small>
  </>;
}

function TigerPower({ strike }) {
  return <>
    敌方总能耗{strike.manualCost ? "（手动）" : strike.afterIce ? "（加费后）" : ""} {strike.cost} × {strike.factor} = {strike.basePower}
    {strike.momentumPercent > 0 && <small>蓄势试算 × (1 + {strike.momentumPercent}%) → 向下取整 {strike.power}</small>}
    <small>{factor("冰系本系", strike.stab)} · {factor(strike.typeMultiplier < 1 ? "抵抗" : strike.typeMultiplier > 1 ? "克制" : "等倍", strike.typeMultiplier)}</small>
  </>;
}

// 使用实际结算的分子、每段取整结果和最终伤害。附伤可能与本招使用不同的攻防值。
function HitRow({ name, type, detail, hit, count = 1, amount, labels = {}, children }) {
  const { attackerStat, defenderDefense, calculationPower, coefficient, level, numerator,
    damageReductionMultiplier: reduction, finalDamageMultiplier: final, oneHit } = hit;
  const magical = hit.category === "magical";
  const hasFinal = final != null && final !== 1;
  const perHit = hit.finalOneHit ?? amount;
  return <div className="hit-table__row" role="row">
    <div role="rowheader"><strong>{name}</strong>{type && <span className="hit-table__type">{type}</span>}
      <small>{detail}</small></div>
    <div role="cell" data-label="威力计算">{children}</div>
    <div role="cell" data-label="结算威力" className="hit-table__power">{fmt(calculationPower)}</div>
    <div role="cell" data-label="四舍五入">
      {fmt(attackerStat)} × {fmt(calculationPower)} × {ratio(coefficient, level)} → {fmt(numerator)}
      <small>{labels.attack ?? (magical ? "魔攻" : "物攻")} {fmt(attackerStat)} · 等级系数 {ratio(coefficient, level)}</small>
    </div>
    <div role="cell" data-label="向下取整">
      {fmt(numerator)} ÷ {fmt(defenderDefense)}{reduction !== 1 && <> × {fmt(reduction)}</>} → {fmt(oneHit)}
      <small>{labels.defense ?? (magical ? "魔防" : "物防")} {fmt(defenderDefense)}
        {reduction !== 1 && <> · {labels.reduction || "伤害保留"} {fmt(reduction * 100)}%</>}</small>
      {hasFinal && <small>{labels.final || "最终倍率"} ×{fmt(final)} → 向下取整 {fmt(perHit)}</small>}
    </div>
    <div role="cell" className="hit-table__amount" data-label="伤害"><strong>{fmt(amount)}</strong>
      {count > 1 && <small>{fmt(perHit)} × {count}</small>}</div>
  </div>;
}

export function DamageSourceTable({ result, audit, steps, expanded, counter, casts }) {
  const { numerator, oneHit, total } = audit;
  const tiger = result.traitSettlements?.find(isTigerTrait);
  const gains = result.gainSources ?? {};
  const mainHit = {
    attackerStat: numerator.attack, calculationPower: numerator.power, coefficient: numerator.coefficient,
    level: numerator.level, numerator: numerator.afterRound, defenderDefense: oneHit.defense,
    damageReductionMultiplier: oneHit.reduction, oneHit: oneHit.afterFloor,
    finalDamageMultiplier: total.finalMultiplier, finalOneHit: total.oneHitAfterFinal,
  };
  const labels = {
    attack: gainTermLabel(audit.attackLabel, gains.attack, "层"),
    defense: gainTermLabel(audit.defenseLabel, gains.defense, "层"),
    reduction: gains.reduction?.some(g => g.name === "定向保护") ? "实际承伤" : gainLabels(gains.reduction),
    final: gainLabels(gains.final),
  };
  const parts = counter ? [] : [result.mainDamage];
  parts.push(...steps.map(step => step.after));
  if (tiger) parts.push(tiger.damage);
  return <>
    <div className="hit-table" role="table" aria-label="分段伤害">
      <div className="hit-table__head" role="row">
        {["伤害来源", "威力计算", "结算威力", "伤害分子 · 四舍五入", "除以防御 · 向下取整", "伤害"]
          .map(text => <span key={text} role="columnheader">{text}</span>)}
      </div>
      {!counter && <HitRow name="主招" type={result.typeLabel} detail={result.skillName}
        hit={mainHit} amount={result.mainDamage} count={total.hitCount} labels={labels}>
        <MainPower audit={audit} expanded={expanded} />
        {total.hitCount > 1 && gains.hits?.length > 0 && <small>{gainTermLabel("段数", gains.hits)}</small>}
      </HitRow>}
      {steps.map(step => {
        const reassembly = step.input.multiplier != null;
        const detail = reassembly
          ? (step.input.multiplier === 3 ? "己方应对防御 · 仅本次" : "己方 · 仅本次")
          : "目标 " + step.input.stacks + " 层";
        return <HitRow key={step.source} name={reassembly ? "重组" : "星陨"} type="幻"
          detail={detail} hit={step.input.hitFormula} amount={step.after}>
          <PhantomPower input={step.input} />
        </HitRow>;
      })}
      {tiger && <HitRow name={tiger.name} type="冰" detail={"追加 " + tiger.hitDamages.length + " 次"}
        amount={tiger.damage} count={tiger.hitDamages.length}
        hit={{ ...tiger.hitFormula, attackerStat: tiger.attackerStat, defenderDefense: tiger.defenderDefense,
          finalOneHit: tiger.hitDamages[0] }}>
        <TigerPower strike={tiger} />
      </HitRow>}
    </div>
    <div className="hit-table__total">
      {tiger && <small>冰系附伤独立结算，不随主招连击，不受主招威力 −30% 影响。
        {tiger.momentumEnabled ? "已开启蓄势试算，每层 +30%。" : "未计入蓄势等威力印记。"}印记增伤待实测。</small>}
      <span>{casts ? "首次伤害" : "总伤害"}</span>
      {parts.length > 1 && <span>{parts.map(value => fmt(value)).join(" + ")} =</span>}
      <strong>{fmt(total.value)}</strong>
    </div>
  </>;
}
