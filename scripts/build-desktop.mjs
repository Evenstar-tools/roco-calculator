import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { desktopBuilderConfig, verifyDesktopApp } from "./desktop-release.mjs";
import { verifyDesktopSkillIcons } from "./desktop-skill-icons.mjs";
import {
  verifyPackagedBundle,
  verifySourceBundle,
} from "./verify-package-branding.mjs";

const projectRoot = process.cwd();
const builderCli = path.join(
  projectRoot,
  "node_modules",
  "electron-builder",
  "out",
  "cli",
  "cli.js",
);
const outputDirectory = path.join(projectRoot, "release");
const extractedElectron = path.join(outputDirectory, "win-unpacked.tmp");
const electronVersion = JSON.parse(
  readFileSync(path.join(projectRoot, "node_modules", "electron", "package.json"), "utf8"),
).version;

const { version, clientRoot } = verifyDesktopApp(projectRoot);
verifySourceBundle(projectRoot, clientRoot);
verifyDesktopSkillIcons(clientRoot);
const buildConfig = JSON.parse(readFileSync(path.join(projectRoot, "package.json"), "utf8")).build;
const configPath = path.join(outputDirectory, "desktop-builder.json");
writeFileSync(configPath, JSON.stringify(desktopBuilderConfig(buildConfig, { version, clientRoot })), "utf8");

function runBuilder(argumentsList) {
  const result = spawnSync(process.execPath, [builderCli, ...argumentsList], {
    cwd: projectRoot,
    env: process.env,
    stdio: "inherit",
  });
  if (result.status === 0) verifyPackagedBundle(projectRoot, { clientRoot, version });
  return result.status ?? 1;
}

const baseArguments = ["--win", "nsis", "--config", configPath];
function isReusableElectron(directory) {
  const versionPath = path.join(directory, "version");
  if (
    !existsSync(path.join(directory, "electron.exe")) ||
    !existsSync(path.join(directory, "resources.pak")) ||
    !existsSync(versionPath)
  ) {
    return false;
  }
  return readFileSync(versionPath, "utf8").trim() === electronVersion;
}

const hasReusableElectron = isReusableElectron(extractedElectron);

if (hasReusableElectron) {
  const status = runBuilder([
      ...baseArguments,
      `--config.electronDist=${extractedElectron}`,
      `--config.directories.output=${outputDirectory}`,
    ]);
  process.exit(status);
}

const initialStatus = runBuilder(baseArguments);
if (initialStatus === 0) process.exit(0);

const extractionCompleted = isReusableElectron(extractedElectron);
if (!extractionCompleted) process.exit(initialStatus);

const retryStatus = runBuilder([
    ...baseArguments,
    `--config.electronDist=${extractedElectron}`,
    `--config.directories.output=${outputDirectory}`,
  ]);
process.exit(retryStatus);
