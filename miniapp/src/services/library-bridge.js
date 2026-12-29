import Taro from "@tarojs/taro";

// 两个入口共用普通分包。仅在页面存活期间持有引用，配置和榜单不进入路由参数。
let pending;

async function open(options, mode) {
  if (pending || !options?.snapshot) return false;
  const connection = { ...options, mode };
  pending = connection;
  try {
    await Taro.navigateTo({ url: "/library/index" });
    return true;
  } catch {
    closeLibrary(connection);
    await Taro.showToast({ icon: "none", title: "页面打开失败，请重试" });
    return false;
  }
}

export function openLibrary(options) {
  return open(options, "library");
}

export async function openDamageExport(options) {
  const model = options?.model;
  if (!model?.ranking || model.loading || model.error || model.ranking.issue || !model.rows?.length) {
    await Taro.showToast({ icon: "none", title: model?.loading ? "承伤计算中" : "没有可导出的结果" });
    return false;
  }
  return open(options, "damage");
}

export function libraryConnection() {
  return pending;
}

export function closeLibrary(connection) {
  if (pending === connection) pending = undefined;
}
