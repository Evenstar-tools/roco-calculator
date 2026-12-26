import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { brotliCompressSync, constants } from "node:zlib";
import {
  buildPinnedClient, buildPreviewRelease, buildPreviewSource, copyPreviewRelease, execute, readPreviewReleasePin, requireInside, requirePlainTree,
} from "./build-preview-release.mjs";
import { previewChannel } from "./season-preview.mjs";
import { assertCnSeason, cnSeasonAdapter } from "./cn-season.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REQUIRED = ["index.html", "dianlu/index.html", "assets", "data/runtime.json"];

function requirePlainPath(root, target) {
  const absolute = requireInside(root, target);
  let current = root;
  for (const part of path.relative(root, absolute).split(path.sep)) {
    current = path.join(current, part);
    const stat = lstatSync(current, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink()) throw new Error("CN artifact path cannot contain links: " + current);
    if (stat && current !== absolute && !stat.isDirectory()) throw new Error("CN artifact parent is not a directory: " + current);
  }
  return absolute;
}

function requireCompleteArtifact(directory) {
  for (const entry of REQUIRED) {
    const stat = lstatSync(path.join(directory, entry), { throwIfNoEntry: false });
    if (!stat || (entry === "assets" ? !stat.isDirectory() : !stat.isFile())) {
      throw new Error("CN build is incomplete: missing or invalid " + entry);
    }
  }
}

function requireRootAssets(html, filename) {
  let references = 0;
  for (const tag of html.match(/<(?:script|link)\b[^>]*>/giu) ?? []) {
    const attributes = new Map([...tag.matchAll(/([\w-]+)\s*=\s*(["'])(.*?)\2/gu)].map((match) => [match[1].toLowerCase(), match[3]]));
    const script = /^<script\b/iu.test(tag);
    const reference = attributes.get(script ? "src" : "href");
    if (!reference) continue;
    const rel = (attributes.get("rel") ?? "").toLowerCase().split(/\s+/u);
    if (!script && !rel.some((value) => ["stylesheet", "modulepreload"].includes(value)) && !/\.(?:js|css)(?:[?#]|$)/u.test(reference)) continue;
    const url = new URL(reference, "https://cn-build.invalid");
    if (!reference.startsWith("/assets/") || !url.pathname.startsWith("/assets/") || /%2f|%5c|%2e/iu.test(reference)) {
      throw new Error("CN HTML must reference root /assets/: " + filename + " (" + reference + ")");
    }
    references += 1;
  }
  if (!references) throw new Error("CN HTML must reference root /assets/: " + filename);
}

/** Replace only the known build output, after validating the complete pinned artifact. */
export function copyCnRelease(root, sourceDirectory) {
  root = realpathSync(root);
  const output = requirePlainPath(root, path.join(root, "output"));
  const source = requireInside(output, sourceDirectory);
  if (!existsSync(source)) throw new Error("Pinned CN source directory is missing");
  requirePlainPath(root, source);
  requireInside(realpathSync(output), realpathSync(source));
  const childDist = requirePlainPath(source, path.join(source, "dist/client"));
  requireCompleteArtifact(childDist);
  requirePlainTree(childDist);
  if (["pre", "global-assets"].some((entry) => existsSync(path.join(childDist, entry)))) {
    throw new Error("CN build must not contain assembled preview or global output");
  }
  for (const filename of ["index.html", "dianlu/index.html"]) {
    requireRootAssets(readFileSync(path.join(childDist, filename), "utf8"), filename);
  }
  const serviceWorker = requirePlainPath(root, path.join(root, "public/sw.js"));
  if (!lstatSync(serviceWorker, { throwIfNoEntry: false })?.isFile()) throw new Error("Release service worker is missing");
  let worker = readFileSync(serviceWorker, "utf8");
  // Only the formal CN artifact controls the root worker. A preview must not retire the live tool.
  const encounterDir = path.join(childDist, "tools/s5-nature");
  const encounterIndex = path.join(encounterDir, "index.html");
  const encounter = existsSync(encounterIndex) ? readFileSync(encounterIndex, "utf8") : "";
  const runtime = readFileSync(path.join(childDist, "data/runtime.json"));
  const adapter = cnSeasonAdapter(readPreviewReleasePin(root));
  assertCnSeason(JSON.parse(runtime.toString("utf8")), adapter);
  const { seasonId } = adapter;
  const active = previewChannel(root);
  if (active?.seasonId === seasonId) throw new Error("Disable the " + seasonId + " preview before formal cutover");
  const retired = encounter.includes('<meta name="roco-encounter" content="retired">');
  if (!seasonId || retired !== (seasonId !== "S5")) {
    throw new Error("Encounter artifact does not match the formal CN season");
  }
  if (retired) {
    // S5 的离线运行数据不能混入 S6 首次启动，回退时也须分离。
    worker = worker.replace(/(const CACHE_NAME = "[^"]+)";/u, "$1-s6\";");
    const flag = 'const RETIRED_ENCOUNTER_HTML = "";';
    if (!worker.includes(flag) || readdirSync(encounterDir).length !== 2 ||
        readFileSync(path.join(encounterDir, "manual.html"), "utf8") !== encounter) {
      throw new Error("Incomplete encounter retirement artifact or stale tool resources");
    }
    worker = worker.replace(flag, () => "const RETIRED_ENCOUNTER_HTML = " + JSON.stringify(encounter) + ";");
  }
  // The sitemap describes the assembled CN + Global site, not the CN source pin.
  const sitemap = requirePlainPath(root, path.join(root, "public/sitemap.xml"));
  if (!lstatSync(sitemap, { throwIfNoEntry: false })?.isFile()) throw new Error("Release sitemap is missing");
  // Plugin introductions belong only to the formal CN Web assembly.
  const plugins = requirePlainPath(root, path.join(root, "public/plugins"));
  const hasPlugins = existsSync(plugins);
  if (hasPlugins) requirePlainTree(plugins);
  const target = requirePlainPath(root, path.join(root, "dist/client"));
  if (existsSync(target)) {
    requirePlainTree(target);
    try { requireCompleteArtifact(target); }
    catch { throw new Error("Refusing to replace an unrecognized dist/client directory"); }
    // Both lexical and resolved targets must remain the exact build directory.
    if (realpathSync(target) !== target) throw new Error("CN build destination resolves outside dist/client");
    rmSync(target, { recursive: true });
  }
  mkdirSync(path.dirname(target), { recursive: true });
  cpSync(childDist, target, { recursive: true, force: false, errorOnExist: true });
  const previewMeta = active ? '<meta name="roco-season-preview" content="' + active.seasonId + '">' : '';
  writeFileSync(path.join(target, "data/runtime.br"), brotliCompressSync(runtime, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
  }));
  for (const entry of ["index.html", "cn/index.html", "dianlu/index.html"]) {
    const filename = path.join(target, entry);
    if (!existsSync(filename)) continue;
    const html = readFileSync(filename, "utf8");
    writeFileSync(filename, html.replace("</head>", previewMeta + '<meta name="roco-runtime-br" content="/data/runtime.br"></head>'));
  }
  // Keep the original URL for direct visits and old clients. Only the assembled
  // website can advertise the Brotli variant to controlled S5 tool windows.
  const catalog = path.join(target, "tools/s5-nature/data/catalog.json");
  if (existsSync(catalog)) {
    const compact = JSON.stringify(JSON.parse(readFileSync(catalog, "utf8")));
    writeFileSync(catalog, compact, "utf8");
    writeFileSync(path.join(path.dirname(catalog), "catalog.br"), brotliCompressSync(compact, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11 },
    }));
    worker = worker.replace("const COMPRESSED_CATALOG = false;", "const COMPRESSED_CATALOG = true;");
  }
  const flag = "const PREVIEW_ACTIVE = false;";
  if (active && !worker.includes(flag)) throw new Error("Missing preview flag in service worker");
  writeFileSync(path.join(target, "sw.js"), active ? worker.replace(flag, "const PREVIEW_ACTIVE = true;") : worker, "utf8");
  cpSync(sitemap, path.join(target, "sitemap.xml"));
  if (hasPlugins) {
    cpSync(plugins, requirePlainPath(root, path.join(target, "plugins")), { recursive: true, force: false, errorOnExist: true });
  }
  return target;
}

export function buildCnRelease({ root = ROOT, run } = {}) {
  const { sourceRevision, source } = buildPreviewSource({ root, run, mode: "cn" });
  const target = copyCnRelease(root, source);
  console.log("CN source " + sourceRevision + " assembled at " + target);
  return { sourceRevision, source, target };
}

export function buildCnWithPreview({ root = ROOT, run = execute } = {}) {
  const cn = buildCnRelease({ root, run });
  // Preserve the CN-only budget gate before adding any other channel.
  run(process.execPath, ["scripts/minify-service-worker.mjs"], { cwd: root });
  run(process.execPath, ["scripts/verify-performance-budget.mjs"], { cwd: root });
  if (previewChannel(root)) return buildPreviewRelease({ root, run });

  // The retired preview archives the very same pin. The stable output has
  // already been copied, so only Vite needs to run again with the /pre/ base.
  buildPinnedClient(root, cn.source, "pre", run);
  return { ...cn, target: copyPreviewRelease(root, cn.source) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { process.argv.includes("--with-preview") ? buildCnWithPreview() : buildCnRelease(); }
  catch (error) {
    console.error("CN release failed: " + error.message);
    process.exitCode = 1;
  }
}
