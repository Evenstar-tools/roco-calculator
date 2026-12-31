import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { preview } from "./preview.mjs";

// Run inside the real Dimina container. Never request clipboard access,
// use a user's browser state, or send application data to remote hosts.
const [emp, receipts] = process.argv.slice(2);
if (!emp || !receipts) throw new Error("请传入 dist/emp 和验收目录");
mkdirSync(receipts, {recursive: true});
const server = await preview(emp);
const url = "http://127.0.0.1:" + server.address().port + "/";
let browser;
async function run(width, height) {
  const ctx = await browser.newContext({viewport: {width, height}, isMobile: true, hasTouch: true});
  await ctx.grantPermissions([], {origin: url});
  const errors = [], blocked = [], steps = [], resources = new Set();
  await ctx.route("**/*", (route) => {
    const request = route.request().url();
    if (request.startsWith(url)) return route.continue();
    blocked.push(new URL(request).origin);
    return route.abort();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (entry) => {
    if (["error", "warning"].includes(entry.type())) errors.push(entry.text().slice(0, 200));
  });
  page.on("response", (r) => {
    if (!r.ok()) errors.push(String(r.status()) + " " + r.url().slice(url.length));
    if (r.url().includes("/local-emp-preview/")) resources.add(r.url().split("/local-emp-preview/")[1]);
  });
  const active = () => page.frames().at(-1);
  const find = (text) => active().getByText(text, {exact: true}).first();
  const tap = async (text) => {
    await find(text).tap();
    await page.waitForTimeout(350);
  };
  async function open() {
    await page.goto(url);
    await page.waitForSelector('body[data-ready="yes"]');
    await find("工具").waitFor();
  }
  async function showStages() {
    const plus = active().locator(".active-ability-stage__button:visible").filter({hasText: "＋"}).first();
    if (!await plus.isVisible()) await active().locator(".rail-stage:visible").tap();
    await plus.waitFor();
    return plus;
  }
  async function incrementAttack() {
    await (await showStages()).tap();
    await page.waitForTimeout(350);
  }
  async function snapshot(name) {
    await page.waitForTimeout(430);
    const metrics = await active().evaluate(() => ({
      width: innerWidth, content: document.documentElement.scrollWidth, images: document.images.length,
      bad: [...document.images].filter((e) => !e.naturalWidth).length,
      text: document.body.innerText.replace(/\s+/g, " ").slice(0, 830),
    }));
    const path = new URL(page.url()).searchParams.get("page");
    const shift = await page.locator("main").evaluate((node) => node.scrollTop);
    assert.equal(shift, 0, name + " 容器发生位移");
    steps.push({name, path, ...metrics});
    await page.screenshot({path: join(receipts, name + "-" + width + ".png")});
    assert.equal(metrics.width, width, name);
    assert.equal(metrics.content, width, name);
    assert.equal(metrics.bad, 0, name);
    console.log(width, name, path, metrics.images + " images");
  }
  async function tool(label) {
    await tap("工具");
    await tap(label);
    await page.waitForTimeout(650);
  }
  async function checkTitle(label, selector = ".rt-head") {
    await page.getByText(label, {exact:true}).first().waitFor();
    assert.equal(await active().locator(selector + ":visible").count(), 0, "标题重复");
  }
  async function back() {
    // Tap the SDK navigation bar, not an in-page link.
    await page.touchscreen.tap(22, 73);
    await page.waitForTimeout(700);
    await find("工具").waitFor();
  }
  async function checkKeyboard(trigger, field, list, row, query, close) {
    const visible = selector => active().locator(selector + ":visible").first();
    await visible(trigger).tap();
    const input = visible(field + " input");
    await input.tap();
    try {
      // Resizing the actual container triggers Dimina's keyboardheightchange.
      // A second subtraction previously left the list with only its border.
      await page.setViewportSize({width, height: width === 320 ? 315 : 465});
      await input.fill(query);
      await visible(row).waitFor();
      await page.waitForTimeout(350);
      const [search, results, item] = await Promise.all(
        [field, list, row].map(selector => visible(selector).boundingBox()));
      assert.ok(search.y + search.height <= results.y + 1, "搜索与结果重叠");
      assert.ok(results.height >= item.height && results.y + results.height <= page.viewportSize().height + 1,
        "键盘挤掉了首条候选或遮挡了列表");
      await visible(".picker-search-clear").tap();
      await active().waitForFunction(() => document.activeElement.tagName === "INPUT" &&
        document.activeElement.value === "");
    } finally {
      await page.setViewportSize({width, height});
    }
    await visible(close).tap();
    await visible(field).waitFor({state: "hidden"});
  }
  async function storageNotice() {
    // 读写失败仅提示，原页面仍可操作，再次打开时原存档应保留。
    const inject = (failure) => page.evaluate((value) => {
      sessionStorage.setItem("storage-fault", value);
    }, failure);
    await page.addInitScript(() => {
      for (const key of ["getItem", "setItem"]) {
        const call = Storage.prototype[key];
        Storage.prototype[key] = function (name, ...args) {
          if (String(name).includes("roco-qdmp:") && sessionStorage.getItem("storage-fault") === key)
            throw new DOMException("storage fault injection", key === "getItem" ? "SecurityError" : "QuotaExceededError");
          return call.call(this, name, ...args);
        };
      }
    });
    await inject("getItem");
    await open();
    await find("单技能").waitFor();
    assert.equal(await active().locator(".qd-recovery,.qd-notice,.qd-temporary").count(), 0);
    await inject("");
    await open();
    await showStages();
    await find("+1层").waitFor();
    await inject("setItem");
    await incrementAttack();
    await find("+2层").waitFor();
    assert.equal(await active().locator(".qd-notice").count(), 0);
    await inject("");
    await open();
    await showStages();
    await find("+1层").waitFor();
  }
  try {
    await open();
    await snapshot("01-home");
    await checkKeyboard(".combatant-card__name", ".spirit-picker__search-field",
      ".spirit-picker__results", ".spirit-picker__result", "火", ".spirit-picker__cancel");
    await checkKeyboard(".skill-picker__trigger", ".skill-picker__search-field",
      ".skill-picker__options", ".skill-picker__option", "击", ".skill-picker__close");
    if (width === 320) {
      // 下方输入框获得焦点时，外层不应滚进 SDK 隐藏的操作菜单。
      await active().locator(".power-summary:visible").first().tap();
      const power = active().locator(".condition-editor__manual-fields input:visible").first();
      await power.focus();
      await snapshot("01-power-focus");
      await open();
      await tap("四技能");
      await snapshot("02-skills");
      const rows = active().locator(".skill-slots--matrix .skill-result-row:visible");
      assert.equal(await rows.count(), 4, "四招应全部出现");
      const footer = await active().locator(".result-bar:visible").boundingBox();
      for (let i = 0; i < 4; i++) {
        const row = await rows.nth(i).boundingBox();
        assert.ok(row && footer && row.y >= 0 && row.y + row.height <= footer.y, "四招被底栏遮挡");
        const card = rows.nth(i);
        assert.doesNotMatch(await card.innerText(), /余\s*\d|击倒|已倒地/, "逐招结论只在底栏和详情出现");
        const fields = [".skill-picker__name", ".skill-result-row__damage", ".skill-picker__meta", ".skill-result-row__percent"];
        const [title, amount, meta, percent] = await Promise.all(fields.map(s => card.locator(s).boundingBox()));
        assert.ok(title.x + title.width <= amount.x && meta.x + meta.width <= percent.x, "招名或威力与读数重叠");
        assert.ok(title.y < amount.y + amount.height && amount.y < title.y + title.height &&
          meta.y < percent.y + percent.height && percent.y < meta.y + meta.height &&
          Math.max(title.y + title.height, amount.y + amount.height) < Math.min(meta.y, percent.y), "四招须分为两排");
      }
      await tap("单技能");
      await tap("详情");
      await tap("预览并分享");
      const sheet = active().locator(".share-preview");
      assert.match(await sheet.innerText(), /本次配置/);
      assert.doesNotMatch(await sheet.innerText(), /对局码|对战码/);
      if (!await find("分享配置").count()) {
        assert.doesNotMatch(await sheet.innerText(), /完整配置|核心配置|基础配置|配置未完整携带|好友|载入配置/);
        const bar = await sheet.locator(".share-preview__actions").boundingBox();
        const copy = await sheet.locator(".share-preview__primary").boundingBox();
        assert.ok(bar && copy && copy.width >= bar.width - 1, "单个复制按钮应占满操作行");
      }
      await tap("复制战果");
      await find(/未能自动复制/).waitFor();
      const text = active().locator(".qd-fallback textarea");
      assert.match(await text.inputValue(), /抓挠 · 27 伤害 · 满血 6\.3% · 428 → 401 HP · 余 401 HP/);
      assert.equal(await text.evaluate((el) => getComputedStyle(el).userSelect), "text");
      await snapshot("03-manual-copy");
      await open();
      await incrementAttack();
      await find("+1层").waitFor();
      await tap("工具");
      await find("工具箱").waitFor();
      assert.doesNotMatch(await active().locator(".tools-sheet").innerText(), /对局码|对战码/);
      await snapshot("03-tools");
      await storageNotice();
    } else {
      await incrementAttack();
      await snapshot("04-stage");
      for (let i = 0; i < 3; i++) {
        await open();
        await showStages();
        await find("+1层").waitFor();
      }
      await snapshot("05-restart");
      await tool("队伍");
      const copy = active().locator(".sq-import .sq-btn").filter({ hasText:"出招 · 左侧" });
      assert.match(await copy.innerText(), /迪莫/);
      await copy.tap();
      await find("移出队伍").waitFor();
      await snapshot("05-member");
      await active().locator(".sq-head.sq-actions .sq-btn").filter({ hasText: "管理" }).tap();
      const menu = page.locator(".dimina-action-sheet.show");
      await menu.waitFor();
      await snapshot("05-menu");
      await menu.getByText("重命名", {exact:true}).tap();
      await active().locator("input:visible").first().fill("回归配队");
      await tap("保存");
      await back();
      await open();
      await tool("队伍");
      await find(/回归配队/).waitFor();
      await snapshot("06-squad-restored");
      await back();
      await tool("技能检索");
      await active().locator("input:visible").first().fill("抓挠");
      await find("查精灵").waitFor();
      await snapshot("07-skill-search");
      await back();
      await tool("电鹿斩杀线");
      await find("接先发补刀").waitFor();
      await snapshot("08-deer");
      await tap("接先发补刀");
      await snapshot("09-deer-changed");
      assert.notEqual(steps.at(-2).text, steps.at(-1).text);
      await back();
      await tool("种族值试算");
      await find("试算伤害").waitFor();
      await checkTitle("种族值试算");
      await snapshot("10-trial");
      await back();
      await tool("平衡调整回顾");
      await checkTitle("平衡回顾");
      await snapshot("11-balance");
      await back();
      await tool("速度线排行");
      await find("查档位").waitFor();
      await snapshot("12-ranking");
      await tap("查档位");
      await find("种族速度档位").waitFor();
      await checkTitle("速度总览", ".ab-head");
      await snapshot("13-speed");
      await backToCalculator();
      await active().locator(".rail-side:visible").first().tap();
      await tap("培养分析 ›");
      // The default matchup has six maxed stats. Enter the three-slot
      // allocation draft before asking for legal durability builds.
      await find("开始分配").waitFor();
      await checkTitle("能力分析", ".ab-head");
      await tap("开始分配");
      await find("耐久方案").waitFor();
      await snapshot("14-analysis");
      await backToCalculator();
      await tool("配置库");
      await page.getByText("配置库", {exact:true}).first().waitFor();
      await tap("导入");
      await snapshot("15-import");
    }
    assert.deepEqual(errors, []);
    assert.deepEqual(blocked, []);
  } finally {
    const result = {width, height, steps, resources: [...resources], errors, blocked};
    writeFileSync(join(receipts, "report-" + width + ".json"), JSON.stringify(result, null, 2) + "\n");
    await ctx.close();
  }
  async function backToCalculator() {
    for (let n = 0; n < 3; n++) {
      if (new URL(page.url()).searchParams.get("page") === "pages/index/index") break;
      await page.touchscreen.tap(22, 73);
      await page.waitForTimeout(650);
    }
    await find("工具").waitFor();
    if (await active().locator(".parameter-sheet__done:visible").count()) await tap("应用到本场");
    if (await active().getByText("关闭", {exact:true}).first().isVisible()) await tap("关闭");
  }
}
try {
  browser = await chromium.launch({headless:true});
  await run(320, 700);
  await run(390, 844);
} finally {
  await browser?.close();
  server.close();
}
