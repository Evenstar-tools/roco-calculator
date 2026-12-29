// Read-only preflight for an unpacked handoff, including after binding.
// The debug ZIP intentionally has no app identity and is not an import root.
import { readFileSync, readdirSync, lstatSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import path from "node:path";
import {
  assertModernProject, readProjectConfiguration,
} from "./node_modules/qdmp-cli/utils/projectConfig.js";

const cwd = process.argv[2] && path.resolve(process.argv[2]);
if (!cwd) throw new Error("请指定 roco-qdmp 工程根目录");
assertModernProject(cwd);
const project = readProjectConfiguration({ cwd, requireIdentity: false });
const { frontendDir, frontend, master, config } = project;
if (project.projectRoot !== cwd || !master || master.loader !== "EMP" ||
    frontend.loader !== "EMP" || !isDeepStrictEqual(frontend, config)) {
  throw new Error("工程根目录或公开配置不一致，请核对 qdmp-config.json 与 frontend/qdmp.json");
}
const bound = Boolean(master.appId);
if (bound) readProjectConfiguration({cwd});
else if (master.appId !== "" || frontend.appId !== "") throw new Error("请明确保留未绑定的空 appId");

const read = (file) => JSON.parse(readFileSync(path.join(frontendDir, file), "utf8"));
const manifest = read("package.json");
const lock = read("package-lock.json");
const root = lock.packages[""];
if (root.version !== manifest.version ||
    !["dependencies", "devDependencies"].every((key) => isDeepStrictEqual(root[key], manifest[key]))) {
  throw new Error("前端版本或依赖与锁文件不一致");
}
if (/file:|\b[A-Z]:[\\/]|\/Users\/|\/home\/|_authToken|_password/i.test(JSON.stringify(lock))) {
  throw new Error("锁文件包含环境路径或私有字段");
}
for (const [key, item] of Object.entries(lock.packages)) {
  if (!key) continue;
  const url = item.resolved && new URL(item.resolved);
  if (item.link || !url || url.origin !== "https://registry.npmjs.org" ||
      url.username || url.password || url.search || url.hash) {
    throw new Error("发现本机链接、非公开源或带参数的依赖地址");
  }
}
// A build performed under a worktree could otherwise pick up undeclared
// dependencies from an ancestor's node_modules. Check literal module paths.
const declared = new Set([...Object.keys(manifest.dependencies), ...Object.keys(manifest.devDependencies)]);
function checkItem(file, scanImports, info = lstatSync(file)) {
  if (info.isSymbolicLink()) throw new Error("移交内容不能依赖目录链接");
  if (info.isDirectory()) {
    for (const item of readdirSync(file, {withFileTypes:true})) {
      checkItem(path.join(file, item.name), scanImports, item);
    }
  } else if (scanImports && /\.[cm]?[jt]sx?$/.test(file)) {
    const source = readFileSync(file, "utf8");
    for (const [, spec] of source.matchAll(/\b(?:from\s*|(?:import|require)\s*\(?\s*)["']([^"'\r\n]+)["']/g)) {
      if (spec.startsWith(".")) {
        const target = path.resolve(path.dirname(file), spec);
        if (!target.startsWith(frontendDir + path.sep)) throw new Error("源码引用超出前端目录");
      } else {
        const dep = spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/");
        if (!declared.has(dep)) throw new Error("发现未声明的依赖，请检查 " + path.relative(frontendDir, file));
      }
    }
  }
}
for (const name of ["src", "config", "dist/emp", "package.json", "package-lock.json"]) {
  checkItem(path.join(frontendDir, name), name === "src" || name === "config");
}
console.log(JSON.stringify({version:manifest.version, loader:config.loader, bound, registry:"registry.npmjs.org"}));
