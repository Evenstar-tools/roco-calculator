import { getSnapshotIndexes } from "../src/domain/snapshot-indexes.js";
import { getLegalSkillIds } from "../src/domain/skill-loadout.js";

const replacements = new Map([
  ["先发制人", "全力撞击"], ["润泽", "落雨"], ["幽灵爆发", "虹光冲击"],
  ["火焰切割", "光之矛"], ["纤维化", "防御"],
]);

// Only system recommendations use these substitutions. Keep the full learnset for manual picks.
export function s6RankedPreset(snapshot, entry) {
  if (snapshot.meta?.seasonId !== "S6" || (snapshot.meta.serverId ?? snapshot.serverId ?? "cn") !== "cn") return entry;
  const { spirits, skills } = getSnapshotIndexes(snapshot);
  const owner = spirits[entry.spiritId];
  const banned = owner?.rankedBannedSkillIds;
  if (!banned?.length || !entry.skills.some(id => banned.includes(id))) return entry;

  const legal = getLegalSkillIds(snapshot, owner.id).filter(id => !banned.includes(id));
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
    return banned.includes(id) ? resolve(replacements.get(skills[id].name)) : id;
  });
  const selected = revised.filter(Boolean);
  if (new Set(selected).size !== selected.length) throw new Error(owner.fullName + " 排位推荐技能重复");
  return { ...entry, skills: revised };
}
