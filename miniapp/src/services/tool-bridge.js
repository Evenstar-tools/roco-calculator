import Taro from "@tarojs/taro";

// Leave the calculator state on the original page. Only hand the tool a
// read-only source in memory, without serializing loadouts into route URLs.
let pending;
export async function openTool(key, state, library) {
  const entry = { key, state, library };
  pending = entry;
  try {
    await Taro.navigateTo({ url: "/tools/index/index?tool=" + key });
  } catch (error) {
    if (pending === entry) pending = undefined;
    throw error;
  }
}
export function toolConnection(key) {
  return key === pending?.key ? pending : undefined;
}
export function closeTool(entry) {
  if (pending === entry) pending = undefined;
}
