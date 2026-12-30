import { damagePresentation } from "../shared/domain/result-presentation.js";

export { compactStatusSummary, damagePresentation, damageSegments, hasBurnPreview, statusLossText } from "../shared/domain/result-presentation.js";

const statusNames = { poison: "中毒", burn: "灼烧", parasitism: "寄生", electrified: "引电" };

function lossName(row) {
  const entries = row?.negativeStatusSettlement?.breakdown?.filter(item => !item.immune && item.damage > 0);
  return entries?.length === 1 ? entries[0].label || statusNames[entries[0].id] || "异常" : "异常";
}

// 逐招和单招统一看实际结算。目标已倒地时只保留理论伤害。
export function resultConclusion(row, result = damagePresentation(row)) {
  if (!row || row.message === "请选择技能" || (row.status !== "exact" && !row.skillId && !row.skillName && !row.message)) return "";
  if (row.status !== "exact") return row.message === "非伤害技能不计算伤害" ? "非伤害" : "待输入";
  if (row.defenderHp === 0) return "已倒地";
  if (result.freezeLethal) return "冻结击倒";
  if (result.lethal || (row.defenderHp > 0 && result.remainingHp === 0)) {
    return result.statusDamage > 0 ? `${lossName(row)}击倒` : "击倒";
  }
  if (row.statusOnly && !result.statusDamage && !result.freezePercent) return "非伤害";
  return Number.isFinite(result.remainingHp) ? `余 ${result.remainingHp}` : "待输入";
}

export function actualDamagePercent(result) {
  return Number.isFinite(result.percent) ? result.directPercent + result.statusPercent : null;
}

export function battleReport(view) {
  const row = view?.selectedResult;
  const result = damagePresentation(row);
  const hp = view?.defenderHp ?? row?.defenderHp;
  const fallen = hp === 0;
  const exact = view?.status === "exact" && !!row;
  const conclusion = exact ? resultConclusion({ ...row, status: "exact", defenderHp: hp }, result) : "";
  const status = result.statusDamage > 0 && !fallen;
  const label = status ? lossName(row) : "";
  const lethal = !fallen && (result.lethal || conclusion === "击倒");
  // 冻结斩杀线不算伤害。展示实际扣血后的 HP，击倒原因单独表达。
  const after = result.freezeLethal ? row?.negativeStatusSettlement?.remainingHp : result.remainingHp;
  const percent = actualDamagePercent(result);
  const outcome = !exact ? "" : fallen ? "目标已倒地" : lethal
    ? result.freezeLethal ? "冻结击倒" : status ? `${label}后击倒` : "直接击倒"
    : Number.isFinite(after) ? `余 ${after} HP` : "";
  return {
    ...result,
    lethal, exact, outcome, fallen,
    label: fallen ? "理论伤害" : status ? "合计" : result.damage === null ? "无扣血" : "伤害",
    percentText: Number.isFinite(percent) && result.damage !== null ? `${percent.toFixed(1)}%` : "",
    hpChange: Number.isFinite(hp) && Number.isFinite(after)
      ? `${hp} → ${after} HP${result.freezeLethal ? "（斩杀前）" : ""}` : "",
    split: status ? [row.totalDamage > 0 ? `直伤 ${row.totalDamage}` : "", `${label} ${result.statusDamage}`].filter(Boolean).join(" + ") : "",
    freezeText: result.freezePercent > 0 ? `冻结斩杀线 ${result.freezePercent}%` : "",
  };
}

// 缩短同名形态的修饰语，保留真正用于区分的分支名。
export function shortForm(name) {
  return name?.replace(/（(.+?)(?:的样子)?）$/u, "·$1");
}

export function clampResultPercent(value) {
  return Math.min(100, Math.max(0, Number(value) || 0));
}

export function resultTone(percent) {
  if (!Number.isFinite(percent)) return "neutral";
  if (percent < 20) return "success";
  if (percent < 50) return "warning";
  return "danger";
}
