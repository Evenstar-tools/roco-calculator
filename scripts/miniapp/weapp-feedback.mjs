import { createRequire } from "node:module";
import { URL as NodeURL } from "node:url";

const postcss = createRequire(new NodeURL("../../miniapp/package.json", import.meta.url))("postcss");

// These palette tokens are private to WXSS. Rename definitions and references
// together across common.wxss, the main page and every subpackage. Never
// shorten runtime variables (keyboard, theme, inline styles) or selectors.
const palette = new Map([
  ["--border-neutral", "--rb"], ["--text-secondary", "--rs"],
  ["--text-primary", "--rt"], ["--surface-card", "--rc"],
  ["--surface-muted", "--rm"], ["--text-muted", "--ru"],
]);
const aliases = new Set(palette.values());
export function compactWxPalette(css) {
  const sheet = postcss.parse(css);
  sheet.walkDecls(decl => {
    if (aliases.has(decl.prop)) throw new Error("微信样式变量重名 " + decl.prop);
    decl.prop = palette.get(decl.prop) ?? decl.prop;
    if (decl.value.includes("var(")) {
      decl.value = decl.value.replace(/(var\(\s*)(--[\w-]+)/g,
        (match, prefix, key) => prefix + (palette.get(key) ?? key));
    }
  });
  return sheet.toString();
}

// Taro serializes the component's own values through xs.b. Change only its
// fallback for native buttons, leaving View, disabled and tap bindings alone.
export function nativeButtonTiming(wxml) {
  const buttons = wxml.match(/<button\s[^>]*>/g);
  if (buttons?.length !== 1) throw new Error("请核对微信原生 button 模板");
  const tag = buttons[0]
    .replace('hover-start-time="{{xs.b(i.p5,20)}}"', 'hover-start-time="{{xs.b(i.p5,0)}}"')
    .replace('hover-stay-time="{{xs.b(i.p6,70)}}"', 'hover-stay-time="{{xs.b(i.p6,60)}}"');
  if (!tag.includes('hover-start-time="{{xs.b(i.p5,0)}}"') ||
      !tag.includes('hover-stay-time="{{xs.b(i.p6,60)}}"')) {
    throw new Error("请核对微信原生 button 按压时序");
  }
  return wxml.replace(buttons[0], () => tag);
}

// Run before WXSS compression. Qiandao also compiles through Taro weapp, so
// sharing a .weapp.css file would change both platforms.
export function stationarySheets(wxss, conditions = "") {
  const root = postcss.parse(wxss);
  const sheets = [];
  root.walkDecls("animation", decl => {
    const name = decl.value.split(/\s+/)[0];
    if (name === "sheet-slide-up") sheets.push(decl.parent.selector);
    if (name === "sheet-slide-up" || name === "overlay-backdrop-fade") decl.remove();
  });
  if (!sheets.length && wxss.includes("@keyframes wx-sheet-in")) return wxss;
  if (!sheets.some(selector => selector.includes(".conditions-sheet")) ||
      !sheets.some(selector => selector.includes(".team-analysis"))) {
    throw new Error("请核对微信弹层入场样式");
  }
  root.walkAtRules("keyframes", rule => {
    if (["sheet-slide-up", "overlay-backdrop-fade"].includes(rule.params)) rule.remove();
  });
  root.append(`@keyframes wx-sheet-in { 0% { opacity: .88 } to { opacity: 1 } }
    @media (prefers-reduced-motion: no-preference) {
      ${sheets.join(",")} { animation: wx-sheet-in 100ms ease-out }
    }`);
  return root.toString() + "\n" + conditions;
}
