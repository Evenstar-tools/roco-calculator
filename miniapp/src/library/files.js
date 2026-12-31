import Taro from "@tarojs/taro";
import { MAX_BYTES } from "./model.js";

export const qdmp = typeof TARO_APP_TARGET !== "undefined" && TARO_APP_TARGET === "qdmp";
export function hostApi() {
  if (qdmp) return typeof qd === "undefined" ? Taro : qd;
  return typeof wx === "undefined" ? Taro : wx;
}

function call(host, method, options) {
  let timer;
  return new Promise((resolve, reject) => {
    // 千岛部分设备有剪贴板入口却不回调，沿用战果分享的等待时间，超时切到手动操作。
    if (method.endsWith("ClipboardData")) timer = setTimeout(() => reject({ errMsg: "timeout" }), 2400);
    if (typeof host[method] !== "function") { reject({ errMsg: "unsupported" }); return; }
    const done = result => {
      if (result === false || result?.success === false || result?.errCode ||
        /fail|cancel/i.test(result?.errMsg ?? "")) reject(result);
      else resolve(result);
    };
    const pending = host[method]({ ...options, success: done, fail: reject });
    if (pending?.then) pending.then(done, reject);
    else if (pending === false) reject({ errMsg: "unsupported" });
  }).finally(() => clearTimeout(timer));
}

export function fileSupport(host = hostApi()) {
  try {
    // EMP 的 Taro 代理可能暴露空接口。没有千岛原生文件目录时只用文本，不调用 canIUse。
    if (qdmp && (typeof qd === "undefined" || !host?.env?.USER_DATA_PATH)) return {};
    const has = key => typeof host[key] === "function" &&
      (qdmp || typeof host.canIUse !== "function" || host.canIUse(key));
    if (!has("getFileSystemManager")) return {};
    const fs = host.getFileSystemManager();
    if (!fs?.readFile) return {};
    const pick = has("chooseMessageFile");
    if (!fs.writeFile || !fs.unlink || !host.env?.USER_DATA_PATH) return { pick };
    const platform = qdmp ? undefined : host.getDeviceInfo?.()?.platform;
    return {
      pick, open: has("openDocument"), share: has("shareFileMessage"),
      save: has("saveFileToDisk") && (!platform || ["windows", "mac", "devtools"].includes(platform)),
    };
  } catch { return {}; }
}

export async function chooseJson(host = hostApi()) {
  const chosen = await call(host, "chooseMessageFile", { count: 1, type: "file", extension: ["json"] });
  const file = chosen.tempFiles?.[0];
  if (!file?.path) throw new Error("未选择文件");
  if (file.size > MAX_BYTES) throw new Error("配置库不能超过 5 MB");
  return (await call(host.getFileSystemManager(), "readFile", { filePath: file.path, encoding: "utf8" })).data;
}

export async function readClipboard(host = hostApi()) {
  const value = await call(host, "getClipboardData", {});
  if (!value?.data) throw new Error("剪贴板为空，请手动粘贴");
  return value.data;
}

export function copyText(data, host = hostApi()) {
  return call(host, "setClipboardData", { data });
}

export function failureText(error, fallback) {
  if (/cancel|取消/i.test(error?.errMsg ?? error?.message ?? "")) return "已取消";
  return error?.message && /[\u4e00-\u9fff]/u.test(error.message) ? error.message : fallback;
}

function matches(data, saved) {
  if (typeof data === "string") return saved === data;
  const view = new Uint8Array(saved);
  return data.byteLength === view.length && new Uint8Array(data).every((value, i) => value === view[i]);
}

// 只在用户点按对应宿主动作后写临时文件。写后读回，保存、预览和转发分别反馈。
export async function exportFile(host, method, name, data) {
  if (!fileSupport(host)[method]) throw new Error("此设备不支持该操作，请复制文本");
  const fs = host.getFileSystemManager();
  const fileName = name.replace(/[<>:"/\\|?*\u0000-\u001f]/gu, "_");
  const filePath = host.env.USER_DATA_PATH + "/roco-" + Date.now() + "-" + fileName;
  const options = { filePath, ...(typeof data === "string" ? { encoding: "utf8" } : {}) };
  const remove = () => call(fs, "unlink", { filePath }).catch(() => {});
  let opened = false;
  try {
    await call(fs, "writeFile", { ...options, data });
    const read = await call(fs, "readFile", options);
    if (!matches(data, read.data)) throw new Error("文件读回不一致，请改用复制");
    if (method === "open") {
      await call(host, "openDocument", { filePath, fileType: "xlsx", showMenu: true });
      opened = true;
      return { message: "已打开表格，可从菜单保存", remove };
    }
    if (method === "save") {
      await call(host, "saveFileToDisk", { filePath });
      return { message: "文件已保存" };
    }
    await call(host, "shareFileMessage", { filePath, fileName });
    return { message: "已交给系统转发" };
  } finally {
    if (!opened) await remove();
  }
}
