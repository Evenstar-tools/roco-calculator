import { afterEach, expect, test, vi } from "vitest";
import { execFileSync } from "node:child_process";

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });

test("preview direct paths and share links stay in the CN preview despite a Global preference", async () => {
  vi.stubEnv("MODE", "pre");
  vi.resetModules();
  const { resolveEntry, routeFor } = await import("../../src/runtime/routes.js");
  const { previewRoute, unprefixedRoute } = await import("../../src/runtime/preview-channel.js");
  for (const pathname of ["/pre", "/pre/", "/pre/dianlu/"]) {
    expect(resolveEntry({ pathname, preference: { serverId: "global", locale: "en" } })).toMatchObject({ serverId: "cn", explicit: true });
  }
  expect(routeFor("cn")).toBe("/pre/");
  expect(previewRoute("/dianlu/")).toBe("/pre/dianlu/");
  expect(unprefixedRoute("/pre/dianlu/")).toBe("/dianlu/");
  expect(unprefixedRoute("/prefix/")).toBe("/prefix/");
  expect(routeFor("global", "en")).toBe("/en/");
});

test("ordinary builds preserve formal routes and the S4 default", async () => {
  vi.stubEnv("MODE", "production");
  vi.resetModules();
  const { routeFor } = await import("../../src/runtime/routes.js");
  const { previewRoute } = await import("../../src/runtime/preview-channel.js");
  const { resolveSeasonThemeId } = await import("../../src/theme/season-themes.js");
  expect(routeFor("cn")).toBe("/cn/");
  expect(previewRoute("/dianlu/")).toBe("/dianlu/");
  expect(resolveSeasonThemeId({ serverId: "cn" })).toBe("s4");
});

test("preview uses the S6 catalog and theme independently of formal CN", async () => {
  vi.stubEnv("MODE", "pre");
  vi.stubEnv("ROCO_CN_SEASON", "S5");
  vi.resetModules();
  const { resolveSeasonThemeId } = await import("../../src/theme/season-themes.js");
  const { getServerRelease } = await import("../../src/domain/server-environment.js");
  const { IS_S6_CATALOG, IS_S6_FORMAL } = await import("../../src/runtime/preview-channel.js");
  expect(IS_S6_CATALOG).toBe(true);
  expect(IS_S6_FORMAL).toBe(false);
  expect(resolveSeasonThemeId({ serverId: "cn" })).toBe("s6");
  expect(getServerRelease("cn").dataVersion).toBe("s4-2026-09-10");
});


test("preview build config defaults to its isolated channel without a CLI mode flag", async () => {
  const config = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e",
    'import config from "./config/vite.preview.config.mjs"; process.stdout.write(JSON.stringify({mode: config.mode, base: config.base, build: {rollupOptions: {input: config.build.rollupOptions.input}}}));'],
  { cwd: process.cwd(), encoding: "utf8" }));
  expect(config.mode).toBe("pre");
  expect(config.base).toBe("/pre/");
  expect(Object.keys(config.build.rollupOptions.input)).toEqual(["main", "deer"]);
  expect(config.build.rollupOptions.input.main.replaceAll("\\", "/")).toMatch(/\/pre\/index\.html$/u);
});


test("formal CN displays the S6 masthead without opening preview or replacing saved settings", async () => {
  vi.stubEnv("MODE", "cn");
  vi.resetModules();
  const { routeFor } = await import("../../src/runtime/routes.js");
  const { IS_PREVIEW_BUILD, IS_S5_CN_BUILD } = await import("../../src/runtime/preview-channel.js");
  const { CN_WEB_SEASON_LABEL, resolveSeasonThemeId } = await import("../../src/theme/season-themes.js");
  const { getServerRelease } = await import("../../src/domain/server-environment.js");
  expect(IS_PREVIEW_BUILD).toBe(false);
  expect(IS_S5_CN_BUILD).toBe(true);
  expect(routeFor("cn")).toBe("/cn/");
  expect(routeFor("global", "ja")).toBe("/jp/");
  expect(CN_WEB_SEASON_LABEL).toBe("S6「共绘祈愿」");
  expect(resolveSeasonThemeId({ serverId: "cn" })).toBe("s6");
  expect(resolveSeasonThemeId({ serverId: "cn", preference: "s5" })).toBe("s5");
  expect(resolveSeasonThemeId({ serverId: "cn", preference: "s3" })).toBe("s3");
  expect(resolveSeasonThemeId({ serverId: "global" })).toBe("s3");
  expect(getServerRelease("cn").dataVersion).toBe("s4-2026-09-10");
  const { POPULAR_CONFIG_COUNT } = await import("../../src/data/preset-metadata.js");
  const { buildS5PopularConfigLibrary } = await import("../../scripts/s5-preview-presets.mjs");
  expect(POPULAR_CONFIG_COUNT).toBe(buildS5PopularConfigLibrary().entryCount);
});

test.each(["S5", "S6"])("formal CN %s keeps the root path and refuses a stale season", async season => {
  vi.stubEnv("MODE", "cn");
  vi.stubEnv("ROCO_CN_SEASON", season);
  vi.resetModules();
  const { routeFor } = await import("../../src/runtime/routes.js");
  const { IS_PREVIEW_BUILD, IS_S6_FORMAL } = await import("../../src/runtime/preview-channel.js");
  expect(routeFor("cn")).toBe("/cn/");
  expect(IS_PREVIEW_BUILD).toBe(false);
  expect(IS_S6_FORMAL).toBe(season === "S6");
  const { HOME_PAGE_METADATA, DEER_PAGE_METADATA } = await import("../../src/seo/page-metadata.js");
  for (const page of [HOME_PAGE_METADATA, DEER_PAGE_METADATA]) expect(page.description).toContain("国服 " + season + " 数据");
  const { loadServerSnapshot } = await import("../../src/runtime/load-snapshot.js");
  const reply = seasonId => ({ ok: true, json: async () => ({
    meta: { seasonId, id: "s4-2026-09-10", rulesVersion: "s4-2026-09-10" },
  }) });
  const fetcher = vi.fn().mockResolvedValueOnce(reply(season === "S6" ? "S5" : "S6"))
    .mockResolvedValueOnce(reply(season));
  await expect(loadServerSnapshot("cn", { fetcher })).rejects.toThrow("赛季不符");
  expect((await loadServerSnapshot("cn", { fetcher })).meta.seasonId).toBe(season);
});

test.each([["", "S5"], [".s6", "S6"]])("formal CN build %s includes data and presets without mounting preview or Global", (suffix, season) => {
  const config = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e",
    `import c from "./config/vite.cn${suffix}.config.mjs"; process.stdout.write(JSON.stringify({season:c.define["import.meta.env.ROCO_CN_SEASON"],mode:c.mode,base:c.base,input:c.build.rollupOptions.input,plugins:c.plugins.flat().map(p=>p.name)}));`],
  { cwd: process.cwd(), encoding: "utf8" }));
  expect(JSON.parse(config.season)).toBe(season);
  expect(config.mode).toBe("cn");
  expect(config.base).toBe("/");
  expect(Object.keys(config.input)).toEqual(["main", "deer", "china"]);
  expect(config.input.main.replaceAll("\\", "/")).not.toContain("/pre/");
  expect(config.plugins).toEqual(expect.arrayContaining(["s5-bwiki-runtime", "s5-preview-presets", "cn-production-pruning"]));
});
