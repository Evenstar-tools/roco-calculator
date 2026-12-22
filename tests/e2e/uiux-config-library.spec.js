import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resetUiuxStorage, selectSpirit, setViewMode, waitForAppReady } from "./helpers/uiux-helpers.js";

test.beforeEach(async ({ page }) => {
  await resetUiuxStorage(page);
});

test("配置库下载在支持分享的浏览器中直存 JSON，回导保留自动配置和收藏状态", async ({ page, browser }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "canShare", { value: () => true });
    Object.defineProperty(navigator, "share", { value: () => {
      throw new DOMException("Share blocked", "NotAllowedError");
    } });
  });
  const openLibrary = async target => {
    await waitForAppReady(target);
    await target.getByRole("button", { name: "打开菜单" }).click();
    await target.getByRole("button", { name: "导入导出", exact: true }).click();
  };
  await page.goto("/cn/");
  await setViewMode(page, "具体版");
  await selectSpirit(page, "防御方", "立方人");
  await selectSpirit(page, "攻击方", "阿布");
  await page.getByRole("button", { name: "收藏阿布", exact: true }).click();
  await page.getByRole("button", { name: "取消收藏阿布", exact: true }).click();
  await selectSpirit(page, "攻击方", "圣光迪莫");
  await page.getByText("普通（无修正）", { exact: true }).first().click();
  await page.getByText("物攻增益", { exact: true }).first().click();
  await page.getByText(/^固执/).first().click();
  await openLibrary(page);
  await expect(page.getByText("可导出 2 只精灵")).toBeVisible();
  await expect(page.getByText("自动识别", { exact: true }).locator("..")).toContainText("2");
  await page.getByText("无法下载？复制 JSON").click();
  const manual = await page.getByRole("dialog").getByRole("textbox").inputValue();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "导出", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^洛克计算器-收藏配置-cn-\d{8}-\d{4}\.json$/);
  const file = await download.path();
  const bytes = await readFile(file, "utf8");
  expect(bytes).toBe(manual);
  const backup = JSON.parse(bytes);
  expect(backup.entries).toHaveLength(2);
  expect(backup.favoriteSpiritIds).toEqual([]);
  const fresh = await browser.newPage();
  try {
    await resetUiuxStorage(fresh);
    await fresh.goto(page.url());
    await openLibrary(fresh);
    await fresh.getByRole("button", { name: "导入", exact: true }).click();
    await fresh.getByLabel("选择配置库文件").setInputFiles({
      buffer: Buffer.from(bytes), name: download.suggestedFilename(), mimeType: "application/json",
    });
    await fresh.getByRole("button", { name: "导入配置（2）" }).click();
    await expect(fresh.getByRole("dialog")).toHaveCount(0);
    const { setups, favorites } = await fresh.evaluate(() => ({
      setups: JSON.parse(localStorage.getItem("rock-calculator.servers.cn.spirit-configs.v2")).configs,
      favorites: JSON.parse(localStorage.getItem("rock-calculator.servers.cn.favorites.v1") ?? "[]"),
    }));
    expect(favorites).toEqual([]);
    for (const { spiritId, skills, natureId, displayIvs, traitValues } of backup.entries) {
      expect(setups[spiritId]).toMatchObject({ natureId, displayIvs, traitValues, skills: { four: skills } });
      expect(setups[spiritId]).not.toHaveProperty("presetBaseline");
    }
  } finally {
    await fresh.close();
  }
});

test("imports a legacy four-skill dazzling config and explains the compatibility repair", async ({ page }) => {
  await page.goto("/");
  const runtime = await page.evaluate(() =>
    fetch("/data/runtime.json").then((response) => response.json()),
  );
  const spirit = runtime.spirits.find((entry) => entry.fullName === "彩虹独角兽");
  const skills = runtime.learnsets.find(
    (entry) => entry.spiritId === spirit.id,
  ).skillIds.slice(0, 4);
  const library = {
    format: "rock-calculator.favorite-config-library",
    schemaVersion: 1,
    appVersion: "1.3.6",
    versions: {},
    exportedAt: "2026-08-03T06:30:00.000Z",
    entryCount: 1,
    entries: [{
      spiritId: spirit.id,
      natureId: "timid",
      displayIvs: {
        hp: 60,
        speed: 60,
        physicalAttack: 0,
        magicalAttack: 60,
        physicalDefense: 0,
        magicalDefense: 0,
      },
      skills,
      traitValues: {},
    }],
  };

  await page.getByRole("button", { name: "打开菜单" }).click();
  await page.getByRole("button", { name: "导入导出" }).click();
  await page.getByRole("button", { name: "导入", exact: true }).click();
  await page.getByLabel("选择配置库文件").setInputFiles({
    buffer: Buffer.from(JSON.stringify(library), "utf8"),
    mimeType: "application/json",
    name: "旧版配置库.json",
  });

  await expect(page.getByText("无效配置")).toHaveCount(0);
  await page.getByRole("button", { name: /检查详情/ }).click();
  await expect(page.getByText("兼容修复", { exact: true })).toBeVisible();
  await expect(page.locator("#config-library-import-issues").getByText("彩虹独角兽", { exact: true })).toBeVisible();
  await expect(page.getByText("旧版技能槽结构已兼容当前形态")).toBeVisible();
  await expect(page.getByText("已保留原四技能，并补齐 3 个空技能槽")).toBeVisible();
  await page.getByRole("button", { name: "导入配置（1）", exact: true }).click();

  const storedSkills = await page.evaluate((spiritId) => JSON.parse(
    localStorage.getItem("rock-calculator.spirit-configs.v2"),
  ).configs[spiritId].skills.four, spirit.id);
  expect(storedSkills).toEqual([...skills, null, null, null]);
});
