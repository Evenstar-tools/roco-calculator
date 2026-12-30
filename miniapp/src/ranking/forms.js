import { STAT_KEYS } from "../shared/domain/constants.js";
import { getBloodlineSkillIds, getLegalSkillIds, getRankedExcludedSkillIds, skillForSpirit } from "../shared/domain/skill-loadout.js";
import { getSnapshotIndexes } from "../shared/domain/snapshot-indexes.js";
import { canRecommendSpirit } from "../shared/domain/spirit-discovery.js";
import { hasCompleteRaceStats } from "../shared/domain/stat.js";
import { isWheatCosmeticSpirit } from "../shared/features/team-ability/domain/ranking-cosmetics.js";
import { createRankingLevelVariants, resolveRankingFormRole } from "../shared/features/team-ability/domain/ranking-levels.js";

// 补录的外观可能没有正式家族 ID。仅在整条进化链的本名和图鉴号都对得上时回退。
function sameFamily(a, b, spirits) {
  if (a.evolutionFamilyId && b.evolutionFamilyId) return a.evolutionFamilyId === b.evolutionFamilyId;
  const chain = spirit => {
    const ids = spirit.evolutionChainIds;
    if (!(ids?.length > 1 && ids.includes(spirit.id))) return null;
    const members = ids.map(id => spirits[id]);
    if (members.some(item => !item?.baseName || !item.dexNo)) return null;
    return JSON.stringify(members.map(item => [item.baseName, item.dexNo]).sort());
  };
  const first = chain(a);
  return first !== null && first === chain(b);
}

function skillPool(snapshot, { skills, learnsets }, id) {
  const legal = getLegalSkillIds(snapshot, id);
  if (!legal.length || legal.some(key => !skills[key])) return null;
  const bloodline = new Set(getBloodlineSkillIds(learnsets[id]));
  const excluded = getRankedExcludedSkillIds(snapshot, id);
  const entries = legal.map(key => {
    const move = skillForSpirit(skills[key], id);
    return JSON.stringify([move.reference?.sourceId ?? key, move.type, move.category, move.basePower,
      move.cost, bloodline.has(key), excluded.has(key)]);
  });
  return JSON.stringify([...new Set(entries)].sort());
}

// 只给排行榜和从榜单进入的查档位用。先合并外观，再按原逻辑展开等级、性格和速度口径。
export function rankingSnapshot(snapshot) {
  const groups = new Map();
  const indexes = getSnapshotIndexes(snapshot);
  for (const spirit of snapshot.spirits) {
    if (!spirit.baseName || !spirit.dexNo || !spirit.types?.length || !spirit.traitIds?.length ||
        !canRecommendSpirit(spirit) || isWheatCosmeticSpirit(spirit) || !hasCompleteRaceStats(spirit.raceStats)) continue;
    const { formRole } = resolveRankingFormRole(spirit, { spiritFilterRevision: snapshot.meta?.revisions?.spiritFilter });
    if (formRole !== "boss" && formRole !== "final") continue;
    const key = JSON.stringify([spirit.baseName, spirit.dexNo, spirit.stage, formRole, spirit.types,
      STAT_KEYS.map(stat => spirit.raceStats[stat]), [...spirit.traitIds].sort(), spirit.traitName,
      spirit.previewIdentity?.mechanicKey, spirit.previewIdentity?.neutralPanel60,
      createRankingLevelVariants(spirit).map(variant => variant.level)]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(spirit);
  }
  const merged = new Map();
  for (const forms of groups.values()) {
    if (forms.length < 2) continue;
    const candidates = [];
    // 即使数据顺序改变，也优先保留本体。旧形态名仍能搜到对应配置。
    forms.sort((a, b) => Number(b.fullName === b.baseName) - Number(a.fullName === a.baseName));
    for (const spirit of forms) {
      const pool = skillPool(snapshot, indexes, spirit.id);
      if (!pool) continue;
      const match = candidates.find(item => item.pool === pool && sameFamily(item.spirit, spirit, indexes.spirits));
      if (!match) {
        candidates.push({ spirit, pool });
        continue;
      }
      const kept = merged.get(match.spirit) ?? match.spirit;
      const aliases = [...new Set([...(kept.aliases ?? []), spirit.fullName, ...(spirit.aliases ?? [])])];
      merged.set(match.spirit, { ...kept, aliases });
      merged.set(spirit, null);
    }
  }
  if (!merged.size) return snapshot;
  return { ...snapshot, spirits: snapshot.spirits.map(spirit => merged.has(spirit) ? merged.get(spirit) : spirit).filter(Boolean) };
}
