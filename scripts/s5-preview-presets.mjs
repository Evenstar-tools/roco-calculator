import { s6RankedPreset, withS6Recommendations } from "./s6-ranked-presets.mjs";
import { readFileSync } from "node:fs";
import { chooseDefaultSkillIds, getLegalSkillIds, reconcileSkillLoadout } from "../src/domain/skill-loadout.js";
import { canRecommendSpirit } from "../src/domain/spirit-discovery.js";

const presetFile = "data/presets/pvp-popular-configs.json";
const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

// The preview serves the same endpoint as CN, with its own additions. Formal CN
// and Global keep their public files, and every existing preset consumer agrees.
export function buildS5PopularConfigLibrary(snapshot) {
  const base = readJson(`../public/${presetFile}`);
  const additions = readJson("../data/presets/s5-popular-configs.json");
  // Only advertise builds selectable in this season. The source archive and
  // any previously saved members are untouched, including pending forms.
  const available = snapshot?.meta?.seasonId === "S6" && (snapshot.meta.serverId ?? snapshot.serverId ?? "cn") === "cn"
    ? new Set(snapshot.spirits.filter(canRecommendSpirit).map(row => row.id)) : null;
  const entries = [...new Map([...base.entries, ...additions.entries]
    .map((entry) => [entry.spiritId, entry])).values()].filter(entry => !available || available.has(entry.spiritId)).map(entry => {
    if (!snapshot) return entry;
    const preferred = chooseDefaultSkillIds(snapshot, entry.spiritId);
    const legal = [...new Set([...preferred, ...getLegalSkillIds(snapshot, entry.spiritId)].filter(Boolean))];
    const skills = reconcileSkillLoadout({ four: entry.skills }, legal, entry.skills.length).four;
    return s6RankedPreset(snapshot, { ...entry, skills });
  });
  const library = { ...base, exportedAt: additions.exportedAt, entryCount: entries.length, entries };
  return available ? withS6Recommendations(snapshot, library, readJson("../data/presets/s6-popular-configs.json")) : library;
}

export function s5PreviewPresetsPlugin({ snapshotLoader } = {}) {
  let server;
  const source = async () => {
    const load = snapshotLoader ?? (async () => {
      const { buildS5BwikiSnapshot } = await import("./s5-bwiki-runtime.mjs");
      return buildS5BwikiSnapshot({ previewLoader: server });
    });
    return `${JSON.stringify(buildS5PopularConfigLibrary(await load()), null, 2)}\n`;
  };
  return {
    name: "s5-preview-presets",
    configureServer(viteServer) {
      server = viteServer;
      server.middlewares.use((request, response, next) => {
        const pathname = request.url?.split("?")[0];
        if (!["GET", "HEAD"].includes(request.method) ||
          ![`/${presetFile}`, `/pre/${presetFile}`].includes(pathname)) return next();
        return source().then(body => {
          response.setHeader("Content-Type", "application/json; charset=utf-8");
          response.setHeader("Cache-Control", "no-store");
          response.end(request.method === "HEAD" ? undefined : body);
        }).catch(next);
      });
    },
    async generateBundle() {
      this.emitFile({ type: "asset", fileName: presetFile, source: await source() });
    },
  };
}
