export const IS_PREVIEW_BUILD = import.meta.env.MODE === "pre";
export const IS_S5_CN_BUILD = IS_PREVIEW_BUILD || import.meta.env.MODE === "cn";
export const IS_S6_FORMAL = import.meta.env.MODE === "cn" && import.meta.env.ROCO_CN_SEASON === "S6";
export const IS_S6_CATALOG = IS_PREVIEW_BUILD || IS_S6_FORMAL;

export function previewRoute(path = "/") {
  return IS_PREVIEW_BUILD ? `/pre${path === "/" ? "/" : path}` : path;
}

export function unprefixedRoute(path) {
  return IS_PREVIEW_BUILD ? path.replace(/^\/pre(?:view)?(?=\/|$)/u, "") || "/" : path;
}
