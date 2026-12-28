import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { createDesktopWorkspace } from "../../scripts/build-desktop-client.mjs";
import { desktopBuilderConfig, readDesktopRelease, verifyDesktopApp } from "../../scripts/desktop-release.mjs";
import { readPreviewReleasePin } from "../../scripts/build-preview-release.mjs";
import { previewChannel } from "../../scripts/season-preview.mjs";

const pin = { schemaVersion: 1, version: "9.8.7", seasonId: "S6", sourceRevision: "6".repeat(40) };
const globalPin = { schemaVersion: 1, sourceRevision: "3".repeat(40), dataVersion: "global-s3" };

function fixture({ onTestFinished }) {
  const root = mkdtempSync(path.join(tmpdir(), "roco-windows-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const put = (file, data) => {
    const filename = path.join(root, file);
    mkdirSync(path.dirname(filename), { recursive: true });
    writeFileSync(filename, JSON.stringify(data));
  };
  put("config/desktop-release.json", pin);
  put("config/global-release.json", globalPin);
  return { root, put };
}

test("桌面独立使用 S6，保留网页正式、抢先及国际服配置", context => {
  const { root, put } = fixture(context);
  const web = { schemaVersion: 1, sourceRevision: "5".repeat(40) };
  const preview = { ...pin, sourceRevision: "7".repeat(40) };
  put("config/preview-release.json", web);
  put("config/season-preview.json", preview);
  put("dist/client/index.html", "S5");
  mkdirSync(path.join(root, "node_modules"));
  for (const file of ["public/sw.js", "public/sitemap.xml", "scripts/minify-service-worker.mjs",
    "scripts/verify-performance-budget.mjs"]) put(file, "");
  const work = createDesktopWorkspace(root);
  expect(readPreviewReleasePin(work)).toEqual(readDesktopRelease(root));
  expect(previewChannel(work)).toBeNull();
  expect(readPreviewReleasePin(work, "config/global-release.json")).toEqual(globalPin);
  expect(readPreviewReleasePin(root)).toEqual(web);
  expect(readPreviewReleasePin(root, "config/season-preview.json")).toEqual(preview);
  expect(readFileSync(path.join(root, "dist/client/index.html"), "utf8")).toBe('"S5"');
});

test("预构建校验版本和两服来源，拒绝混入旧图鉴或网页资源", context => {
  const { root, put } = fixture(context);
  const app = { version: pin.version, desktopRelease: { cn: pin.sourceRevision, global: globalPin.sourceRevision } };
  const cn = { meta: { seasonId: "S6", catalogVersion: "s6-current" } };
  const runtime = "dist/desktop/dist/client/data/runtime.json";
  const archive = "dist/desktop/dist/client/pre/data/runtime.json";
  const global = "dist/desktop/dist/client/global-assets/data/global-runtime.json";
  put("dist/desktop/package.json", app);
  put(runtime, cn);
  put(archive, cn);
  put(global, { meta: { serverId: "global", id: globalPin.dataVersion } });
  const original = { extraResources: [{ from: "dist/client", to: "client" }] };
  const config = desktopBuilderConfig(original, verifyDesktopApp(root));
  expect(config.extraMetadata.version).toBe(pin.version);
  expect(config.extraResources).toEqual([{ from: path.join(root, "dist/desktop/dist/client"), to: "client" }]);
  expect(original.extraResources[0].from).toBe("dist/client");
  put(runtime, { meta: { seasonId: "S5" } });
  expect(() => verifyDesktopApp(root)).toThrow("formal CN season S6");
  put(runtime, cn);
  put(archive, { meta: { seasonId: "S6", catalogVersion: "s6-older" } });
  expect(() => verifyDesktopApp(root)).toThrow("catalogs do not match");
  put(archive, cn);
  put(global, cn);
  expect(() => verifyDesktopApp(root)).toThrow("global catalog");
  put("dist/desktop/package.json", { ...app, version: "0.0.0" });
  expect(() => verifyDesktopApp(root)).toThrow("sources or version");
});
