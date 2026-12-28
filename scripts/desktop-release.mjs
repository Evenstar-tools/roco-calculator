import { readFileSync } from "node:fs";
import path from "node:path";
import { readPreviewReleasePin, requirePlainTree } from "./build-preview-release.mjs";
import { readGlobalReleasePin } from "./build-global-release.mjs";
import { assertCnSeason } from "./cn-season.mjs";

export function readDesktopRelease(root) {
  const pin = readPreviewReleasePin(root, "config/desktop-release.json");
  if (pin.seasonId !== "S6" || !/^\d+\.\d+\.\d+$/u.test(pin.version)) {
    throw new Error("Invalid Windows version or season in config/desktop-release.json");
  }
  return pin;
}

// -Prebuilt 只接受独立构建产生的桌面应用，不能退回到网页的 dist/client。
export function verifyDesktopApp(root, app = path.join(root, "dist/desktop")) {
  const pin = readDesktopRelease(root);
  const global = readGlobalReleasePin(root);
  requirePlainTree(app);
  const read = file => JSON.parse(readFileSync(path.join(app, file), "utf8"));
  const { version, desktopRelease } = read("package.json");
  if (version !== pin.version || desktopRelease?.cn !== pin.sourceRevision ||
      desktopRelease?.global !== global.sourceRevision) {
    throw new Error("Desktop sources or version changed. Run npm run build:desktop");
  }
  let catalog;
  for (const prefix of ["", "pre/"]) {
    const snapshot = read("dist/client/" + prefix + "data/runtime.json");
    assertCnSeason(snapshot, pin);
    catalog ??= snapshot.meta.catalogVersion;
    if (!catalog || snapshot.meta.catalogVersion !== catalog) throw new Error("Desktop catalogs do not match");
  }
  const { meta } = read("dist/client/global-assets/data/global-runtime.json");
  if (meta.serverId !== "global" || meta.id !== global.dataVersion) {
    throw new Error("Desktop global catalog does not match config/global-release.json");
  }
  return { version, clientRoot: path.join(app, "dist/client") };
}

export function desktopBuilderConfig(base, { version, clientRoot }) {
  return {
    ...base,
    extraMetadata: { ...base.extraMetadata, version },
    extraResources: [{ from: clientRoot, to: "client" }],
  };
}
