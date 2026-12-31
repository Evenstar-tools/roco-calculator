// S6 Web f1ae496f. Kept in the squad subpackage, outside the generated calculator mirror.
import { getSnapshotIndexes } from "../shared/domain/snapshot-indexes.js";
import { getBossBloodlineConflicts } from "../shared/domain/skill-loadout.js";
import { getSpiritSkillSlotCapacity } from "../shared/domain/skill-slot-capacity.js";
import { analyzeTeamDefensiveTypes } from "../shared/domain/team-type-analysis.js";
import { analyzeSkillTypeCoverage, ELEMENT_TYPES, getTypeMultiplier } from "../shared/domain/type-chart.js";
import { teamPanel, teamRole } from "./team-roles.js";

const ATTACKS = new Set(["physical", "magical", "dual"]);

function inspectSlot(snapshot, indexes, member, index) {
  const spirit = indexes.spirits[member?.spiritId];
  const slot = { index, spirit };
  if (!member) return { ...slot, problem: "empty" };
  if (member.needsRepair || !spirit?.types?.length || !spirit.types.every(type => ELEMENT_TYPES.includes(type))) {
    return { ...slot, problem: "repair" };
  }

  // Count an explicitly equipped Wish Power, never append a bloodline move or
  // the separate single-skill selector as an extra slot.
  const capacity = getSpiritSkillSlotCapacity(snapshot, spirit.id);
  const equipped = Array.from({ length: capacity }, (_, i) => {
    const entry = member.skills?.four?.[i];
    const id = typeof entry === "string" ? entry : entry?.skillId ?? entry?.id;
    return indexes.skills[id];
  });
  const moves = equipped.filter(Boolean);
  const attacks = moves.filter(skill => ATTACKS.has(skill.category));
  const categories = [...new Set(attacks.map(skill => skill.category))];
  const unknown = moves.some(skill => !ATTACKS.has(skill.category) && !["defense", "status"].includes(skill.category)) ||
    attacks.some(skill => !ELEMENT_TYPES.includes(skill.type));
  const conflict = getBossBloodlineConflicts(snapshot, member)[0];
  const banned = moves.find(skill => spirit.rankedBannedSkillIds?.includes(skill.id));
  const problem = conflict ? "bloodline" : banned ? "banned" : moves.length < capacity ? "moves" : unknown ? "unknown" : null;
  // A missing or variable cost must never be treated as zero or as a high cost.
  const knownCosts = attacks.filter(skill => Number.isFinite(skill.cost));
  const lowest = knownCosts.reduce((best, skill) => !best || skill.cost < best.cost ? skill : best, null);
  const cheapest = lowest?.cost === 0 || knownCosts.length === attacks.length ? lowest : null;
  const counters = moves.filter(skill => skill.description?.includes("应对防御"));
  return {
    ...slot, attacks, capacity, categories, cheapest, equipped: moves.length, problem, conflict, banned, counters,
    ...teamRole(member, attacks), speed: teamPanel(spirit, member)?.speed ?? null,
  };
}

function defenseReport(snapshot, members) {
  const { rows, riskRows } = analyzeTeamDefensiveTypes({
    members, spirits: snapshot.spirits, typeChart: snapshot.typeChart,
  });
  const risks = riskRows.flatMap(row => {
    const answers = [...row.immuneMembers, ...row.resistantMembers];
    // Flag repeated weaknesses without a resist, or half the team relying
    // on one possible switch. The full matrix lives under Class Coverage.
    if (answers.length > 1 || row.weakCount < (answers.length ? 3 : 2)) return [];
    return [{
      type: row.type,
      weak: row.weakMembers,
      answer: answers[0],
      resistTypes: ELEMENT_TYPES.filter(type => getTypeMultiplier(row.type, [type], snapshot.typeChart) < 1),
    }];
  }).sort((a, b) => Number(Boolean(a.answer)) - Number(Boolean(b.answer)) || b.weak.length - a.weak.length);
  // Keep unflagged rows too. A cleared risk can still have weak members.
  const defense = Object.fromEntries(rows.map(row => [row.type, {
    weak: row.weakCount, resist: row.resistanceCount + row.immunityCount,
  }]));
  return { risks, defense };
}

export function analyzeTeamHealth(snapshot, members) {
  const indexes = getSnapshotIndexes(snapshot);
  const slots = Array.from({ length: 6 }, (_, index) => inspectSlot(snapshot, indexes, members[index], index));
  for (const slot of slots) {
    if (!slot.spirit) continue;
    const first = slots.findIndex(other => other.spirit === slot.spirit);
    if (slot.index > first) slot.duplicateOf = first;
  }
  const ready = slots.filter(slot => slot.problem !== "empty" && slot.problem !== "repair").length;
  if (ready < 6) return { slots, ready };

  const { risks, defense } = defenseReport(snapshot, members.slice(0, 6));
  const speeds = slots.filter(row => row.speed != null).sort((a,b) => b.speed - a.speed || a.index - b.index);
  if (slots.some(slot => slot.problem)) return { slots, ready, risks, defense, speeds };

  const attacks = slots.flatMap(slot => slot.attacks);
  const { blindSpots } = analyzeSkillTypeCoverage(attacks, snapshot.typeChart);
  const offense = {
    cores: Object.fromEntries(["physical", "magical", "dual"].map(kind =>
      [kind, slots.filter(slot => slot.role === kind && !slot.roleConflict)])),
    utility: Object.fromEntries(["tank", "support"].map(kind => [kind, slots.filter(slot => slot.role === kind)])),
    unassigned: slots.filter(slot => !slot.role || slot.roleConflict),
    counters: slots.filter(slot => slot.counters.length),
    physical: slots.filter(slot => slot.categories.includes("physical")),
    magical: slots.filter(slot => slot.categories.includes("magical")),
    dual: slots.filter(slot => slot.categories.includes("dual")),
    highCost: slots.filter(slot => slot.cheapest?.cost > 2),
    blindSpots: blindSpots.map(({ type }) => ({
      type,
      counters: ELEMENT_TYPES.filter(move => getTypeMultiplier(move, [type], snapshot.typeChart) > 1),
    })),
  };
  return { slots, ready, risks, defense, offense, speeds };
}

// Compare an explicitly selected substitution. A sole resistance and no
// resistance are different even if both show up in the same risk list.
export function compareTeamHealth(snapshot, members, index, member, before = analyzeTeamHealth(snapshot, members)) {
  if (before.ready !== 6 || !members[index] || !member || members.some(m => m?.spiritId === member.spiritId)) return null;
  const proposed = members.slice();
  proposed[index] = member;
  const after = analyzeTeamHealth(snapshot, proposed);
  if (!after.risks) return null;
  // Use the same order as the findings list. A gap may persist but affect
  // fewer teammates, e.g. 4 weak / 0 resists becomes 3 weak / 0 resists.
  const byRisk = rows => new Map(rows.map(row => [row.type, row]));
  const oldRisks = byRisk(before.risks), newRisks = byRisk(after.risks);
  const improved = [], worsened = [];
  for (const type of ELEMENT_TYPES) {
    const prev = oldRisks.get(type), next = newRisks.get(type);
    if (!prev && !next) continue;
    const change = !prev ? 1 : !next ? -1 :
      Number(Boolean(prev.answer)) - Number(Boolean(next.answer)) || next.weak.length - prev.weak.length;
    if (change < 0) improved.push(type);
    if (change > 0) worsened.push(type);
  }
  const blind = x => x.offense && x.slots.some(slot => slot.attacks.length)
    ? x.offense.blindSpots.map(row => row.type) : null;
  const b1 = blind(before), b2 = blind(after);
  return {
    previous: before.slots[index], proposed: after.slots[index], improved, worsened,
    changes: [...improved, ...worsened].map(type => ({
      type, before: before.defense[type], after: after.defense[type], worsened: worsened.includes(type),
    })),
    lost: b1 && b2 ? b2.filter(type => !b1.includes(type)) : null,
    gained: b1 && b2 ? b1.filter(type => !b2.includes(type)) : null,
  };
}
