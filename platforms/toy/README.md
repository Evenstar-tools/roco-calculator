# 国服 S6 · B 站 Toy

在仓库根目录安装锁定依赖后运行 `npm run build:toy`。本地需要 Git、tar 和项目支持的 Node.js。国服为 S5 时，Toy 使用已启用的 S6 预览源码。国服切至 S6 并关闭同季预览后，Toy 和正式站读取同一国服指针，使用正式数据、标题和工具入口。季节缺失、同季重复开放或路由不一致时停止构建。源码提交缺失时，构建脚本会尝试从 `origin` 取回。

Toy 适配只写入本次导出的临时源码和独立产物。国服正式站、国际服和预览入口保持原配置。Toy 使用国服数据、独立存档前缀和相对资源路径。转正沿用原作品的存档前缀，已有队伍和个人配置可继续读取。技能图标由 `scripts/desktop-skill-icons.mjs` 内置，需支持 PNG 和 WebP。

## 构建结果

- `dist/roco-calculator-toy-cn-s6-<formal 或 preview>-<version>.zip` 是单个上传包，根入口为 `index.html`。
- `dist/toy/` 用于本地静态检查。包内的 `toy-build-info.json` 记录版本、源码提交、地区和赛季。
- `output/toy-build.json` 是本地构建记录。构建命令不会上传或提交审核。

## 验收

1. 运行 `npx vitest run --config config/vite.config.mjs tests/scripts/toy-build.test.js`，检查子路径、资源改写、入口和 ZIP 规则。
2. 检查 ZIP 和解压内容各不超过 50 MB，入口解压后不超过 1 MB。核对包内源码提交与所选 S6 频道的固定源码一致，并检查 `data/runtime.json` 为国服 S6。
3. 把包挂载到独立子路径，关闭站点根目录回退。分别在桌面和手机尺寸检查打开、战斗计算、分享配置还原、技能检索、排行和电鹿页面刷新返回。确认图标均从包内加载，旧奇遇地址可以返回计算器。
