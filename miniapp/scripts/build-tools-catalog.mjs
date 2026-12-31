// Usage: node scripts/build-tools-catalog.mjs <same-revision Web data/runtime.json>
// Use the exact CN Web query/patch projections, keeping them out of the main bundle.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";
import { build } from "esbuild";
import bundled from "../src/data/bundled-runtime.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const revision = bundled.meta.miniappSourceRevision;
if (!/^[a-f0-9]{40}$/.test(revision)) throw Error("小程序缺少对应 Web 版本");
const read = (file) => execFileSync("git", ["show", revision + ":" + file], {
  cwd: root, encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
});
const built = await build({
  stdin: { contents: [
    'export { restoreS5RuntimeRelations } from "./src/data/s5-runtime-relations.js";',
    'export { getBalanceHistoryIndex, classifyHistoryItem } from "./src/features/balance-history/history-index.js";',
    'export { unpackCatalog, seasonChanges } from "./src/features/skill-query/catalog.js";',
    'export { withS5AnnouncementCatalog } from "./src/features/skill-query/s5-announcement-catalog.js";',
  ].join("\n") },
  format: "esm", bundle: true, write: false,
  plugins: [{ name: "pinned-cn-web", setup(api) {
    api.onResolve({ filter: /^\./ }, ({ importer, path: filename }) => ({
      path: path.posix.join(path.posix.dirname(importer), filename), namespace: "web",
    }));
    api.onLoad({ filter: /.*/, namespace: "web" }, ({ path: file }) => ({
      contents: read(file), loader: file.endsWith(".json") ? "json" : "js",
    }));
  } }],
});
const web = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"));
const snapshot = web.restoreS5RuntimeRelations(JSON.parse(readFileSync(process.argv[2] || 0, "utf8")));
for (const key of ["spirits", "skills"]) {
  if (snapshot.meta.seasonId !== bundled.meta.seasonId || snapshot.meta.serverId === "global" ||
    snapshot[key].length !== bundled[key].length || snapshot[key].some((item, i) => item.id !== bundled[key][i].id)) {
    throw Error("请使用小程序对应版本的国服 Web 数据");
  }
}
const catalog = web.withS5AnnouncementCatalog(web.unpackCatalog(JSON.parse(read("public/data/skill-query/catalog.json"))), snapshot);
if (catalog.currentSeason !== bundled.meta.seasonId) throw Error("赛季目录不匹配");
const dictionary = () => {
  const entries = new Map();
  return {
    values: [],
    add(value) {
      const id = JSON.stringify(value);
      if (!entries.has(id)) entries.set(id, this.values.push(value) - 1);
      return entries.get(id);
    },
  };
};
const tables = Object.fromEntries(["spirits", "skills", "pools", "methods", "items"].map(key => [key, dictionary()]));
const fields = {
  spirits: ["fullName", "familyId", "types", "raceStats", "traitName", "traitDescription", "aliases", "stage", "pinyin", "initials", "sourceCategory", "dexNo"],
  skills: ["name", "type", "description", "category", "basePower", "cost", "costBySpiritId", "aliases", "searchText"],
};
const preservedSearchFields = new Set(["pinyin", "initials", "aliases", "dexNo", "searchText"]);
const pack = (season, kind) => {
  const traits = new Map(season.traits.map(trait => [trait.id, trait]));
  const base = new Map(bundled[kind].map(item => [item.id, item]));
  return season[kind].map(item => {
    const delta = { id: item.id };
    if (kind === "spirits" && !item.traitName && item.traitIds) {
      // S3/S4 keep trait descriptions in a separate per-season table.
      const linked = item.traitIds.map(id => traits.get(id)).filter(Boolean);
      item = { ...item, traitName: linked.map(t => t.name).join(" / "),
        traitDescription: linked.map(t => t.description).filter(Boolean).join(" / ") };
    }
    for (const field of fields[kind]) {
      const value = item[field];
      const current = base.get(item.id)?.[field];
      if (value === undefined && preservedSearchFields.has(field)) continue;
      if (JSON.stringify(value) !== JSON.stringify(current)) delta[field] = value ?? null;
    }
    return tables[kind].add(delta);
  });
};
const seasons = catalog.seasons.map((season, index) => {
  const skills = pack(season, "skills");
  const ids = new Map(season.skills.map((skill, i) => [skill.id, skills[i]]));
  const pools = new Map(season.learnsets.map((row) => [row.spiritId, tables.pools.add(
    row.skillIds.filter(id => ids.has(id)).map(id => [ids.get(id), tables.methods.add(row.acquisitions?.[id] ?? [])]),
  )]));
  const changes = index ? web.seasonChanges(catalog.seasons[index - 1], season) : null;
  const gains = (changes?.gains ?? []).map(({ spiritId, skillIds }) => [spiritId, skillIds]);
  console.log(season.id, season.spirits.length, skills.length, gains.length);
  return { id: season.id, spirits: pack(season, "spirits"), skills, newSkills: [...(changes?.newSkillIds ?? [])], pools: season.spirits.map(item => pools.get(item.id) ?? null), gains };
});
const history = web.getBalanceHistoryIndex(snapshot);
const patches = history.patches.map(({ id, label, displayDate, date, seasonId, status }) => ({
  id, label, date: displayDate || date, seasonId, status, records: [],
}));
const byPatch = new Map(patches.map(item => [item.id, item]));
for (const [kind, records] of [["spirits", history.spiritRecords], ["skills", history.skillRecords]]) {
  for (const [id, entries] of records) for (const { patch, items } of entries) {
    byPatch.get(patch?.id)?.records.push([kind, id, items.map(item => tables.items.add({
      category: web.classifyHistoryItem(item), kind: item.kind, field: item.field,
      label: item.label, before: item.before, after: item.after, note: item.note,
    }))]);
  }
}
const content = { revision, seasons, patches, ...Object.fromEntries(Object.entries(tables).map(([k, t]) => [k, t.values])) };
const compressed = deflateRawSync(JSON.stringify(content), { level: 9 }).toString("base64");
console.log("patches", patches.length, "bytes", compressed.length);
writeFileSync(new URL("../src/tools/models/catalog.payload.js", import.meta.url),
  '// Generated by miniapp/scripts/build-tools-catalog.mjs from CN Web ' + revision + '\nexport default "' + compressed + '";\n');
