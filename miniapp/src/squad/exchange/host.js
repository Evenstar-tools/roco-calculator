import Taro from "@tarojs/taro";

const qiandao = () => typeof TARO_APP_TARGET !== "undefined" && TARO_APP_TARGET === "qdmp";
function nativeHost() {
  if (qiandao()) return typeof qd === "undefined" ? null : qd;
  if (typeof TARO_APP_TARGET !== "undefined" && TARO_APP_TARGET !== "weapp") return null;
  return typeof wx === "undefined" ? null : wx;
}

export const cancelled = e => /cancel|取消/i.test(e?.errMsg ?? e?.message ?? String(e));

export function scanLabel() {
  try {
    const host = nativeHost();
    if (typeof host?.scanCode !== "function" ||
        (typeof host.canIUse === "function" && !host.canIUse("scanCode"))) return "";
    return qiandao() ? "扫码" : "扫码 / 相册";
  } catch { return ""; }
}

// 微信回调和千岛 Promise 均可能报告失败。只等实际结果，不把任务对象当成功。
function invoke(run, timeout) {
  let timer;
  return new Promise((resolve, reject) => {
    const done = value => {
      if (value === false || value?.success === false || value?.errCode ||
          /fail|cancel/i.test(value?.errMsg || "")) reject(value);
      else resolve(value);
    };
    timer = setTimeout(() => reject(new Error("timeout")), timeout);
    const pending = run({ success: done, fail: reject });
    if (pending?.then) pending.then(done, reject);
    else if (pending === false) reject(new Error("unsupported"));
  }).finally(() => clearTimeout(timer));
}

export async function scanLineup() {
  const host = nativeHost();
  const scanType = ["qrCode"];
  // 千岛只声明 scanType；不取图片路径、不上传、也不打开识别出的 URL。
  const value = await invoke(callbacks => qiandao()
    ? host.scanCode({ scanType })
    : host.scanCode({ scanType, onlyFromCamera: false, ...callbacks }), 90000);
  return value?.result;
}

export function clipboard(data) {
  const host = nativeHost();
  return invoke(callbacks => {
    if (data === undefined) return host ? host.getClipboardData(callbacks) : Taro.getClipboardData(callbacks);
    const options = { data, ...callbacks };
    return host ? host.setClipboardData(options) : Taro.setClipboardData(options);
  }, 2400);
}
