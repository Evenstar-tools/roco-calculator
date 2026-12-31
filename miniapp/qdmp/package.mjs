import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { assertModernProject, readProjectConfiguration } from "./node_modules/qdmp-cli/utils/projectConfig.js";
import { createProjectPackage } from "./node_modules/qdmp-cli/utils/projectPackage.js";

// Use the pinned CLI's local packager without a login, version allocation
// or an invented application identity. No deploy/upload code is called.
export function packageDevelopment(frontend) {
  assertModernProject(frontend);
  const project = readProjectConfiguration({cwd: frontend, requireIdentity:false});
  if (project.appId || project.config.loader !== "EMP") throw new Error("仅支持未绑定的本地 EMP 工程");
  const bytes = createProjectPackage({...project, cwd:frontend}, {debug:true});
  if (bytes.length > 6_000_000) throw new Error("千岛压缩包超出 6 MB");
  const files = unzipSync(bytes);
  const read = (name) => Buffer.from(files[name]).toString("utf8");
  const config = JSON.parse(read("main/app-config.json"));
  const meta = JSON.parse(read("main/qdmp.json"));
  if (meta.appId || config.app.agent || config.app.themeLocation ||
      config.app.window.navigationBarTitleText !== "伤害计算") throw new Error("千岛导航或宿主配置异常");
  const paths = [];
  function check(root, pages, prefix = "") {
    const source = read(root + "/logic.js");
    if (/wx\.(?:cloud|base64ToArrayBuffer)\b|local-emp-preview|wx[0-9a-f]{16}\b|-----BEGIN PRIVATE KEY-----/iu.test(source))
      throw new Error("检测到非千岛运行能力或私有配置 " + root);
    for (const page of pages) {
      const key = prefix + page;
      if (!source.includes('modDefine("' + key + '"') ||
          !files[root + "/" + key.replaceAll("/", "_") + ".js"]?.length) throw new Error("千岛页面缺失 " + key);
      paths.push(key);
    }
  }
  check("main",config.app.pages);
  for (const item of config.app.subPackages ?? []) check("sub_" + item.root, item.pages, item.root + "/");
  const {version} = JSON.parse(readFileSync(path.join(frontend, "package.json"), "utf8"));
  const file = "roco-qdmp-" + version + "-local.zip";
  const report = {version, loader:"EMP", bound:false, file, zipBytes:bytes.length, paths};
  writeFileSync(path.join(project.projectRoot,file),bytes);
  writeFileSync(path.join(project.projectRoot,"build-result.json"),JSON.stringify(report,null,2)+"\n");
  console.log(JSON.stringify(report));
}
