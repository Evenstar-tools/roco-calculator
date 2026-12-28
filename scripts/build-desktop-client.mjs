import { copyFileSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildCnWithPreview } from "./build-cn-release.mjs";
import { buildGlobalRelease } from "./build-global-release.mjs";
import { execute, requireInside, requirePlainTree } from "./build-preview-release.mjs";
import { readDesktopRelease, verifyDesktopApp } from "./desktop-release.mjs";
import { prepareDesktopClient } from "./desktop-skill-icons.mjs";
import { stampImageCache } from "./stamp-image-cache.mjs";
import { verifyWebArtifact } from "./verify-web-artifact.mjs";

function outputDirectory(root, name) {
  const directory = path.join(root, name);
  mkdirSync(directory, { recursive: true });
  if (lstatSync(directory).isSymbolicLink()) throw new Error("Linked desktop output: " + directory);
  return requireInside(root, realpathSync(directory));
}

// 复用国服组装流程。临时目录只接收桌面指针，没有独立抢先频道，也不继承网页插件。
export function createDesktopWorkspace(root) {
  const pin = readDesktopRelease(root);
  const work = mkdtempSync(path.join(outputDirectory(root, "output"), "windows-"));
  for (const dir of ["config", "public", "scripts"]) mkdirSync(path.join(work, dir));
  writeFileSync(path.join(work, "config/preview-release.json"), JSON.stringify(pin), "utf8");
  for (const file of ["config/global-release.json", "public/sw.js", "public/sitemap.xml",
    "scripts/minify-service-worker.mjs", "scripts/verify-performance-budget.mjs"]) {
    copyFileSync(path.join(root, file), path.join(work, file));
  }
  return work;
}

export function buildDesktopClient(root = process.cwd()) {
  root = realpathSync(root);
  const pin = readDesktopRelease(root);
  const work = createDesktopWorkspace(root);
  symlinkSync(path.join(root, "node_modules"), path.join(work, "node_modules"),
    process.platform === "win32" ? "junction" : "dir");
  // git archive 必须在仓库根执行，否则 Git 仅导出当前子目录。
  const run = (command, args, options) =>
    execute(command, args, command === "git" ? { ...options, cwd: root } : options);
  buildCnWithPreview({ root: work, run });
  const global = buildGlobalRelease({ root: work, run });
  const web = path.join(work, "dist/client");
  stampImageCache(web);
  const verified = verifyWebArtifact({ distRoot: web, formalSeason: pin.seasonId });
  console.log("Desktop client checked", verified.entries, "entries,", verified.checked, "resources");

  const dist = outputDirectory(root, "dist");
  const app = path.join(dist, "desktop");
  const next = mkdtempSync(path.join(dist, "desktop-"));
  outputDirectory(root, "release");
  const client = prepareDesktopClient(root, web);
  mkdirSync(path.join(next, "dist"));
  renameSync(client, path.join(next, "dist/client"));
  cpSync(path.join(root, "desktop"), path.join(next, "desktop"), { recursive: true });
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  writeFileSync(path.join(next, "package.json"), JSON.stringify({
    name: pkg.name, main: pkg.main, version: pin.version,
    desktopRelease: { cn: pin.sourceRevision, global: global.sourceRevision },
  }), "utf8");
  verifyDesktopApp(root, next);
  if (lstatSync(app, { throwIfNoEntry: false })) {
    requirePlainTree(app);
    const previous = JSON.parse(readFileSync(path.join(app, "package.json"), "utf8"));
    if (!previous.desktopRelease || previous.name !== pkg.name) throw new Error("Unexpected dist/desktop");
    rmSync(app, { recursive: true });
  }
  renameSync(next, app);
  console.log("Windows", pin.version, pin.seasonId, pin.sourceRevision, app);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  buildDesktopClient();
}
