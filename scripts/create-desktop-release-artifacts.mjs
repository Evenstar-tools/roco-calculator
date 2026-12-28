import path from "node:path";
import { readDesktopRelease } from "./desktop-release.mjs";
import { createDesktopReleaseAssets } from "./desktop-release-assets.mjs";

const projectRoot = process.cwd();
const { version } = readDesktopRelease(projectRoot);
const sourcePath = path.join(projectRoot, "release", `洛克计算器-${version}.exe`);
const outputDirectory = path.join(projectRoot, "installers", `v${version}`);
const result = await createDesktopReleaseAssets({
  outputDirectory,
  sourcePath,
  version,
});

console.log(result.versionedPath);
console.log(result.checksumPath);
