import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createServer } from "vite";
import { preparePreviewSource } from "./build-preview-release.mjs";

export const baselineFile = "config/season-baseline.json";
export const read = file => JSON.parse(readFileSync(file, "utf8"));
export const loadModule = (source, file) => import(pathToFileURL(path.join(source, file)).href);
export const outputRoot = "output/seasons";

export function baselineSource() {
  const pin = read(baselineFile);
  assert.equal(pin.seasonId, "S5", "This replay uses the archived S5 import pipeline");
  return preparePreviewSource({ mode: "cn", pinFile: baselineFile, reuse: true, allowFetch: false });
}

function freeze(name, data) {
  const file = path.join(outputRoot, name);
  const json = JSON.stringify(data);
  if (!existsSync(file)) writeFileSync(file, json + "\n", { encoding: "utf8", flag: "wx" });
  assert.deepEqual(read(file), JSON.parse(json), "Frozen baseline diverged: " + file);
}

export async function rehearse() {
  const { source, sourceRevision } = baselineSource();
  const { buildS5BwikiSnapshot } = await loadModule(source, "scripts/s5-bwiki-runtime.mjs");
  const { compareSeasonSnapshots } = await loadModule(source, "scripts/bwiki/compare-season-snapshots.mjs");
  const base = read(path.join(source, "data/snapshots/current.json"));
  assert.equal(base.meta.seasonId, "S4");
  const server = await createServer({ root: source, configFile: false, logLevel: "silent",
    server: { middlewareMode: true, watch: null, hmr: false, ws: false } });
  try {
    const { withWebPreview } = await server.ssrLoadModule(path.join(source, "src/features/s5-preview/with-web-preview.js"));
    const preview = withWebPreview(structuredClone(base));
    const final = await buildS5BwikiSnapshot({ root: source, previewLoader: server });
    assert.equal(final.meta.seasonId, "S5");
    assert.equal(final.meta.s5NrcSync.complete, true);
    assert.equal(final.spirits.find(row => row.fullName === "阿布")?.raceStats.speed, 90);
    const skills = new Set(final.skills.map(row => row.id));
    const traits = new Set(final.traits.map(row => row.id));
    const spirits = new Set(final.spirits.map(row => row.id));
    for (const row of final.spirits) {
      assert.ok(row.traitIds.every(id => traits.has(id)), row.fullName + " 特性引用");
      assert.ok((row.evolutionChainIds ?? []).every(id => spirits.has(id)), row.fullName + " 家族引用");
      const bans = row.rankedBannedSkillIds ?? [];
      assert.ok(bans.every(id => skills.has(id)) && new Set(bans).size === bans.length, row.fullName + " 排位禁用");
    }
    for (const pool of final.learnsets) {
      assert.ok(spirits.has(pool.spiritId) && pool.skillIds.every(id => skills.has(id)), pool.spiritId + " 学习面");
      assert.ok((pool.defaultSkillIds ?? []).every(id => id === null || pool.skillIds.includes(id)), pool.spiritId + " 默认技能");
    }
    mkdirSync(outputRoot, { recursive: true });
    const checks = {};
    for (const [name, from, to] of [["S4-preview", base, preview], ["preview-S5", preview, final], ["S4-S5", base, final]]) {
      const diff = compareSeasonSnapshots(from, to);
      checks[name] = Object.fromEntries(["spirits", "skills", "traits", "learnsets"].map(key =>
        [key, Object.fromEntries(Object.entries(diff[key]).map(([group, rows]) => [group, rows.length]))]));
      writeFileSync(path.join(outputRoot, name + ".json"), JSON.stringify(diff) + "\n", "utf8");
    }
    freeze("S5.json", final);
    freeze("S5-source.json", { sourceRevision, seasonId: final.meta.seasonId, catalogVersion: final.meta.catalogVersion });
    freeze("S5-assets.json", read(path.join(source, "public/assets/spirits/manifest.json")));
    const unknownFamilies = final.spirits.filter(row => !row.evolutionChainIds?.length).map(row => row.fullName);
    console.log(JSON.stringify({ baseline: outputRoot + "/S5.json", unknownFamilies, checks }));
  } finally {
    await server.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await rehearse();
