import { expect, test } from "vitest";
import { battleText, copyBattleText, supportsNativeShare } from "../qdmp/share.js";
import { battleReport } from "../src/view-models/result-presentation.js";
import { codeFromPath, parseCode } from "../qdmp/code.js";
import { createShareMessage, decodeSharePayloadResult } from "../src/share/payload.js";
import { createInitialState } from "../src/shared/state/defaults.js";
import snapshot from "../src/data/bundled-runtime.js";
import { Buffer } from "node:buffer";

test("千岛仅包装原分享路径，保留方向，拒绝陌生链接、过长或残缺对局码", () => {
  const state = createInitialState(snapshot);
  const message = createShareMessage({}, state, "reverse");
  const codec = {
    toBase64Url: (v) => Buffer.from(v).toString("base64url"),
    fromBase64Url: (v) => Buffer.from(v, "base64url").toString(),
    decodeSharePayloadResult,
  };
  const code = codeFromPath(message.path);
  expect(code).toBe("洛克对局码/S6/" + message.path.split("=")[1]);
  expect(parseCode(code, snapshot, codec)).toMatchObject({direction:"reverse",status:"valid"});
  state.directions.reverse.selectedDamageSource = "trait";
  state.directions.reverse.traitDamageHitCount = 3;
  const special = codeFromPath(createShareMessage({}, state, "reverse").path);
  expect(parseCode(special, snapshot, codec).state.directions.reverse)
    .toMatchObject({selectedDamageSource:"trait", traitDamageHitCount:3});
  expect(codeFromPath("https://example.invalid/?share=abc")).toBe("");
  const malformed = "洛克对局码/S6/" + codec.toBase64Url('{"v":2}');
  for (const bad of [message.path, "{}", malformed, "阵容码", code.slice(0,-1), code + "a".repeat(900)]) {
    expect(() => parseCode(bad, snapshot, codec)).toThrow();
  }
});

function output(selectedResult) {
  const view = {attackerName:"迪莫", defenderName:"圣光迪莫", selectedResult, status:"exact"};
  return battleText(view, battleReport(view));
}

test("战果使用结算值，不把冻结斩杀线或非伤害技能写成扣血", () => {
  expect(output({skillName:"抓挠", totalDamage:27, hpPercent:6.31, remainingHp:401}))
    .toBe("迪莫 → 圣光迪莫 · 抓挠 · 27 伤害 · 满血 6.3% · 余 401 HP");
  const frozen = output({statusOnly:true, hpPercent:0, negativeStatusSettlement:{
    freeze:{thresholdPercent:20, lethal:true}, remainingHp:12, lethal:true,
  }});
  expect(frozen).toContain("冻结斩杀线 20%");
  expect(frozen).toContain("冻结击倒");
  expect(frozen).not.toMatch(/20.*% HP|0 伤害/);
  expect(output({statusOnly:true})).toContain("无扣血");
  expect(output({})).toContain("暂不可计算");
});

test("只有宿主明确支持时才提供原生配置分享", () => {
  expect(supportsNativeShare(undefined)).toBe(false);
  expect(supportsNativeShare({canIUse(){ throw Error(); }})).toBe(false);
  expect(supportsNativeShare({canIUse:key => key === "button.open-type.share"})).toBe(true);
});

test("剪贴板仅在宿主确认后报成功，缺少权限、静默失败或超时均提示手动复制", async () => {
  const text = "抓挠 · 27 伤害";
  const ok = { setClipboardData({data,success}) { expect(data).toBe(text); success(); } };
  await expect(copyBattleText(ok, text)).resolves.toBeUndefined();
  for (const setClipboardData of [
    () => false, async () => ({ errMsg: "setClipboardData:fail" }),
    ({fail}) => fail(), () => undefined,
  ]) {
    await expect(copyBattleText({setClipboardData}, text, 10)).rejects.toThrow("未能自动复制");
  }
});
