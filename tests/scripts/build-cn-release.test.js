import { afterEach, describe, expect, test } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import { brotliDecompressSync } from "node:zlib";
import path from "node:path";
import { buildCnRelease, buildCnWithPreview, copyCnRelease } from "../../scripts/build-cn-release.mjs";
import { buildPreviewRelease, requireInside } from "../../scripts/build-preview-release.mjs";
import { cnSeasonAdapter } from "../../scripts/cn-season.mjs";
import { configurePreview } from "../../scripts/season-preview.mjs";

const pin = "2f968be798e4c25182aa7144e176778ebbe1655a";
const temporaryParent = realpathSync(os.tmpdir());
const roots = [];
const put = (root, name, content = "") => {
  const filename = path.join(root, name);
  mkdirSync(path.dirname(filename), { recursive: true });
  writeFileSync(filename, content, "utf8");
};
const runtimeFor = label => JSON.stringify({ meta: { seasonId: label === "S6" ? "S6" : "S5" }, label });
function artifact(source, base = "/", label = "S5") {
  for (const entry of ["index.html", "dianlu/index.html"]) {
    put(source, "dist/client/" + entry, `<head><script src="${base}assets/app.js"></script></head>`);
  }
  put(source, "dist/client/assets/app.js", label);
  put(source, "dist/client/data/runtime.json", runtimeFor(label));
  put(source, "dist/client/sw.js", "old source SW");
  put(source, "dist/client/sitemap.xml", "old CN-only sitemap");
}
function fixture() {
  const root = mkdtempSync(path.join(temporaryParent, "roco-cn-build-test-"));
  roots.push(root);
  put(root, "config/preview-release.json", JSON.stringify({ schemaVersion: 1, sourceRevision: pin }));
  put(root, "node_modules/vite/bin/vite.js");
  put(root, "public/sw.js", "current release SW");
  put(root, "public/sitemap.xml", "current CN and Global sitemap");
  artifact(root, "/", "old root");
  return root;
}
afterEach(() => {
  function removeLinks(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const filename = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) unlinkSync(filename);
      else if (entry.isDirectory()) removeLinks(filename);
    }
  }
  for (const root of roots.splice(0)) {
    requireInside(temporaryParent, realpathSync(root));
    removeLinks(root);
    rmSync(root, { recursive: true, force: false });
  }
});

describe("pinned CN root release assembly", () => {
  test("only a complete retirement notice replaces the tool in the formal worker", () => {
    const root = fixture();
    const source = path.join(root, "output/cn-source-fixture");
    artifact(source, "/", "S6");
    expect(() => copyCnRelease(root, source)).toThrow("does not match the formal CN season");
    put(root, "config/preview-release.json", JSON.stringify({ schemaVersion: 1, sourceRevision: pin, seasonId: "S6" }));
    expect(() => copyCnRelease(root, source)).toThrow("Encounter artifact");
    const tool = "dist/client/tools/s5-nature/";
    const notice = '<meta name="roco-encounter" content="retired"><h1>奇遇性格计算已下线</h1>';
    put(root, "public/sw.js", 'const CACHE_NAME = "v1";\nconst RETIRED_ENCOUNTER_HTML = "";');
    put(source, tool + "index.html", notice);
    put(source, tool + "manual.html", notice);
    put(source, tool + "web-startup.mjs", "old");
    expect(() => copyCnRelease(root, source)).toThrow("stale tool resources");
    expect(readFileSync(path.join(root, "dist/client/data/runtime.json"), "utf8")).toBe(runtimeFor("old root"));
    unlinkSync(path.join(source, tool + "web-startup.mjs"));
    const target = copyCnRelease(root, source);
    expect(readFileSync(path.join(target, "sw.js"), "utf8")).toContain(JSON.stringify(notice));
    expect(readFileSync(path.join(target, "sw.js"), "utf8")).toContain('const CACHE_NAME = "v1-s6";');
  });

  test("formal S6 is explicit and cannot replace S5 with a mismatched catalog or duplicate preview", () => {
    const root = fixture();
    expect(cnSeasonAdapter({}).seasonId).toBe("S5");
    expect(() => cnSeasonAdapter({ seasonId: "S7" })).toThrow("Unsupported formal CN season");
    expect(() => cnSeasonAdapter({ seasonId: null })).toThrow("Unsupported formal CN season");
    put(root, "config/preview-release.json", JSON.stringify({ schemaVersion: 1, sourceRevision: pin, seasonId: "S6" }));
    const run = (_command, args, options) => {
      if (args[1] !== "build") return 0;
      expect(args.slice(1)).toEqual(["build", "--config", "config/vite.cn.s6.config.mjs", "--mode", "cn"]);
      artifact(options.cwd);
      return 0;
    };
    expect(() => buildCnRelease({ root, run })).toThrow("does not match the formal CN season S6");
    put(root, "edgeone.json", JSON.stringify({ headers: [] }, null, 2));
    configurePreview(root, "S6", pin);
    const source = path.join(root, "output/other-cn");
    artifact(source, "/", "S6");
    expect(() => copyCnRelease(root, source)).toThrow("Disable the S6 preview");
    expect(readFileSync(path.join(root, "dist/client/data/runtime.json"), "utf8")).toBe(runtimeFor("old root"));
  });

  test("refreshes only dist/client, removes stale outputs, and keeps the release tree's service worker", () => {
    const root = fixture();
    const source = path.join(root, "output/cn-source-fixture");
    artifact(source);
    put(root, "dist/client/pre/stale.html", "old preview");
    const catalog = { skills: [{ name: "水弹枪", power: 80 }] };
    put(source, "dist/client/tools/s5-nature/data/catalog.json", JSON.stringify(catalog, null, 2));
    put(root, "dist/client/assets/stale.js", "old asset");
    put(root, "dist/keep.txt", "unrelated output");
    put(root, "public/plugins/wild-spirit-detector/index.html", "CN Web plugin page");
    put(root, "public/plugins/wild-spirit-detector/style.css", "CN Web plugin styles");
    expect(copyCnRelease(root, source)).toBe(path.join(root, "dist/client"));
    expect(readFileSync(path.join(root, "dist/client/data/runtime.json"), "utf8")).toBe(runtimeFor("S5"));
    expect(brotliDecompressSync(readFileSync(path.join(root, "dist/client/data/runtime.br"))).toString()).toBe(runtimeFor("S5"));
    const files = path.join(root, "dist/client/tools/s5-nature/data");
    expect(readFileSync(path.join(files, "catalog.json"), "utf8")).toBe(JSON.stringify(catalog));
    expect(JSON.parse(brotliDecompressSync(readFileSync(path.join(files, "catalog.br"))))).toEqual(catalog);
    expect(readFileSync(path.join(source, "dist/client/tools/s5-nature/data/catalog.json"), "utf8")).toBe(JSON.stringify(catalog, null, 2));
    expect(readFileSync(path.join(root, "dist/client/index.html"), "utf8")).toContain('name="roco-runtime-br"');
    expect(readFileSync(path.join(root, "dist/client/sw.js"), "utf8")).toBe("current release SW");
    expect(readFileSync(path.join(source, "dist/client/sw.js"), "utf8")).toBe("old source SW");
    expect(readFileSync(path.join(root, "dist/client/sitemap.xml"), "utf8")).toBe("current CN and Global sitemap");
    expect(readFileSync(path.join(source, "dist/client/sitemap.xml"), "utf8")).toBe("old CN-only sitemap");
    expect(readFileSync(path.join(root, "dist/keep.txt"), "utf8")).toBe("unrelated output");
    expect(readFileSync(path.join(root, "dist/client/plugins/wild-spirit-detector/index.html"), "utf8")).toBe("CN Web plugin page");
    expect(readFileSync(path.join(root, "dist/client/plugins/wild-spirit-detector/style.css"), "utf8")).toBe("CN Web plugin styles");
    expect(existsSync(path.join(source, "dist/client/plugins"))).toBe(false);
    expect(existsSync(path.join(root, "dist/client/pre"))).toBe(false);
    expect(existsSync(path.join(root, "dist/client/assets/stale.js"))).toBe(false);
  });

  test("rejects a dirty checkout or missing source outside the output boundary", () => {
    const root = fixture();
    expect(() => copyCnRelease(root, path.join(root, "dirty-checkout"))).toThrow("escapes");
    expect(() => copyCnRelease(root, path.join(root, "output/missing"))).toThrow("missing");
    expect(readFileSync(path.join(root, "dist/client/data/runtime.json"), "utf8")).toBe(runtimeFor("old root"));
  });

  test("incomplete artifacts and a missing release SW preserve the previous build", () => {
    const root = fixture();
    const source = path.join(root, "output/cn-source-fixture");
    put(source, "dist/client/index.html", '<script src="/assets/app.js"></script>');
    expect(() => copyCnRelease(root, source)).toThrow("incomplete");
    artifact(source);
    unlinkSync(path.join(root, "public/sw.js"));
    expect(() => copyCnRelease(root, source)).toThrow("service worker is missing");
    put(root, "public/sw.js", "current release SW");
    unlinkSync(path.join(root, "public/sitemap.xml"));
    expect(() => copyCnRelease(root, source)).toThrow("sitemap is missing");
    expect(readFileSync(path.join(root, "dist/client/data/runtime.json"), "utf8")).toBe(runtimeFor("old root"));
  });

  test("wrong-base and already assembled artifacts cannot become the formal root", () => {
    const root = fixture();
    const source = path.join(root, "output/cn-source-fixture");
    artifact(source, "/pre/");
    expect(() => copyCnRelease(root, source)).toThrow("root /assets/");
    artifact(source);
    put(source, "dist/client/pre/index.html", "nested preview");
    expect(() => copyCnRelease(root, source)).toThrow("assembled preview");
    expect(readFileSync(path.join(root, "dist/client/data/runtime.json"), "utf8")).toBe(runtimeFor("old root"));
  });

  test.each(["source-parent", "artifact-child", "destination-parent", "destination", "plugins-directory", "plugins-child"])("rejects %s junctions without following or deleting their target", (location) => {
    const root = fixture();
    const source = path.join(root, "output/cn-source-fixture");
    artifact(source);
    const external = path.join(root, "untouched");
    artifact(external, "/", "preserve me");
    const linkType = process.platform === "win32" ? "junction" : "dir";
    if (location === "source-parent") {
      // Replace only a verified fixture output before creating the deliberately unsafe parent.
      const childDist = requireInside(source, path.join(source, "dist"));
      rmSync(childDist, { recursive: true });
      symlinkSync(path.join(external, "dist"), childDist, linkType);
    } else if (location === "artifact-child") {
      symlinkSync(path.join(external, "dist/client/assets"), path.join(source, "dist/client/linked-assets"), linkType);
    } else if (location.startsWith("plugins-")) {
      const target = path.join(root, "public/plugins", location === "plugins-child" ? "linked" : "");
      mkdirSync(path.dirname(target), { recursive: true });
      symlinkSync(path.join(external, "dist/client/assets"), target, linkType);
    } else {
      const relative = location === "destination" ? "dist/client" : "dist";
      const target = requireInside(root, path.join(root, relative));
      rmSync(target, { recursive: true });
      symlinkSync(path.join(external, relative), target, linkType);
    }
    expect(() => copyCnRelease(root, source)).toThrow(/link/u);
    expect(readFileSync(path.join(external, "dist/client/data/runtime.json"), "utf8")).toBe(runtimeFor("preserve me"));
  });

  test("refuses an unknown existing destination and supports an initially absent build", () => {
    const root = fixture();
    const source = path.join(root, "output/cn-source-fixture");
    artifact(source);
    unlinkSync(path.join(root, "dist/client/data/runtime.json"));
    put(root, "dist/client/keep.txt", "unrecognized material");
    expect(() => copyCnRelease(root, source)).toThrow("unrecognized");
    expect(readFileSync(path.join(root, "dist/client/keep.txt"), "utf8")).toBe("unrecognized material");
    const target = requireInside(root, path.join(root, "dist/client"));
    rmSync(target, { recursive: true });
    expect(copyCnRelease(root, source)).toBe(target);
    expect(readFileSync(path.join(target, "data/runtime.json"), "utf8")).toBe(runtimeFor("S5"));
  });

  test("CN and /pre export the same pin and build data before their isolated Vite modes", () => {
    const root = fixture();
    put(root, "public/plugins/wild-spirit-detector/index.html", "CN Web plugin page");
    const calls = [];
    const run = (command, args, options) => {
      calls.push({ command, args, cwd: options.cwd });
      if (args.includes("config/vite.cn.config.mjs")) artifact(options.cwd);
      if (args.includes("config/vite.preview.config.mjs")) artifact(options.cwd, "/pre/");
      return 0;
    };
    const cn = buildCnRelease({ root, run });
    const pre = buildPreviewRelease({ root, run });
    expect(cn.sourceRevision).toBe(pin);
    expect(pre.sourceRevision).toBe(cn.sourceRevision);
    expect(cn.source).not.toBe(pre.source);
    expect(calls.filter(({ args }) => args[0] === "archive").map(({ args }) => args.at(-1))).toEqual([pin, pin]);
    expect(calls.map(({ args }) => args[0])).toEqual(Array(2).fill([
      "cat-file", "archive", "-xf", "scripts/runtime-snapshot.mjs", "scripts/build-skill-query-data.mjs",
      path.join(root, "node_modules/vite/bin/vite.js"),
    ]).flat());
    expect(calls.filter(({ args }) => args[1] === "build").map(({ args }) => args.slice(1))).toEqual([
      ["build", "--config", "config/vite.cn.config.mjs", "--mode", "cn"],
      ["build", "--config", "config/vite.preview.config.mjs", "--mode", "pre"],
    ]);
    expect(existsSync(path.join(root, "dist/client/pre/index.html"))).toBe(true);
    expect(readFileSync(path.join(root, "dist/client/plugins/wild-spirit-detector/index.html"), "utf8")).toBe("CN Web plugin page");
    expect(existsSync(path.join(root, "dist/client/pre/plugins"))).toBe(false);
    expect(readFileSync(path.join(root, "dist/client/sw.js"), "utf8")).toBe("current release SW");
  });

  test("closed preview reuses the verified archive but rebuilds isolated URLs after the CN budget", () => {
    const root = fixture();
    const steps = [];
    const pre = buildCnWithPreview({ root, run(command, args, options) {
      steps.push(args[1] === "build" ? args.at(-1) : args[0]);
      if (args.at(-1) === "cn") artifact(options.cwd, "/", "CN data");
      if (args.at(-1) === "pre") artifact(options.cwd, "/pre/", "PRE data");
      return 0;
    } });
    expect(steps).toEqual(["cat-file", "archive", "-xf", "scripts/runtime-snapshot.mjs",
      "scripts/build-skill-query-data.mjs", "cn", "scripts/minify-service-worker.mjs",
      "scripts/verify-performance-budget.mjs", "pre"]);
    expect(readFileSync(path.join(root, "dist/client/data/runtime.json"), "utf8")).toBe(runtimeFor("CN data"));
    expect(readFileSync(path.join(pre.target, "data/runtime.json"), "utf8")).toBe(runtimeFor("PRE data"));
  });

  test("a child build failure leaves formal root unchanged", () => {
    const root = fixture();
    const run = (_command, args) => {
      if (args.includes("config/vite.cn.config.mjs")) throw new Error("CN build failed");
      return 0;
    };
    expect(() => buildCnRelease({ root, run })).toThrow("CN build failed");
    expect(readFileSync(path.join(root, "dist/client/data/runtime.json"), "utf8")).toBe(runtimeFor("old root"));
  });

  test("release gates precede CN build, minification and budget; final asset checks follow /pre and global assembly", () => {
    const scripts = JSON.parse(readFileSync(path.resolve("package.json"), "utf8")).scripts;
    expect(scripts.build.split(" && ")).toEqual([
      "npm run acceptance:verify", "npm run data:runtime", "npm run data:verify-bindings -- --web-only",
      "node scripts/build-cn-release.mjs --with-preview", "node scripts/build-global-release.mjs", "node scripts/stamp-image-cache.mjs", "npm run web:verify-artifact",
    ]);
  });
});
