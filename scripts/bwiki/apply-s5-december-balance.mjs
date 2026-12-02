import { mergeEntityChangeInfo } from "../../src/data/entity-change-history.js";

const patch = {
  id: "s5-2026-12-03", seasonId: "S5", label: "S5 12月3日季中平衡调整",
  date: "2026.12.03", status: "current",
  sourceUrl: "https://www.bilibili.com/opus/1277213378552528951",
};
const stats = [
  ["spirit_preview_s5_abu", "阿布", [["speed", "速度", 100, 90]]],
  ["spirit_preview_s5_super-abu", "超能阿布", [["speed", "速度", 100, 90]]],
  ["spirit_preview_s5_awa-shark-lemon", "阿瓦鲨（柠檬鲨的样子）", [
    ["hp", "生命", 123, 129], ["physicalAttack", "物攻", 117, 126], ["magicalAttack", "魔攻", 46, 53],
  ]],
  ["spirit_preview_s5_awa-shark-tiger", "阿瓦鲨（虎纹鲨的样子）", [["hp", "生命", 90, 105]]],
];
const bans = [
  ["candymo-abu", [["skill_5de6dc05b8315c7d", "火焰切割"], ["skill_24768a0ae5101d57", "花火"]]],
  ["evolution_30fae12a1797", [["skill_1502898d672522e3", "润泽"]]],
  ["evolution_0a6488f81ad9", [["skill_dfb8d477f5610076", "幽灵爆发"]]],
];
// Official sprite IDs for the three companion stages and their separate 圣水守护.
const companionIds = new Set([3894, 3895, 3896, 5079]);

// Both the PVP snapshot and the encounter catalog need the same race stats.
export function applyS5DecemberRaceStats(spirits) {
  const itemsBySpirit = new Map();
  for (const [id, name, changes] of stats) {
    const spirit = spirits.find(entry => entry.id === id);
    if ((spirit?.fullName ?? spirit?.name) !== name) throw new Error(`12月3日平衡调整未匹配精灵：${name}`);
    const items = changes.map(([field, label, before, after]) => {
      if (spirit.raceStats[field] !== before) throw new Error(`12月3日调整前数值不符：${name} ${label}`);
      spirit.raceStats[field] = after;
      spirit.raceStats.total += after - before;
      return { kind: "stat", field, label, before, after };
    });
    itemsBySpirit.set(id, items);
  }
  return itemsBySpirit;
}

export function applyS5DecemberBalance(snapshot) {
  const spirits = new Map(snapshot.spirits.map(spirit => [spirit.id, spirit]));
  const skills = new Map(snapshot.skills.map(skill => [skill.id, skill]));
  const itemsBySpirit = applyS5DecemberRaceStats(snapshot.spirits);
  for (const [familyId, restrictions] of bans) {
    const members = snapshot.spirits.filter(spirit => spirit.evolutionFamilyId === familyId);
    if (!members.length) throw new Error(`12月3日排位禁用未匹配进化链：${familyId}`);
    if (familyId === "evolution_30fae12a1797") members.push(...snapshot.spirits.filter(spirit =>
      spirit.evolutionFamilyId !== familyId && companionIds.has(spirit.provenance?.nrc?.gameId ?? spirit.provenance?.candymo?.id)));
    for (const [id, label] of restrictions) {
      if (skills.get(id)?.name !== label) throw new Error(`12月3日排位禁用未匹配技能：${label}`);
      for (const spirit of members) {
        (spirit.rankedBannedSkillIds ??= []).push(id);
        const items = itemsBySpirit.get(spirit.id) ?? [];
        items.push({ kind: "other", field: "rankedSkillAvailability", label: `排位技能 · ${label}`, before: "可携带", after: "排位禁用" });
        itemsBySpirit.set(spirit.id, items);
      }
    }
  }
  const current = snapshot.currentPatchChanges;
  const indexed = new Map((current?.spirits ?? []).map(record => [record.entityId, record]));
  for (const [id, items] of itemsBySpirit) {
    const spirit = spirits.get(id);
    const old = indexed.get(id);
    const previous = old ? mergeEntityChangeInfo(spirit.changeInfo, { patch: current.patch, ...old }) : spirit.changeInfo;
    spirit.changeInfo = mergeEntityChangeInfo(previous, { patch, entityId: id, entityName: spirit.fullName, items });
  }
  // Unaffected values keep the previous batch projection. The new entries carry their own history.
  if (current) current.spirits = current.spirits?.filter(record => !itemsBySpirit.has(record.entityId)) ?? [];
  return snapshot;
}
