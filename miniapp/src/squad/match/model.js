import { analyzeTeamMatchups } from "../../shared/domain/team-type-analysis.js";
import { getSnapshotIndexes } from "../../shared/domain/snapshot-indexes.js";
import { ELEMENT_TYPES, getTypeMultiplier } from "../../shared/domain/type-chart.js";

// 属性表缺项时通用查询会回落到 1。现场对位不把缺项当作等倍。
function known(chart, type, targets) {
  if (!Array.isArray(chart?.types) || !Array.isArray(chart.matrix)) return false;
  const row = chart.matrix[chart.types.indexOf(type)];
  return targets.every(target => {
    const value = row?.[chart.types.indexOf(target)];
    return Number.isFinite(value) && value >= 0;
  });
}

export function matchup(snapshot, attackers, defenders, includeWishPower) {
  const { spirits } = getSnapshotIndexes(snapshot);
  const check = member => {
    const types = spirits[member?.spiritId]?.types;
    if (!Array.isArray(types) || !types.length || !types.every(t => ELEMENT_TYPES.includes(t)) || member.needsRepair) return null;
    if (!Array.isArray(member.skills?.four)) return { ...member, skills: { four: [] } };
    return member;
  };
  const result = analyzeTeamMatchups({
    attackers: attackers.slice(0, 6).map(check), defenders: defenders.slice(0, 6).map(check),
    spirits: snapshot.spirits, skills: snapshot.skills, learnsets: snapshot.learnsets,
    typeChart: snapshot.typeChart, includeWishPower,
  });
  const skipped = attackers.filter(Boolean).length + defenders.filter(Boolean).length -
    result.attackers.length - result.defenders.length;
  for (const row of result.cells) {
    row.forEach((cell, i) => {
      if (cell.multiplier != null && !known(snapshot.typeChart, cell.skillType, result.defenders[i].types)) {
        cell.multiplier = null;
        cell.missing = true;
      }
    });
  }
  return { ...result, skipped };
}

export function resistances(chart, types, weaknesses = false) {
  return ELEMENT_TYPES.filter(type => known(chart, type, types))
    .map(type => ({ type, multiplier: getTypeMultiplier(type, types, chart) }))
    .filter(item => weaknesses ? item.multiplier > 1 : item.multiplier < 1);
}
