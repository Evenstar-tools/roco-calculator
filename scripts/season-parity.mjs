import assert from "node:assert/strict";
import path from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { preparePreviewSource, readPreviewReleasePin } from "./build-preview-release.mjs";
import { assertCnSeason, cnSeasonAdapter } from "./cn-season.mjs";
import { executeCurrentCli } from "./cli/current-release.mjs";
import { loadModule, read } from "./season-rehearsal.mjs";

const fields = {
  spirits: ["fullName", "types", "stage", "traitIds", "traitName", "traitDescription", "evolutionChainIds", "rankedBannedSkillIds"],
  skills: ["name", "type", "category", "cost", "basePower", "description", "ruleId", "ruleParams"],
  traits: ["name", "description", "effectDetails"],
};
const stats = ["hp", "speed", "physicalAttack", "magicalAttack", "physicalDefense", "magicalDefense"];

export function compareBundle(web, bundle) {
  for (const key of ["seasonId", "catalogVersion"]) assert.equal(web.meta[key], bundle.meta[key], key);
  for (const [kind, keys] of Object.entries(fields)) {
    const index = new Map(bundle[kind].map(row => [row.id, row]));
    assert.equal(index.size, bundle[kind].length, "duplicate " + kind);
    assert.equal(index.size, web[kind].length, kind);
    for (const row of web[kind]) {
      const other = index.get(row.id);
      assert.ok(other, "missing " + row.id);
      for (const key of keys) assert.deepEqual(other[key], row[key], row.id + " " + key);
      if (kind === "spirits") for (const stat of stats) {
        assert.equal(other.raceStats?.[stat], row.raceStats?.[stat], row.fullName + " " + stat);
      }
    }
  }
  const pools = new Map(web.learnsets.map(pool => [pool.spiritId, pool]));
  const skillIds = indexes => indexes.map(index => {
    assert.ok(Number.isInteger(index) && bundle.skills[index], "unknown skill index " + index);
    return bundle.skills[index].id;
  });
  for (const [i, spirit] of bundle.spirits.entries()) {
    const pool = pools.get(spirit.id);
    assert.deepEqual(skillIds(bundle.learnsetSkillIndexes[i]).sort(), [...pool.skillIds].sort(), spirit.fullName + " 学习面");
    assert.deepEqual(skillIds(bundle.defaultSkillIndexes[i] ?? []), pool.defaultSkillIds ?? [], spirit.fullName + " 默认配招");
  }
}

async function main() {
  const { values } = parseArgs({ options: { web: { type: "string", default: "dist/client/data/runtime.json" },
    miniapp: { type: "string" } } });
  const root = process.cwd();
  const { source, sourceRevision } = preparePreviewSource({ mode: "cn", reuse: true, allowFetch: false });
  const { packS5RuntimeRelations, restoreS5RuntimeRelations } = await loadModule(source, "src/data/s5-runtime-relations.js");
  const { withCalculatorExtras } = await loadModule(source, "src/data/snapshot-extras.js");
  const adapter = cnSeasonAdapter(readPreviewReleasePin(root));
  const builders = await loadModule(source, adapter.module);
  const wire = read(values.web);
  assertCnSeason(wire, adapter);
  const expected = packS5RuntimeRelations(await builders[adapter.runtime]({ root: source }));
  assert.deepEqual(wire, JSON.parse(JSON.stringify(expected)), "Web 与发布来源不符");
  const web = restoreS5RuntimeRelations(wire);
  const cli = await executeCurrentCli(["meta"], { cwd: root, projectRoot: root });
  assert.equal(cli.engine.sourceRevision, sourceRevision);
  assert.equal(cli.engine.serverId, "cn");
  assert.equal(cli.engine.seasonId, web.meta.seasonId);
  assert.equal(cli.engine.catalogVersion, web.meta.catalogVersion);
  for (const key of Object.keys(cli.counts)) assert.equal(cli.counts[key], web[key].length, key);
  if (values.miniapp) {
    const bundle = read(values.miniapp);
    assert.equal(bundle.meta.miniappSourceRevision, sourceRevision, "小程序独立来源与本次国服不同，需分别核验");
    compareBundle(withCalculatorExtras(web), bundle);
  }
  console.log(JSON.stringify({ season: web.meta.seasonId, web: "matched", cli: "meta matched",
    miniapp: values.miniapp ? "matched" : "not checked" }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
