import { cpSync, existsSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PLATFORM = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../platforms/toy");

/** Only edit the disposable pinned archive; stop if an upstream seam has changed. */
export function adaptToySource(source, { formal = false } = {}) {
  function edit(filename, transform) {
    const target = path.join(source, filename);
    const before = readFileSync(target, "utf8");
    const newline = before.includes("\r\n") ? "\r\n" : "\n";
    let text = before.replaceAll("\r\n", "\n");
    const replace = (from, to, expected = 1) => {
      const count = text.split(from).length - 1;
      if (count !== expected) throw new Error(`Toy adapter drift: ${filename}: expected ${expected} matches, got ${count}: ${from.slice(0, 85)}`);
      text = text.replaceAll(from, to);
    };
    transform(replace, () => text);
    writeFileSync(target, text.replaceAll("\n", newline), "utf8");
  }
  for (const name of ["toy-location.js", "preview-channel.js", "browser-entry.js", "ToyLink.jsx"]) {
    cpSync(path.join(PLATFORM, "runtime", name), path.join(source, "src/runtime", name));
  }
  cpSync(path.join(PLATFORM, "vite.toy.config.mjs"), path.join(source, "config/vite.toy.config.mjs"));
  edit("src/runtime/public-resource-url.js", (replace) => {
    replace('/** Resolve public files', 'import { TOY_RESOURCE_BASE } from "./toy-location.js";\n\n/** Resolve public files');
    replace('import.meta.env?.BASE_URL ?? "/"', "TOY_RESOURCE_BASE", 2);
  });
  edit("src/main.jsx", (replace) => {
    replace('import { observeVisitedAssets } from "./runtime/cache-visited-assets.js";\n', "");
    replace(`const isDesktopApp = window.location.protocol === "app:";

if ("serviceWorker" in navigator && import.meta.env.PROD && !isDesktopApp && !IS_PREVIEW_BUILD) {
  const cacheVisitedAssets = observeVisitedAssets(navigator.serviceWorker);
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then(cacheVisitedAssets).catch(() => {
      // 离线缓存失败不阻断计算器主流程。
    });
  });
}`, "// Toy owns its host and cache policy; this build never registers a worker.");
  });
  edit("src/runtime/WebEntry.jsx", (replace) => {
    replace('if (!isDesktop && !IS_PREVIEW_BUILD) {', 'if (false) { // Toy has no PWA manifest.');
    replace('isDesktop ? undefined : () => navigate("global", globalLocale)', "undefined", 2);
  });
  edit("src/runtime/IncomingShareNotice.jsx", (replace) => {
    replace('  const copy = getShareFeedback(locale);', '  if (targetServer === "global") return <section className="entry-share-notice" role="alert"><p>当前 Toy 仅支持国服，请使用国服配置。</p><button type="button" onClick={onCancel}>返回计算器</button></section>;\n  const copy = getShareFeedback(locale);');
  });
  edit("src/data/product-links.js", (replace) => {
    replace('export const WEBSITE_URL = "https://rococalc.top/";', 'import { TOY_PAGE_BASE } from "../runtime/toy-location.js";\nexport const WEBSITE_URL = new URL("index.html", TOY_PAGE_BASE).href;');
  });
  edit("src/hooks/useShareFlow.js", (replace) => {
    replace('`${WEBSITE_URL.replace(/\\/$/, "")}${routeFor(serverId, locale)}${hash}`', '`${WEBSITE_URL}${hash}`');
  });
  edit("src/components/Toolbox.jsx", (replace) => {
    replace('const showReturnEntry = serverId === "cn" && IS_PREVIEW_BUILD;', 'const showReturnEntry = false;');
  });
  edit("src/components/WorkspaceOverlays.jsx", (replace, get) => {
    replace('{runtime.serverId === "global" && <button type="button" onClick={() => { menuActions.onShare?.(); menuActions.onClose?.(); }}>{t("分享当前配置")}</button>}',
      '<button type="button" onClick={() => { menuActions.onShare?.(); menuActions.onClose?.(); }}>{t("分享当前配置")}</button>');
    const start = get().indexOf('          <a\n            aria-label={t("查看使用说明书');
    const end = get().indexOf('          >{t("获取应用")}</button>', start);
    if (start < 0 || end < 0) throw new Error("Toy adapter drift: platform menu entries are missing");
    replace(get().slice(start, end + '          >{t("获取应用")}</button>'.length), "");
  });
  edit("src/components/WhatsNewDialog.jsx", (replace, get) => {
    const start = get().indexOf('        <a\n          aria-label={t("查看使用说明书');
    const end = get().indexOf("        </a>", start);
    if (start < 0 || end < 0) throw new Error("Toy adapter drift: manual entry is missing");
    replace(get().slice(start, end + "        </a>".length), "");
  });
  edit("src/components/DataSourceDialog.jsx", (replace, get) => {
    replace('import { useLocale }', 'import { ToyLink } from "../runtime/ToyLink.jsx";\nimport { useLocale }');
    replace("<a ", "<ToyLink ", (get().match(/<a /gu) ?? []).length);
    replace("<a\n", "<ToyLink\n", (get().match(/<a\n/gu) ?? []).length);
    replace("</a>", "</ToyLink>", (get().match(/<\/a>/gu) ?? []).length);
  });
  edit("src/components/TeamExchange.jsx", (replace) => {
    replace('        <input ref={imageInputRef} hidden type="file" accept="image/png,image/jpeg,image/webp" aria-label={t("上传配队图")} onChange={uploadImage} />\n', "");
    replace('          <button type="button" disabled={decodingImage} onClick={() => imageInputRef.current?.click()}>{t("上传配队图")}</button>\n', "");
    replace('        <p className="team-exchange__note">{t("支持带二维码的 PNG、JPG、WebP 图片（最大 10 MB），在本机识别。")}</p>\n', "");
  });
  edit("src/seo/page-metadata.js", (replace) => {
    replace('  setMeta(targetDocument, "name", "description", metadata.description);', "");
    replace('  const canonical = uniqueHeadElement(targetDocument, \'link[rel="canonical"]\', "link");\n  canonical.setAttribute("rel", "canonical");\n  canonical.setAttribute("href", metadata.canonical);', "");
  });
  edit("src/runtime/encounter-retired.html", (replace) => {
    replace('href="/cn/"', 'href="../../index.html"');
  });
  if (formal) {
    for (const file of ["pre/index.html", "pre/dianlu/index.html"]) {
      edit(file, replace => replace("S6 抢先体验</title>", "S6 共绘祈愿</title>"));
    }
  }
  edit("pre/main.jsx", (replace, get) => {
    const start = get().indexOf("function showError()");
    const end = get().indexOf("  installPreviewStorage();", start);
    if (start < 0 || end < 0) throw new Error("Toy adapter drift: S6 preview entry changed");
    replace(get().slice(start, end), `function showError() {
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.textContent = "S6 加载失败，请刷新重试。";
  document.getElementById("root").replaceChildren(message);
}

try {
`);
  });
  // Existing Toy sessions must survive promotion from the preview channel.
  edit("src/runtime/preview-storage.js", (replace) => {
    replace("抢先体验存储隔离失败，请返回正式版", "无法读取本机存档，请检查存储权限后重试");
    replace('const PREFIX = "rock-calculator.preview.s5.";', 'const PREFIX = "rock-calculator.toy.preview.s6.";');
  });
}

/** Fix public HTML/CSS too: Vite only rewrites references in its own entry graph. */
export function adaptToyDocuments(directory) {
  function visit(current) {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const filename = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw new Error("Toy artifact cannot contain links");
      if (entry.isDirectory()) { visit(filename); continue; }
      if (!/\.(?:html|css|m?js|json)$/u.test(filename)) continue;
      const before = readFileSync(filename, "utf8");
      const relative = (value) => {
        const target = value === "/" ? "/index.html" : value;
        const result = path.posix.relative(path.relative(directory, path.dirname(filename)).replaceAll("\\", "/"), target.slice(1));
        return result.startsWith(".") ? result : "./" + result;
      };
      let text = before;
      if (path.relative(directory, filename).replaceAll("\\", "/").startsWith("tools/s5-nature/")) {
        // The standalone tool also consumes image URLs in JSON and JS templates.
        // Those URLs resolve against its document, rather than the module directory.
        text = text.replace(/(["'`])\/assets(?=[/"'`])/gu, "$1../../assets");
      }
      if (/\.(?:html|css)$/u.test(filename)) text = text.replace(/((?:src|href)=["'])(\/(?!\/)[^"']*)(["'])/gu, (_, begin, url, end) => begin + relative(url) + end)
        .replace(/(url\(\s*["']?)(\/(?!\/)[^)'"\s]+)(["']?\s*\))/gu, (_, begin, url, end) => begin + relative(url) + end);
      // Toy's upload whitelist includes .js, not .mjs. Retain ES module semantics.
      if (/\.(?:html|m?js)$/u.test(filename)) text = text.replace(/\.mjs\b/gu, ".js");
      if (filename.endsWith(".html")) text = text.replace(/\s*<link\b[^>]*rel="(?:manifest|canonical)"[^>]*>/gu, "")
        .replace(/\s*<meta\b[^>]*name="google-site-verification"[^>]*>/gu, "");
      if (text !== before) writeFileSync(filename, text, "utf8");
      if (filename.endsWith(".mjs")) {
        const renamed = filename.slice(0, -4) + ".js";
        if (existsSync(renamed)) throw new Error("Toy module rename collision: " + renamed);
        renameSync(filename, renamed);
      }
    }
  }
  visit(directory);
}
