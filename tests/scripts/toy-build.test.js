// @vitest-environment node
import { afterEach, describe, expect, test } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { toyPageBase, toyResourceBase } from "../../platforms/toy/runtime/toy-location.js";
import { adaptToyDocuments } from "../../scripts/toy-adapter.mjs";
import { configurePreview } from "../../scripts/season-preview.mjs";
import { createToyZip, readToyChannel } from "../../scripts/build-toy-release.mjs";

const fixtures = [];
function fixture() {
  const directory = mkdtempSync(path.join(os.tmpdir(), "roco-toy-"));
  fixtures.push(directory);
  return directory;
}
function put(root, file, text) {
  const filename = path.join(root, file);
  mkdirSync(path.dirname(filename), { recursive: true });
  writeFileSync(filename, text, "utf8");
}
afterEach(() => {
  for (const directory of fixtures.splice(0)) {
    if (!path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep)) throw new Error("Invalid fixture cleanup");
    rmSync(directory, { recursive: true });
  }
});

describe("Toy subpath deployment regressions", () => {
  test("uses the active S6 channel and fails closed on missing or duplicate sources", () => {
    const root = fixture();
    const revision = "a".repeat(40);
    const preview = "b".repeat(40);
    const writePin = (file, seasonId, sourceRevision) => {
      put(root, "config/" + file, JSON.stringify({ schemaVersion: 1, seasonId, sourceRevision }));
    };
    put(root, "edgeone.json", JSON.stringify({ redirects: [], rewrites: [] }, null, 2));
    writePin("preview-release.json", undefined, revision);
    configurePreview(root, "S6", preview);
    expect(readToyChannel(root)).toMatchObject({
      mode: "pre", name: "preview", pinFile: "config/season-preview.json", sourceRevision: preview,
    });
    writePin("preview-release.json", "S6", revision);
    expect(() => readToyChannel(root)).toThrow("Disable the S6 preview");
    configurePreview(root, "S6", null);
    expect(readToyChannel(root)).toMatchObject({
      mode: "cn", name: "formal", pinFile: "config/preview-release.json", sourceRevision: revision,
    });
    writePin("preview-release.json", "S5", revision);
    configurePreview(root, "S6", null);
    expect(() => readToyChannel(root)).toThrow("No active CN S6 channel");
  });

  test("keeps nested entry navigation in its Toy, independently of the CDN asset host", () => {
    expect(toyPageBase("https://www.bilibili.com/toy/roco-test_v1/dianlu/index.html?tool=deer#state"))
      .toBe("https://www.bilibili.com/toy/roco-test_v1/");
    expect(toyPageBase("https://www.bilibili.com/toy/another-slug/index.html#state"))
      .toBe("https://www.bilibili.com/toy/another-slug/");
    expect(toyResourceBase("https://cdn.example/toy-content/version/assets/main-abc.js"))
      .toBe("https://cdn.example/toy-content/version/");
  });

  test("converts public tool modules and root resources to uploadable subpath references", () => {
    const root = fixture();
    put(root, "index.html", '<script src="/assets/main.js"></script>');
    put(root, "tools/s5-nature/index.html", '<a href="/">返回</a><script type="module" src="./web-startup.mjs"></script><img src="/assets/icon.png">');
    put(root, "tools/s5-nature/web-startup.mjs", 'import { start } from "./ui.mjs"; start();');
    put(root, "tools/s5-nature/ui.mjs", 'export function start() {}');
    put(root, "tools/s5-nature/data/catalog.json", '{"imageUrl":"/assets/spirit.png"}');
    adaptToyDocuments(root);
    expect(readFileSync(path.join(root, "index.html"), "utf8")).toContain('src="./assets/main.js"');
    expect(readFileSync(path.join(root, "tools/s5-nature/index.html"), "utf8"))
      .toBe('<a href="../../index.html">返回</a><script type="module" src="./web-startup.js"></script><img src="../../assets/icon.png">');
    expect(readFileSync(path.join(root, "tools/s5-nature/web-startup.js"), "utf8"))
      .toContain('from "./ui.js"');
    expect(readFileSync(path.join(root, "tools/s5-nature/data/catalog.json"), "utf8"))
      .toContain('"imageUrl":"../../assets/spirit.png"');
  });

  test("ZIP puts index.html at its root and refuses files that Toy would filter out", () => {
    const directory = fixture();
    const content = path.join(directory, "content");
    put(content, "index.html", "<!doctype html><p>Toy</p>");
    put(content, "assets/main.js", "export const ready=true;");
    const zip = path.join(directory, "toy.zip");
    createToyZip(content, zip);
    const unpacked = unzipSync(readFileSync(zip));
    expect(strFromU8(unpacked["index.html"])).toContain("<p>Toy</p>");
    expect(Object.keys(unpacked).sort()).toEqual(["assets/main.js", "index.html"]);
    put(content, "server.php", "<?php");
    expect(() => createToyZip(content, zip)).toThrow("Unsupported Toy file extension");
  });

  test("checks the decompressed entry size before packaging", () => {
    const directory = fixture();
    const content = path.join(directory, "content");
    put(content, "index.html", "x".repeat(1_000_001));
    expect(() => createToyZip(content, path.join(directory, "toy.zip"))).toThrow("at most 1 MB");
  });
});
