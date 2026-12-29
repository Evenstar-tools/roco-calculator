import runtime from "../../data/bundled-runtime.js";
import { decodeCompressedJson } from "../../data/compressed-json.js";
import payload from "./catalog.payload.js";

let loaded;
export function loadCatalog() {
  if (loaded) return loaded;
  const data = decodeCompressedJson(payload, "技能和调整记录");
  if (data.revision !== runtime.meta.miniappSourceRevision) throw Error("目录版本未同步");
  const sources = {};
  for (const key of ["spirits", "skills"]) {
    sources[key] = new Map(runtime[key].map(entity => [entity.id, entity]));
  }
  const cache = new Map();
  function getSeason(id) {
    if (cache.has(id)) return cache.get(id);
    const season = data.seasons.find(entry => entry.id === id);
    const entities = key => season[key].map(index => {
      const delta = data[key][index];
      return { ...sources[key].get(delta.id), ...delta };
    });
    const spirits = entities("spirits");
    const skills = entities("skills");
    const learnsets = season.pools.map((pool, index) => {
      const pairs = (data.pools[pool] ?? []).map(([skill, method]) => [data.skills[skill].id, data.methods[method]]);
      return { spiritId: spirits[index].id, skillIds: pairs.map(pair => pair[0]), acquisitions: Object.fromEntries(pairs) };
    });
    const result = { id, spirits, skills, learnsets, gains: new Map(season.gains), newSkills: new Set(season.newSkills) };
    cache.set(id, result);
    return result;
  }
  function history({ patchId = "", category = "", query = "" } = {}) {
    const needle = query.trim().toLowerCase();
    const rows = [];
    for (const patch of data.patches) {
      if (patchId && patchId !== patch.id) continue;
      for (const [kind, id, indices] of patch.records) {
        const entity = sources[kind].get(id);
        const name = entity.fullName || entity.name;
        if (needle && ![name, entity.pinyin, entity.initials, entity.searchText, ...(entity.aliases ?? [])]
          .some(text => text?.toLowerCase().includes(needle))) continue;
        const items = indices.map(i => data.items[i]).filter(item => !category || category === item.category);
        if (items.length) rows.push({ patch, kind, id, name, items });
      }
    }
    return rows;
  }
  loaded = { getSeason, seasons: data.seasons.map(({ id }) => id).reverse(), patches: data.patches, history };
  return loaded;
}
