import { getSnapshotIndexes } from "./snapshot-indexes.js";
import {
  getSpiritSkillSlotCapacity,
  normalizeSkillSlots,
} from "./skill-slot-capacity.js";

const choiceCache = new WeakMap();

export function skillForSpirit(skill, spiritId) {
  const cost = skill?.costBySpiritId?.[spiritId];
  return cost == null ? skill : { ...skill, cost };
}

function entryId(entry) {
  if (typeof entry === "string") return entry;
  return entry?.skillId ?? entry?.id ?? null;
}

function isWishPowerExtra(skill) {
  return (skill?.reference?.sourceId ?? skill?.id)?.startsWith("calculator_wish_power_") ?? false;
}

export function getLegalSkillIds(snapshot, spiritId) {
  return [...new Set([
    ...(getSnapshotIndexes(snapshot).learnsets[spiritId]?.skillIds ?? []),
  ])];
}

export function getBloodlineSkillIds(learnset) {
  if (Array.isArray(learnset?.bloodlineSkillIds)) return learnset.bloodlineSkillIds;
  return (learnset?.skillIds ?? []).filter(id => {
    const methods = learnset.acquisitions?.[id] ?? [];
    return methods.length > 0 && methods.every(method => /血脉/.test(method));
  });
}

// Applies to both the ranked catalog and its preset editor. Manual move
// selection keeps the unrestricted learnset and the existing warning labels.
export function getRankedExcludedSkillIds(snapshot, spiritId) {
  const { spirits, learnsets } = getSnapshotIndexes(snapshot);
  const spirit = spirits[spiritId];
  return new Set([
    ...(spirit?.rankedBannedSkillIds ?? []),
    ...(spirit?.stage === "首领" ? getBloodlineSkillIds(learnsets[spiritId]) : []),
  ]);
}

export function getRankedSkillIds(snapshot, spiritId) {
  const excluded = getRankedExcludedSkillIds(snapshot, spiritId);
  return getLegalSkillIds(snapshot, spiritId).filter(id => !excluded.has(id));
}

export function getBossBloodlineConflicts(snapshot, member) {
  if (!member) return [];
  const { spirits, learnsets, skills } = getSnapshotIndexes(snapshot);
  if (member.bloodlineType !== "boss" && spirits[member.spiritId]?.stage !== "首领") return [];
  const bloodlineIds = new Set(getBloodlineSkillIds(learnsets[member.spiritId]));
  return [...new Set((member.skills?.four ?? []).map(entryId))]
    .filter(id => bloodlineIds.has(id)).map(id => skills[id]).filter(Boolean);
}

export function getSkillChoices(snapshot, spiritId) {
  let choicesBySpirit = choiceCache.get(snapshot);
  if (!choicesBySpirit) {
    choicesBySpirit = new Map();
    choiceCache.set(snapshot, choicesBySpirit);
  }
  const cached = choicesBySpirit.get(spiritId);
  if (cached) return cached;

  const legalIds = getLegalSkillIds(snapshot, spiritId);
  const legalSet = new Set(legalIds);
  const { skills: byId, spirits, learnsets } = getSnapshotIndexes(snapshot);
  const bloodlineIds = new Set(getBloodlineSkillIds(learnsets[spiritId]));
  const rankedBans = new Set(spirits[spiritId]?.rankedBannedSkillIds);
  const bossTrial = spirits[spiritId]?.previewDefaults?.authority === "boss-trial";
  const legal = legalIds
    .map((id) => skillForSpirit(byId[id], spiritId))
    .filter(Boolean)
    .map((skill) => ({ ...skill, learnable: true, ...(bloodlineIds.has(skill.id) ? { bloodlineSkill: true } : {}),
      ...(rankedBans.has(skill.id) ? { rankedBanned: true } : {}) }));
  const other = Object.values(byId)
    .filter((skill) => !legalSet.has(skill.id))
    .map((skill) => ({ ...skill, learnable: false, ...(bossTrial ? { pendingLearnset: true } : {}), ...(rankedBans.has(skill.id) ? { rankedBanned: true } : {}) }));
  const choices = [...legal, ...other];
  choicesBySpirit.set(spiritId, choices);
  return choices;
}

/** Explicit trial configurations do not assert a learnable relation. */
export function getUserPreviewDefaultSkillIds(snapshot, spiritId) {
  const spirit = getSnapshotIndexes(snapshot).spirits[spiritId];
  const defaults = spirit?.previewDefaults;
  if (snapshot.meta?.seasonId === "S6" && spirit?.previewIdentity?.kind === "boss" &&
      defaults?.authority === "boss-trial") return defaults.skillIds;
  return (snapshot.meta?.serverId ?? snapshot.serverId ?? "cn") === "cn" &&
    /^s5(?:[-_:]|$)/iu.test(spirit?.previewIdentity?.catalogId ?? "") &&
    spirit.previewIdentity.formalIdPending === true && defaults?.authority === "user" &&
    Array.isArray(defaults.skillIds) ? defaults.skillIds : null;
}

export function chooseDefaultSkillIds(snapshot, spiritId) {
  const capacity = getSpiritSkillSlotCapacity(snapshot, spiritId);
  const legalIds = getLegalSkillIds(snapshot, spiritId);
  const { spirits, learnsets, skills: byId } = getSnapshotIndexes(snapshot);
  const userDefaultIds = getUserPreviewDefaultSkillIds(snapshot, spiritId);
  const rankedDefaults = snapshot.meta?.seasonId === "S6" ? spirits[spiritId]?.previewDefaults?.skillIds : null;
  const explicitDefaultIds = userDefaultIds ?? rankedDefaults ?? learnsets[spiritId]?.defaultSkillIds;
  if (Array.isArray(explicitDefaultIds)) {
    const legalSet = new Set(legalIds);
    const used = new Set();
    const explicitDefaults = explicitDefaultIds.slice(0, capacity).map(id => {
      if ((!userDefaultIds && !legalSet.has(id)) || !byId[id] || isWishPowerExtra(byId[id]) || used.has(id)) return null;
      used.add(id);
      return id;
    });
    return normalizeSkillSlots(explicitDefaults, capacity);
  }
  const legal = legalIds.map((id) => byId[id]).filter(Boolean);
  const defaultCandidates = legal.filter((skill) => !isWishPowerExtra(skill));
  const damaging = defaultCandidates.filter(
    (skill) =>
      Number.isFinite(skill.basePower) &&
      skill.basePower > 0 &&
      (skill.category === "physical" || skill.category === "magical"),
  );
  const preferredNames = ["风力冲击", "威力冲击", "当头棒喝"];
  const preferred = preferredNames
    .map((name) => damaging.find((skill) => skill.name === name))
    .find(Boolean);
  const ordered = [preferred, ...damaging, ...defaultCandidates].filter(Boolean);
  const chosen = [
    ...new Map(ordered.map((skill) => [skill.id, skill])).values(),
  ]
    .slice(0, capacity)
    .map((skill) => skill.id);
  return normalizeSkillSlots(chosen, capacity);
}

export function reconcileSkillLoadout(currentSkills, legalSkillIds, capacity = 4) {
  const legal = [...new Set(legalSkillIds.filter(Boolean))];
  const legalSet = new Set(legal);
  const used = new Set();
  const currentFour = normalizeSkillSlots(currentSkills?.four, capacity);

  for (const entry of currentFour) {
    const id = entryId(entry);
    if (id && legalSet.has(id)) used.add(id);
  }

  const replacements = legal.filter((id) => !used.has(id));
  const four = currentFour.map((entry) => {
    const id = entryId(entry);
    if (id && legalSet.has(id)) return entry;
    return replacements.shift() ?? null;
  });
  const currentSingleId = entryId(currentSkills?.single);
  const single =
    currentSingleId && legalSet.has(currentSingleId)
      ? currentSkills.single
      : four.find((entry) => entryId(entry)) ?? null;

  return { four, single };
}
