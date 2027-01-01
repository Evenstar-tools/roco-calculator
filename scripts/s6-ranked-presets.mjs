import { getSnapshotIndexes } from "../src/domain/snapshot-indexes.js";
import { getRankedExcludedSkillIds, getRankedSkillIds } from "../src/domain/skill-loadout.js";
import { canRecommendSpirit } from "../src/domain/spirit-discovery.js";
import { NATURES, QUICK_STATS } from "../src/domain/natures.js";

const replacements = new Map([
  ["先发制人", "全力撞击"], ["润泽", "落雨"], ["幽灵爆发", "虹光冲击"],
  ["火焰切割", "光之矛"], ["纤维化", "防御"],
]);

function rankedSkillResolver(snapshot, spiritId, legal) {
  const { spirits, skills } = getSnapshotIndexes(snapshot);
  return name => {
    const ids = legal.filter(id => skills[id]?.name === name);
    if (ids.length !== 1) throw new Error(spirits[spiritId].fullName + " 排位推荐技能不可用或不唯一：" + name);
    return ids[0];
  };
}

// Only system recommendations use these substitutions. Keep the full learnset for manual picks.
export function s6RankedPreset(snapshot, entry) {
  if (snapshot.meta?.seasonId !== "S6" || (snapshot.meta.serverId ?? snapshot.serverId ?? "cn") !== "cn") return entry;
  const { spirits, skills } = getSnapshotIndexes(snapshot);
  const owner = spirits[entry.spiritId];
  const banned = getRankedExcludedSkillIds(snapshot, entry.spiritId);
  if (!entry.skills.some(id => banned.has(id))) return entry;

  const resolve = rankedSkillResolver(snapshot, owner.id, getRankedSkillIds(snapshot, owner.id));
  if (["恶魔狼", "恶魔狼王"].includes(owner.fullName)) {
    return { ...entry, natureId: "adamant", skills: ["火焰切割", "蝙蝠", "全力撞击", "吞噬"].map(resolve) };
  }
  const revised = entry.skills.map(id => {
    // 火羽的第二格已带虹光冲击，留给第三格替换幽灵爆发。
    if (owner.fullName === "火羽" && skills[id]?.name === "虹光冲击") return resolve("持续高温");
    // 首领不能带血脉招。仅替换推荐副本，保留历史档中的毒孢子。
    if (owner.fullName === "幻影荆棘" && skills[id]?.name === "毒孢子" && banned.has(id)) return resolve("孢子");
    return banned.has(id) ? resolve(replacements.get(skills[id].name)) : id;
  });
  const selected = revised.filter(Boolean);
  if (new Set(selected).size !== selected.length) throw new Error(owner.fullName + " 排位推荐技能重复");
  return { ...entry, skills: revised };
}

// Apply after ranked replacements. Keep the original cards, learnsets and older seasons intact.
export function withS6Recommendations(snapshot, library, updates) {
  const { learnsets } = getSnapshotIndexes(snapshot);
  const byId = new Map(library.entries.map(entry => [entry.spiritId, entry]));
  const seen = new Set();
  for (const { name, natureId, maxIvs, skills: moves } of updates.entries) {
    const matches = snapshot.spirits.filter(row => row.fullName === name && canRecommendSpirit(row));
    if (matches.length !== 1 || seen.has(name)) throw new Error("S6 推荐形态缺失或重复：" + name);
    seen.add(name);
    const spiritId = matches[0].id;
    const old = byId.get(spiritId);
    if (!NATURES.some(nature => nature.id === natureId) || maxIvs.length !== 3 ||
        new Set(maxIvs).size !== 3 || !maxIvs.every(stat => QUICK_STATS.includes(stat))) {
      throw new Error("S6 推荐性格或个体无效：" + name);
    }
    const legal = getRankedSkillIds(snapshot, spiritId);
    // A missing card must never turn the picker's automatic skill choices into a recommendation.
    const four = moves?.map(rankedSkillResolver(snapshot, spiritId, legal))
      ?? old?.skills ?? learnsets[spiritId]?.defaultSkillIds;
    if (four?.length !== 4 || new Set(four).size !== 4 || !four.every(id => legal.includes(id))) {
      throw new Error("S6 推荐配招无效：" + name);
    }
    const displayIvs = Object.fromEntries(QUICK_STATS.map(stat => [stat, maxIvs.includes(stat) ? 60 : 0]));
    byId.set(spiritId, { ...old, spiritId, natureId, displayIvs, skills: four, traitValues: old?.traitValues ?? {} });
  }
  return { ...library, entries: [...byId.values()], entryCount: byId.size, exportedAt: updates.exportedAt };
}

// An alternate look may borrow a build only if the mechanics agree and the
// reviewed siblings agree with one another. Never promote it to the library.
export function compatibleVariantPresets(snapshot, presets) {
  const { spirits } = getSnapshotIndexes(snapshot);
  const byFamily = new Map();
  function signature(row) {
    return JSON.stringify([row.baseName, row.stage, row.types, row.traitName, row.traitDescription,
      ...QUICK_STATS.map(key => row.raceStats?.[key])]);
  }
  for (const [id, preset] of Object.entries(presets)) {
    const key = signature(spirits[id]);
    const builds = byFamily.get(key) ?? new Map();
    builds.set(JSON.stringify([preset.natureId, ...QUICK_STATS.map(k => preset.displayIvs[k]), ...preset.skills]), id);
    byFamily.set(key, builds);
  }
  const references = {};
  for (const row of snapshot.spirits) {
    if (!canRecommendSpirit(row) || presets[row.id] || row.previewDefaults) continue;
    const builds = byFamily.get(signature(row));
    if (builds?.size !== 1) continue;
    const [id] = builds.values();
    const legal = new Set(getRankedSkillIds(snapshot, row.id));
    if (presets[id].skills.every(skill => legal.has(skill))) references[row.id] = id;
  }
  return references;
}
