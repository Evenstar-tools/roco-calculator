import { readFile, writeFile, mkdir, unlink } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createServer } from "vite";
import { buildRuntimeSnapshot } from "./runtime-snapshot.mjs";
import { DISC_SWAP_BROADCAST, hasDiscSwapBroadcast } from "../src/domain/trait-effects.js";
import { packS5RuntimeRelations } from "../src/data/s5-runtime-relations.js";
import { buildS5NatureUi, serveRetiredEncounter, writeRetiredEncounter } from "./build-s5-nature-ui.mjs";
import { supportsS5Encounter } from "../src/runtime/encounter.js";
import { applyS5DecemberBalance } from "./bwiki/apply-s5-december-balance.mjs";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const readJson = async file => JSON.parse(await readFile(file, "utf8"));

const FINAL_S5 = "data/snapshots/seasons/s5-2026-12-10.json";

// 冻结图鉴与历史重放共用这一步修正，保留两份原始资料。
function correctS5Snapshot(snapshot) {
  const disc = snapshot.traits.find(hasDiscSwapBroadcast);
  if (!disc) throw new Error("S5 换碟定义缺少广播");
  delete disc.s5PendingSkillNames;
  delete disc.s5PendingReason;
  const { skillName, fixedPowerAdd } = DISC_SWAP_BROADCAST;
  const rows = disc.effectDetails?.rows;
  if (rows && !rows.some(row => row.label === skillName)) {
    rows.push({ label: skillName, icon: "Skill_106033.png", effects: [{ label: "技能威力", value: `+${fixedPowerAdd}` }] });
  }

  // 12 月 4 日国服 PETBASE_CONF 3805，BWIKI 12 月 15 日复核。
  const shark = snapshot.spirits.find(row => row.id === "spirit_preview_s5_lele-shark");
  if (shark?.fullName !== "乐乐鲨") throw new Error("缺少乐乐鲨本体");
  const stats = shark.raceStats;
  if (stats.hp === 98 && stats.physicalAttack === 94 && stats.magicalAttack === 37) {
    Object.assign(stats, { hp: 103, physicalAttack: 101, magicalAttack: 42 });
    stats.total = stats.hp + stats.physicalAttack + stats.magicalAttack + stats.physicalDefense + stats.magicalDefense + stats.speed;
  }
  return snapshot;
}

/** S6 starts from the final CN data. Do not reapply old preview or balance patches. */
export async function buildS5BwikiSnapshot(options = {}) {
  if (options.bindings) return replayS5Import(options);
  const snapshot = await readJson(path.join(options.root ?? ROOT, FINAL_S5));
  if (snapshot.meta.seasonId !== "S5" || !snapshot.meta.s5NrcSync?.complete) {
    throw new Error("Incomplete frozen S5 baseline");
  }
  return correctS5Snapshot(snapshot);
}

/** Historical input replay for audits and explicit asset rebinding only. */
export async function replayS5Import({ root = ROOT, previewLoader, bindings } = {}) {
  const base = await readJson(path.join(root, "data/snapshots/current.json"));
  const evidence = await readJson(path.join(root, "data/reviewed/nrc-s5-20261101.json"));
  let loader = previewLoader, ownedServer;
  try {
    if (!loader) {
      ownedServer = await createServer({ root, configFile: false, logLevel: "error",
        server: { middlewareMode: true, watch: null } });
      loader = ownedServer;
    }
    const { withWebPreview } = await loader.ssrLoadModule(path.join(root, "src/features/s5-preview/with-web-preview.js"));
    const { applyS5Bwiki } = await loader.ssrLoadModule(path.join(root, "scripts/bwiki/apply-s5-bwiki.mjs"));
    const { applyS5Candymo } = await loader.ssrLoadModule(path.join(root, "scripts/bwiki/apply-s5-candymo.mjs"));
    const supplement = await readJson(path.join(root, "data/reviewed/candymo-s5-20261101.json"));
    const snapshot = applyS5DecemberBalance(applyS5Candymo(withWebPreview(applyS5Bwiki(withWebPreview(base), evidence)), supplement));
    const bindingsPath = path.join(root, "data/reviewed/s5-bwiki-assets-20261101.json");
    const assets = bindings ?? (existsSync(bindingsPath) ? await readJson(bindingsPath) : null);
    if (assets) {
      const entries = value => Array.isArray(value) ? value : Object.values(value ?? {});
      const spiritAssets = new Map(entries(assets.spirits).map(entry => [entry.nrcId, entry]));
      const skillAssets = new Map(entries(assets.skills).map(entry => [entry.nrcId, entry]));
      for (const spirit of snapshot.spirits) {
        const asset = spiritAssets.get(spirit.provenance?.nrc?.id);
        if (asset?.localUrl) spirit.asset = { ...spirit.asset, localUrl: asset.localUrl };
      }
      for (const skill of snapshot.skills) {
        const asset = skillAssets.get(skill.provenance?.nrc?.id);
        if (asset?.localUrl) skill.iconUrl = asset.localUrl;
      }
    }
    snapshot.meta = { ...snapshot.meta, seasonId: "S5", catalogVersion: snapshot.meta.s5NrcSync.version };
    return correctS5Snapshot(snapshot);
  } finally {
    if (ownedServer) await ownedServer.close();
  }
}

export async function buildS5BwikiRuntime(options = {}) {
  const root = options.root ?? ROOT;
  const snapshot = options.snapshot ?? await buildS5BwikiSnapshot(options);
  const manifest = await readJson(path.join(root, "public/assets/spirits/manifest.json"));
  // Preserve explicitly bound S5 art instead of replacing it with an old manifest entry.
  const overrides = new Map(snapshot.spirits.filter(spirit => spirit.asset?.localUrl)
    .map(spirit => [spirit.id, spirit.asset.localUrl]));
  const assets = (manifest.assets ?? []).filter(asset => !overrides.has(asset.id));
  for (const [id, localFile] of overrides) assets.push({ id, localFile });
  const { identityAudit: _identityAudit, ...sync } = snapshot.meta.s5NrcSync;
  const runtime = buildRuntimeSnapshot({ ...snapshot,
    meta: { ...snapshot.meta, s5NrcSync: sync } }, { ...manifest, assets });
  // Hidden identities are already projected. Keep their source and portrait evidence
  // in the transport so production need not ship and replay the candidate catalog.
  const hiddenIdentities = new Map(snapshot.spirits
    .filter(spirit => spirit.previewIdentity?.catalogId === "candymo-hidden-20261101")
    .map(spirit => [spirit.id, spirit.previewIdentity]));
  for (const spirit of runtime.spirits) {
    const identity = hiddenIdentities.get(spirit.id);
    if (!identity) continue;
    for (const field of ["source", "asset"]) {
      if (Object.hasOwn(identity, field)) spirit.previewIdentity[field] = { ...identity[field] };
    }
  }
  const base = await readJson(path.join(root, "data/snapshots/current.json"));
  const previousPools = new Map(base.learnsets.map(pool => [pool.spiritId, pool]));
  const runtimePools = new Map(runtime.learnsets.map(pool => [pool.spiritId, pool]));
  for (const pool of snapshot.learnsets) {
    const previous = previousPools.get(pool.spiritId);
    const methods = Object.fromEntries(pool.skillIds.flatMap(id => {
      const current = pool.acquisitions?.[id] ?? [];
      const old = previous?.acquisitions?.[id] ?? [];
      return JSON.stringify(current) === JSON.stringify(old) ? [] : [[id, current]];
    }));
    if (Object.keys(methods).length) Object.assign(runtimePools.get(pool.spiritId),
      { acquisitions: methods, acquisitionsPartial: true });
  }
  // Choose the latest dated balance batch across the whole channel, before search,
  // favourites or the selected family narrow the roster. Retain all historical patches.
  const records = entity => [entity.changeInfo, ...(entity.changeInfo?.history ?? [])].filter(Boolean);
  const patchDate = record => (record.patch?.date ?? "").replace(/\D/gu, "");
  const changes = [...runtime.spirits, ...runtime.skills].flatMap(records)
    .filter(record => record.patch?.seasonId === runtime.meta.seasonId && patchDate(record).length === 8);
  const latest = changes.reduce((date, record) => date > patchDate(record) ? date : patchDate(record), "");
  for (const row of runtime.spirits) {
    if (latest && records(row).some(record => record.patch?.seasonId === runtime.meta.seasonId &&
      patchDate(record) === latest && record.items?.some(item => item.kind && item.kind !== "new"))) {
      row.changeInfo.currentSpiritUpdate = true;
    }
  }
  return runtime;
}

export function s5BwikiRuntimePlugin({ loadRuntime = buildS5BwikiRuntime } = {}) {
  let runtimePromise;
  let stamp;
  const runtime = async () => {
    const nextStamp = [FINAL_S5, "data/snapshots/current.json", "public/assets/spirits/manifest.json"].map(file => {
      const target = path.join(ROOT, file);
      return existsSync(target) ? statSync(target).mtimeMs : 0;
    }).join(":");
    if (stamp !== nextStamp) { runtimePromise = undefined; stamp = nextStamp; }
    runtimePromise ??= loadRuntime();
    try { return await runtimePromise; }
    catch (error) { runtimePromise = undefined; throw error; }
  };
  const source = async () => JSON.stringify(packS5RuntimeRelations(await runtime()));
  return {
    name: "s5-bwiki-runtime",
    configureServer(viteServer) {
      viteServer.middlewares.use((request, response, next) => {
        if (!["GET", "HEAD"].includes(request.method)) return next();
        const pathname = request.url?.split("?")[0].replace(/^\/pre\//, "/");
        if (pathname === "/tools/s5-nature" || pathname?.startsWith("/tools/s5-nature/")) {
          return runtime().then(data => !supportsS5Encounter(data.meta.seasonId)
            ? serveRetiredEncounter(pathname, response, request.method) : next()).catch(next);
        }
        if (pathname !== "/data/runtime.json") return next();
        source().then(body => {
          response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.setHeader("Cache-Control", "no-store");
          response.end(request.method === "HEAD" ? undefined : body);
        }).catch(next);
      });
    },
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: "data/runtime.json", source: await source() });
    },
    async writeBundle(options, bundle) {
      // Formal CN and /pre both serve CN-only packages. Global has its independent release.
      const outDir = path.resolve(options.dir);
      if (outDir !== path.resolve(ROOT, "dist/client")) throw new Error("Unexpected S5 output directory");
      for (const entry of ["data/global-runtime.json", "data/global/skill-query/catalog.json"]) {
        const unused = path.join(outDir, entry);
        if (existsSync(unused) && statSync(unused).isFile()) await unlink(unused);
      }
      // Use the season actually emitted by this build, including an isolated /pre/ artifact.
      if (!supportsS5Encounter(JSON.parse(bundle["data/runtime.json"].source).meta.seasonId)) {
        await writeRetiredEncounter({ root: ROOT, outDir });
        return;
      }
      // Reuse the calculator's lossless relation transport for the optional CN tool.
      // Source data stays readable; only the deployed JSON is compacted.
      const toolData = path.join(outDir, "tools/s5-nature/data");
      for (const name of ["catalog", "demo-session", "dice", "field-samples", "season-targets", "traits"]) {
        const file = path.join(toolData, `${name}.json`);
        if (!existsSync(file)) continue;
        const data = await readJson(file);
        await writeFile(file, JSON.stringify(name === "catalog" ? packS5RuntimeRelations(data) : data), "utf8");
      }
      await buildS5NatureUi({ root: ROOT, outDir });
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv[2];
  if (!output) throw new Error("Usage: node scripts/s5-bwiki-runtime.mjs <output.json>");
  const snapshot = await buildS5BwikiSnapshot();
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(snapshot)}\n`, "utf8");
  console.log(JSON.stringify({ output, spirits: snapshot.spirits.length, skills: snapshot.skills.length,
    version: snapshot.meta.s5NrcSync.version }));
}
