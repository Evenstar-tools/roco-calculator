import Taro from "@tarojs/taro";

let active;

export async function openRanking(options) {
  if (active || !options?.snapshot) return;
  active = options;
  try {
    await Taro.navigateTo({ url: "/ranking/index?mode=" + options.kind });
  } catch {
    closeRanking(options);
    await Taro.showToast({ title: "排行打开失败，请重试", icon: "none" });
  }
}

export function currentRanking() {
  return active;
}

export function closeRanking(entry) {
  if (active === entry) active = undefined;
}
