export const IS_PREVIEW_BUILD = import.meta.env.MODE === "pre";
export const IS_S5_CN_BUILD = IS_PREVIEW_BUILD || import.meta.env.MODE === "cn";
// The formal title follows the released catalog, even when the next season’s artwork is available.
export const CN_WEB_SEASON_LABEL = "S5「圣龙宝藏」";

export function previewRoute(path = "/") {
  return IS_PREVIEW_BUILD ? `/pre${path === "/" ? "/" : path}` : path;
}

export function unprefixedRoute(path) {
  return IS_PREVIEW_BUILD && /^\/pre(?:\/|$)/.test(path) ? path.slice(4) || "/" : path;
}
