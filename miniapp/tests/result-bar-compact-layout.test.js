import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const styles = (name) => readFileSync(path.resolve("src/pages/index/styles", `${name}.css`), "utf8");
const rule = (css, selector) => {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("}", start));
};

describe("手机结果栏与小字", () => {
  it("详情靠右跨两行，开启承伤时两键移到右上，结算独占下一行", () => {
    const css = styles("blind");
    expect(rule(css, ".page--compact-demo .result-bar")).toContain('"matchup action" "metrics action"');
    expect(rule(css, ".page--compact-demo .result-bar--compare")).toContain('"matchup action" "metrics metrics"');
    expect(rule(css, ".result-bar .dc-result-actions")).toContain("grid-area: action");
    expect(rule(styles("responsive"), ".result-bar .dc-result-actions .dc-entry")).toContain("flex: 0 0 auto");
  });

  it("手机计算区不再使用 10px 以下的文字", () => {
    expect(styles("compact-demo")).not.toMatch(/font-size: (?:8|9)px/);
    const css = styles("responsive");
    const meta = ".skill-slots--matrix .skill-picker__trigger .skill-picker__meta";
    expect(rule(css, meta)).toContain("font-size: 11px");
    expect(rule(css.slice(css.indexOf("@media (max-width: 359px) {")), meta)).toContain("font-size: 10px");
  });
});

describe("窄屏名字与小按钮", () => {
  it("窄屏把 NEW 与改动标记移出名字行", () => {
    const css = styles("responsive");
    const narrow = css.slice(css.indexOf("@media (max-width: 359px) {"));
    expect(narrow).toMatch(/\.combatant-card__name-row > \.entity-new-badge,\s*\.combatant-card__name-row > \.entity-change-hint \{\s*position: absolute;/);
    expect(styles("entity-change-hints")).toMatch(/\.entity-new-badge \{[^}]*font-size: 10px;/);
  });

  it("排行“重置”保持 44px 点击区域", () => {
    expect(styles("rankings")).toMatch(/\.ranking-summary \.ranking-action \{ min-width: 44px; min-height: 44px;/);
  });
});

describe("第三批：卡片留白、筛选与承伤范围", () => {
  it("对战卡片顶端对齐，交换按钮对齐卡片头部", () => {
    const duel = styles("duel");
    expect(duel).toMatch(/\.battle-workspace__duel \{[^}]*align-items: start;/);
    expect(duel).toMatch(/\.direction-switch \{[^}]*padding-top: calc\(\(var\(--duel-summary-height, 92px\) - var\(--touch-target\)\) \/ 2\);/);
  });

  it("筛选勾选整行、完成筛选用主按钮", () => {
    const rankings = styles("rankings");
    expect(rankings).toMatch(/\.ranking-more \.ranking-check \{[^}]*min-height: 44px;/);
    expect(rankings).toMatch(/\.ranking-more \.ranking-check__state \{[^}]*width: 18px; height: 18px;/);
    expect(rankings).toMatch(/\.ranking-sheet \.ranking-done \{[^}]*background: var\(--result\);/);
  });

  it("承伤范围未缩小时只描边", () => {
    expect(styles("damage-comparison")).toMatch(/\.dc-filters--all \.dc-button\.is-selected \{[^}]*background: transparent;/);
  });
});
