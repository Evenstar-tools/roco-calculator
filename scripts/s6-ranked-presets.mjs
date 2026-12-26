import { getSnapshotIndexes } from "../src/domain/snapshot-indexes.js";
import { getRankedExcludedSkillIds, getRankedSkillIds } from "../src/domain/skill-loadout.js";
import { canRecommendSpirit } from "../src/domain/spirit-discovery.js";
import { QUICK_STATS } from "../src/domain/natures.js";

const replacements = new Map([
  ["先发制人", "全力撞击"], ["润泽", "落雨"], ["幽灵爆发", "虹光冲击"],
  ["火焰切割", "光之矛"], ["纤维化", "防御"],
]);

// Only system recommendations use these substitutions. Keep the full learnset for manual picks.
export function s6RankedPreset(snapshot, entry) {
  if (snapshot.meta?.seasonId !== "S6" || (snapshot.meta.serverId ?? snapshot.serverId ?? "cn") !== "cn") return entry;
  const { spirits, skills } = getSnapshotIndexes(snapshot);
  const owner = spirits[entry.spiritId];
  const banned = getRankedExcludedSkillIds(snapshot, entry.spiritId);
  if (!entry.skills.some(id => banned.has(id))) return entry;

  const legal = getRankedSkillIds(snapshot, owner.id);
  const resolve = name => {
    const ids = legal.filter(id => skills[id]?.name === name);
    if (ids.length !== 1) throw new Error(owner.fullName + " 排位推荐技能不可用或不唯一：" + name);
    return ids[0];
  };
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
