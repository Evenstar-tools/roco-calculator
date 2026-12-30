import { spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { zipSync } from "fflate";
import { preparePreviewSource, readPreviewReleasePin, requireInside, requirePlainTree } from "./build-preview-release.mjs";
import { prepareDesktopClient } from "./desktop-skill-icons.mjs";
import { previewChannel } from "./season-preview.mjs";
import { adaptToyDocuments, adaptToySource } from "./toy-adapter.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// Publishing guide whitelist; fail locally instead of silently losing runtime files.
const TOY_EXTENSIONS = new Set(".html .htm .css .js .json .wasm .data .md .csv .tsv .png .jpg .jpeg .gif .svg .webp .ico .woff2 .woff .ttf .eot .mp3 .wav .ogg .m4a .mp4 .webm .atlas .ani .part .nani .unityweb".split(" "));

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Toy build command failed: ${command} (exit ${result.status})`);
}

export function createToyZip(directory, target) {
  requirePlainTree(directory);
  const files = {};
  let totalBytes = 0;
  function visit(current) {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) visit(file);
      else {
        if (!TOY_EXTENSIONS.has(path.extname(file).toLowerCase())) throw new Error("Unsupported Toy file extension: " + file);
        const bytes = readFileSync(file);
        totalBytes += bytes.byteLength;
        files[path.relative(directory, file).replaceAll("\\", "/")] = bytes;
      }
    }
  }
  visit(directory);
  if (!files["index.html"] || files["index.html"].length > 1_000_000) throw new Error("Toy entry must be index.html, at most 1 MB");
  if (totalBytes > 50_000_000) throw new Error("Toy unpacked content exceeds the default 50 MB limit");
  const zip = zipSync(files, { level: 6 });
  if (zip.byteLength > 50_000_000) throw new Error("Toy ZIP exceeds the default 50 MB limit");
  writeFileSync(target, zip);
  return { totalBytes, zipBytes: zip.byteLength };
}

// Use the formal CN data only once its own S6 channel has taken over.
export function readToyChannel(root) {
  const formal = readPreviewReleasePin(root);
  const preview = previewChannel(root);
  if (formal.seasonId === "S6") {
    if (preview?.seasonId === "S6") throw new Error("Disable the S6 preview before formal cutover");
    return { ...formal, mode: "cn", name: "formal", pinFile: "config/preview-release.json" };
  }
  if ((formal.seasonId ?? "S5") !== "S5" || preview?.seasonId !== "S6") {
    throw new Error("No active CN S6 channel for Toy");
  }
  return { ...preview, mode: "pre", name: "preview" };
}

export function buildToyRelease({ root = ROOT } = {}) {
  root = realpathSync(root);
  const channel = readToyChannel(root);
  const { sourceRevision, source } = preparePreviewSource({ root, mode: channel.mode, pinFile: channel.pinFile });
  adaptToySource(source, { formal: channel.name === "formal" });
  run(process.execPath, ["scripts/runtime-snapshot.mjs", "data/snapshots/current.json", "public/data/runtime.json", "public/assets/spirits/manifest.json"], source);
  run(process.execPath, ["scripts/build-skill-query-data.mjs"], source);
  run(process.execPath, [path.join(root, "node_modules/vite/bin/vite.js"), "build", "--config", "config/vite.toy.config.mjs", "--mode", channel.mode], source);
  return packageToyRelease({ root, source, sourceRevision, mode: channel.mode });
}

// The archive produced by Vite contains remote skill icons. Stage the same
// reviewed local PNG and WebP icons as desktop, leaving the skill data and rules intact.
export function packageToyRelease({ root = ROOT, source, sourceRevision, mode }) {
  root = realpathSync(root);
  source = requireInside(path.join(root, "output"), realpathSync(source));
  const channel = readToyChannel(root);
  if (channel.mode !== mode || channel.sourceRevision !== sourceRevision) throw new Error("S6 source changed");
  const { version } = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const artifact = path.join(source, "dist/client");
  requirePlainTree(artifact);
  // No offline installer, old channels or host-specific web metadata in a Toy.
  for (const name of ["sw.js", "robots.txt", "sitemap.xml", "seo-guide.css", "plugins",
    "manifest.webmanifest", "manifest-global-en.webmanifest", "manifest-global-ja.webmanifest", "manifest-global-zh-CN.webmanifest",
    "assets/downloads", "data/global"]) {
    const target = requireInside(artifact, path.join(artifact, name));
    if (!existsSync(target)) continue;
    if (lstatSync(target).isDirectory()) requirePlainTree(target);
    rmSync(target, { recursive: true });
  }
  adaptToyDocuments(artifact);
  const { meta } = JSON.parse(readFileSync(path.join(artifact, "data/runtime.json"), "utf8"));
  if (meta?.seasonId !== channel.seasonId || (meta.serverId ?? "cn") !== "cn") {
    throw new Error("Toy runtime does not match CN S6");
  }
  const target = requireInside(root, path.join(root, "dist/toy"));
  const dist = path.dirname(target);
  if (existsSync(dist) && (lstatSync(dist).isSymbolicLink() || realpathSync(dist) !== dist)) {
    throw new Error("Toy output parent cannot be a link");
  }
  if (existsSync(target)) {
    requirePlainTree(target);
    const receipt = path.join(target, "toy-build-info.json");
    if (!existsSync(receipt) || JSON.parse(readFileSync(receipt, "utf8")).platform !== "bilibili-toy") {
      throw new Error("Refusing to replace an unrecognized dist/toy directory");
    }
    rmSync(target, { recursive: true });
  }
  mkdirSync(path.dirname(target), { recursive: true });
  const localized = prepareDesktopClient(source);
  requirePlainTree(localized);
  cpSync(localized, target, { recursive: true });
  writeFileSync(path.join(target, "toy-build-info.json"), JSON.stringify({ platform: "bilibili-toy", version, sourceRevision, server: "cn", seasonId: channel.seasonId, channel: channel.name }, null, 2) + "\n", "utf8");
  const zip = path.join(root, `dist/roco-calculator-toy-cn-s6-${channel.name}-${version}.zip`);
  const sizes = createToyZip(target, zip);
  const result = { version, sourceRevision, source, target, zip, ...sizes };
  writeFileSync(path.join(root, "output/toy-build.json"), JSON.stringify(result, null, 2) + "\n", "utf8");
  console.log(JSON.stringify(result, null, 2));
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { buildToyRelease(); }
  catch (error) { console.error("Toy release failed: " + error.message); process.exitCode = 1; }
}
