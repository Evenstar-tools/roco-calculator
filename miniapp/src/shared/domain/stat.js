import { DEFAULT_DISPLAY_IV, STAT_KEYS } from "./constants.js";

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

export function normalizeDisplayIv(displayIv) {
  const numeric = Number(displayIv);
  return clamp(Number.isFinite(numeric) ? numeric : 0, 0, 100) / 6;
}

// 基础能力是游戏面板生成规则；战斗强化和伤害截断另行处理。
export function statRound(value) {
  return Math.round(value);
}

// HP与非60级速度沿用既有规则。
function roundLegacyScaledStat(value, normalizedIv) {
  const floor = Math.floor(value);
  const isZeroIvHalfTie = normalizedIv === 0 &&
    Math.abs(value - floor - 0.5) < Number.EPSILON * Math.max(100, Math.abs(value));
  return isZeroIvHalfTie ? floor + 1 : statRound(value);
}

export function hasCompleteRaceStats(raceStats) {
  return Boolean(
    raceStats &&
      STAT_KEYS.every(
        (kind) => Number.isInteger(raceStats[kind]) && raceStats[kind] > 0,
      ),
  );
}

export function calculatePanelStat({
  spirit,
  kind,
  race,
  displayIv = DEFAULT_DISPLAY_IV,
  natureMultiplier = 1,
  level = 60,
}) {
  const numericLevel = Number(level);
  if (!Number.isSafeInteger(numericLevel) || numericLevel < 1) {
    throw new RangeError("level must be a positive integer");
  }
  const normalizedIv = normalizeDisplayIv(displayIv);
  const isHp = kind === "hp";
  if (!isHp && numericLevel === 60) {
    // 首领对照只覆盖原种族、60 级、该项零个体且无性格修正的面板。
    const observed = spirit?.previewIdentity?.neutralPanel60?.[kind];
    if (observed && normalizedIv === 0 && Number(natureMultiplier) === 1 &&
        Number(race) === observed.race && Number.isInteger(observed.value)) return observed.value;
    // 60级速度和双攻双防分别缩放种族、个体。锤头鹳魔攻75/60为176，
    // 彩蝶鲨双防105/0为175，两种配法合并成等效种族105会抹去这个差异。
    const raceTerm = Math.fround(Math.fround(Number(race) / 100) * 110);
    const ivTerm = Math.fround(Math.fround((3 * normalizedIv) / 100) * 110);
    const base = statRound(Math.fround(raceTerm + ivTerm)) + 10;
    const nature = Number(natureMultiplier);
    const natureAdjusted = kind === "speed" ? base * nature : Math.fround(base * Math.fround(nature));
    return statRound(natureAdjusted) + 50;
  }
  if (isHp || kind === "speed") {
    const scaled = roundLegacyScaledStat(
      ((isHp ? 2 * numericLevel + 50 : numericLevel + 50) / 100) *
        (Number(race) + 3 * normalizedIv),
      normalizedIv,
    );
    return statRound((scaled + (isHp ? numericLevel + 10 : 10)) * Number(natureMultiplier)) +
      (isHp ? 100 : 50);
  }
  // 非60级双攻双防保持既有S5试算，百分比缩放使用单精度。
  const qualifiedRace = Math.fround(Number(race) + 3 * normalizedIv);
  const racePercent = Math.fround(qualifiedRace / 100);
  const scaled = Math.fround(racePercent * (numericLevel + 50));
  const base = statRound(scaled) + 10;
  const natureAdjusted = Math.fround(base * Math.fround(Number(natureMultiplier)));
  return statRound(natureAdjusted) + 50;
}

export function calculateAllPanelStats({
  spirit,
  raceStats = spirit?.raceStats,
  egg = false,
  displayIvs = {},
  natureMultipliers = {},
  level = 60,
}) {
  if (!hasCompleteRaceStats(raceStats)) {
    throw new TypeError("种族值待确认");
  }
  const stats = Object.fromEntries(
    STAT_KEYS.map((kind) => [
      kind,
      calculatePanelStat({
        spirit,
        kind,
        race: raceStats[kind],
        displayIv: displayIvs[kind] ?? DEFAULT_DISPLAY_IV,
        natureMultiplier: natureMultipliers[kind] ?? 1,
        level,
      }),
    ]),
  );
  return egg ? scaleEggStats(stats) : stats;
}

export function scaleEggStats(stats) {
  return Object.fromEntries(STAT_KEYS.map(key => [key, statRound(stats[key] * 0.8)]));
}
