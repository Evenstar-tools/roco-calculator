import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const pinFile = "config/season-preview.json";
const paths = ["/pre", "/pre/", "/pre/index.html"];
const isChannel = row => paths.includes(row.source) || row.source === "/preview";
const routes = active => active
  ? [{ source: "/pre", destination: "/pre/", statusCode: 302 },
    { source: "/preview", destination: "/preview/", statusCode: 302 }]
  : paths.map(source => ({ source, destination: "/", statusCode: 301 }));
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
  const actual = JSON.parse(read(path.join(root, "edgeone.json"))).redirects.filter(isChannel);
  const expected = routes(Boolean(pin.sourceRevision));
  if (actual.length !== expected.length || expected.some(rule => !actual.some(row =>
    row.source === rule.source && row.destination === rule.destination && row.statusCode === rule.statusCode))) {
    throw new Error("EdgeOne redirects disagree with season-preview.json");
  }
  return pin.sourceRevision ? { ...pin, pinFile } : null;
}

export function configurePreview(root, seasonId, sourceRevision) {
  const pin = { schemaVersion: 1, seasonId, sourceRevision };
  validate(pin);
  const filename = path.join(root, "edgeone.json");
  const raw = read(filename);
  const { redirects } = JSON.parse(raw);
  const next = [...routes(Boolean(sourceRevision)), ...redirects.filter(row => !isChannel(row))];
  const format = rows => JSON.stringify({ redirects: rows }, null, 2).slice(1, -2);
  if (!raw.includes(format(redirects))) throw new Error("Unexpected EdgeOne redirects layout");
  writeFileSync(filename, raw.replace(format(redirects), () => format(next)), "utf8");
  writeFileSync(path.join(root, pinFile), JSON.stringify(pin, null, 2) + "\n", "utf8");
  return previewChannel(root);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [, , seasonId, revision] = process.argv;
  if (process.argv.length !== 4) throw new Error("Usage: npm run season:preview -- S6 <full-revision|off>");
  console.log(configurePreview(process.cwd(), seasonId, revision === "off" ? null : revision) ?? "Preview disabled");
}
