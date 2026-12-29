// The envelope is local to the Qiandao tool. Its contents are the original
// share path payload, with no account, network request, or alternate URL.
const PREFIX = "洛克对局码/S6/";
const PATH = "/pages/index/index?share=";
const MAX = 899;
const valid = (text) => /^[A-Za-z0-9_-]+$/.test(text) && text.length <= MAX && text.length % 4 !== 1;
export function codeFromPath(path) {
  const encoded = path?.startsWith(PATH) && path.slice(PATH.length);
  return encoded && valid(encoded) ? PREFIX + encoded : "";
}

export function parseCode(input, snapshot, codec) {
  if (typeof input !== "string") throw new Error("请粘贴对局码");
  if (input.length > 960) throw new Error("内容过长，请只粘贴一条对局码");
  const code = input.trim();
  if (!code) throw new Error("请粘贴对局码");
  if (code.startsWith("{") || code.startsWith("[")) throw new Error("配置 JSON 请从工具箱的配置库导入");
  if (!code.startsWith(PREFIX)) throw new Error("只接受 S6 对局码，不支持阵容码或链接");
  const encoded = code.slice(PREFIX.length);
  try {
    if (!valid(encoded)) throw new Error();
    const json = codec.fromBase64Url(encoded);
    const raw = JSON.parse(json);
    const side = (item) => snapshot.spirits.some((spirit) => spirit.id === item.s);
    const record = (value) => value && typeof value === "object" && !Array.isArray(value);
    if (codec.toBase64Url(json) !== encoded ||
        !record(raw) || ![2, 3, 4, 5, 6].includes(raw.v) ||
        !["single", "four"].includes(raw.m) || ![undefined, "r"].includes(raw.y) ||
        ![undefined, 1, 2].includes(raw.g) || !side(raw.a) || !side(raw.d) ||
        !record(raw.f) || !record(raw.r) || !Array.isArray(raw.z) || raw.z.length !== 2 ||
        !raw.z.every((row) => Array.isArray(row) && [4, 5].includes(row.length))) throw new Error();
    const decoded = codec.decodeSharePayloadResult(encoded, snapshot);
    if (decoded.status === "valid" && decoded.state?.sides) return decoded;
  } catch {
    // Never interpret failed input as a link or fall back to default combatants.
  }
  throw new Error("对局码不完整或版本不匹配，请重新复制");
}
