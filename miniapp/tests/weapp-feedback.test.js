import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { nativeButtonTiming, stationarySheets } from "../../scripts/miniapp/weapp-feedback.mjs";

test("微信只改原生按钮的默认时间，保留显式值、禁用、手势与分享", () => {
  const template = '<view hover-start-time="{{xs.b(i.p2,50)}}">' +
    '<button disabled="{{i.p2}}" open-type="{{i.p11}}" bindtap="eh" ' +
    'hover-start-time="{{xs.b(i.p5,20)}}" hover-stay-time="{{xs.b(i.p6,70)}}"/></view>';
  const result = nativeButtonTiming(template);
  expect(result).toBe(template.replace("p5,20", "p5,0").replace("p6,70", "p6,60"));
  expect(nativeButtonTiming(result)).toBe(result);
  expect(() => nativeButtonTiming(template.replace("p6,70", "p9,70"))).toThrow(/按压时序/);
});

test("微信弹层入场不改变命中位置，减弱动效时不淡入", () => {
  const css = readFileSync("src/pages/index/styles/overlays.css", "utf8");
  const conditions = readFileSync("config/weapp-conditions.css", "utf8");
  const result = stationarySheets(css, conditions);
  expect(result).not.toMatch(/sheet-slide-up|overlay-backdrop-fade/);
  expect(result).toMatch(/@keyframes wx-sheet-in\s*\{[^@]*opacity: \.88[^@]*opacity: 1/);
  expect(result.split("@keyframes wx-sheet-in")[1].split("@media")[0]).not.toContain("transform");
  const motion = result.split("@media (prefers-reduced-motion: no-preference)")[1];
  for (const name of ["conditions-sheet", "parameter-sheet", "result-sheet", "settings-sheet", "skill-picker__sheet", "team-analysis"]) {
    expect(motion).toContain("." + name);
  }
  expect(motion).toContain("wx-sheet-in 100ms");
  expect(result.endsWith(conditions)).toBe(true);
  expect(stationarySheets(result, conditions)).toBe(result);
});
