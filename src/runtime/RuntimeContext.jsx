import { createContext, useContext } from "react";
import { getServerRelease } from "../domain/server-environment.js";
import { IS_PREVIEW_BUILD, IS_S5_CN_BUILD, IS_S6_CATALOG } from "./preview-channel.js";

function runtimeRelease(serverId) {
  const release = getServerRelease(serverId);
  // Preserve the saved calculation contract; this identifies the current reviewed catalog.
  if (serverId !== "cn" || !IS_S5_CN_BUILD) return release;
  if (!IS_S6_CATALOG) return { ...release, seasonId: "S5", seasonLabel: "S5「圣龙宝藏」" };
  return { ...release, seasonId: "S6", seasonLabel: "S6「共绘祈愿」" + (IS_PREVIEW_BUILD ? "抢先体验" : "") };
}

const RuntimeContext = createContext({ serverId: "cn", locale: "zh-CN", release: runtimeRelease("cn") });

export function RuntimeProvider({ serverId = "cn", locale = "zh-CN", onLocaleChange, onServerChange, onShareConflict, shareRequestId = 0, seasonThemeId, seasonPreview = false, seasonThemePreference = "default", onSeasonThemeChange, children }) {
  return <RuntimeContext.Provider value={{ serverId, locale, release: runtimeRelease(serverId), onLocaleChange, onServerChange, onShareConflict, shareRequestId, seasonThemeId, seasonPreview, seasonThemePreference, onSeasonThemeChange }}>
    {children}
  </RuntimeContext.Provider>;
}

export function useRuntime() { return useContext(RuntimeContext); }
