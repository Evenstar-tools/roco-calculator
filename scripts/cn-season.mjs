// 正式入口、CLI 和一致性检查共用同一份映射。老版本的正式指针没有 seasonId。
// 赛季与源码版本分开指定，同一个候选提交也能继续构建 S5。
export function cnSeasonAdapter({ seasonId = "S5" } = {}) {
  if (seasonId === "S5") return {
    seasonId, viteConfig: "config/vite.cn.config.mjs", module: "scripts/s5-bwiki-runtime.mjs",
    snapshot: "buildS5BwikiSnapshot", runtime: "buildS5BwikiRuntime",
  };
  if (seasonId === "S6") return {
    seasonId, viteConfig: "config/vite.cn.s6.config.mjs", module: "scripts/s6-announcement.mjs",
    snapshot: "buildS6Snapshot", runtime: "buildS6Runtime",
  };
  throw new Error("Unsupported formal CN season: " + String(seasonId));
}

export function assertCnSeason(data, adapter) {
  if (data?.meta?.seasonId !== adapter.seasonId || (data?.meta?.serverId ?? data?.serverId ?? "cn") !== "cn") {
    throw new Error("Catalog does not match the formal CN season " + adapter.seasonId);
  }
}
