import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const pinFile = "config/season-preview.json";
export const previewEntries = ["/pre", "/pre/", "/pre/index.html", "/preview", "/preview/", "/preview/index.html"];
const isChannel = row => previewEntries.includes(row.source);
// EdgeOne 的固定 302 目标会丢查询参数。别名直接读取同一份页面，由预览入口原地规范地址。
const routes = active => ({
  redirects: active ? [] : previewEntries.map(source => ({ source, destination: "/", statusCode: 302 })),
  rewrites: active ? previewEntries.filter(source => !["/pre/", "/pre/index.html"].includes(source))
    .map(source => ({ source, destination: "/pre/index.html" })) : [],
});
const read = filename => readFileSync(filename, "utf8");

function validate(pin) {
  if (pin.schemaVersion !== 1 || !/^S[1-9]\d*$/u.test(pin.seasonId) ||
      (pin.sourceRevision !== null && !/^[a-f0-9]{40}$/u.test(pin.sourceRevision))) {
    throw new Error("Invalid season preview pin");
  }
}

// Absence is supported for historical release trees. An inconsistent pair must fail closed.
export function previewChannel(root) {
  const filename = path.join(root, pinFile);
  if (!existsSync(filename)) return null;
  const pin = JSON.parse(read(filename));
  validate(pin);
  const config = JSON.parse(read(path.join(root, "edgeone.json")));
  for (const [key, expected] of Object.entries(routes(Boolean(pin.sourceRevision)))) {
    const actual = (config[key] ?? []).filter(isChannel);
    if (actual.length !== expected.length || expected.some(rule => !actual.some(row =>
      row.source === rule.source && row.destination === rule.destination && row.statusCode === rule.statusCode))) {
      throw new Error("EdgeOne " + key + " disagree with season-preview.json");
    }
  }
  return pin.sourceRevision ? { ...pin, pinFile } : null;
}

export function configurePreview(root, seasonId, sourceRevision) {
  const pin = { schemaVersion: 1, seasonId, sourceRevision };
  validate(pin);
  const filename = path.join(root, "edgeone.json");
  let raw = read(filename);
  const config = JSON.parse(raw);
  for (const [key, rules] of Object.entries(routes(Boolean(sourceRevision)))) {
    const next = [...rules, ...(config[key] ?? []).filter(row => !isChannel(row))];
    // Preserve unrelated configuration and the compact header entries.
    const format = rows => JSON.stringify({ [key]: rows }, null, 2).slice(2, -2);
    if (!config[key]) raw = raw.replace("{", () => "{\n" + format(next) + ",");
    else {
      if (!raw.includes(format(config[key]))) throw new Error("Unexpected EdgeOne " + key + " layout");
      raw = raw.replace(format(config[key]), () => format(next));
    }
  }
  writeFileSync(filename, raw, "utf8");
  writeFileSync(path.join(root, pinFile), JSON.stringify(pin, null, 2) + "\n", "utf8");
  return previewChannel(root);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [, , seasonId, revision] = process.argv;
  if (process.argv.length !== 4) throw new Error("Usage: npm run season:preview -- S6 <full-revision|off>");
  console.log(configurePreview(process.cwd(), seasonId, revision === "off" ? null : revision) ?? "Preview disabled");
}
