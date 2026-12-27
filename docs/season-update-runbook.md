# 赛季数据更新

## S6 准备与演练

主线负责组装、差异审核和发布检查。国服开发分支负责实际数据和规则。两边的 `data/snapshots/current.json` 都不代表国服最终数据。

### 开季前

1. 在主线安装依赖，确保本机有 `config/season-baseline.json` 指向的正式源码。执行 `npm run season:rehearse`，从历史输入重放 S4、S5 前瞻、S5 正式和后续修正。核对家族、学习面、默认配招、排位禁用与技能引用。输出在 `output/seasons/`，已有基线不一致时停止。
2. 国服候选分支 `prep/s6-cn-base-20261215` 的 `data/snapshots/seasons/s5-2026-12-10.json` 保存同一份完整结果。新资料以此为起点，保留历史来源，不重放 S5 补丁。执行 `npm run season:regression`，覆盖历史面板、伤害、家族、等级、技能与阵容码。回放当时的对局须使用对应规则源码。
3. 前瞻资料按游戏 ID 增量录入。没有正式 ID 的形态保留候选身份和证据，明确匹配后再迁移。资料不全只展示，机制未验证时阻断对应计算。

### BWIKI 与三方对比

默认尝试 `模块:精灵图鉴/S6` 及其 `/配置`，实际地址需核实，可用 `--adapter` 和 `--manifest` 覆盖。抓取模式只读取公开数据。离线模式可重复传入 `--input` 指定原始响应，或使用已审核的 `--evidence`。每次只选一种输入。

```powershell
npm run season:review -- --season S6 --fetch --preview output/s6-preview.json
npm run season:review -- --season S6 --evidence output/seasons/S6-review/evidence.json --preview output/s6-preview.json
```

`--preview` 可省略。文件形如 `{"season":"S6","fields":{"spirit:3069":{"speed":105}}}`，这里用锤头鹳现有种族速度演示格式，不代表新公告。技能使用 `skill:<游戏ID>`。同名特性按所属精灵比较。未知数值用 null，不自动覆盖。

检查 `output/seasons/S6-review/review.json`。已吸收的改动跳过，新增或调整逐项核验，缺项或冲突返回退出码 2。缺分片、赛季不符、引用错误、游戏 ID 冲突直接失败。审核文件不写正式数据。

- `methods` 保留学习等级和途径，区分移除和途径改变。`requiresRankedReview` 对照官方排位公告，禁用组合不删除学习资格。
- `localOnly` 逐项核对占位、愿力变体和旧存档。形态、特性、进化分支、素材绑定、学习关系和阵容码应可追溯到稳定 ID。
- 仅替换已核实字段，保留正式历史和个人配招。复核新赛季 NEW 与历代 ❗，新增机制用实测对局验证。

### 前瞻和正式版

国服奇遇性格计算只在 S5 正式数据下开放。换主题和单独开放前瞻都不提前关停。正式切入 S6 时永久移除入口和计算资源，后续赛季不自动恢复。核对 `/tools/s5-nature/`、`index.html`、`manual.html` 和带参数的旧书签。更新缓存后，在线和离线均只显示下线说明，可返回国服。旧存档不随升级清除。小程序在独立发布包移除入口、页面和奇遇数据，微信发布另行安排。

默认关闭。需要开放时，在主线运行 `npm run season:preview -- S6 <完整候选提交号>`。该命令只调整本地前瞻配置及 EdgeOne 路由。使用可从远端取得、运行数据标记为 S6 的国服候选。构建时同步离线缓存行为。只发布一份抢先主页 `/pre/index.html`。EdgeOne 将 `/pre`、`/preview`、`/preview/` 和 `/preview/index.html` 重写到此文件。抢先版入口脚本将地址规范为 `/pre/`，不另发页面请求。验收上述入口及 `/pre/`、`/pre/index.html` 时，核对地址、查询参数、分享片段、配置互通及同版本资源。另验 `/pre/dianlu/` 正常，切回 `/cn/` 后正式版配置不变。旧浏览器可能记住 301，另验带新查询参数的入口及旧客户端升级。

### 国服 S6 切季与回退

现有 `config/preview-release.json` 未写 `seasonId` 时，正式网页、国服 CLI 和一致性检查默认读取 S5。仅更新 `config/season-preview.json` 或关闭前瞻都不会切换正式数据。演练应使用隔离副本，保留当前发布指针。

1. 获准切换时，在 `config/preview-release.json` 保留 `schemaVersion: 1`，同时指定 `"seasonId": "S6"` 和审核过的国服源码 `sourceRevision`。候选源码须提供 `config/vite.cn.s6.config.mjs` 及配套数据入口。切换不会将公告资料自动标记为已核实。
2. 运行 `npm run season:preview -- S6 off`，正式和前瞻指针同批变更。同季双开、缺少入口或数据错季会中止构建。四个别名继续重写到退役页，旧分享参数与片段带回首页，`/pre/dianlu/` 返回 `/dianlu/`。
3. 执行原有检查单、`npm run build`、`npm run cli:test` 和 `npm run season:parity`，核对 Web 与来源的完整数据、国服 CLI 的版本和数量。复查旧档、队伍、分享、缓存和奇遇下线页。回退时成组恢复上一批的正式指针、前瞻指针及 EdgeOne 路由，再重新构建核查。
4. 在同一测试域名、同一浏览器依次加载 S5 → S6 → S5。保留旧标签页和缓存，每次等新服务工作线程接管后刷新，再断网重开。核对标题、`/data/runtime.br` 和 `/data/runtime.json` 的赛季一致，队伍、收藏和自选技能保留。检查脚本和样式缓存中没有旧地址回退的 HTML。

同源小程序另加 `-- --miniapp <bundled-runtime.json路径>` 对比六维、技能、特性、禁用、学习面和默认招式。独立版本不同应分开记录。国际服、微信提审、桌面安装包按各自授权处理。

Web 改动先提 PR，按[发布检查单](maintenance/release-checklist.md#pr-与合批发布)等到约定批次再统一合并到 `main`。确认 `origin/main` 已更新，等待 EdgeOne 自动构建部署。按[线上检查单](maintenance/web-deployment-404-20261103.md)检查独立部署域及正式域，实开工具箱、奇遇、图片和旧存档。比较冷启动与重访。回退时恢复上一版源码指向及前瞻开关，走同一发布链。

### 2026-12-15 本地演练记录

- 国服当日发布源码打包的运行数据，与候选分支改用固化快照后生成的运行数据完全一致。规则实现另行核对。候选恢复了水弹枪相关的面板取整修正，按原面板从 186 恢复为 187。未变更正式指向。
- 用两个 S5 源码版本模拟正式与前瞻共存。浏览器实测各自读取独立运行文件，同名本地设置互不覆盖。实际打开属性查询、技能检索、调整回顾、传动、速度线、耐久、电鹿与奇遇。演练后关闭前瞻，EdgeOne 配置恢复原样。
- 本机 1440×900 Chrome 单轮参考。国服打开至工具箱可见，首次 191 ms，重访 120 ms。首次打开六个工具弹窗需 256–336 ms，电鹿独立页至两种过充电状态可见 478 ms。国服运行数据原始 2,006,825 字节，Brotli 223,097 字节，重访该资源传输量为零。弹窗内已加载图片未见破图。网络和设备不同会影响结果，以上没有模拟线上弱网。
- 主线 CLI 及本地微信 1.3.2 数据对比通过。小程序学习面需按实际加载顺序还原愿力冲击变体。此项仅验数据，不代表微信原生构建、提交或发布。
- 用 S5 旧来源模拟缺项与冲突，成功拦下阿布等缺项、阿瓦鲨旧数值；S6 仅用合成分片验证解析和错季拒绝。没有据此确认 S6 的真实地址、数据或机制。
- 国服独立源码扩大回归仍有原版可复现的失败，涉及旧 CLI 国际服不可用假设、奇遇强度证据与更新后六维冲突、乐乐鲨旧面板及鲸类历史观测白名单。保留原断言，正式发布前单独核对。正式组装主线的双服 CLI 测试通过。

## 历史 CSV 重建流程（S3、S4）

运行时只读取仓库内的构建快照，不会现场抓取网页。更新赛季数据前，请准备已核验的赛季 CSV 与 BWIKI 页面缓存，并通过环境变量指定路径。

```powershell
$env:ROCOM_S3_CSV='.\data\sources\rocom_world_s3_spirits.csv'
$env:ROCOM_BWIKI_CACHE='.\data\sources\bwiki_cache'
```

`ROCOM_S3_CSV` 是历史遗留变量名，新赛季仍可复用；赛季身份以候选快照的 `meta` 为准。`data/sources/` 不入库，缺少 CSV 或详情缓存时不得运行候选构建。

只读检查 BWIKI 筛选页是否产生新修订：

```powershell
npm run -s data:check-updates
```

`status=changed` 只表示需要开始差异核验，不表示页面中的每项数值都可直接采用。2026 年 9 月 10 日更新使用[专用执行单](maintenance/season-update-2026-09-10.md)。

### 更新前登记

每次赛季或平衡性更新先建立独立分支，并记录：

- 公告日期、赛季名称和生效时间。
- 官方公告、BWIKI 页面、公开参考页和实测证据链接。
- 预计变动的精灵、技能、特性、学习集、属性表和素材范围。
- 当前 Web、桌面、小程序版本及数据快照摘要。
- 上一稳定版本与回退标签。

不要直接在现有脏工作树中并入新赛季数据。

### 历史更新流程

1. 建立基线：

   ```bash
   npm ci
   npm run data:validate
   npm test
   ```

2. 构建候选快照：

   ```bash
   npm run data:check-updates
   npm run data:build
   ```

   运行前必须确认检查结果为 `buildReady=true`，并更新构建器内的赛季 ID、名称、规则日期和预期数量；不得让旧 S3 常量进入新赛季快照。

3. 同步素材：

   ```bash
   node scripts/bwiki/sync-assets.mjs
   ```

4. 生成并审查差异：

   - 精灵：稳定 ID、形态、属性、种族值、特性、进化链。
   - 技能：威力、能耗、类型、属性、描述、学习集。
   - 规则：固定威力、百分比威力、应对、连击、层数、生命、能量和位置条件。
   - 素材：头像数量、路径、摘要、尺寸与缺失项。

5. 动态规则按以下顺序处理：

   1. 先分类为数据改动、通用规则、精灵特性、技能特例或战斗临时状态。
   2. 有明确纸面证据时写规则参数和自动计算。
   3. 依赖玩家当前战斗信息时提供最少输入控件。
   4. 没有可靠依据时保持“需要输入”或“不参与计算”，不要猜测数值。
   5. 每条规则补默认、触发、边界、双向和回归测试。

6. 同步 CLI 与三端：

   国服 Web 与默认 CLI 共用 `config/preview-release.json`；国际服 Web 与 `--server global` CLI 共用独立的 `config/global-release.json`。更新任一 pin 后执行 `npm run -s cli -- meta`、`npm run -s cli -- meta --server global` 与 `npm run cli:test`，避免只更新网页。新增技能、特殊等级及结算规则必须在对应地区 CLI 可检索、可复算；未实现的机制保持相同限制。主线旧快照不能代替当前 Web 数据，不向缺少实体的地区补写精灵。小程序按其独立发布范围处理。

   ```bash
   npm run miniapp:sync-core
   npm run test:core-drift
   npm run miniapp:test
   npm run miniapp:build:prod
   ```

7. 执行发布门禁：

   ```bash
   npm run data:validate
   npm test
   npm run cli:test
   npm run test:core-drift
   npm run build
   npm run e2e
   npm run miniapp:test
   npm run miniapp:build:prod
   git diff --check
   ```

## 数据要求

- 精灵形态使用稳定 ID，进化链中的不同形态不得合并。
- 技能和学习集引用必须存在。
- 素材清单中的路径、摘要、宽高必须可以重新计算。
- 快照中不得包含本机盘符、`file:///` 地址、令牌或私有缓存路径。
- 特殊技能与特性的规则修改必须附测试和可核验依据。
- Web 权威计算核心和小程序镜像必须通过漂移检查。
- 数据变动不得静默覆盖用户收藏、配置库、队伍或分享状态。
- 平衡调整写入精灵和技能的 `changeInfo`（新批次在前，旧批次进 `history`），国服“赛季平衡性调整回顾”直接读取它；字段写法、更新步骤与显示规范见[平衡调整回顾更新规范](maintenance/balance-history-update-guide.md)。

## 提交拆分

推荐按可独立回退的顺序提交：

1. 来源、差异报告和失败测试。
2. 数据快照和素材。
3. 通用计算规则。
4. 特殊技能与特性适配。
5. 小程序同步与三端 UI。
6. 版本号、更新日志和发布物。

不要把大型生成数据、业务规则、UI 重构和发布版本号压在一个无法审查的提交中。

## 回滚

从 Git 历史建立独立分支，恢复上一份已验证的赛季快照及对应素材和规则；重新运行完整门禁后再发布。不要直接手改大型 JSON，也不要用破坏性命令覆盖工作区。
