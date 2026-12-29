import { createRuntimeTaro } from "../services/runtime-taro.js";
import { MINIAPP_VERSION } from "../version.js";
import { createStorageAdapter } from "../services/storage-adapter.js";
import { configEntrySignature, configPresetsBySpirit, MINIAPP_CONFIG_LIBRARY_KEY, parseBundledConfigLibrary } from "../state/config-library.js";
import { MINIAPP_FAVORITES_KEY } from "../state/favorites.js";
import { getSnapshotIndexes } from "../shared/domain/snapshot-indexes.js";
import { getNature, STAT_LABELS } from "../shared/domain/natures.js";
import { getTraitView } from "../shared/domain/calculator-view-model.js";
import { canRecommendSpirit } from "../shared/domain/spirit-discovery.js";
import { hasCompleteRaceStats } from "../shared/domain/stat.js";
import { getBossBloodlineConflicts } from "../shared/domain/skill-loadout.js";
import { getSpiritSkillSlotCapacity, normalizeSkillSlots } from "../shared/domain/skill-slot-capacity.js";
import { createInitialState } from "../shared/state/defaults.js";
import { selectSpirit } from "../shared/state/calculator-session.js";
import { cloneEquippedSkill } from "../shared/state/spirit-configs.js";
import { extractTraitValues, canonicalTraitControlKey } from "../shared/state/trait-values.js";
import { assertRepositoryEnvironment } from "../shared/state/server-storage.js";

const FORMAT = "rock-calculator.favorite-config-library";
const version = { format: FORMAT, schemaVersion: 1 };
const unique = array => [...new Set(array)];
const ids = entries => entries.map(item => item.spiritId);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export const MAX_BYTES = 5 * 1024 * 1024;
const maxEntries = 2000;

export function bundled(library, entry) {
  const signature = library.commonConfig.entrySignatures[entry.spiritId];
  return Boolean(signature && signature === configEntrySignature(entry));
}

function asEntry(side, snapshot) {
  const { spiritId, displayIvs } = side;
  const slots = normalizeSkillSlots(side.skills?.four, getSpiritSkillSlotCapacity(snapshot, spiritId)).map(cloneEquippedSkill);
  return { spiritId, natureId: side.natureId ?? side.nature, displayIvs,
    skills: slots.map(slot => typeof slot === "string" ? slot : slot?.skillId ?? slot?.id ?? null),
    traitValues: extractTraitValues({ ...side, skills: { four: slots, single: cloneEquippedSkill(side.skills?.single) } }, snapshot) };
}

export function saveEntry(snapshot, side) {
  if (side.battleForm) throw new Error("临时形态不能保存，请切回原形态");
  const result = parseBundledConfigLibrary({ ...version, entries: [asEntry(side, snapshot)] }, { snapshot });
  if (!result.entries.length || result.preview.missingSkills) throw new Error("精灵或技能数据无效，请重新选择");
  return result.entries[0];
}

export function activateEntry({ snapshot, store }, spiritId, entry, side) {
  const spirit = getSnapshotIndexes(snapshot).spirits[spiritId];
  if (!spirit || !canRecommendSpirit(spirit) || !hasCompleteRaceStats(spirit.raceStats)) {
    throw new Error("当前形态尚不能代入计算");
  }
  const personalConfiguration = entry ? configPresetsBySpirit([entry])[spiritId] : null;
  if (personalConfiguration && getBossBloodlineConflicts(snapshot, personalConfiguration).length) {
    throw new Error("请先更换首领的血脉技能");
  }
  const { state } = selectSpirit(store.getState(), {
    snapshot, initialState: createInitialState(snapshot), side, spiritId, personalConfiguration,
  });
  store.dispatch({ type: "state/replace", value: state, application: "apply" });
}

export function exportLibrary(snapshot, { configLibrary, favoriteIds }, selectedIds) {
  assertRepositoryEnvironment("cn", snapshot);
  const selected = selectedIds && new Set(selectedIds);
  const include = id => !selected || selected.has(id);
  const entries = configLibrary.entries.filter(item => include(item.spiritId)).map(entry => ({
    ...entry, skills: normalizeSkillSlots(entry.skills, getSpiritSkillSlotCapacity(snapshot, entry.spiritId)),
  }));
  const favoriteSpiritIds = unique(favoriteIds.filter(include));
  if (!entries.length && !favoriteSpiritIds.length) throw new Error("没有可导出的配置或收藏");
  return JSON.stringify({ ...version, serverId: "cn", appVersion: MINIAPP_VERSION,
    versions: createInitialState(snapshot).versions, exportedAt: new Date().toISOString(),
    entryCount: entries.length, favoriteSpiritIds, entries });
}

function decode(json, snapshot) {
  if (typeof json !== "string" || !json.trim()) throw new Error("请粘贴配置库 JSON 或选择文件");
  let bytes = 0;
  for (const char of json) {
    const n = char.codePointAt(0);
    bytes += n < 128 ? 1 : n < 2048 ? 2 : n < 65536 ? 3 : 4;
    if (bytes > MAX_BYTES) throw new Error("配置库不能超过 5 MB");
  }
  let data;
  try { data = JSON.parse(json.trim()); } catch { throw new Error("JSON 无法解析，请检查是否复制完整"); }
  let legacy;
  if (Array.isArray(data)) {
    const entries = [];
    legacy = [];
    for (const item of data) {
      if (item?.kind === "spirit" && typeof item.spiritId === "string") legacy.push(item.spiritId);
      for (const side of Object.values(item?.state?.sides ?? {})) {
        if (!side?.spiritId) continue;
        const entry = asEntry(side, snapshot);
        entry.displayIvs = Object.fromEntries(Object.keys(STAT_LABELS).map(key => [key, Number(side.displayIvs?.[key])]));
        entries.push(entry);
        legacy.push(entry);
      }
    }
    data = { ...version, entries };
  }
  if ((data?.serverId ?? "cn") !== "cn") throw new Error("仅支持国服配置库");
  if (data?.format !== FORMAT || data.schemaVersion !== 1 || !Array.isArray(data.entries)) {
    throw new Error("请选择洛克计算器 v1 配置库");
  }
  const favorites = data.favoriteSpiritIds;
  if (favorites !== undefined && (!Array.isArray(favorites) || favorites.some(id => typeof id !== "string"))) {
    throw new Error("配置库收藏列表无效");
  }
  if (data.entries.length > maxEntries || favorites?.length > maxEntries) throw new Error("配置或收藏超过 2000 条");
  return { data, legacy };
}

export function differences(snapshot, old, entry) {
  const { spirits, skills } = getSnapshotIndexes(snapshot);
  const result = [];
  function compare(label, a, b, format = value => value ?? "默认") {
    if (a !== b) result.push(label + " " + format(a) + " → " + format(b));
  }
  compare("性格", old.natureId, entry.natureId, id => getNature(id).name);
  for (const [key, label] of Object.entries(STAT_LABELS)) compare(label, old.displayIvs[key], entry.displayIvs[key]);
  entry.skills.forEach((id, i) => compare("技能" + (i + 1), old.skills[i] ?? null, id, value => skills[value]?.name ?? "空"));
  const controls = new Map();
  for (const role of ["attacker", "defender"]) {
    for (const control of getTraitView(snapshot, spirits[entry.spiritId], role)?.inputs ?? []) {
      if (control.scope !== "battle") controls.set(canonicalTraitControlKey(control), control);
    }
  }
  for (const [key, control] of controls) {
    compare(control.label, old.traitValues[key] ?? control.defaultValue, entry.traitValues[key] ?? control.defaultValue,
      v => control.options?.find(option => option.value === v)?.label ??
        (typeof v === "boolean" ? v ? "开启" : "关闭" : v ?? "默认"));
  }
  return result;
}

// 与内置包共用条目清洗。个人文件的收藏名单、手改冲突和旧版 4→7 槽须单独处理。
export function previewLibrary(snapshot, current, text) {
  assertRepositoryEnvironment("cn", snapshot);
  const { data, legacy } = decode(text, snapshot);
  const { spirits } = getSnapshotIndexes(snapshot);
  const last = new Map(), seen = new Set(), issues = [];
  const versions = createInitialState(snapshot).versions;
  for (const [key, label] of [["data", "数据"], ["rules", "规则"]]) {
    if (data.versions?.[key] && versions[key] && data.versions[key] !== versions[key]) issues.push(label + "版本不同，按当前版本校验");
  }
  for (const [i, row] of data.entries.entries()) {
    const id = row?.spiritId;
    if (typeof id !== "string" || !Object.hasOwn(spirits, id)) {
      issues.push("第 " + (i + 1) + " 条精灵不存在，已跳过");
      continue;
    }
    const name = spirits[id].fullName;
    if (seen.has(id)) issues.push(name + " 重复，取最后一条有效配置");
    seen.add(id);
    const count = getSpiritSkillSlotCapacity(snapshot, id);
    if (!Array.isArray(row.skills) || ![4, count].includes(row.skills.length) ||
      row.skills.some(skill => skill !== null && typeof skill !== "string") ||
      !row.traitValues || typeof row.traitValues !== "object" || Array.isArray(row.traitValues)) {
      issues.push(name + " 技能或特性格式无效，已跳过");
      continue;
    }
    last.set(id, [...(last.get(id) ?? []), row]);
  }
  const parsed = parseBundledConfigLibrary({ ...version, entries: [...last.values()].flat() }, { snapshot });
  if (parsed.preview.invalidEntries) issues.push("性格或个体无效，跳过 " + parsed.preview.invalidEntries + " 条");
  const { configLibrary, favoriteIds } = current;
  const local = new Map(configLibrary.entries.map(entry => [entry.spiritId, entry]));
  const added = [], conflicts = [];
  let unchanged = 0;
  for (const entry of parsed.entries) {
    const id = entry.spiritId, name = spirits[id].fullName;
    const raw = last.get(id).slice().reverse().find(row => row.natureId === entry.natureId &&
      Object.keys(STAT_LABELS).every(key => row.displayIvs?.[key] === entry.displayIvs[key]));
    const capacity = getSpiritSkillSlotCapacity(snapshot, id);
    if (entry.skills.length !== capacity) {
      entry.skills = normalizeSkillSlots(entry.skills, capacity);
      issues.push(name + " 已补齐 7 个技能槽");
    }
    raw.skills.forEach((skill, i) => {
      if (skill && !entry.skills[i]) issues.push(name + " 第 " + (i + 1) + " 槽技能不存在，已清空");
    });
    for (const [key, value] of Object.entries(raw.traitValues)) {
      if (!Object.is(entry.traitValues[key], value)) {
        delete entry.traitValues[key];
        issues.push(name + " 已忽略不支持的特性项");
      }
    }
    const before = local.get(id);
    if (!before) { added.push(entry); continue; }
    const changes = differences(snapshot, before, entry);
    if (!changes.length) unchanged += 1;
    else conflicts.push({ entry, changes, common: bundled(configLibrary, before) });
  }
  let favorites = unique(data.favoriteSpiritIds ?? ids(parsed.entries));
  if (legacy) {
    const valid = new Set(ids(parsed.entries));
    favorites = unique(legacy.flatMap(record => typeof record === "string" ? [record] :
      valid.has(record.spiritId) ? [record.spiritId] : []));
    if (favorites.length > maxEntries) throw new Error("收藏超过 2000 条");
  }
  const invalid = favorites.filter(id => !Object.hasOwn(spirits, id)).length;
  if (invalid) issues.push("跳过 " + invalid + " 个未知收藏");
  const favoritesAdded = favorites.filter(id => Object.hasOwn(spirits, id) && !favoriteIds.includes(id));
  return { added, conflicts, unchanged, favoritesAdded, issues };
}

export function updateEntries(current, { upsert = [], remove, favoriteIds = current.favoriteIds }) {
  const { configLibrary } = current;
  const entries = new Map(configLibrary.entries.map(item => [item.spiritId, item]));
  const commonConfig = { ...configLibrary.commonConfig, entrySignatures: { ...configLibrary.commonConfig.entrySignatures } };
  if (remove) entries.delete(remove);
  for (const entry of upsert) entries.set(entry.spiritId, entry);
  for (const id of [remove, ...ids(upsert)]) if (id) delete commonConfig.entrySignatures[id];
  return { configLibrary: { ...configLibrary, commonConfig, entries: [...entries.values()] }, favoriteIds: unique(favoriteIds) };
}

export function mergePreview(current, preview, selected) {
  return updateEntries(current, {
    upsert: [...preview.added, ...preview.conflicts.filter(row => selected.includes(row.entry.spiritId)).map(row => row.entry)],
    favoriteIds: [...current.favoriteIds, ...preview.favoritesAdded],
  });
}

function storedValue(raw, fallback) {
  if (raw == null || raw === "") return fallback;
  try { return typeof raw === "string" ? JSON.parse(raw) : raw; }
  catch { throw new Error("本机存档无法读取，未写入"); }
}

// 内置包 commit 会重写常用包签名且不支持删除。个人修改沿用同一存储键和仓库读回，避免污染内置包版本。
export function persistLibrary({ snapshot, services }, before, next) {
  const storage = services.storage ?? createStorageAdapter(createRuntimeTaro());
  const repo = services.configLibraryRepository;
  const favorites = services.favoritesRepository;
  const read = () => ({ configLibrary: repo.load(snapshot, { repair: false }), favoriteIds: favorites.list() });
  const original = storage.get(MINIAPP_CONFIG_LIBRARY_KEY);
  const stored = storedValue(original, { entries: [] });
  const savedIds = () => storedValue(storage.get(MINIAPP_FAVORITES_KEY), []);
  if ((stored?.schemaVersion ?? 1) !== 1 || stored?.entries?.length !== before.configLibrary.entries.length ||
    !same(read(), before) || !same(savedIds(), before.favoriteIds)) {
    throw new Error("本机存档版本不符或已变化，请返回后重新打开");
  }
  const writeLibrary = !same(before.configLibrary, next.configLibrary);
  const writeFavorites = !same(before.favoriteIds, next.favoriteIds);
  try {
    if (writeLibrary) storage.set(MINIAPP_CONFIG_LIBRARY_KEY, next.configLibrary);
    if (writeFavorites) favorites.replace(next.favoriteIds);
    const saved = read();
    if (!same(saved, next) || !same(savedIds(), saved.favoriteIds)) {
      throw new Error("配置读回不一致");
    }
    return saved;
  } catch {
    try {
      if (writeLibrary) {
        if (original === undefined || original === "") storage.remove(MINIAPP_CONFIG_LIBRARY_KEY);
        else storage.set(MINIAPP_CONFIG_LIBRARY_KEY, original);
      }
      if (writeFavorites && (!same(before.favoriteIds, favorites.list()) || !same(before.favoriteIds, savedIds()))) {
        favorites.replace(before.favoriteIds);
      }
      if (!same(read(), before) || !same(savedIds(), before.favoriteIds)) throw new Error();
    } catch {
      throw new Error("写入失败，原存档恢复未核实，请重新打开检查");
    }
    throw new Error("未能写入，已保留原配置和收藏");
  }
}
