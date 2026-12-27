import { mergeConfig } from "vite";
import { fileURLToPath } from "node:url";
import base from "./vite.config.mjs";
import { s5PreviewPresetsPlugin } from "../scripts/s5-preview-presets.mjs";
import { cnProductionPruningPlugin } from "../scripts/cn-production-pruning.mjs";
import { s5BwikiRuntimePlugin } from "../scripts/s5-bwiki-runtime.mjs";

const local = path => fileURLToPath(new URL(path, import.meta.url));
// 正式入口始终用 cn 模式。赛季只由构建入口指定，不从前瞻开关、日期或主题推断。
export function createCnConfig({ seasonId, snapshotLoader, loadRuntime }) {
  const cn = mergeConfig(base, {
    mode: "cn",
    root: local("../"),
    publicDir: local("../public/"),
    base: "/",
    define: { "import.meta.env.ROCO_CN_SEASON": JSON.stringify(seasonId) },
    plugins: [{
      name: "cn-season-metadata",
      transformIndexHtml: html => html
        .replace(/国服 S\d+ 数据/gu, `国服 ${seasonId} 数据`)
        .replace(/content="洛克计算器 · S\d+"/gu, `content="洛克计算器 · ${seasonId}"`),
    }, s5PreviewPresetsPlugin({ snapshotLoader }), s5BwikiRuntimePlugin({ loadRuntime }),
      cnProductionPruningPlugin({ reviewedS5: true })],
    server: { warmup: { clientFiles: [] } },
    build: { target: "es2022", outDir: local("../dist/client/"), emptyOutDir: true },
  });
  cn.build.rollupOptions.input = {
    main: local("../index.html"), deer: local("../dianlu/index.html"), china: local("../cn/index.html"),
  };
  return cn;
}

export default createCnConfig({ seasonId: "S5" });
