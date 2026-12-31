import { spawnSync } from "node:child_process";
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  symlinkSync, writeFileSync,
} from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { bundleImages } from "../qdmp/assets.mjs";
import { packageDevelopment } from "../qdmp/package.mjs";
import { adaptControls, adaptShare } from "../qdmp/controls.mjs";
import { adaptTouchFeedback } from "../qdmp/feedback.mjs";
import { fileURLToPath } from "node:url";

const mini = fileURLToPath(new URL("../", import.meta.url));
const output = path.resolve(mini, "../output/qdmp");
const tools = path.join(mini, "qdmp/node_modules");
const cli = path.join(tools, "qdmp-cli");
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const json = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const manifest = read(path.join(mini, "package.json"));
const target = path.join(mini, "qdmp");
const parent = path.join(output, "tools");
mkdirSync(parent, {recursive: true});
if (!existsSync(path.join(cli, "utils/compileProject.js"))) {
  throw new Error("请先安装千岛独立工具依赖，见 miniapp/qdmp/README.md");
}
const project = mkdtempSync(path.join(parent, "roco-"));
const frontend = path.join(project, "frontend");
const dist = path.join(frontend, "dist");
const modules = path.join(frontend, "node_modules");
mkdirSync(modules, {recursive: true});
console.log("QDMP project", project);
const run = (script, args = []) => {
  const emp = path.basename(script) === "compileProject.js";
  const flags = emp ? ["--max-old-space-size=1024", "--single-threaded"] : ["--max-old-space-size=1536"];
  const result = spawnSync(process.execPath, [...flags, script, ...args], {
    cwd: frontend, stdio: "inherit", windowsHide: true,
    env: { ...process.env, NODE_ENV: "production", TARO_APP_ENABLE_DEVTOOLS: "0",
      GOMAXPROCS: "1", RAYON_NUM_THREADS: "1", UV_THREADPOOL_SIZE: "1",
      VITE_CJS_IGNORE_WARNING: "true", TARO_TELEMETRY_DISABLE: "1", QDMP_TELEMETRY: "off" },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error("千岛构建失败 " + path.basename(script) + " " + (result.signal ?? result.status));
};

// Only link libraries, never a shared cache, the root node_modules, or credentials.
for (const scope of new Set([...Object.keys(manifest.dependencies), ...Object.keys(manifest.devDependencies)]
  .map((name) => name.split("/")[0]))) {
  const src = path.join(mini, "node_modules", scope);
  if (existsSync(src)) symlinkSync(realpathSync(src), path.join(modules, scope), "junction");
}
// Resolve the plugin's peer dependencies from the app's own Taro version.
cpSync(path.join(tools, "taro-plugin-qd"), path.join(modules, "taro-plugin-qd"), {recursive: true});
cpSync(path.join(mini, "src"), path.join(frontend, "src"), {recursive: true});
cpSync(path.join(target, "config"), path.join(frontend, "config"), {recursive: true});
cpSync(path.join(target, "app.jsx"), path.join(frontend, "src/app.jsx"));
cpSync(path.join(target, "Ready.jsx"), path.join(frontend, "src/QdReady.jsx"));
cpSync(path.join(target, "storage.js"), path.join(frontend, "src/qdmp-storage.js"));
cpSync(path.join(target, "host.css"), path.join(frontend, "src/qd-host.css"));
const appConfigFile = path.join(frontend, "src/app.config.js");
const app = vm.runInNewContext(readFileSync(appConfigFile, "utf8").replace(/^export default /, ""),
  {defineAppConfig: (value) => value}, {timeout: 1000});
for (const page of [...app.pages, ...app.subPackages.flatMap(({root,pages}) => pages.map(p => root + "/" + p))]) {
  const file = path.join(frontend, "src", page + ".jsx");
  const body = readFileSync(file, "utf8");
  const entry = body.match(/^export default function (\w+)\(/m);
  if (!entry) throw new Error("请核对千岛页面初始化入口 " + page);
  const prefix = "../".repeat(page.split("/").length - 1);
  const header = 'import QdReady from "' + prefix + 'QdReady.jsx";\n';
  const wrapper = "\nexport default function QdPage(props) { return <QdReady><" + entry[1] +
    " {...props} /></QdReady>; }\n";
  writeFileSync(file, header + body.replace(entry[0], entry[0].replace("export default ", "")) + wrapper);
}
// EMP drops theme.json. Keep the real season colors as literal host values.
if (app.themeLocation) {
  const colors = read(path.join(frontend, "src/theme.json")).light;
  for (const [name, value] of Object.entries(app.window)) {
    if (value.startsWith("@")) {
      if (!colors[value.slice(1)]) throw new Error("千岛主题配置缺少 " + value);
      app.window[name] = colors[value.slice(1)];
    }
  }
  delete app.darkmode;
  delete app.themeLocation;
  app.window.navigationBarTitleText = "伤害计算";
  writeFileSync(appConfigFile, "export default defineAppConfig(" + JSON.stringify(app) + ");\n");
}
const homeConfig = path.join(frontend, "src/pages/index/index.config.js");
const home = vm.runInNewContext(readFileSync(homeConfig,"utf8").replace(/^export default /,""),
  {definePageConfig: (value) => value}, {timeout:1000});
home.navigationBarTitleText = "伤害计算";
writeFileSync(homeConfig, "export default definePageConfig(" + JSON.stringify(home) + ");\n");
await bundleImages(path.join(mini, ".."), path.join(frontend, "src"));
adaptControls(path.join(frontend, "src"));
adaptShare(path.join(frontend, "src"));
adaptTouchFeedback(path.join(frontend, "src"));
json(path.join(project, "qdmp-config.json"), {appId: "", loader: "EMP"});
json(path.join(frontend, "qdmp.json"), {appId: "", loader: "EMP"});
json(path.join(frontend, "project.config.json"), {projectname: "roco-calculator-qdmp", miniprogramRoot: "dist/"});
json(path.join(frontend, "package.json"), {
  ...manifest, name: "roco-calculator-qdmp",
  scripts: {build: "taro build --type weapp"},
  dependencies: {...manifest.dependencies, "taro-plugin-qd": "1.0.2"},
});
run(path.join(modules, "@tarojs/cli/bin/taro"), ["build", "--type", "weapp"]);
run(path.join(cli, "utils/compilerRuntime.js"));
run(path.join(cli, "utils/compileProject.js"), [path.join(dist, "emp"), dist]);
run(path.join(tools, "qdmp-devtools/bin/qdmp-devtools.cjs"),
  ["verify-build", "dist", "--emp", "--normal"]);
packageDevelopment(frontend);
