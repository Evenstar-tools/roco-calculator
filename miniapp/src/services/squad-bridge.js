import Taro from "@tarojs/taro";

// Only keep live calculator handles in memory. Do not serialize the snapshot or
// callbacks into page parameters, storage, or the initial bundle.
let pending;
export async function openSquad(options) {
  if (!options?.snapshot || !options.store?.getState || pending) return false;
  pending = options;
  try {
    await Taro.navigateTo({ url: "/squad/index" });
    return true;
  } catch {
    pending = undefined;
    await Taro.showToast({ icon: "none", title: "配队打开失败，请重试" });
    return false;
  }
}

export function squadConnection() {
  return pending;
}

export function closeSquad(connection) {
  if (connection === pending) pending = undefined;
}
