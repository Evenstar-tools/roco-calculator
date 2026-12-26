import { createSpiritSearchIndex } from "../../data/search-index.js";
import { canRecommendSpirit, hasS6CardStats } from "../../domain/spirit-discovery.js";

// 优先展示图鉴已确认的最终形态。用家族键让分支相邻，不把同族不同形态的技能混在一起。
const groupOrder = ["S6传说", "S6童心通行证", "S6奇遇", "S6大世界", "S6任务", "S6差异形态"];

export function previewFinalForms(season) {
  if (season.id !== "S6" || !season.seasonAnnouncement) return [];
  const families = new Map();
  for (const spirit of season.spirits) {
    if (!hasS6CardStats(spirit) || spirit.previewIdentity.catalogId === "s6-supplement" || spirit.previewIdentity.kind !== "family" || !canRecommendSpirit(spirit)) continue;
    const key = spirit.previewIdentity.cardEvidence.familyKey;
    if (!families.has(key)) families.set(key, []);
    families.get(key).push(spirit);
  }
  const rank = ([spirit]) => {
    const index = groupOrder.indexOf(spirit.sourceCategory);
    return index < 0 ? groupOrder.length : index;
  };
  return [...families.values()].sort((a, b) => rank(a) - rank(b)).flat();
}

export function skillMatchesQuery(skill, query) {
  const searchable = [skill.name, skill.description, skill.searchText, ...(skill.aliases ?? [])].filter(Boolean).join(" ").toLowerCase();
  return searchable.includes(query.trim().toLowerCase());
}

export function matchesSource(text, source) {
  if (!source) return true;
  if (source === "default") return !/血脉|技能石/.test(text) && /默认学习|Lv\.|传说技能/i.test(text);
  return text.includes(source);
}

export function acquisitionSummary(methods) {
  if (!methods.length) return "途径待补充";
  return [...new Set(sortAcquisitionMethods(methods).map((text) => /等级待确认/.test(text) ? "等级待确认" : text.replace(/^解锁[：:]\s*/, "")))].join(" / ");
}

function acquisitionRank(method) {
  if (matchesSource(method, "default")) return 0;
  if (method.includes("技能石")) return 1;
  return method.includes("血脉") ? 3 : 2;
}

export function sortAcquisitionMethods(methods = []) {
  return [...new Set(methods)].sort((a, b) => acquisitionRank(a) - acquisitionRank(b));
}

export function spiritSkills(season, spiritId) {
  const entries = season.learnsets.filter((entry) => entry.spiritId === spiritId);
  const methods = new Map();
  for (const entry of entries) for (const id of entry.skillIds) {
    if (!methods.has(id)) methods.set(id, new Set());
    for (const method of entry.acquisitions?.[id] ?? []) methods.get(id).add(method);
  }
  return season.skills.filter(({ id }) => methods.has(id)).map((skill) => ({
    ...skill, methods: sortAcquisitionMethods([...methods.get(skill.id)]),
  })).sort((a, b) => {
    const rank = (item) => acquisitionRank(item.methods[0] ?? "");
    const level = (item) => Math.min(...item.methods.map((text) => Number(text.match(/Lv\.\s*(\d+)/i)?.[1] ?? Infinity)));
    return rank(a) - rank(b) || (level(a) - level(b) || 0);
  });
}

export function querySpiritFamilies(season, { skillIds = [], query = "", source = "", metadata = [] } = {}) {
  const details = new Map(metadata.map((spirit) => [spirit.id, spirit]));
  const spirits = season.spirits.map((spirit) => {
    const detail = details.get(spirit.id);
    return {
      ...detail, ...spirit,
      aliases: [...new Set([...(spirit.aliases ?? []), ...(detail?.aliases ?? [])])],
    };
  });
  const matchedIds = new Set(createSpiritSearchIndex(spirits).search(query, Infinity).map(({ id }) => id));
  const matchingFamilies = new Set(spirits.filter(({ id }) => matchedIds.has(id)).map((spirit) => spirit.familyId ?? spirit.id));
  const learnsets = new Map(season.learnsets.map((entry) => [entry.spiritId, entry]));
  const groups = new Map();
  for (const spirit of spirits) {
    const familyId = spirit.familyId ?? spirit.id;
    if (!matchingFamilies.has(familyId)) continue;
    const entry = learnsets.get(spirit.id);
    // 先对具体形态求交集，再按家族收拢，不能合并不同形态的技能。
    if (skillIds.length && !skillIds.every((id) => entry?.skillIds.includes(id) &&
      (!source || entry.acquisitions?.[id]?.some((text) => matchesSource(text, source))))) continue;
    if (!groups.has(familyId)) groups.set(familyId, []);
    groups.get(familyId).push(spirit);
  }
  const ranks = { 一阶: 1, 二阶: 2, 三阶: 3 };
  const representativeFor = (members) => {
    const ordinary = members.filter(member => member.stage !== "首领");
    const candidates = ordinary.length ? ordinary : members;
    // 正式名称保留具体形态；家族共有别名和技能反查优先最终普通形态。
    const matchedMembers = members.filter(member => matchedIds.has(member.id));
    const exactName = matchedMembers.find(member => member.fullName === query.trim());
    const exactAlias = [...matchedMembers.filter(member => member.stage !== "首领")]
      .sort((a, b) => (ranks[b.stage] ?? 0) - (ranks[a.stage] ?? 0))
      .find(member => member.aliases?.includes(query.trim()));
    const namedMatch = matchedMembers.find(member => member.fullName.includes(query.trim()));
    const aliasMatch = [...matchedMembers.filter(member => member.stage !== "首领")]
      .sort((a, b) => (ranks[b.stage] ?? 0) - (ranks[a.stage] ?? 0))[0];
    return (!skillIds.length && query.trim() && (exactName || exactAlias || namedMatch || aliasMatch)) ||
      [...candidates].sort((a, b) => (ranks[b.stage] ?? 0) - (ranks[a.stage] ?? 0))[0];
  };
  return [...groups].map(([id, members]) => {
    const representative = representativeFor(members);
    const pools = new Map();
    // 家族相同不代表技能池相同；只有技能及学习途径都相同才共用入口。
    for (const member of members) {
      const entry = learnsets.get(member.id);
      const key = entry ? JSON.stringify([...new Set(entry.skillIds)].sort().map(skillId =>
        [skillId, [...new Set(entry.acquisitions?.[skillId] ?? [])].sort()])) : member.id;
      if (!pools.has(key)) pools.set(key, []);
      pools.get(key).push(member);
    }
    return { id, members, representative, pools: [...pools.values()].map(members => ({
      members, representative: representativeFor(members),
    })).sort((a, b) => Number(b.representative.id === representative.id) - Number(a.representative.id === representative.id)) };
  });
}
