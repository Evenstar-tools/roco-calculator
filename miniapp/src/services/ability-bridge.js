import Taro from "@tarojs/taro";

// Keep the calculator, the roster and their undo callbacks on the previous
// page. Never serialize a mutable battle or roster into the navigation URL.
let pending;
export async function openAbility(options) {
  if (!options?.snapshot || pending) return false;
  const entry = { ...options, source: options.store?.getState?.() };
  pending = entry;
  try {
    await Taro.navigateTo({ url: "/ability/index" });
    return true;
  } catch {
    if (pending === entry) pending = undefined;
    await Taro.showToast({ icon: "none", title: "能力分析打开失败，请重试" });
    return false;
  }
}
export function abilityConnection() {
  return pending;
}
export function closeAbility(entry) {
  if (pending === entry) pending = undefined;
}
