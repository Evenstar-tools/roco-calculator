import { TOY_PAGE_BASE } from "./toy-location.js";

export const IS_PREVIEW_BUILD = true;
export const IS_S5_CN_BUILD = true;
export const IS_S6_FORMAL = false;
export const IS_S6_CATALOG = IS_PREVIEW_BUILD || IS_S6_FORMAL;

export function previewRoute(path = "/") {
  const entry = path === "/" || path === "/cn/" ? "index.html"
    : path === "/dianlu/" ? "dianlu/index.html" : path.replace(/^\//u, "");
  return new URL(entry, TOY_PAGE_BASE).href;
}

export function unprefixedRoute(path) {
  const basePath = new URL(TOY_PAGE_BASE).pathname;
  const local = path.startsWith(basePath) ? "/" + path.slice(basePath.length) : path;
  return local.replace(/\/index\.html$/u, "/");
}
