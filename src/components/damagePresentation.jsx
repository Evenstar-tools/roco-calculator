import { damagePresentation, damageSegments } from "../domain/result-presentation.js";
export { damagePresentation };

// 详情和收起的底栏共用本次结算。只有旧结果缺少余血时才回退到当前生命。
export function primaryDamagePresentation(result) {
  const primary = result?.selectedResult;
  const presentation = damagePresentation(primary);
  const isExact = primary?.status === "exact" &&
    Number.isFinite(primary.totalDamage) && Number.isFinite(primary.hpPercent);
  const showPrimaryResult = !isExact || primary.statusOnly !== true || presentation.statusDamage > 0;
  const remainingHp = presentation.remainingHp ?? (isExact && Number.isFinite(result.defenderHp)
    ? Math.max(0, result.defenderHp - primary.totalDamage) : null);
  return { ...presentation, isExact, showPrimaryResult, remainingHp };
}

export function DamageSegments({ presentation, className = "" }) {
  return <span className={`damage-coverage ${className}`.trim()}>
    {damageSegments(presentation).map(({ kind, width }) => (
      <span className={`damage-coverage__${kind}`} key={kind} style={{ width: `${width}%` }} />
    ))}
  </span>;
}
