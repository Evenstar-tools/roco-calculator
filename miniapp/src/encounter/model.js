import { decodeCompressedJson } from "../data/compressed-json.js";
import payload from "./generated/catalog.js";
import {
  calculateOwnPanel, compareEvilExchange, compareObservedHp, exchangeRowEnabled, getOwnSkillIds,
  incomingReadingVerdict, intersectNatureCases, natureAxisState, observationMatch,
  outgoingReadingVerdict, previewMatchup, readIncomingObservation, readOutgoingObservations, resolveOwnPreset
} from "./generated/rules.js";
import { ENCOUNTER_STATE_KEY, MINIAPP_MEMORY_ENABLED_KEY } from "../state/encounter-storage.js";

export const STATS = { hp: "生命", physicalAttack: "物攻", magicalAttack: "魔攻", physicalDefense: "物防", magicalDefense: "魔防", speed: "速度" };
export const BANDS = [["down", "减"], ["neutral", "平"], ["up", "加"]];
const WHALE_PARTNER = "spirit_4e7acb9d14c8f373";
const zeros = () => Object.fromEntries(Object.keys(STATS).map(key => [key, 0]));
export const noDice = () => ({ id: "none", values: {} });
export const blankLog = () => ({
  outgoing: Array.from({ length: 4 }, () => ({})),
  incoming: Array.from({ length: 2 }, () => ({ skillId: "", unit: "total", conditions: {} })),
  exchange: { healing: "", percent: "10" }
});
let cachedData, session;

export function loadEncounterData() {
  if (!cachedData) {
    const data = decodeCompressedJson(payload, "奇遇数据");
    const { catalog } = data;
    data.spirits = new Map(catalog.spirits.map(row => [row.id, row]));
    data.skills = new Map(catalog.skills.map(row => [row.id, row]));
    data.initialIds = new Map(data.formMappings.map(row => [row.sourceId, row.initialId]));
    cachedData = data;
  }
  return cachedData;
}
export function wildForm(id, data) {
  const row = data.spirits.get(id);
  if (!row) return null;
  const mapped = data.spirits.get(row.initialFormId || data.initialIds.get(id));
  if (mapped) return mapped;
  if (row.stage !== "一阶" && row.evolutionFamilyId) {
    const family = data.catalog.spirits.filter(form => form.evolutionFamilyId === row.evolutionFamilyId && form.stage === "一阶");
    if (family.length === 1) return family[0];
  }
  return row;
}
export function makeProfile(id, spiritId, data) {
  const spirit = data.spirits.get(spiritId);
  const preset = spirit && resolveOwnPreset(spiritId, data.catalog, data.presetLibrary, data.traitCatalog, null);
  const skills = preset?.skillIds ?? (spirit ? getOwnSkillIds(data.catalog, spiritId).filter(key =>
    ["physical", "magical"].includes(data.skills.get(key)?.category) && data.skills.get(key).basePower > 1) : []);
  return {
    id, name: spirit?.name ?? "我的配置", spiritId: spirit?.id ?? "", level: 60, awakening: preset?.awakening ?? 5,
    natureId: preset?.natureId ?? "neutral", ivs: preset?.displayIvs ?? zeros(),
    manual: false, panel: {}, panelIncludesDice: false, skills: Array.from({ length: 4 }, (_, i) => skills[i] ?? ""),
    conditions: {}, dice: noDice(), trait: preset?.trait ?? { stacks: 0, active: false }, log: blankLog()
  };
}
export function initialSession(data) {
  return { version: 1, activeId: "first", profiles: [makeProfile("first", "", data)], targetId: "",
    level: 41, shiny: false, hp: "", targetDice: noDice(), direction: "outgoing", outSlot: 0, inSlot: 0 };
}
export function readSession(storage, data) {
  if (session) return session;
  try {
    if (storage.get(MINIAPP_MEMORY_ENABLED_KEY) !== false) {
      const saved = storage.get(ENCOUNTER_STATE_KEY);
      if (saved?.version === 1 && Array.isArray(saved.profiles) && saved.profiles.some(p => p.id === saved.activeId)
        && saved.profiles.every(p => p.log?.outgoing?.length === 4 && p.log?.incoming?.length === 2 && p.skills?.length === 4 && p.dice && p.trait)
        && saved.targetDice && (saved.level === "all" || (Number.isInteger(saved.level) && saved.level >= 1 && saved.level <= 60))) return saved;
    }
  } catch { /* A fresh session also works without storage. */ }
  return initialSession(data);
}
export function saveSession(value, storage) {
  session = value;
  try { if (storage.get(MINIAPP_MEMORY_ENABLED_KEY) !== false) storage.set(ENCOUNTER_STATE_KEY, value); }
  catch { /* Keep the in-memory round available on return. */ }
}
export const hasValue = value => value !== "" && value != null;
export function hasMeasurements(state) {
  return hasValue(state.hp) || state.profiles.some(p => hasValue(p.log.exchange.healing)
    || p.log.outgoing.some(o => hasValue(o.damage) || hasValue(o.percent)) || p.log.incoming.some(o => hasValue(o.damage)));
}
export function resetRound(state, targetId = state.targetId) {
  return { ...state, targetId, shiny: targetId === state.targetId && state.shiny, hp: "", targetDice: noDice(),
    outSlot: 0, inSlot: 0, profiles: state.profiles.map(p => ({ ...p, log: blankLog() })) };
}
export function panelFor(profile, data) {
  try {
    if (profile.manual) {
      const panel = Object.fromEntries(Object.keys(STATS).map(key => [key, Number(profile.panel[key])]));
      if (Object.values(panel).some(value => !Number.isSafeInteger(value) || value < 1 || value > 1000000)) throw new Error("手填面板的六项属性都需为正整数");
      return { panel };
    }
    const spirit = data.spirits.get(profile.spiritId);
    return { panel: calculateOwnPanel({ raceStats: spirit?.raceStats, level: Number(profile.level),
      natureId: profile.natureId, displayIvs: numericFields(profile.ivs) }, data.catalog) };
  } catch (error) { return { error: error.message }; }
}
function numericFields(object = {}) {
  return Object.fromEntries(Object.entries(object).filter(([, v]) => hasValue(v)).map(([k, v]) => [k, typeof v === "boolean" ? v : Number(v)]));
}
function diceInput(dice) { return dice.id === "custom" ? [[], numericFields(dice.values)] : [[dice.id], {}]; }
export function getPreview(state, profile, data) {
  if (!data.spirits.has(state.targetId)) return { targetHpByLevel: [], targetBodyHpByLevel: [], targetLevels: [], outgoing: [], incomingList: [] };
  const fallback = !profile.spiritId;
  const own = fallback ? makeProfile("hp", WHALE_PARTNER, data) : profile;
  const { panel, error } = panelFor(own, data);
  const [targetDiceIds, targetDiceEffects] = diceInput(state.targetDice);
  const base = { targetId: state.targetId, level: state.level, targetShiny: state.shiny, targetDiceIds, targetDiceEffects };
  const [ownDiceIds, ownDiceEffects] = diceInput(own.dice);
  const args = { ...base, profile: { spiritId: own.spiritId, level: Number(own.level), awakening: Number(own.awakening),
      panel, panelIncludesDice: own.manual && own.panelIncludesDice }, skillIds: fallback ? [] : own.skills,
    skillOverrides: Object.fromEntries(Object.entries(own.conditions).map(([id, settings]) => [id, numericFields(settings)])),
    incomingSkillIds: fallback ? [] : own.log.incoming.map(slot => slot.skillId),
    incomingOverridesList: own.log.incoming.map(slot => numericFields(slot.conditions)),
    ownTrait: { active: Boolean(own.trait.active), stacks: Number(own.trait.stacks) }, ownDiceIds, ownDiceEffects };
  const preview = previewMatchup(args, data.catalog, data.diceCatalog, data.traitCatalog);
  if (!preview.targetHpByLevel.length && !fallback) {
    const helper = makeProfile("hp", WHALE_PARTNER, data);
    const hp = previewMatchup({ ...base, profile: { spiritId: helper.spiritId, level: 60, awakening: 5, panel: panelFor(helper, data).panel } },
      data.catalog, data.diceCatalog, data.traitCatalog);
    return { ...preview, targetHpByLevel: hp.targetHpByLevel, targetBodyHpByLevel: hp.targetBodyHpByLevel,
      targetLevels: hp.targetLevels, evilExchangeUnavailableReason: hp.evilExchangeUnavailableReason, reason: error || preview.reason };
  }
  return preview;
}
export function range(values) {
  if (!values?.length) return "—";
  const min = Math.min(...values), max = Math.max(...values);
  return min === max ? String(min) : min + "–" + max;
}
const caseId = p => p.targetLevel + ":" + p.natureId;
const hpBand = n => n.upStat === "hp" ? "up" : n.downStat === "hp" ? "down" : "neutral";
export const exchangeOn = profile => exchangeRowEnabled(profile.exchangeSetting, profile.spiritId);
export function evaluateReadings(state, profile, preview, data) {
  const natures = data.catalog.natures, levels = preview.targetLevels ?? [];
  const groups = [], axesGroups = Object.fromEntries(Object.keys(STATS).map(key => [key, []]));
  const evidence = [], bySlot = { outgoing: [], incoming: [] };
  const hpPredictions = (preview.targetHpByLevel ?? []).flatMap(row => natures.map(n => ({
    targetLevel: row.level, natureId: n.id, upStat: n.upStat, downStat: n.downStat, hpMax: row[hpBand(n)]
  })));
  const raw = profile.log.outgoing.map(o => ({
    damage: hasValue(o.damage) ? Number(o.damage) : null,
    remainingPercent: hasValue(o.percent) ? Number(o.percent) : null
  }));
  const { observed } = readOutgoingObservations({ observed: raw }, "game0", 4);
  let invalid = false, incomplete = false;
  function add(direction, index, obs, row, single) {
    if (!single) return;
    const skill = data.skills.get(row?.skillId);
    const name = skill?.name || (direction === "outgoing" ? "出招" : "受击") + (index + 1);
    const values = direction === "incoming" ? [obs?.unit === "perHit" ? "单段 " + obs.inputDamage : "掉血 " + profile.log.incoming[index].damage]
      : [hasValue(raw[index].damage) && "伤害 " + raw[index].damage, hasValue(raw[index].remainingPercent) && "余血 " + raw[index].remainingPercent + "%"].filter(Boolean);
    const item = { direction, index, label: name + " · " + values.join(" / "), text: single.text, tone: single.tone };
    bySlot[direction][index] = item;
    evidence.push(item);
    if (obs?.invalid) { invalid = true; return; }
    if (!obs) return;
    if (row?.status !== "estimated") { incomplete = true; return; }
    const incoming = direction === "incoming";
    const hits = row.predictions.filter(p => observationMatch(p, obs));
    if (!incoming && hits.length && hits.every(p => p.damage >= p.hpMax)) return;
    const stat = skill.category === "physical" ? (incoming ? "physicalAttack" : "physicalDefense") : (incoming ? "magicalAttack" : "magicalDefense");
    const statHits = obs.damage == null ? hits : row.predictions.filter(p => observationMatch(p, { damage: obs.damage }));
    axesGroups[stat].push(statHits.map(caseId));
    groups.push(hits.map(caseId));
    if (!incoming && obs.damage == null) axesGroups.hp.push(hits.map(caseId));
  }
  raw.forEach((reading, i) => {
    const row = preview.outgoing?.[i];
    if (reading.damage > 1000000) observed[i] = { invalid: true };
    const obs = observed[i];
    add("outgoing", i, obs, row, outgoingReadingVerdict(row, obs, reading, "game0", data.skills.get(row?.skillId)?.category, hpPredictions));
  });
  const hp = compareObservedHp({ outgoing: preview.outgoing, observed, hpPredictions });
  if (hp.status !== "empty") { const ids = hp.matchedPredictions.map(caseId); groups.push(ids); axesGroups.hp.push(ids); }
  profile.log.incoming.forEach((slot, i) => {
    if (!hasValue(slot.damage)) return;
    const row = preview.incomingList?.[i];
    const obs = readIncomingObservation({ incomingDamages: [Number(slot.damage)], incomingDamageUnits: [slot.unit] }, 0, row);
    add("incoming", i, obs, row, incomingReadingVerdict(row, obs, "game0", data.skills.get(row?.skillId)?.category));
  });
  function addHp(direction, label, ids, message, valid = true, available = true) {
    evidence.push({ direction, label, text: message, tone: valid && available && ids.length ? "good" : "bad" });
    if (!valid) { invalid = true; return; }
    if (!available) { incomplete = true; return; }
    groups.push(ids); axesGroups.hp.push(ids);
  }
  if (hasValue(state.hp)) {
    const valid = Number.isSafeInteger(Number(state.hp)) && Number(state.hp) > 0;
    const ids = hpPredictions.filter(p => p.hpMax === Number(state.hp)).map(caseId);
    addHp("hp", "总血量 " + state.hp, ids, !valid ? "请输入正整数" : ids.length ? "与血量档吻合" : "与三档血量不符", valid, hpPredictions.length > 0);
  }
  const ex = profile.log.exchange;
  const exchange = compareEvilExchange({ healing: exchangeOn(profile) ? ex.healing : "", targetPercent: hasValue(ex.percent) ? Number(ex.percent) : NaN,
    hpByLevel: preview.evilExchangeUnavailableReason ? [] : preview.targetBodyHpByLevel, natures });
  if (exchange.used) addHp("exchange", "恶念交换 · 回血 " + ex.healing, exchange.candidates,
    exchange.status === "matched" ? "与本体回血吻合" : exchange.status === "conflict" ? "与本体回血不符" : preview.evilExchangeUnavailableReason || "请核对回血和准确比例",
    !exchange.invalid, exchange.status !== "unavailable");
  const combined = intersectNatureCases(natures, levels, groups);
  const ready = groups.length > 0 && combined.matching.length > 0 && !invalid && !incomplete;
  const axes = Object.entries(STATS).map(([key, label]) => {
    const separate = intersectNatureCases(natures, levels, axesGroups[key]);
    const value = separate.conflict ? "冲突" : ready ? natureAxisState(combined.matching, key)
      : separate.used ? natureAxisState(separate.matching, key) : "—";
    return { key, label, value };
  });
  const title = invalid ? "输入有误" : incomplete ? "条件待补" : !groups.length ? "待实测"
    : !combined.matching.length ? "读数待复核" : combined.matching.length === 1 ? combined.matching[0].name : combined.matching.length + " 种候选";
  return { title, ready, axes, matches: ready ? combined.matching : [], evidence, bySlot, hp, exchange,
    levels: [...new Set(combined.candidates.map(key => Number(key.split(":")[0])))] };
}
