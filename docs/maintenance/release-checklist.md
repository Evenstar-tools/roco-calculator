# 提交、测试与发布检查单

## 提交前

- [ ] 在独立分支/工作树开发，起点来自最新 `origin/main`。
- [ ] 工作树无来源不明的大量生成文件。
- [ ] 规则改动有来源、参数说明、失败测试和回退点。
- [ ] 数据改动有精灵、技能、特性、学习集和素材差异统计。
- [ ] 只要修改 `public/data/presets/pvp-popular-configs.json`（含同版本配招更新），必须用 `build-common-spirit-config.mjs` 同步小程序内置 JSON 与 payload，并运行 `verify-common-spirit-config.mjs` 和 `miniapp/tests/common-spirit-config.test.js`；不能仅在版本号变化时同步。此操作不代表小程序发布。
- [ ] S5 补充配置按 [预设更新规则](preset-update-policy.md) 同步源分支与主发布分支、保留历史并更新 `/pre/` 固定提交；不把合并后的网页配置直接灌入尚未支持这些实体的小程序。
- [ ] 未修改用户分享、收藏、配置库和队伍 schema；如有修改则已补迁移测试。

## PR 与合批发布

- [ ] **开发线程提 PR。** 推送工作分支前查现有 PR，已有同一改动就更新原 PR。说明改动范围、验证结果、依赖和拟随批次，回传链接。此时状态为“待合并”，不直推 `main`，不开自动合并。
- [ ] **发布线程确认范围。** 等到约定的发布批次或收到明确合并指令。仅纳入该批已验收的改动，列出来源 PR 和延期项。其他线程不并行合入 `main`。文档和小修也可随批带上。
- [ ] **同批只合一次主线。** 单个 PR 可直接作为发布 PR。多项改动先汇入同一发布分支，再用一条 PR 合入 `main`。已有多条指向 `main` 的 PR 时，在发布 PR 中关联来源并核对最终差异，避免逐条合入或重复发布。按实际目标核对国服、国际服和前瞻各自的源码指向。
- [ ] **验收最终组合。** 对照最新 `origin/main` 复核范围、冲突和相关检查，在合并前跑本批发布门禁。合并后回读远端与部署结果，完成下方线上验收才记“已上线”。PR 检查和预览构建可能单独运行。桌面安装包、微信上传和提审仍按各自授权处理。

## 版本号单一事实来源

- [ ] 网页、Windows、小程序分别读取根 `package.json`、`config/desktop-release.json`、`miniapp/package.json` 的版本号。
- [ ] 网页升级版本时，在 `CHANGELOG.md` 与 `src/data/user-release-notes.js` 顶部各新增对应记录。桌面和小程序独立更新保留各自的发布说明，网页用户记录保持原版。
- [ ] 同步展示型版本文件：`public/sw.js` 的 `CACHE_NAME`、`miniapp/src/version.js` 的 `MINIAPP_VERSION` 与 `MINIAPP_UPDATE_DATE`。
- [ ] 根版本变更后同步 `public/data/presets/pvp-popular-configs.json` 的 `appVersion`，运行 `node scripts/miniapp/build-common-spirit-config.mjs public/data/presets/pvp-popular-configs.json miniapp/src/data/common-spirit-config.json` 重建内置预设及压缩载荷，再运行 `npm --prefix miniapp test -- --run tests/common-spirit-config.test.js`；这是预设来源版本，不代表升级小程序独立版本。
- [ ] 不修改任何测试或门禁脚本里的版本字符串与发布文案；它们全部从上述来源派生，出现需要手改的断言就是回归，应改断言的取数方式而不是改字面量。

## 通用门禁

```text
npm run data:validate
npm run acceptance:verify
npm run test:core-drift
npm test
node scripts/miniapp/verify-release.mjs --preflight
git diff --check
```

`npm run data:validate` 默认按快照自身的 `meta.counts` 校验内部一致性；精灵数、技能数不再写死在门禁脚本、桌面代码或测试里。

### 按改动范围选择测试

- `npm test`：日常关键验收，保留全部计算规则与存档状态测试，以及二维码、萌化、模式切换、撤回、工具和电鹿关键操作。纯逻辑在 Node 环境运行，不启动模拟浏览器。
- `npm run test:full`：保留的完整单元/组件专项；改动组件时可追加文件路径，例如 `npm run test:full -- tests/ui/deer-page.test.jsx`。不要向 `npm test` 传不在关键清单内的文件。
- `npm run e2e`：构建当前源码后验证关键浏览器链路；不再穷举全部主题和分辨率。
- `npm run e2e:full`：宽窄屏、主题、面板布局等完整浏览器专项；修改布局或全局样式时运行对应文件，大范围交互改版时运行全部。
- 修改构建、桌面、数据导入或共享核心校验脚本时，另跑 `tests/build`、`tests/desktop`、`tests/data` 或 `tests/miniapp` 中对应专项；这些脚本的自测不必每次发布全部重跑。
- CI 在同一工作区先构建，再以 `E2E_PREBUILT=1` 验证该产物，避免第二次安装与构建。此开关仅用于刚完成构建且源码未改变的情况，本地默认不复用旧包。
- 实际数据校验、验收证据、当前共享核心、资源绑定和体积门禁不取消；小程序生产发布的历史核心校验与包体门禁也不取消。

## Web

长期预算沿用用户“适合未来持续更新，不要反复处理”的要求；2026-11-06 根据新增独立 S5 工具及实际页面验收复核，当前总资源预警 20 MiB／硬上限 32 MiB，全部 JS（含 .mjs）gzip 400／640 KiB，CSS gzip 72／96 KiB，原始 JS 1.5／2 MiB，运行数据 2／2.5 MiB。以 `scripts/verify-performance-budget.mjs` 为执行来源；详细口径与依据见 [长期体积预算](performance-budget-policy.md)。超过预警只提示并登记优化，不因零碎增长反复询问；超过硬上限停止发布并优先定位重复依赖或拆分加载，不自动扩容。小程序主包平台限制仍为 2 MiB，本次不改。

- [ ] 日常测试包含预算边界与归因自测，防止脚本、测试和文档的阈值再次不一致。
- [ ] CI 构建保持 `VITE_RUM_ENABLED=true` 和有效的测试 RUM 标识，与云端启用统计时执行同一体积门禁；不要关闭统计或调高阈值来绕过失败。国服裁剪不得破坏独立国际服包。
- [ ] 日常 E2E 包含既有冷启动、热启动、技能搜索耗时检查（10s／5s／1.5s），仅为本地回归门禁，不能作为移动网络或真实用户性能达标的证明。

```text
npm run e2e
```

`e2e` 已包含一次完整 Web 构建，无需在它前面重复执行 `npm run build`。只打包、不运行浏览器验收时仍使用原有 `npm run build` / `npm run desktop:pack`。

- [ ] 首屏、精简版、具体版、单技能、四技能和移动端无阻塞。
- [ ] 新版本号、标题、用户更新日志和数据版本一致。
- [ ] 静态资源使用仓库相对路径，离线和线上路径均可加载。

## 微信小程序

```text
npm run miniapp:sync-core
npm run test:core-drift
npm run miniapp:test
npm run miniapp:build:prod
```

- [ ] 共享核心零漂移。
- [ ] 小程序版本号与发布说明已更新。
- [ ] 首次六步引导未进入小程序。
- [ ] 真机验证搜索、选择、计算、配置恢复和结果展示。

## 桌面端

桌面版使用 `config/desktop-release.json` 指定的版本、赛季和完整源码提交。国际服沿用 `config/global-release.json`。桌面构建不会切换网页、CLI 或网页抢先版。见 [Windows 2.3.23 构建与验收](windows-s6.md)。

```text
npm run desktop:pack
npm run desktop:release-assets
```

- [ ] 全新目录安装、离线启动、卸载和重装通过。
- [ ] 头像、运行数据、配置库导入导出和本地记忆可用。
- [ ] 安装包产品名、图标、快捷方式、版本号和签名正确。
- [ ] 仅生成一个带版本号的安装包。
- [ ] `SHA256SUMS.txt` 记录该安装包的 SHA256，仅随本地发布归档保留。
- [ ] 从安装包解包后验证运行资源。

## 发布

- [ ] 已完成“版本号单一事实来源”一节的全部改动。
- [ ] 应用内用户记录只写网页／桌面用户可理解的变化，不混入小程序独立版本、构建上传与提审过程，且不复述历史条目；GitHub `CHANGELOG.md` 保留各平台完整维护记录。
- [ ] 运行 `npx vitest run --config config/vite.config.mjs tests/docs/release-notes.test.js` 验证用户日志与仓库记录的边界。
- [ ] 创建 Git 标签与 GitHub Release，仅上传带版本号的安装包。
- [ ] Release 不上传 WebApp ZIP、小程序 ZIP 或 `SHA256SUMS.txt`；校验文件仅保留在本地发布归档。
- [ ] 不再提供固定文件名的直链；应用内和网页入口统一打开当前 Release 页面。
- [ ] 安装包发布后下载回读，核对版本、文件大小和实际运行结果；不额外生成交付用哈希清单。
- [ ] 合批 PR 合入 `main` 后，核对 `origin/main`、GitHub CI 与 EdgeOne 自动部署对应同一次合并。按[线上检查单](web-deployment-404-20261103.md)回查独立部署域和 `rococalc.top` 的首页、缓存更新、数据及受影响的真实操作。只有线上未更新或部署失败才进控制台排查，不手动上传整站，不额外计算文件哈希。
- [ ] 推荐配置变更在目标公开入口验证更新预览、应用后静默及手改保留；检查同一资源地址被提醒、配置库、排行等消费者正确使用。已验证且未变化的链路不重复全量执行。
- [ ] 线上站点验证真实版本，不以本地构建成功代替线上发布。
- [ ] 本机安装包只保留当前稳定版和上一稳定版；旧版由 Release 保存。
