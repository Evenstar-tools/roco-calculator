import { previewChannel } from "../../scripts/season-preview.mjs";
import { expect, test } from "@playwright/test";
import { selectSpirit } from "./helpers/uiux-helpers.js";
import { readFileSync } from "node:fs";
import { expectsRetiredEncounter } from "./helpers/encounter.js";

// Preview announcements may already cover the season after the live catalog.
const { seasonId } = JSON.parse(readFileSync("dist/client/data/runtime.json", "utf8")).meta;
const currentHeading = new RegExp(`洛克计算器 · ${seasonId}「`);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("rock-calculator.first-run-guide.v1", "1");
  });
});

test("works offline after the service worker caches the production app", async ({
  context,
  page,
}) => {
  const home = await page.goto("/");
  expect(home.headers()["cache-control"]).toContain("max-age=300, s-maxage=300");

  const serviceWorkerReady = await page.evaluate(async () => {
    if (!("serviceWorker" in navigator)) return false;
    return Promise.race([
      navigator.serviceWorker.ready.then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), 3_000)),
    ]);
  });
  expect(serviceWorkerReady).toBe(true);

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller));

  await context.setOffline(true);
  try {
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByRole("heading", { name: currentHeading })).toBeVisible();
    const cachedRuntime = await page.evaluate(async () => {
      const response = await fetch("/data/runtime.json");
      const runtime = await response.json();
      return {
        ok: response.ok,
        skillCount: runtime.skills?.length ?? 0,
        spiritCount: runtime.spirits?.length ?? 0,
      };
    });
    expect(cachedRuntime.ok).toBe(true);
    expect(cachedRuntime.spiritCount).toBeGreaterThan(0);
    expect(cachedRuntime.skillCount).toBeGreaterThan(0);
    await page.evaluate(async () => {
      const cacheName = (await caches.keys()).find((name) => name.startsWith("rock-calculator-webapp-"));
      const cache = await caches.open(cacheName);
      await cache.put("/pre/?source=pwa", new Response("old preview shell"));
    });
    if (previewChannel(process.cwd())) {
      // Active preview is network-only. Never let the stable worker serve a stale preview shell.
      expect(await page.evaluate(() => fetch("/pre/?source=pwa")
        .then(response => response.ok, () => false))).toBe(false);
      return;
    }
    const rootUrl = new URL("/?source=pwa#legacy-preview", page.url()).href;
    await page.goto("/pre/?source=pwa#legacy-preview");
    await expect(page).toHaveURL(rootUrl);
    await expect(page.getByRole("heading", { name: currentHeading })).toBeVisible();
  } finally {
    await context.setOffline(false);
  }
});

test("encounter retirement works offline with old bookmarks and cached S5 files", async ({ page, context }) => {
  test.skip(!expectsRetiredEncounter(), "仅在国服正式切入 S6 后验收");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/cn/");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const paths = ["/tools/s5-nature/", "/tools/s5-nature/index.html?bookmark=1", "/tools/s5-nature/manual.html"];
  await page.evaluate(async urls => {
    const name = (await caches.keys()).find(key => key.startsWith("rock-calculator-webapp-"));
    const cache = await caches.open(name);
    for (const url of urls) await cache.put(url, new Response("S5", { headers: { "Content-Type": "text/html" } }));
  }, paths);
  await context.setOffline(true);
  try {
    for (const path of paths) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: "奇遇性格计算已下线" })).toBeVisible();
      await expect(page.getByRole("link", { name: "返回洛克计算器" })).toHaveAttribute("href", "/cn/");
      await expect(page.locator("script, input, #flow-result")).toHaveCount(0);
    }
  } finally {
    await context.setOffline(false);
  }
});

test("S5 catalog uses the compact release, refreshes and opens offline at 390px", async ({ page, context }) => {
  test.skip(expectsRetiredEncounter(), "封存后不提供旧奇遇目录");
  const url = "/tools/s5-nature/data/catalog.json";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const compact = page.waitForResponse(response => response.url().endsWith(url));
  await page.goto("/tools/s5-nature/index.html");
  await expect(page.locator("#flow-result")).toBeVisible();
  const response = await compact;
  expect(response.fromServiceWorker()).toBe(true);
  expect(response.headers()["content-encoding"]).toBe("br");
  expect(response.headers()["cache-control"]).toContain("max-age=300, s-maxage=300");
  const current = await response.json();
  const repeated = [];
  const onRequest = request => {
    if (request.serviceWorker() && new URL(request.url()).pathname.endsWith("/catalog.br")) repeated.push(request.url());
  };
  context.on("request", onRequest);
  const warm = await page.evaluate(async path => (await fetch(path)).json(), url);
  context.off("request", onRequest);
  expect(warm).toEqual(current);
  expect(repeated).toEqual([]);
  await context.setOffline(true);
  try {
    const restored = await page.evaluate(async path => (await fetch(path)).json(), url);
    expect(restored).toEqual(current);
  } finally {
    await context.setOffline(false);
  }
});

test("stays within cold warm and skill search budgets", async ({ page }) => {
  const coldStartedAt = Date.now();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: currentHeading })).toBeVisible();
  expect(Date.now() - coldStartedAt).toBeLessThan(10_000);

  const warmStartedAt = Date.now();
  await page.reload();
  await expect(page.getByRole("region", { name: "精灵配置" })).toBeVisible();
  expect(Date.now() - warmStartedAt).toBeLessThan(5_000);

  await selectSpirit(page, "攻击方", "音速犬");
  await selectSpirit(page, "防御方", "水灵");
  const searchableSkill = await page.evaluate(async () => {
    const runtime = await fetch("/data/runtime.json").then((response) => response.json());
    const spirit = runtime.spirits.find((entry) => entry.fullName === "音速犬");
    const learnset = runtime.learnsets.find((entry) => entry.spiritId === spirit.id);
    const first = learnset.skillIds[0];
    return (runtime.s5CompactRelations ? runtime.skills[first] : runtime.skills.find((entry) => entry.id === first)).name;
  });
  const skillPicker = page.getByRole("combobox", { name: "攻击方技能1" });
  const searchStartedAt = Date.now();
  await skillPicker.fill(searchableSkill.slice(0, 2));
  await expect(
    page.locator(`.skill-picker__option-name > strong:text-is(${JSON.stringify(searchableSkill)})`),
  ).toBeVisible();
  expect(Date.now() - searchStartedAt).toBeLessThan(1_500);
});
