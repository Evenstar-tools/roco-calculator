import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { compactPng } from "./compact-weapp-png.mjs";
import { compactWxPalette, nativeButtonBorder, nativeButtonTiming, stationarySheets } from "./weapp-feedback.mjs";

const scriptRoot = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptRoot, "..", "..");
const miniappRoot = path.join(repositoryRoot, "miniapp");
const distRoot = path.join(miniappRoot, "dist");
const requireFromMiniapp = createRequire(path.join(miniappRoot, "package.json"));
const CleanCSS = requireFromMiniapp("clean-css");
const { minify: minifyJavaScript } = requireFromMiniapp("terser");

function walkFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolutePath = path.join(directory, entry.name);
    return entry.isDirectory() ? walkFiles(absolutePath) : [absolutePath];
  });
}

let savedBytes = 0;
for (const file of walkFiles(distRoot)) {
  const extension = path.extname(file).toLowerCase();
  if (extension === ".png") {
    const original = fs.readFileSync(file);
    const optimized = compactPng(original);
    if (optimized.length < original.length) {
      fs.writeFileSync(file, optimized);
      savedBytes += original.length - optimized.length;
    }
    continue;
  }
  const original = fs.readFileSync(file, "utf8");
  let optimized = original;

  if (extension === ".wxss") {
    // Taro rewrites tag selectors to .h5-button, but the squad template uses
    // native WeChat buttons. Preserve their tag specificity and the H5/EMP CSS.
    let styles = original;
    if (file === path.join(distRoot, "squad", "index.wxss")) {
      styles = original.replace(/(\.sq (?:\.sq-footer )?)\.h5-button\b/g, "$1button");
    } else if (file === path.join(distRoot, "pages", "index", "index.wxss")) {
      const conditions = fs.readFileSync(path.join(miniappRoot, "config", "weapp-conditions.css"), "utf8");
      styles = nativeButtonBorder(stationarySheets(original, conditions));
    }
    // Keep the tiny app.wxss import manifest intact. common.wxss still needs
    // the same palette names as every page that imports it.
    const compact = compactWxPalette(styles);
    const output = Buffer.byteLength(original) > 1024
      ? new CleanCSS({ level: 1, rebase: false, inline: ["none"] }).minify(compact)
      : { styles: compact, errors: [] };
    if (output.errors.length > 0) {
      throw new Error(`WXSS 压缩失败 ${file}: ${output.errors.join("; ")}`);
    }
    optimized = output.styles;
  } else if (extension === ".js" && Buffer.byteLength(original) > 1024) {
    const output = await minifyJavaScript(original, {
      compress: { passes: 2 },
      mangle: false,
      // 微信已启用 ES6，中文标识符等合法对象键无需额外的引号。
      format: { comments: false, ecma: 2015 },
    });
    if (!output.code) {
      throw new Error(`JavaScript 压缩失败 ${file}`);
    }
    optimized = output.code;
  } else if (extension === ".wxml") {
    optimized = original.replace(/>\s+</gu, "><").trim();
    if (file === path.join(distRoot, "base.wxml")) optimized = nativeButtonTiming(optimized);
  } else if (extension === ".json") {
    optimized = JSON.stringify(JSON.parse(original));
  }

  if (optimized === original) continue;
  fs.writeFileSync(file, optimized, "utf8");
  savedBytes += Buffer.byteLength(original) - Buffer.byteLength(optimized);
}

console.log(`微信产物压缩完成，减少 ${savedBytes} 字节。`);
