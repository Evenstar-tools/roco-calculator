import { existsSync, readFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { expect, test } from "vitest";
import { prepareDesktopClient, verifyDesktopSkillIcons } from "../../scripts/desktop-skill-icons.mjs";
import { withPublicResourceUrls } from "../../src/runtime/public-resource-url.js";

test("每个当前技能都有可内置的 PNG 图标", () => {
  const snapshot = JSON.parse(readFileSync("data/snapshots/current.json", "utf8"));
  const missing = snapshot.skills.filter((skill) => {
    const file = skill.asset?.sourceUrl?.startsWith("/assets/skills/")
      ? path.join("public", skill.asset.sourceUrl)
      : path.join("data/desktop-skill-icons", `${skill.id}.png`);
    return !existsSync(file) || readFileSync(file).subarray(0, 8).toString("hex") !== "89504e470d0a1a0a";
  }).map(({ name }) => name);
  expect(missing, "技能图标不可依赖桌面 CSP 禁止的外链").toEqual([]);
});

test("桌面暂存内置图标并保留网页产物，两端均无额外页脚", () => {
  const root = mkdtempSync(path.join(tmpdir(), "desktop-skill-icons-"));
  const web = path.join(root, "dist/client");
  mkdirSync(path.join(web, "data"), { recursive: true });
  mkdirSync(path.join(web, "assets/skills"), { recursive: true });
  mkdirSync(path.join(root, "data/desktop-skill-icons"), { recursive: true });
  mkdirSync(path.join(web, "plugins/wild-spirit-detector"), { recursive: true });
  writeFileSync(path.join(web, "plugins/wild-spirit-detector/index.html"), "CN Web plugin page", "utf8");
  mkdirSync(path.join(web, "assets/plugins"), { recursive: true });
  writeFileSync(path.join(web, "assets/plugins/keep.txt"), "shared plugin-named resource", "utf8");
  const pages = ["index.html", "dianlu/index.html"];
  for (const page of pages) {
    mkdirSync(path.dirname(path.join(web, page)), { recursive: true });
    writeFileSync(path.join(web, page), readFileSync(page, "utf8"));
  }
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const remoteId = "skill_0000000000000001";
  const localId = "skill_0000000000000002";
  const webpUrl = "/assets/skills/skill_preview_s6_7050580.webp";
  const slots = "assets/SkillQueryPanel-local.css";
  const svg = '<svg width="100%"><rect fill="none"/></svg>';
  const background = '.sq-selected{background:url("data:image/svg+xml,' + encodeURIComponent(svg) + '")}';
  writeFileSync(path.join(web, slots), background, "utf8");
  const runtime = JSON.stringify({ skills: [
    { id: remoteId, name: "远程技能", iconUrl: "https://example.com/icon.png" },
    { id: "skill_preview_s6_7050580", name: "跳水", iconUrl: webpUrl },
    { id: localId, name: "临时技能", iconUrl: `/assets/skills/${localId}.png` },
  ] });
  writeFileSync(path.join(web, "data/runtime.json"), runtime);
  writeFileSync(path.join(web, webpUrl), Buffer.from("524946460c000000574542505650385800000000", "hex"));
  writeFileSync(path.join(web, `assets/skills/${localId}.png`), png);
  expect(() => verifyDesktopSkillIcons(web)).toThrow("未内置");
  expect(() => prepareDesktopClient(root)).toThrow();
  writeFileSync(path.join(root, `data/desktop-skill-icons/${remoteId}.png`), png);
  const staged = prepareDesktopClient(root);
  expect(verifyDesktopSkillIcons(staged)).toBe(3);
  expect(readFileSync(path.join(staged, slots), "utf8")).toContain('url("./SkillQueryPanel-local-slot-0.svg")');
  expect(readFileSync(path.join(staged, "assets/SkillQueryPanel-local-slot-0.svg"), "utf8")).toBe(svg);
  expect(readFileSync(path.join(web, slots), "utf8")).toBe(background);
  writeFileSync(path.join(staged, webpUrl), png);
  expect(() => verifyDesktopSkillIcons(staged)).toThrow("损坏：跳水");
  writeFileSync(path.join(staged, webpUrl), readFileSync(path.join(web, webpUrl)));
  expect(existsSync(path.join(staged, "plugins"))).toBe(false);
  expect(readFileSync(path.join(web, "plugins/wild-spirit-detector/index.html"), "utf8")).toBe("CN Web plugin page");
  expect(readFileSync(path.join(staged, "assets/plugins/keep.txt"), "utf8")).toBe("shared plugin-named resource");
  for (const page of pages) {
    const webHtml = readFileSync(path.join(web, page), "utf8");
    const desktopHtml = readFileSync(path.join(staged, page), "utf8");
    expect(webHtml).toBe(readFileSync(page, "utf8"));
    expect(webHtml).not.toContain('<footer class="site-links">');
    expect(desktopHtml).not.toContain('<footer class="site-links">');
    expect(desktopHtml).not.toContain('aria-label="使用与下载"');
    expect(desktopHtml).toContain('<div id="root"></div>');
  }
  expect(readFileSync(path.join(web, "data/runtime.json"), "utf8")).toBe(runtime);
  writeFileSync(path.join(staged, `assets/skills/${remoteId}.png`), "broken");
  expect(() => verifyDesktopSkillIcons(staged)).toThrow("损坏");
});

test("双构建的 S5 技能与愿力图标离线内置，保留两套网页运行数据", () => {
  const root = mkdtempSync(path.join(tmpdir(), "desktop-preview-icons-"));
  const web = path.join(root, "dist/client");
  const skillId = "skill_0000000000000003";
  const previewIconUrl = "/assets/skills/skill_preview_s5_bwiki_dc5a_4d57cc90d796c5.png";
  const wishPowerIconUrl = "/assets/skills/wish-power/7700001.png";
  const runtime = JSON.stringify({
    meta: { counts: { spirits: 99, skills: 99, learnsets: 99, traits: 99, typeChart: 18 } },
    spirits: [], learnsets: [], traits: [], skills: [
    { id: skillId, name: "预览旧技能", iconUrl: "https://example.com/icon.png" },
    { id: "skill_preview_s5_dream-building", name: "筑梦", iconUrl: previewIconUrl },
    { id: "calculator_wish_power_normal", name: "愿力冲击" },
  ] });
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  mkdirSync(path.join(root, "data/desktop-skill-icons"), { recursive: true });
  writeFileSync(path.join(root, `data/desktop-skill-icons/${skillId}.png`), png);
  for (const prefix of ["", "pre"]) {
    const channel = path.join(web, prefix);
    for (const page of ["index.html", "dianlu/index.html"]) {
      mkdirSync(path.dirname(path.join(channel, page)), { recursive: true });
      writeFileSync(path.join(channel, page), '<div id="root"></div>', "utf8");
    }
    mkdirSync(path.join(channel, "data"), { recursive: true });
    writeFileSync(path.join(channel, "data/runtime.json"), runtime, "utf8");
    for (const iconUrl of [previewIconUrl, wishPowerIconUrl]) {
      mkdirSync(path.dirname(path.join(channel, iconUrl)), { recursive: true });
      writeFileSync(path.join(channel, iconUrl), png);
    }
  }

  const staged = prepareDesktopClient(root);
  for (const prefix of ["", "pre"]) {
    const channel = path.join(staged, prefix);
    const bundled = JSON.parse(readFileSync(path.join(channel, "data/runtime.json"), "utf8"));
    expect(bundled.meta.counts).toEqual({ spirits: 0, skills: 3, learnsets: 0, traits: 0, typeChart: 18 });
    expect(bundled.skills[0].iconUrl).toBe(`/assets/skills/${skillId}.png`);
    expect(bundled.skills[1].iconUrl).toBe(previewIconUrl);
    expect(bundled.skills[2].iconUrl).toBe(wishPowerIconUrl);
    expect(readFileSync(path.join(channel, `assets/skills/${skillId}.png`))).toEqual(png);
    expect(readFileSync(path.join(web, prefix, "data/runtime.json"), "utf8")).toBe(runtime);
  }
  expect(verifyDesktopSkillIcons(staged)).toBe(6);
  const stagedWishIcon = path.join(staged, `pre${wishPowerIconUrl}`);
  writeFileSync(stagedWishIcon, "broken", "utf8");
  expect(() => verifyDesktopSkillIcons(staged)).toThrow("损坏：愿力冲击");
  writeFileSync(stagedWishIcon, png);
  const stagedPreviewIcon = path.join(staged, `pre${previewIconUrl}`);
  writeFileSync(stagedPreviewIcon, "broken", "utf8");
  expect(() => verifyDesktopSkillIcons(staged)).toThrow("损坏：筑梦");
  writeFileSync(stagedPreviewIcon, png);
  writeFileSync(path.join(staged, `pre/assets/skills/${skillId}.png`), "broken", "utf8");
  expect(() => verifyDesktopSkillIcons(staged)).toThrow("损坏：预览旧技能");
});

test.each(["expanded", "shared"])("国际服运行数据与 %s 检索目录内置来源技能图标，保留地区 ID 和网页产物", (format) => {
  const root = mkdtempSync(path.join(tmpdir(), "desktop-global-icons-"));
  const web = path.join(root, "dist/client");
  const global = path.join(web, "global-assets");
  const sourceId = "skill_0000000000000005";
  const catalogOnlyId = "skill_0000000000000006";
  const png = Buffer.from("89504e470d0a1a0a", "hex");
  const skill = { id: `cn-placeholder:${sourceId}`, name: "抓挠", reference: { sourceId }, iconUrl: "https://example.com/scratch.png" };
  const wish = { id: "cn-placeholder:calculator_wish_power_normal", name: "愿力冲击", reference: { sourceId: "calculator_wish_power_normal" } };
  const runtime = JSON.stringify({
    meta: { serverId: "global", counts: { spirits: 99, skills: 99, learnsets: 99, traits: 99, typeChart: 18 } },
    spirits: [], learnsets: [], traits: [], skills: [skill, wish],
  });
  const querySkills = [skill, wish, { id: `cn-placeholder:${catalogOnlyId}`, name: "目录技能", reference: { sourceId: catalogOnlyId }, iconUrl: "https://example.com/catalog.png" }];
  const catalog = JSON.stringify({ schemaVersion: 1, serverId: "global",
    ...(format === "shared" ? { sharedSkills: querySkills } : {}),
    seasons: [{ id: "S3", skills: format === "shared" ? [0, 1, 2] : querySkills }],
  });
  for (const directory of ["data", "dianlu", "global-assets/data/global/skill-query", "global-assets/assets/skills/wish-power"]) {
    mkdirSync(path.join(web, directory), { recursive: true });
  }
  mkdirSync(path.join(root, "data/desktop-skill-icons"), { recursive: true });
  for (const id of [sourceId, catalogOnlyId]) writeFileSync(path.join(root, `data/desktop-skill-icons/${id}.png`), png);
  for (const page of ["index.html", "dianlu/index.html"]) writeFileSync(path.join(web, page), '<div id="root"></div>', "utf8");
  writeFileSync(path.join(web, "data/runtime.json"), JSON.stringify({ skills: [] }), "utf8");
  writeFileSync(path.join(global, "data/global-runtime.json"), runtime, "utf8");
  writeFileSync(path.join(global, "data/global/skill-query/catalog.json"), catalog, "utf8");
  writeFileSync(path.join(global, "assets/skills/wish-power/7700001.png"), png);

  const staged = prepareDesktopClient(root);
  const bundledGlobal = path.join(staged, "global-assets");
  const bundled = JSON.parse(readFileSync(path.join(bundledGlobal, "data/global-runtime.json"), "utf8"));
  expect(bundled.meta).toEqual({ serverId: "global", counts: { spirits: 0, skills: 2, learnsets: 0, traits: 0, typeChart: 18 } });
  const expectedIcon = `/assets/skills/${sourceId}.png`;
  expect(bundled.skills[0]).toEqual({ ...skill, iconUrl: expectedIcon });
  expect(bundled.skills[1]).toEqual({ ...wish, iconUrl: "/assets/skills/wish-power/7700001.png" });
  expect(withPublicResourceUrls(bundled, "/global-assets/").skills[0].iconUrl).toBe(`/global-assets${expectedIcon}`);
  const bundledCatalog = JSON.parse(readFileSync(path.join(bundledGlobal, "data/global/skill-query/catalog.json"), "utf8"));
  const bundledQuerySkills = bundledCatalog.sharedSkills ?? bundledCatalog.seasons[0].skills;
  expect(bundledQuerySkills.map(({ id }) => id)).toEqual(querySkills.map(({ id }) => id));
  expect(bundledQuerySkills.map(({ iconUrl }) => iconUrl)).toEqual([
    expectedIcon, "/assets/skills/wish-power/7700001.png", `/assets/skills/${catalogOnlyId}.png`,
  ]);
  expect(readFileSync(path.join(global, "data/global-runtime.json"), "utf8")).toBe(runtime);
  expect(readFileSync(path.join(global, "data/global/skill-query/catalog.json"), "utf8")).toBe(catalog);
  expect(verifyDesktopSkillIcons(staged)).toBe(2);
  writeFileSync(path.join(bundledGlobal, `assets/skills/${sourceId}.png`), "broken", "utf8");
  expect(() => verifyDesktopSkillIcons(staged)).toThrow("损坏：抓挠");
  writeFileSync(path.join(bundledGlobal, `assets/skills/${sourceId}.png`), png);
  writeFileSync(path.join(bundledGlobal, `assets/skills/${catalogOnlyId}.png`), "broken", "utf8");
  expect(() => verifyDesktopSkillIcons(staged)).toThrow("损坏：目录技能");
});
