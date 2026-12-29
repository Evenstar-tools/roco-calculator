# 千岛 EMP 本地构建

千岛和微信共用 `miniapp/src`、版本及国服快照。千岛在独立工程内接入 Taro 官方模板插件和 EMP 编译器。微信、H5 的目录和构建命令保持独立。

## 环境

仓库根目录和 `miniapp` 的既有依赖需要就绪，Git 本地须包含 `config/miniapp-release.json` 固定的源提交。已联调 Node 22.22.3、Taro 4.2.1、qdmp-cli 0.1.55、taro-plugin-qd 1.0.2、Dimina 编译器 1.0.17 和容器 1.9.4。仅首次在本目录安装独立工具依赖。请在仓库根目录执行。

```powershell
npm ci --prefix miniapp/qdmp --legacy-peer-deps --ignore-scripts --include=optional
npm --prefix miniapp run build:qdmp
```

构建在 `output/qdmp/tools/roco-*` 生成独立的 `qdmp-config.json` 和 `frontend`。日志首行 `QDMP project` 给出本次路径。构建过程使用已提交的计算核心与数据，按数据 ID 从本地 Git 取精灵、技能和场景图，离线生成内嵌图片。共享依赖仅按库连接，不复制入交付工程。工具自动编译 EMP、执行 `verify-build --emp --normal`、读取 ZIP 页面与配置并生成 `build-result.json`。

## 查看及复验

将 `$project` 设为本次日志打印的工程根目录，也可直接指定交付的 `roco-qdmp` 文件夹。

```powershell
$emp = Join-Path $project 'frontend/dist/emp'
node miniapp/qdmp/preview.mjs $emp
```

浏览器打开打印的 127.0.0.1 地址。预览仅监听本机，内容安全策略限制外联。关闭进程可停止服务。需要复测重启存档时可在命令末尾指定同一可用端口，例如 `49163`。更换端口会进入新的浏览器存储空间。

以下检查使用仓库现有 Playwright 与 Chromium，在独立临时浏览器环境阻断外网和剪贴板权限，验证真实 EMP 逻辑、视图、触摸与分包。验收目录由调用者指定。

```powershell
node miniapp/qdmp/smoke.mjs $emp output/qdmp/acceptance
npm --prefix miniapp test -- run tests/qdmp-share.test.js tests/qdmp-storage.test.js
```

## 无损复用交付工程

用 `roco-qdmp` 根目录移交。它包含 `qdmp-config.json` 和带源码、配置、依赖锁、`dist/emp` 的 `frontend`。保留交付原件，在新建的独立目录放置一份可写工作工程。不要在带链接的临时构建目录运行 `npm ci`。先从仓库根目录检查工程，命令只读，输出中不展示 AppID。

```powershell
$tools = (Resolve-Path 'miniapp/qdmp').Path
$cli = Join-Path $tools 'node_modules/qdmp-cli/index.js'
$verify = Join-Path $tools 'node_modules/qdmp-devtools/bin/qdmp-devtools.cjs'
$project = (Resolve-Path (Read-Host '独立工作工程的 roco-qdmp 根目录')).Path
node "$tools/check-project.mjs" "$project"
```

初次应显示 `bound:false`。须使用独立工作工程的公共锁文件安装前端依赖，保留仓库的千岛工具依赖。

```powershell
Set-Location -LiteralPath $project
$env:QDMP_TELEMETRY = 'off'
$env:TARO_TELEMETRY_DISABLE = '1'
npm ci --prefix frontend --legacy-peer-deps --include=optional --ignore-scripts
```

在[千岛开放平台](https://open.qiandao.com/docs/getting-started)取得真实 EMP 应用 ID 且获准登录、绑定后，仅首次在工作工程根目录执行 `node "$cli" init -a "$AuthorizedAppID"`，变量须为该应用的真实 ID。此命令会连接平台确认身份。已绑定时跳过。不要把 AppSecret 放进前端。若主配置或前端已有用户改动，先保留原件再核对公开字段。

以下命令只做工程重建、结构检查和本机预览。空 ID 也可构建。已绑定时，官方 CLI 以主配置为准同步前端公开字段。保留原目录的两份配置，后续合入新版本时只更新审过的源码、构建配置和依赖清单与锁，重新执行构建。

```powershell
node "$cli" build
node "$verify" verify-build frontend/dist --emp --normal
node "$tools/check-project.mjs" "$project"
node "$tools/preview.mjs" "$project/frontend/dist/emp"
```

`bound:true` 表示 CLI 识别到已绑定的本地配置，实际权限和真机表现另验。仓库的 `build:qdmp` 每次创建新的空 ID 工程，`package.mjs` 仅校验本地未绑定调试 ZIP。二者均不负责更新已绑定工作工程。

## 宿主边界

- 已在千岛入口移除微信更新检查和云服务依赖。主页面和分包共同使用带前缀的本机异步存档，启动先挂载页面容器，读取就绪后再展示内容。
- 读写异常仅短暂提示，仍可继续计算。存档未完整读取时，保留原有数据，本次操作不写回。
- 文本战果沿用结算值，保留冻结斩杀线等特殊含义。复制对局码包装原生分享参数，接收方从工具箱导入并预览。只识别本工具 S6 对局码，不解析外链。仅在宿主明确支持时显示原生配置分享，复制失败时提供可选文字。剪贴板、文件功能按[宿主桥接能力](https://open.qiandao.com/docs/bridge)与实际运行结果降级。
- [千岛的域名说明](https://open.qiandao.com/docs/capability-application) 分开管理 HTTPS、WSS 接口和 WebView 业务域名。当前计算和图片不依赖第三方接口或网页。新增联网功能时按实际用途核对授权。
- 本地工程的 AppID 留空。ZIP 使用官方打包函数的本地调试结构，仅供离线检查。[版本规则](https://open.qiandao.com/docs/version-release) 限制压缩代码包为 6 MB。接入真实应用后须重新构建并复核最终体积。
- [千岛接入流程](https://open.qiandao.com/docs/getting-started) 中的开发者登录、绑定实际 AppID、真机体验、上传、提审与发布均独立于本地验证。不得在前端填写 AppSecret 或将测试壳的资源标识填入工程配置。
