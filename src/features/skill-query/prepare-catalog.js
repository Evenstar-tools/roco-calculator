import { localizeGlobalCatalog } from "../../runtime/global-entity-localization.js";
import { getDiscoverableSpirits } from "../../domain/spirit-discovery.js";
import { withS5AnnouncementCatalog } from "./s5-announcement-catalog.js";

const preparedCatalogs = new WeakMap();
const missingSnapshot = {};
const nullSnapshot = {};

// S5 历史和 S6 当前目录都从完整快照投影。仅为查询页筛选，保留原目录与旧记录。
function visibleCnCatalog(catalog) {
  if (!catalog?.seasons) return catalog;
  const seasons = catalog.seasons.map(season => {
    if (season.id !== "S5" && season.id !== "S6") return season;
    const spirits = getDiscoverableSpirits(season);
    if (spirits === season.spirits) return season;
    const ids = new Set(spirits.map(spirit => spirit.id));
    return { ...season, spirits, learnsets: season.learnsets.filter(entry => ids.has(entry.spiritId)) };
  });
  return seasons.some((season, i) => season !== catalog.seasons[i]) ? { ...catalog, seasons } : catalog;
}

// Keep preparation across panel mounts without retaining old catalogs or snapshots.
export function prepareSkillQueryCatalog(catalog, snapshot, serverId = "cn", locale = "zh-CN") {
  if (!catalog) return { canonicalData: catalog, data: catalog };
  let snapshots = preparedCatalogs.get(catalog);
  if (!snapshots) {
    snapshots = new WeakMap();
    preparedCatalogs.set(catalog, snapshots);
  }
  const snapshotKey = snapshot === null ? nullSnapshot : snapshot ?? missingSnapshot;
  let environments = snapshots.get(snapshotKey);
  if (!environments) {
    environments = new Map();
    snapshots.set(snapshotKey, environments);
  }
  const key = JSON.stringify([serverId, locale]);
  if (environments.has(key)) return environments.get(key);

  const canonicalData = withS5AnnouncementCatalog(catalog, snapshot);
  const data = serverId === "global" && canonicalData ? {
    ...canonicalData,
    seasons: canonicalData.seasons.map((season) => {
      const display = localizeGlobalCatalog({ ...season, meta: { serverId: "global" } }, locale);
      return {
        ...display,
        spirits: display.spirits.filter(entry => entry.catalogAvailable !== false),
        skills: display.skills.filter(entry => entry.catalogAvailable !== false),
      };
    }),
  } : visibleCnCatalog(canonicalData);
  const prepared = { canonicalData, data };
  environments.set(key, prepared);
  return prepared;
}
