import { expandSkillIfFolded, setViewMode } from "./helpers/uiux-helpers.js";
import { formalCnSeason } from "./helpers/encounter.js";
import { expect, test } from "@playwright/test";
import {
  openDetailedMode,
  selectDefaultSpirits,
  selectSpirit,
  resetUiuxStorage,
  waitForAppReady,
} from "./helpers/uiux-helpers.js";

test.beforeEach(async ({ page }) => {
  await resetUiuxStorage(page);
});

test("keeps portrait mode switch styling stable", async ({ page }) => {
  await page.goto("/");
  await waitForAppReady(page);
  const group = page.getByRole("group", { name: "界面模式" });
  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => { document.documentElement.dataset.theme = value; }, theme);
    for (const width of [320, 390, 470, 620]) {
      await page.setViewportSize({ width, height: 900 });
      const button = group.getByRole("button");
      await expect(button).toHaveCount(1);
      const readStyle = () => group.evaluate(el => {
        const button = el.querySelector("button");
        const style = getComputedStyle(button);
        const rect = button.getBoundingClientRect();
        const outer = el.getBoundingClientRect();
        const title = getComputedStyle(document.querySelector('.app-header__title-short .app-header__season-title'));
        const swatch = document.createElement("i");
        swatch.style.backgroundColor = "var(--season-control-selected-bg)";
        el.append(swatch);
        const selectedBackground = getComputedStyle(swatch).backgroundColor;
        swatch.remove();
        return { direction: style.flexDirection, background: style.backgroundColor, selectedBackground,
          color: style.color, width: rect.width, height: rect.height,
          outerWidth: outer.width, outerHeight: outer.height,
          padding: getComputedStyle(el).padding, titleSize: title.fontSize,
          titleWeight: title.fontWeight, titleLineHeight: title.lineHeight };
      });
      const before = await readStyle();
      expect(before.background).toBe(before.selectedBackground);
      expect(before.background).not.toBe("rgba(0, 0, 0, 0)");
      expect(before).toMatchObject({ direction: "row",
        width: 42, height: 38, outerWidth: 48, outerHeight: 44, padding: "2px", titleSize: "14px", titleWeight: "800" });
      await button.click();
      await expect(button).toHaveAccessibleName("当前具体版，切换到精简版");
      expect(await readStyle()).toEqual(before);
      await button.press("Enter");
      await expect(button).toHaveAccessibleName("当前精简版，切换到具体版");
      expect(await readStyle()).toEqual(before);
    }
  }
  for (const [width, height] of [[621, 900], [1920, 1080], [600, 400]]) {
    await page.setViewportSize({ width, height });
    await expect(group.getByRole("button")).toHaveCount(2);
    await expect(group.getByRole("button", { name: "精简版", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(group.getByRole("button", { name: "具体版", exact: true })).toHaveAttribute("aria-pressed", "false");
  }
});

test("keeps Dazzling's seven slots readable and exposes Refraction effects", async ({
  page,
}) => {
  await page.setViewportSize({ height: 945, width: 1536 });
  await page.goto("/");
  await selectSpirit(page, "攻击方", "彩虹独角兽");
  await selectSpirit(page, "防御方", "水灵");

  const compactSeventh = page.getByRole("combobox", { name: "攻击方技能7" });
  await expect(compactSeventh).toBeVisible();
  expect(
    await page.locator(".compact-skill-side--attacker .compact-skill__row")
      .evaluateAll((rows) => rows.every((row) => row.scrollWidth <= row.clientWidth)),
  ).toBe(true);

  const compactUsage = page.locator(".compact-skill-side--attacker .skill-usage");
  await expect(compactUsage).not.toContainText("已使用 0");
  await expect(compactUsage.locator(".skill-usage__next")).toContainText("普·威力+10");
  await expect(compactUsage.locator("summary")).toHaveCount(0);
  await expect(compactUsage.locator(".skill-usage__next")).toContainText("本次可得");

  await setViewMode(page, "具体版");
  await expect(page.getByRole("combobox", { name: "攻击方技能7" })).toBeVisible();
  const usage = page.locator(".four-skill-side--attacker .skill-usage");
  await expect(usage).not.toContainText("已使用 0");
  await expect(usage.locator(".skill-usage__next")).toContainText("普·威力+10");
  await expect(usage.locator("details, summary")).toHaveCount(0);
  const previewGap = await usage.evaluate((node) => {
    const context = node.closest('.skill-slot__context');
    const description = context.querySelector('.skill-slot__description');
    const preview = node.querySelector('.skill-usage__next');
    return preview.getBoundingClientRect().top - description.getBoundingClientRect().bottom;
  });
  expect(previewGap).toBeGreaterThanOrEqual(0);
  expect(previewGap).toBeLessThanOrEqual(6);
  await expect(usage.locator('.skill-usage__next')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await usage.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true);

  await page.setViewportSize({ height: 844, width: 390 });
  const mobileSeventh = page.getByRole("combobox", { name: "攻击方技能7" });
  await mobileSeventh.scrollIntoViewIfNeeded();
  await expect(mobileSeventh).toBeVisible();
  expect(
    await page.locator(".four-skill-side--attacker .skill-slot-group")
      .evaluateAll((rows) => rows.every((row) => row.scrollWidth <= row.clientWidth)),
  ).toBe(true);
  const lastSlotBox = await mobileSeventh.boundingBox();
  const resultBarBox = await page.getByRole("button", {
    name: "展开伤害结果",
  }).boundingBox();
  expect(lastSlotBox.y + lastSlotBox.height).toBeLessThanOrEqual(resultBarBox.y);

  await page.getByRole("tab", { name: "单技能", exact: true }).click();
  await page.getByRole("combobox", { name: "选择技能", exact: true }).fill("折射");
  await page.getByRole("option", { name: /^折射/ }).click();
  await expect(page.locator(".single-skill-editor .skill-usage")).not.toContainText("累计威力 +0");
  await page.getByText("手动调整", { exact: true }).click();
  await page.getByRole("button", { name: "增加连击次数", exact: true }).click();
  await expect(page.getByLabel("连击次数", { exact: true })).toHaveValue("2");
  await page.locator(".manual-hit-reset").click();
  await expect(page.getByLabel("连击次数", { exact: true })).toHaveValue("1");
  await page.getByLabel("静态威力", { exact: true }).fill("65");
  await page.getByLabel("静态威力", { exact: true }).press("Tab");
  await expect(page.locator(".single-skill-editor .skill-usage__main")).toContainText("静态威力 65（手动）");
  await expect(page.locator(".single-skill-editor .skill-usage__notice")).toHaveCount(0);
  await page.getByRole("button", { name: "恢复自动威力", exact: true }).click();
  await page.setViewportSize({ height: 740, width: 320 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await setViewMode(page, "精简版");
  await expect(page.locator(".compact-single-skill .skill-usage")).not.toContainText("累计连击 +0");
});

test("applies and explains Beast Flower bloodlines without retaining the battle trigger", async ({
  page,
}) => {
  await page.setViewportSize({ height: 945, width: 1536 });
  await page.goto("/");
  await selectSpirit(page, "攻击方", "兽花蕾");
  await selectSpirit(page, "防御方", "水灵");
  await openDetailedMode(page);

  const skillPicker = page.getByRole("combobox", { name: "选择技能" });
  await skillPicker.fill("透射");
  await page.getByRole("option", { name: /透射/ }).click();
  const bloodline = page.getByRole("combobox", { name: "血脉" });
  await bloodline.selectOption("normal");
  await page.getByRole("checkbox", { name: "入场已触发" }).check();

  await expect(page.getByRole("region", { name: "特性结算" })).toContainText(
    "普通血脉｜技能威力 +40",
  );

  await selectSpirit(page, "攻击方", "音速犬");
  await selectSpirit(page, "攻击方", "兽花蕾");
  await expect(page.getByRole("combobox", { name: "血脉" })).toHaveValue("normal");
  await expect(page.getByRole("checkbox", { name: "入场已触发" })).not.toBeChecked();
});

test("applies and remembers Meteor Bug contract ball effects", async ({ page }) => {
  await page.setViewportSize({ height: 945, width: 1536 });
  await page.goto("/");
  await selectSpirit(page, "攻击方", "陨星虫");
  await selectSpirit(page, "防御方", "水灵");
  await openDetailedMode(page);

  const skillPicker = page.getByRole("combobox", { name: "选择技能" });
  await skillPicker.fill("啃咬");
  await page.getByRole("option", { name: /啃咬/ }).click();
  const ball = page.getByRole("combobox", { name: "咕噜球" });
  await ball.selectOption("beautiful");
  await expect(page.getByRole("region", { name: "特性结算" })).toContainText(
    "美妙球｜对方双攻 -30% · 威力 +20",
  );

  await ball.selectOption("prism");
  const prism = page.getByRole("combobox", { name: "棱镜效果" });
  await expect(prism).toBeVisible();
  await prism.selectOption("darkstar");
  await expect(page.getByRole("region", { name: "特性结算" })).toContainText(
    "棱镜球（暗星球半值）",
  );

  await selectSpirit(page, "攻击方", "音速犬");
  await selectSpirit(page, "攻击方", "陨星虫");
  await expect(page.getByRole("combobox", { name: "咕噜球" })).toHaveValue("prism");
  await expect(page.getByRole("combobox", { name: "棱镜效果" })).toHaveValue("darkstar");
});

test("keeps Gal choice controls inside two-line four-skill rows at desktop width", async ({
  page,
}) => {
  await page.setViewportSize({ height: 861, width: 1424 });
  await page.goto("/");
  await selectSpirit(page, "攻击方", "加尔");
  await selectSpirit(page, "防御方", "水灵");
  await openDetailedMode(page);
  await page.getByRole("tab", { name: "四技能" }).click();

  const picker = page.getByRole("combobox", { name: "攻击方技能1" });
  await picker.fill("友谊满溢");
  await page
    .getByRole("option")
    .filter({ hasText: "友谊满溢" })
    .first()
    .click();
  await page
    .getByRole("combobox", { name: "攻击方技能1选择效果" })
    .selectOption("counter");
  await page.getByRole("checkbox", { name: "攻击方技能1触发应对" }).check();
  await page.getByRole("checkbox", { name: "攻击方技能1触发特性" }).check();

  const firstRow = page
    .locator(".four-skill-side")
    .first()
    .locator(".skill-slot-group")
    .first();
  const layout = await firstRow.evaluate((row) => {
    const context = row.querySelector(".skill-slot__context");
    const description = row.querySelector(".skill-slot__description");
    const styles = getComputedStyle(description);
    return {
      contextFits: context.scrollWidth <= context.clientWidth,
      descriptionHeight: description.getBoundingClientRect().height,
      lineHeight: Number.parseFloat(styles.lineHeight),
      pageFits: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  expect(layout.contextFits).toBe(true);
  expect(layout.pageFits).toBe(true);
  expect(layout.descriptionHeight).toBeLessThanOrEqual(layout.lineHeight * 2 + 2);

  await expect(page.getByLabel("选择特性结算")).toContainText("仅第一段触发应对");
});

test("applies Wing Extension and combines Gale Turbine with one carried wing skill", async ({
  page,
}) => {
  await page.setViewportSize({ height: 945, width: 1536 });
  await page.goto("/");
  await selectSpirit(page, "攻击方", "凡鹰");
  await selectSpirit(page, "防御方", "水灵");
  await openDetailedMode(page);
  await page.getByRole("tab", { name: "四技能" }).click();

  const first = page.getByRole("combobox", { name: "攻击方技能1" });
  await first.fill("先发制人");
  await page.getByRole("option").filter({ hasText: "先发制人" }).first().click();
  const turbine = page.getByRole("combobox", { name: "攻击方技能4" });
  await turbine.fill("疾风涡轮");
  await page.getByRole("option").filter({ hasText: "疾风涡轮" }).first().click();

  const firstRow = page.getByRole("group", { name: "攻击方技能1" });
  await expect(firstRow).toContainText("翼·物");
  const companion = page.getByRole("combobox", {
    name: "攻击方技能4前置翼技",
  });
  await companion.selectOption("1");
  await expect(page.getByLabel("选择特性结算")).toContainText("先发制人");
  await expect(page.getByLabel("选择特性结算")).toContainText("疾风涡轮");

  const turbineRow = page.getByRole("group", {
    name: "攻击方技能4，当前选中",
  });
  const layout = await turbineRow.evaluate((row) => ({
    pageFits: document.documentElement.scrollWidth <= window.innerWidth,
    rowFits: row.scrollWidth <= row.clientWidth,
  }));
  expect(layout).toEqual({ pageFits: true, rowFits: true });
});

test("calculates Stone Lizard family's Skin Spikes as a selectable trait source", async ({
  page,
}) => {
  await page.setViewportSize({ height: 945, width: 1536 });
  await page.goto("/");
  const attackerPicker = page.getByRole("combobox", { name: "攻击方精灵" });
  await attackerPicker.fill("石冠王蜥");
  await page.getByRole("option", { name: /^石冠王蜥\s/ }).click();
  await selectSpirit(page, "防御方", "水灵");
  await openDetailedMode(page);
  await page.getByRole("tab", { name: "四技能" }).click();

  const traitSource = page.getByRole("group", {
    name: "攻击方特性伤害刺肤",
  });
  await expect(traitSource).toBeVisible();
  await expect(traitSource).toContainText("无·特性");
  await expect(traitSource).toContainText("50");
  await expect(traitSource.getByTitle("固定特性伤害")).toContainText("刺肤");
  expect(await traitSource.evaluate((row) => row.scrollWidth <= row.clientWidth))
    .toBe(true);
  await traitSource.click();
  await expect(
    page.getByRole("group", {
      name: "攻击方特性伤害刺肤，当前选中",
    }),
  ).toBeVisible();

  const hitCount = page.getByRole("spinbutton", {
    name: "攻击方刺肤连击次数",
  });
  await hitCount.fill("3");
  await expect(hitCount).toHaveValue("3");
  await expect(page.getByText("特性", { exact: true })).toBeVisible();
  await expect(page.getByText("刺肤", { exact: true }).last()).toBeVisible();

  await setViewMode(page, "精简版");
  const compactTraitSource = page.getByRole("group", {
    name: "攻击方特性伤害刺肤，当前选中",
  });
  await expect(compactTraitSource.getByTitle("固定特性伤害"))
    .toContainText("威力 50");
  expect(await compactTraitSource.evaluate((row) => row.scrollWidth <= row.clientWidth))
    .toBe(true);
});

test("keeps Dimo-family trait stacks synchronized in both damage directions", async ({
  page,
}) => {
  await page.setViewportSize({ height: 945, width: 1536 });
  await page.goto("/");
  await selectSpirit(page, "攻击方", "幻影荆棘");
  await selectSpirit(page, "防御方", "圣光迪莫");
  await openDetailedMode(page);
  await page.getByRole("tab", { name: "四技能" }).click();

  const stackInputs = page.getByRole("spinbutton", { name: "触发层数" });
  await expect(stackInputs).toHaveCount(2);
  await expect(page.getByText("圣光迪莫 · 裁决", { exact: true })).toBeVisible();
  await stackInputs.first().fill("4");
  await expect(stackInputs.first()).toHaveValue("4");
  await expect(stackInputs.last()).toHaveValue("4");

  await page.reload();
  await selectSpirit(page, "攻击方", "幻影荆棘");
  await selectSpirit(page, "防御方", "圣光迪莫");
  await openDetailedMode(page);
  await page.getByRole("tab", { name: "四技能" }).click();
  const restoredInputs = page.getByRole("spinbutton", { name: "触发层数" });
  await expect(restoredInputs.first()).toHaveValue("4");
  await expect(restoredInputs.last()).toHaveValue("4");
});

test("derives Comet power from one shared, editable current-HP value", async ({
  page,
}) => {
  await page.setViewportSize({ height: 945, width: 1536 });
  await page.goto("/");
  await selectSpirit(page, "攻击方", "黑猫密探");
  await selectSpirit(page, "防御方", "圣光迪莫");
  await openDetailedMode(page);
  await page.getByRole("tab", { name: "四技能" }).click();

  const skill = page.getByRole("combobox", { name: "攻击方技能1" });
  await skill.fill("彗星");
  await page
    .getByRole("option")
    .filter({ hasText: "彗星" })
    .first()
    .click();

  const percent = page.getByRole("spinbutton", {
    name: "攻击方生命百分比",
  });
  await expect(percent).toHaveValue("100");
  await percent.fill("50");
  await expect(
    page.getByRole("spinbutton", { name: "攻击方技能1静态威力" }),
  ).toHaveValue("140");

  await page.getByRole("button", { name: "按当前值输入" }).click();
  const currentHp = page.getByRole("spinbutton", {
    name: "攻击方当前生命",
  });
  await expect(currentHp).toHaveValue("237");
  await expect(
    page.locator('output[aria-label^="攻击方彗星攻击圣光迪莫"]'),
  ).toHaveAttribute("data-status", "ready");
});

test("keeps a manual four-skill power value readable beside its restore control", async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1424 });
  await page.goto("/");
  await selectDefaultSpirits(page);
  await openDetailedMode(page);
  await page.getByRole("tab", { name: "四技能" }).click();

  const power = page.getByRole("spinbutton", {
    name: "攻击方技能1静态威力",
  });
  await power.fill("123");
  await power.press("Enter");

  await expect(power).toHaveValue("123");
  const restore = page.getByRole("button", { name: "恢复自动威力" }).first();
  await expect(restore).toBeVisible();
  const [powerBox, restoreBox] = await Promise.all([
    power.boundingBox(),
    restore.boundingBox(),
  ]);
  expect(powerBox).not.toBeNull();
  expect(restoreBox).not.toBeNull();
  expect(powerBox.width).toBeGreaterThanOrEqual(32);
  expect(powerBox.x + powerBox.width).toBeLessThanOrEqual(restoreBox.x + 1);
});

test("recalculates current stacked and triggered traits without blocking results", async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto("/");
  await selectSpirit(page, "攻击方", "徘徊爪爪");
  await selectSpirit(page, "防御方", "水灵");
  await openDetailedMode(page);

  const damage = page.getByTestId("primary-damage");
  const catBaseDamage = Number(await damage.textContent());
  await page.getByRole("spinbutton", { name: "完整选择次数" }).fill("2");
  await expect
    .poll(async () => Number(await damage.textContent()))
    .toBeGreaterThan(catBaseDamage);
  await page.getByRole("spinbutton", { name: "每层物攻" }).fill("50");

  await selectSpirit(page, "攻击方", "烈火守护");
  const staticPower = page.getByRole("spinbutton", { name: "静态威力" });
  const guardianBasePower = Number(
    await staticPower.inputValue(),
  );
  const guardianBaseDamage = Number(await damage.textContent());
  await page
    .getByRole("spinbutton", { name: "己方火系技能次数" })
    .fill("3");
  await expect
    .poll(async () =>
      Number(await staticPower.inputValue()),
    )
    .toBe(guardianBasePower);
  await expect
    .poll(async () => Number(await damage.textContent()))
    .toBeGreaterThan(guardianBaseDamage);

  await selectSpirit(page, "攻击方", "古卷执政官");
  const governorTrigger = page.getByRole("checkbox", {
    name: "入场时魔力为1",
  });
  const governorBaseDamage = Number(await damage.textContent());
  await governorTrigger.check();
  await expect
    .poll(async () => Number(await damage.textContent()))
    .toBeGreaterThan(governorBaseDamage);

  await selectSpirit(page, "攻击方", "霜翼领主（春天的样子）");
  const skybreakerTrigger = page.getByRole("checkbox", {
    name: "先于敌方攻击",
  });
  await expect(skybreakerTrigger).not.toBeChecked();
  await skybreakerTrigger.check();
  await page.getByRole("spinbutton", { name: "触发加成" }).fill("90");
  await expect(page.getByTestId("primary-damage")).not.toHaveText("—");
});

test("applies editable Polarization reduction to matching carried skill types", async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto("/");
  await selectSpirit(page, "攻击方", "音速犬");
  await selectSpirit(page, "防御方", "矿晶虫");
  await openDetailedMode(page);
  await page.getByRole("tab", { name: "四技能" }).click();

  const firstSkill = page.getByRole("combobox", { name: "攻击方技能1" });
  await firstSkill.fill("地刺");
  await page
    .getByRole("option", { name: /地刺.*物理/ })
    .click();

  const reduction = page.getByRole("spinbutton", { name: "减伤比例" });
  const damage = page.getByTestId("primary-damage");
  await reduction.fill("20");
  const lightReductionDamage = Number(await damage.textContent());
  await reduction.fill("40");
  await expect
    .poll(async () => Number(await damage.textContent()))
    .toBeLessThan(lightReductionDamage);
});

test("persists single-skill state across reloads and isolates spirit switches", async ({
  page,
}) => {
  await page.setViewportSize({ height: 900, width: 1280 });
  await page.goto("/");
  await selectDefaultSpirits(page);
  await openDetailedMode(page);

  const skillPicker = page.getByRole("combobox", { name: "选择技能" });
  await skillPicker.fill("当头棒喝");
  await page.getByRole("option", { name: /当头棒喝/ }).click();
  const swap = page.getByRole("checkbox", { exact: true,
    name: formalCnSeason === "S6" ? "敌方本回合先手更换精灵" : "敌方本回合换精灵" });
  await swap.check();
  await page
    .getByRole("spinbutton", { name: "静态威力" })
    .fill("137");
  await page.getByRole("spinbutton", { name: "静态威力" }).press("Enter");

  await page.reload();
  await selectDefaultSpirits(page);
  await openDetailedMode(page);
  await expect(
    page.getByRole("combobox", { name: "选择技能" }),
  ).toHaveValue("当头棒喝");
  await expect(swap).toBeChecked();
  await expect(
    page.getByRole("spinbutton", { name: "静态威力" }),
  ).toHaveValue("137");

  await selectSpirit(page, "攻击方", "水灵");
  await expect(
    page.getByRole("combobox", { name: "选择技能" }),
  ).not.toHaveValue("当头棒喝");
  await expect(swap).toHaveCount(0);
  await expect(
    page.getByRole("spinbutton", { name: "静态威力" }),
  ).not.toHaveValue("137");

  await selectSpirit(page, "攻击方", "音速犬");
  await expect(
    page.getByRole("combobox", { name: "选择技能" }),
  ).toHaveValue("当头棒喝");
  await expect(swap).toBeChecked();
  await expect(
    page.getByRole("spinbutton", { name: "静态威力" }),
  ).toHaveValue("137");
});

test("uses negative-status skills explicitly and controls next-turn reuse independently", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      "rock-calculator.settings.negative-status-settlement.v1",
      "1",
    );
  });
  await page.setViewportSize({ height: 900, width: 1424 });
  await page.goto("/");
  await selectSpirit(page, "攻击方", "燃薪虫");
  await selectSpirit(page, "防御方", "叶冕魔力猫");
  await openDetailedMode(page);
  await page.getByRole("tab", { name: "四技能" }).click();

  const picker = page.getByRole("combobox", { name: "攻击方技能2" });
  if ((await picker.inputValue()) !== "引燃") {
    await picker.fill("引燃");
    await page.getByRole("option", { name: /引燃/ }).click();
  }
  const row = picker.locator("xpath=ancestor::*[contains(@class,'skill-slot-group')]");
  const description = row.locator(".skill-slot__description");

  await description.click();
  let preview = page.getByRole("region", { name: "回合状态预估" });
  await expect(preview).toContainText("本回合");
  await expect(preview).toContainText("下回合");
  await expect(preview).toContainText("灼烧 ×10");
  await expect(preview.getByText("续用")).toHaveCount(0);

  await page.getByRole("checkbox", { name: "下回合继续此技能" }).check();
  preview = page.getByRole("region", { name: "回合状态预估" });
  await expect(preview.getByText("续用")).toBeVisible();
  await expect(preview.locator(".result-rail__turn-row")).toHaveCount(2);
  await expect(page.getByRole("region", { name: "负面状态结算" }))
    .not.toContainText("实际追加");
  await page.screenshot({
    fullPage: true,
    path: "artifacts/audit/negative-status-two-turn-1424.png",
  });

  await page.getByRole("checkbox", { name: "下回合继续此技能" }).uncheck();
  await expect(preview.getByText("续用", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "负面状态结算" })).toContainText("灼烧 ×10");
  await description.click();
  await expect(page.getByRole("region", { name: "回合状态预估" }))
    .toHaveCount(0);
});

for (const [width, theme] of [[1424, "light"], [390, "dark"]]) {
  test(`keeps detailed skill actions aligned through use and undo ${width} ${theme}`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/");
    await selectDefaultSpirits(page);
    await setViewMode(page, "具体版");
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    await page.getByRole("tab", { name: "四技能", exact: true }).click();
    if (width < 621) {
      await page.getByRole("group", { name: "四技能角色" })
        .getByRole("button", { name: "防御", exact: true }).click();
    }
    for (const [index, name] of ["水泡盾", "润泽", "天洪", "寒风吹"].entries()) {
      await page.getByRole("combobox", { name: `防御方技能${index + 1}`, exact: true }).fill(name);
      await page.getByRole("option", { name: new RegExp(`^${name}`) }).click();
    }

    const side = page.locator(".four-skill-side--defender");
    const rows = side.locator(".skill-slot-group");
    const damage = rows.nth(2).locator(".skill-slot__damage-values > span");
    await expect(damage).toContainText("伤害");
    const baseline = Number.parseFloat(await damage.innerText());
    const capture = width < 621 ? side : page.locator(".four-skill-editor");

    async function expectActionsAligned(count) {
      const actions = side.locator(".skill-slot__context .skill-follow-up");
      await expect(actions).toHaveCount(count);
      const layout = await actions.evaluateAll((buttons) => buttons.map((button) => {
        const context = button.closest(".skill-slot__context");
        const box = button.getBoundingClientRect();
        const bounds = context.getBoundingClientRect();
        const preceding = [...context.children].filter((node) => !node.contains(button))
          .map((node) => node.getBoundingClientRect()).filter((rect) => rect.height > 0);
        return {
          rightAligned: Math.abs(box.right - bounds.right) <= 1,
          belowContent: preceding.every((rect) => rect.bottom <= box.top + 1),
          fits: context.scrollWidth <= context.clientWidth && box.bottom <= bounds.bottom + 1,
        };
      }));
      expect(layout.every((item) => Object.values(item).every(Boolean)), JSON.stringify(layout)).toBe(true);
    }

    await expandSkillIfFolded(page, "防御方技能1水泡盾");
    await expectActionsAligned(3);
    if (width < 621) await capture.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().top - 72));
    await capture.screenshot({ path: testInfo.outputPath(`detailed-actions-unused-${width}-${theme}.png`) });
    await page.getByRole("checkbox", { name: "防御方技能1防御应对成功", exact: true }).check();
    await rows.nth(0).getByRole("button", { name: "防御方技能1使用技能", exact: true }).click();
    await expect(rows.nth(0).locator(".skill-usage")).toContainText("减伤80%");
    await expect.poll(async () => Number.parseFloat(await damage.innerText())).toBeGreaterThan(baseline);
    await expectActionsAligned(4);
    if (width < 621) await capture.evaluate((node) => window.scrollBy(0, node.getBoundingClientRect().top - 72));
    await capture.screenshot({ path: testInfo.outputPath(`detailed-actions-used-${width}-${theme}.png`) });
    await page.getByRole("button", { name: /撤回上一步/ }).click();
    await expect(rows.nth(0).locator(".skill-usage")).toHaveCount(0);
    await expect.poll(async () => Number.parseFloat(await damage.innerText())).toBe(baseline);
    await expectActionsAligned(3);

    for (const [index, label] of [[1, "使用技能"], [3, "应用后续变化"]]) {
      await expandSkillIfFolded(page, index === 1 ? "防御方技能2润泽" : "防御方技能4寒风吹");
      await rows.nth(index).getByRole("button", { name: `防御方技能${index + 1}${label}`, exact: true }).click();
      await expect(rows.nth(index).locator(".skill-usage")).toContainText("已使用×1");
      await expect.poll(async () => Number.parseFloat(await damage.innerText())).toBeGreaterThan(baseline);
      await expectActionsAligned(3);
      await page.getByRole("button", { name: /撤回上一步/ }).click();
      await expect.poll(async () => Number.parseFloat(await damage.innerText())).toBe(baseline);
      await expectActionsAligned(3);
    }
  });
}
