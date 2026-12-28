# Windows v2.3.23 · S6「共绘祈愿」

离线图鉴、伤害计算和队伍配置采用 12 月 28 日的 S6 抢先体验资料。占星术可填写本次显示威力。灯笼果和跳水支持离线图标。旧抢先入口返回国服，保留分享参数。国际服沿用 S3季中图鉴和对战规则。

窗口标题显示赛季和 Windows 版本。赛季装扮可以单独切换，计算数据跟随当前入口。内置网页保留固定源码的 v2.3.21 更新记录。

## 构建

使用已安装依赖的 Git 工作树。`config/desktop-release.json` 固定国服 `f1ae496f` 和桌面版本，国际服读取 `config/global-release.json`。两份完整提交都要能从本地 Git 或 origin 取得。普通 `npm run build` 继续生成网页，不作为桌面打包输入。

1. 运行 `npm run build:desktop`。组装、资源检查和离线化完成后，桌面应用位于 `dist/desktop`。运行 `npm run desktop` 会重新构建并启动。
2. 在 Windows 上验证当前产物，分别检查默认和旧入口。

   ```powershell
   node_modules/.bin/electron.cmd dist/desktop --offline-smoke-report=output/windows-cn.json
   node_modules/.bin/electron.cmd dist/desktop --offline-smoke-entry=/pre/ --offline-smoke-report=output/windows-pre.json
   ```

   两份报告均应显示 `ok: true`、`seasonId: S6`、`appVersion: 2.3.23`，图鉴版本相同，旧入口已返回根路径。
3. 需要签名安装包时，创建 `installers` 目录后运行 `./scripts/build-signed-desktop.ps1 -Prebuilt` 复用刚验证的桌面应用。直接从源码打包可用 `npm run desktop:pack`。两条路径择一，打包后以 `npm run desktop:release-assets` 生成版本化安装包。

发布前按[桌面检查单](release-checklist.md#桌面端)验收安装包，核对正式赛季数据及发布目标。网页切季补丁无需应用。
