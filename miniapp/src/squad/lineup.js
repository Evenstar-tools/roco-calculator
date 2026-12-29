// S6 Web f1ae496f. Kept in the squad subpackage, outside the generated calculator mirror.
import { getNature, NATURES, normalizeNatureId } from "../shared/domain/natures.js";

const LINEUP_IV_STATS = ["hp", "physicalAttack", "magicalAttack", "physicalDefense", "magicalDefense", "speed"];
const valuesFor = (stats) => Object.fromEntries(LINEUP_IV_STATS.map(stat => [stat, stats.includes(stat) ? 60 : 0]));

// Game lineup fields use attribute IDs 79–84; 1–6 are legacy picker ordinals.
// Verified against the supplied QR and Module:LineupData/Game (2026-09-18).
// These select stats, not numeric IV amounts. Preserve unknown/duplicate fields.
export function inspectLineupIvs(talents) {
  if (talents != null && !Array.isArray(talents)) return { status: "unknown", values: valuesFor([]) };
  const ids = (talents ?? []).filter(id => id != null);
  const stats = ids.map(id => Number.isInteger(id)
    ? LINEUP_IV_STATS[id >= 79 && id <= 84 ? id - 79 : id - 1]
    : undefined);
  const status = !ids.length ? "missing"
    : ids.length <= 3 && stats.every(Boolean) && new Set(stats).size === stats.length ? "selected" : "unknown";
  return { status, values: valuesFor(status === "selected" ? stats : []) };
}

// S6 小程序的离线预设每个形态一条。只为未选择的个体生成备选，原码待核项不推断。
export function recommendLineupIvs(member, snapshot) {
  if (!member || inspectLineupIvs(member.lineupSource?.talents).status !== "missing" ||
      Object.values(member.displayIvs).some(value => value !== 0)) return null;
  const preset = snapshot.pvpPresets?.[member.spiritId];
  const ivs = preset?.displayIvs;
  if (preset?.natureId === member.natureId && LINEUP_IV_STATS.every(stat => [0, 60].includes(ivs?.[stat])) &&
      LINEUP_IV_STATS.filter(stat => ivs[stat] === 60).length === 3) {
    return { values: { ...ivs }, reason: "同精灵同性格预设" };
  }
  const nature = getNature(member.natureId);
  const skills = member.skills.four.map(id => snapshot.skills.find(skill => skill.id === id));
  const physical = skills.filter(skill => skill?.category === "physical").length;
  const magical = skills.filter(skill => skill?.category === "magical").length;
  const attack = physical > magical ? "physicalAttack" : magical > physical ? "magicalAttack" : null;
  const ordered = [nature.upStat, "hp", attack, "physicalDefense", "magicalDefense", "speed", "physicalAttack", "magicalAttack"];
  const stats = [...new Set(ordered.filter(stat => stat && stat !== nature.downStat))].slice(0, 3);
  return { values: valuesFor(stats), reason: "性格与配招" };
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const BLOODS = [
  null, "normal", "grass", "fire", "water", "light", "ground", "ice", "dragon", "electric",
  "poison", "bug", "martial", "wing", "moe", "ghost", "evil", "machine", "phantom", "boss",
  null, null, null, null, "exotic", // 官方阵容血脉 ID 24；20–23 未接入。
];
const STATS = LINEUP_IV_STATS;
const OFFICIAL_URL = "https://rocom.qq.com/act/a20250703array/index.html";

export function lineupUrl(code, name) {
  return `${OFFICIAL_URL}?shareData=${encodeURIComponent(code)}&name=${encodeURIComponent(name)}`;
}

export const LINEUP_MODES = { 1: "大世界", 2: "PVP 1v1", 3: "PVP 2v2", 4: "PVP 3v3", 5: "PVP", 6: "PVP 随机", 7: "PVE 挑战替补", 8: "PVE NPC", 9: "PVE BOSS", 10: "PVP 5v5", 11: "PVE 周挑战" };

function readNumber(field, nullable = false) {
  if (nullable && /^0+$/.test(field)) return null;
  if (!/^[A-Za-z0-9_+-/]+~*$/.test(field)) throw new Error("阵容码字段无效");
  return [...field.replace(/~/g, "").replace(/\+/g, "-").replace(/\//g, "_")]
    .reduce((value, char) => value * 64 + ALPHABET.indexOf(char), 0);
}

function writeNumber(value, width, nullable = false) {
  if (value == null && nullable) return "0".repeat(width);
  if (!Number.isSafeInteger(value) || value < 0 || value >= 64 ** width) throw new Error("阵容字段超出范围");
  let text = "";
  do { text = ALPHABET[value % 64] + text; value = Math.floor(value / 64); } while (value);
  return text.padEnd(width, "~");
}

export function decodeLineupCode(input) {
  const text = String(input ?? "").trim().replace(/\\([~_])/g, "$1");
  if (text.length > 4096) throw new Error("阵容码或分享链接过长");
  if (text.startsWith("洛克对局码/")) throw new Error("这是计算对局码，请在千岛工具箱选「导入对局码」");
  if (/#v\d+\.|[?&]share=|^eyJ2I/.test(text)) throw new Error("这是计算对局码，请粘贴游戏或千岛阵容码");
  const links = text.match(/https?:\/\/[^\s#]+/gi) ?? [];
  const shared = links.filter(link => /[?&]shareData=/.test(link));
  if (shared.some(link => !link.startsWith(OFFICIAL_URL + "?"))) throw new Error("请使用官方阵容链接或粘贴阵容码");
  // 游戏分享文案中的阵容码独占一行；只提取原码，不从说明文字推断字段。
  const candidates = text.split(/\r?\n/)
    .map(line => line.trim().replace(/^#+\s*/, ""))
    .filter(line => line.includes("~") && /^[A-Za-z0-9_~+/-]{8,512}$/.test(line));
  for (const link of shared) {
    for (const match of link.matchAll(/[?&]shareData=([^&#\s]*)/g)) candidates.push(match[1]);
  }
  let codes;
  let name = "导入的队伍";
  try {
    codes = [...new Set((candidates.length ? candidates : [text]).map(value =>
      decodeURIComponent(value).replace(/\+/g, "-").replace(/\//g, "_")))];
    const named = shared[0]?.match(/[?&]name=([^&#\s]*)/);
    if (named) name = decodeURIComponent(named[1].replace(/\+/g, " ")).slice(0, 80) || name;
  } catch { throw new Error("分享链接编码无效"); }
  if (codes.length > 1) throw new Error("检测到多个阵容码，请一次只粘贴一套阵容");
  const [code] = codes;
  if (!/^[A-Za-z0-9_~-]{8,512}$/.test(code)) throw new Error("请粘贴完整的游戏／千岛阵容码或官方分享链接");
  if (readNumber(code.slice(0, 2)) !== 1) throw new Error("暂不支持该版本的阵容码");
  const count = readNumber(code[2]);
  if (count < 1 || count > 6 || code.length !== 8 + 39 * count) throw new Error("阵容码不完整：人数或长度不符");
  let offset = 3;
  const read = (width, nullable = false) => {
    const value = readNumber(code.slice(offset, offset + width), nullable);
    offset += width;
    return value;
  };
  const members = Array.from({ length: count }, () => ({
    spriteId: read(5, true), bloodlineId: read(2, true), natureId: read(2, true),
    talents: Array.from({ length: 3 }, () => read(2, true)),
    skills: Array.from({ length: 4 }, () => read(5, true)),
  }));
  const magicId = read(4, true);
  const mode = code[offset] === "0" ? (offset++, null) : read(1);
  for (const member of members) member.overrides = [read(2), read(2)];
  return { name, members, magicId, mode };
}

export function encodeLineupCode(lineup) {
  if (lineup.members.length < 1 || lineup.members.length > 6) throw new Error("阵容需要 1 至 6 个位置");
  const num = writeNumber;
  return num(1, 2) + num(lineup.members.length, 1) + lineup.members.map((member) =>
    num(member.spriteId, 5, true) + num(member.bloodlineId, 2, true) + num(member.natureId, 2, true) +
    member.talents.map((id) => num(id, 2, true)).join("") + member.skills.map((id) => num(id, 5, true)).join(""),
  ).join("") + num(lineup.magicId, 4, true) + (lineup.mode == null ? "0" : num(lineup.mode, 1)) +
    lineup.members.map((member) => member.overrides.map((id) => num(id, 2)).join("")).join("");
}

function effectiveNature(raw) {
  const nature = raw.natureId == null ? NATURES[0] : NATURES[raw.natureId];
  if (!nature) throw new Error(`未支持的性格 ${raw.natureId}`);
  if (raw.overrides.every((value) => value === 0)) return nature.id;
  const [up, down] = raw.overrides;
  if (up > 6 || down > 6) throw new Error("未支持的性格改写");
  const matched = NATURES.find((entry) => entry.upStat === (up ? STATS[up - 1] : nature.upStat) && entry.downStat === (down ? STATS[down - 1] : nature.downStat));
  if (!matched) throw new Error("此性格改写无法用于当前计算器");
  return matched.id;
}

export function importLineupCode(input, snapshot, mapping) {
  const lineup = decodeLineupCode(input);
  const spiritIds = new Set(snapshot.spirits.map((entry) => entry.id));
  const skillIds = new Set(snapshot.skills.map((entry) => entry.id));
  const members = lineup.members.map((raw, index) => {
    if (raw.spriteId == null) {
      if (raw.skills.some(id => id != null) || raw.talents.some(id => id != null) ||
          raw.natureId != null || raw.bloodlineId != null || raw.overrides.some(Boolean)) {
        throw new Error(`第 ${index + 1} 位缺少精灵，请核对阵容码`);
      }
      return null;
    }
    const spiritId = mapping.spirits[raw.spriteId];
    if (!spiritIds.has(spiritId)) throw new Error(`第 ${index + 1} 位精灵尚未支持（${raw.spriteId}），未导入队伍`);
    if (raw.bloodlineId != null && !BLOODS[raw.bloodlineId]) throw new Error(`第 ${index + 1} 位血脉尚未支持（${raw.bloodlineId}）`);
    const four = raw.skills.map((id) => {
      if (id == null) return null;
      const skillId = mapping.skills[id];
      if (!skillIds.has(skillId)) throw new Error(`第 ${index + 1} 位技能尚未支持（${id}），未导入队伍`);
      return skillId;
    });
    const ivs = inspectLineupIvs(raw.talents);
    return {
      spiritId, natureId: effectiveNature(raw), bloodlineType: BLOODS[raw.bloodlineId] ?? "normal",
      displayIvs: ivs.values,
      ...(ivs.status !== "selected" ? { ivsPending: true } : {}),
      skills: { four, single: four.find(Boolean) ?? null },
      lineupSource: raw,
    };
  });
  if (!members.some(Boolean)) throw new Error("阵容中没有精灵");
  return {
    name: lineup.name,
    members: Array.from({ length: 6 }, (_, index) => members[index] ?? null),
    lineup: { magicId: lineup.magicId, mode: lineup.mode, count: lineup.members.length },
  };
}

function externalId(table, localId, original, label, preferred) {
  if (!localId) return null;
  if (original != null && table[original] === localId) return original;
  if (preferred != null && table[preferred] === localId) return preferred;
  const candidates = Object.keys(table).filter((id) => table[id] === localId);
  if (candidates.length !== 1) throw new Error(`${label}${candidates.length ? "有多个游戏 ID，尚未核定导出项" : "尚无游戏 ID 映射"}`);
  return Number(candidates[0]);
}

function skillId(value) { return typeof value === "string" ? value : value?.skillId ?? value?.id ?? null; }

export function usesAutomaticLineupMagic(team) {
  return !team?.lineup || team.lineup.magicSelection === "auto" || !Object.prototype.hasOwnProperty.call(team.lineup, "magicId");
}

export function defaultLineupMagicId(team, snapshot) {
  const spirits = new Map(snapshot.spirits.map((spirit) => [spirit.id, spirit]));
  const hasBoss = (team?.members ?? []).some((member) => member &&
    (member.bloodlineType === "boss" || spirits.get(member.spiritId)?.stage === "首领"));
  return hasBoss ? 104007 : 104002;
}

export function exportLineupCode(team, snapshot, mapping, options = {
  ...(team.lineup ?? { mode: 5 }),
  magicId: usesAutomaticLineupMagic(team) ? defaultLineupMagicId(team, snapshot) : team.lineup.magicId,
}) {
  if (!team.members.some(Boolean)) throw new Error("请先添加队伍成员");
  const spirits = new Map(snapshot.spirits.map((entry) => [entry.id, entry]));
  const skills = new Map(snapshot.skills.map((entry) => [entry.id, entry]));
  const members = team.members.map((member, index) => {
    if (!member) return { spriteId: null, bloodlineId: null, natureId: null, talents: [null, null, null], skills: [null, null, null, null], overrides: [0, 0] };
    const spirit = spirits.get(member.spiritId);
    if (!spirit) throw new Error(`第 ${index + 1} 位精灵数据不存在`);
    if (member.skills.four.slice(4).some(skillId)) throw new Error(`${spirit.fullName}超过四个技能，请先保留四个技能再导出`);
    const source = member.lineupSource;
    const natureId = normalizeNatureId(member.natureId);
    const unchangedNature = source && effectiveNature(source) === natureId;
    const bloodlineType = member.bloodlineType ?? (spirit.stage === "首领" ? "boss" : "normal");
    const bloodlineId = BLOODS.indexOf(bloodlineType);
    if (bloodlineId < 1) throw new Error(`${spirit.fullName}的血脉无法导出`);
    const originalTalents = source?.spriteId && mapping.spirits[source.spriteId] === member.spiritId ? source.talents : [null, null, null];
    const originalValues = inspectLineupIvs(originalTalents).values;
    const unchangedIvs = STATS.every(stat => Number(member.displayIvs?.[stat] ?? 0) === originalValues[stat]);
    const selected = STATS.flatMap((stat, index) => Number(member.displayIvs?.[stat] ?? 0) > 0 ? [index + 79] : []);
    if (!unchangedIvs && selected.length > 3) throw new Error(`${spirit.fullName}超过三项个体选择，无法导出`);
    return {
      spriteId: externalId(mapping.spirits, member.spiritId, source?.spriteId, spirit.fullName),
      bloodlineId: source && (BLOODS[source.bloodlineId] ?? "normal") === bloodlineType ? source.bloodlineId : bloodlineId,
      natureId: unchangedNature ? source.natureId : (NATURES.findIndex((nature) => nature.id === natureId) || null),
      overrides: unchangedNature ? source.overrides : [0, 0],
      // 未编辑时原样保留未知字段；编辑后仅导出所选属性，不编码具体数值。
      talents: unchangedIvs ? originalTalents : Array.from({ length: 3 }, (_, index) => selected[index] ?? null),
      skills: Array.from({ length: 4 }, (_, slot) => {
        const id = skillId(member.skills.four[slot]);
        if (id && !skills.has(id)) throw new Error(`${spirit.fullName}的技能数据不存在`);
        // 旧配置的预览技能名导出为正式技能，游戏 ID 仍从已核验映射中取得。
        const canonicalId = mapping.skillAliases?.[id] ?? id;
        const preferred = mapping.skillExportIdsBySpirit?.[member.spiritId]?.[canonicalId] ?? mapping.skillExportIds?.[canonicalId];
        return externalId(mapping.skills, canonicalId, source?.skills[slot], skills.get(id)?.name ?? "技能", preferred);
      }),
    };
  });
  const last = team.members.reduce((last, member, i) => member ? i + 1 : last, 0);
  const count = Math.max(last, Math.min(6, team.lineup?.count ?? 6));
  const code = encodeLineupCode({ members: members.slice(0, count), magicId: options.magicId ?? null, mode: options.mode ?? null });
  return { code, url: lineupUrl(code, team.name) };
}
