import { isTigerTrait } from "../domain/s6-tiger.js";
import { damageSegments } from "../domain/result-presentation.js";
export { damagePresentation } from "../domain/result-presentation.js";

// 多次出招时结算记录已按顺序合并。只折叠相等的附伤，不用合计反推每次伤害。
export function tigerDamageParts(result) {
  if (result?.status !== "exact" || !Number.isFinite(result.mainDamage)) return null;
  const traits = result.traitSettlements?.filter(isTigerTrait);
  const hits = traits?.flatMap(entry => entry.hitDamages ?? []);
  if (!hits?.length) return null;
  return {
    name: traits[0].name,
    skill: result.mainDamage,
    trait: hits.length > 1 && hits.every(hit => hit === hits[0]) ? hits[0] + " × " + hits.length : hits.join(" + "),
    other: result.totalDamage - result.mainDamage - hits.reduce((sum, hit) => sum + hit, 0),
  };
}

export function DamageSegments({ presentation, className = "" }) {
  return <span className={`damage-coverage ${className}`.trim()}>
    {damageSegments(presentation).map(({ kind, width }) => (
      <span className={`damage-coverage__${kind}`} key={kind} style={{ width: `${width}%` }} />
    ))}
  </span>;
}
