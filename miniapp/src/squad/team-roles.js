// S6 Web f1ae496f. Kept in the squad subpackage, outside the generated calculator mirror.
import { getNature, QUICK_STATS } from "../shared/domain/natures.js";
import { calculateAllPanelStats, hasCompleteRaceStats } from "../shared/domain/stat.js";
import { calculateDurability } from "../shared/features/team-ability/domain/durability.js";

export const BATTLE_ROLES = Object.freeze({
  physical: "物攻手", magical: "魔攻手", dual: "双攻手", tank: "坦克", support: "辅助",
});

export function teamPanel(spirit, member) {
  if (!member?.displayIvs || !hasCompleteRaceStats(spirit?.raceStats) ||
      spirit.calculationStatus === "pending-race-stats" || spirit.previewIdentity?.raceStatsPlaceholder ||
      member.ivsPending || !QUICK_STATS.every(key => Number.isFinite(member.displayIvs[key]))) return null;
  const stats = calculateAllPanelStats({
    spirit, displayIvs: member.displayIvs,
    natureMultipliers: getNature(member.natureId).multipliers, level: 60,
  });
  return {
    ...stats,
    ...calculateDurability({ maxHp: stats.hp, physicalDefense: stats.physicalDefense, magicalDefense: stats.magicalDefense }).display,
  };
}

// One role per member. Equipped damage classes stay separate from inferred
// roles, so utility moves on a wall never inflate the core attacker count.
export function teamRole(member, attacks) {
  const ivs = member.displayIvs ?? {};
  const nature = getNature(member.natureId);
  const canHit = kind => attacks.some(s => s.category === kind || s.category === "dual");
  const hasThree = QUICK_STATS.filter(k => ivs[k] === 60).length === 3 &&
    QUICK_STATS.every(k => ivs[k] === 60 || ivs[k] === 0) && !member.ivsPending;
  function infer() {
    if (!hasThree || !nature.upStat) return null;
    if (ivs.hp && ((ivs.physicalDefense && ivs.magicalDefense) ||
        (nature.upStat === "hp" && ivs.physicalDefense && nature.downStat === "physicalAttack"))) return "tank";
    if (!attacks.length || (ivs.hp && ivs.speed && !ivs.physicalAttack && !ivs.magicalAttack &&
        nature.upStat === "speed")) return "support";
    const physical = ivs.physicalAttack && canHit("physical") && nature.downStat !== "physicalAttack";
    const magical = ivs.magicalAttack && canHit("magical") && nature.downStat !== "magicalAttack";
    if (physical && magical) return "dual";
    if (physical || magical) return physical ? "physical" : "magical";
    return null;
  }
  const assigned = Object.prototype.hasOwnProperty.call(BATTLE_ROLES, member.battleRole);
  const inferred = infer();
  const role = assigned ? member.battleRole : inferred;
  const conflict = role === "dual" ? !(canHit("physical") && canHit("magical"))
    : (role === "physical" || role === "magical") && !canHit(role);
  return { role, inferred, assigned, hasThree, roleConflict: conflict };
}
