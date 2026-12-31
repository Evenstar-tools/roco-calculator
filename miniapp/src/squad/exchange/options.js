import { LINEUP_MODES } from "../lineup.js";
import mapping from "../lineup-map.json";

export const modeName = id => LINEUP_MODES[id] ?? (id == null ? "未指定模式" : "模式 " + id);
export const magicName = id => mapping.magic[id] ?? (id == null ? "无共鸣魔法" : "魔法 " + id);

// 同版 Web 只主动生成 PVP 和基础魔法。保留原码的空值、变体和未识别 ID。
export function lineupChoices(lineup, automaticId) {
  const mode = lineup ? lineup.mode ?? null : 5;
  const modes = [5];
  if (mode !== 5) modes.unshift(mode);
  const magic = ["auto", null, ...Object.keys(mapping.magic).map(Number).filter(id => id <= 104010)];
  const original = lineup?.magicId;
  if (original != null && !magic.includes(original)) magic.unshift(original);
  return {
    modes, magic,
    modeLabels: modes.map(id => modeName(id) + (id !== 5 ? "（原码）" : "")),
    magicLabels: magic.map(id => id === "auto" ? "自动 · " + magicName(automaticId)
      : magicName(id) + (id > 104010 ? "（原码）" : "")),
  };
}
