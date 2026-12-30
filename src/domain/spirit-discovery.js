import { hasCompleteRaceStats } from "./stat.js";

// 图鉴确认的是具体形态。分支的两个终阶都保留，不按进化链最后一个位置筛选。
export function hasS6CardStats(spirit) {
  const identity = spirit?.previewIdentity;
  const card = identity?.cardEvidence;
  if (identity?.catalogId === "s6-announcement" && identity.kind === "boss" && card?.kind === "boss-video") {
    return Boolean(card.familyKey && card.parentId && spirit.stage === "首领" &&
      /^https:\/\/www\.bilibili\.com\/video\/BV[\da-z]+\/\?t=\d+$/iu.test(card.url) &&
      hasCompleteRaceStats(spirit.raceStats));
  }
  if (["s6-announcement", "s6-supplement"].includes(identity?.catalogId) && card?.kind === "candymo-preview") {
    return card.final === true && card.url === "https://app.candymo.com/pets/" + identity.gameId && hasCompleteRaceStats(spirit.raceStats);
  }
  return identity?.catalogId === "s6-announcement" && card?.kind === "official-image" &&
    card.familyKey && /^https:\/\/www\.bilibili\.com\/opus\/\d+$/u.test(card.url) &&
    spirit.previewDefaults && hasCompleteRaceStats(spirit.raceStats);
}

// Discovery rules never delete entities or saved configurations.
export function isSpiritDiscoveryHidden(spirit) {
  return spirit?.catalogAvailable === false ||
    spirit?.id === "spirit_preview_s5_boss-abu" ||
    spirit?.previewIdentity?.key === "boss-abu" ||
    spirit?.fullName === "圣龙阿布";
}

// 仅筛候选，读档和当前对局仍从完整快照取实体。国际服沿用自己的可用性规则。
export function getDiscoverableSpirits(snapshot) {
  const spirits = snapshot?.spirits ?? [];
  if (snapshot?.meta?.serverId === "global" || !spirits.some(isSpiritDiscoveryHidden)) return spirits;
  return spirits.filter(spirit => !isSpiritDiscoveryHidden(spirit));
}

export function isSpiritSearchOnly(spirit) {
  return spirit?.previewIdentity?.catalogId?.startsWith("candymo-hidden-") === true ||
    spirit?.previewIdentity?.raceStatsPlaceholder === true ||
    spirit?.calculationStatus === "pending-race-stats";
}

export function canRecommendSpirit(spirit) {
  return !isSpiritDiscoveryHidden(spirit) && !isSpiritSearchOnly(spirit);
}
