import { getSnapshotIndexes } from "../shared/domain/snapshot-indexes.js";
import { isSpiritDiscoveryHidden, isSpiritSearchOnly } from "../shared/domain/spirit-discovery.js";
import { getNature, NATURES, QUICK_STATS } from "../shared/domain/natures.js";
import { chooseDefaultSkillIds, getBossBloodlineConflicts, getRankedSkillIds } from "../shared/domain/skill-loadout.js";
import { getTypeMultiplier } from "../shared/domain/type-chart.js";
import { createSpiritSearchIndex } from "../view-models/spirit-search.js";
import { getSpiritSkillSlotCapacity, normalizeSkillSlots } from "../shared/domain/skill-slot-capacity.js";
import { analyzeTeamDefensiveTypes, analyzeTeamTypes } from "../shared/domain/team-type-analysis.js";
import { pvpDefault } from "../shared/state/pvp-defaults.js";
import { applyConfiguration } from "../shared/state/calculator-session.js";
import { createInitialState } from "../shared/state/defaults.js";
import { cloneEquippedSkill } from "../shared/state/spirit-configs.js";
import { withMiniappBattleLevelDefaults } from "../state/battle-level-defaults.js";
import { MINIAPP_TEAM_ANALYSIS_MEMBERS_KEY } from "../state/persistence.js";
import { analyzeTeamHealth, compareTeamHealth } from "./team-health.js";
import { exportLineupCode, importLineupCode } from "./lineup.js";
import mapping from "./lineup-map.json";

export const idOf = (slot) => typeof slot === "string" ? slot : slot?.skillId ?? slot?.id ?? null;
export const memberIds = (team) => team.members.map(m => m?.spiritId ?? null);
export const emptyTeam = name => ({ name, members: Array(6).fill(null), slot: 0 });
export const differentIds = (a, b) => a.some((id, i) => id !== b?.[i]);
export const activeTeam = state => state.teams[state.active];
export const changeTeam = (state, patch) => ({
  ...state, teams: state.teams.map((team, i) => i === state.active ? { ...team, ...patch } : team),
});
export const changeMember = (team, member) => ({
  members: team.members.map((m, i) => i === team.slot ? member : m),
});

export function memberFrom(snapshot, config) {
  const spirit = getSnapshotIndexes(snapshot).spirits[config?.spiritId];
  if (!spirit) throw new Error("精灵不在本赛季图鉴");
  const slots = Array.isArray(config.skills) ? config.skills : config.skills?.four;
  const four = normalizeSkillSlots(slots, getSpiritSkillSlotCapacity(snapshot, spirit.id)).map(cloneEquippedSkill);
  return {
    spiritId: spirit.id,
    bloodlineType: config.bloodlineType ?? (spirit.stage === "首领" ? "boss" : "normal"),
    natureId: getNature(config.natureId ?? config.nature).id,
    displayIvs: Object.fromEntries(QUICK_STATS.map(k => [k, config.displayIvs?.[k] ?? 0])),
    skills: { four, single: cloneEquippedSkill(config.skills?.single ?? four.find(Boolean) ?? null) },
    ...(config.traitValues && { traitValues: { ...config.traitValues } }),
    ...(config.lineupSource && { lineupSource: config.lineupSource }),
    ...(config.ivsPending && { ivsPending: true }),
    ...(config.battleRole && { battleRole: config.battleRole }),
  };
}

export function pickMember({ snapshot, configLibrary }, spiritId) {
  const spirit = getSnapshotIndexes(snapshot).spirits[spiritId];
  if (!spirit) return null;
  const config = configLibrary?.entries?.find(e => e.spiritId === spiritId && !e.needsRepair)
    ?? pvpDefault(snapshot, spiritId) ?? {
      spiritId, ...spirit.previewDefaults, skills: chooseDefaultSkillIds(snapshot, spiritId),
    };
  return memberFrom(snapshot, config);
}

export function toggleIv(member, key) {
  const values = { ...member.displayIvs };
  if (!values[key] && QUICK_STATS.filter(k => values[k]).length >= 3) throw new Error("先取消一项个体");
  values[key] = values[key] ? 0 : 60;
  return { ...member, displayIvs: values, ivsPending: false };
}

// The calculator can copy six full stats. Only an explicit player action
// changes that configuration. A training result may only update these fields.
export function trainedMember(member, proposal) {
  if (!member || proposal?.spiritId !== member.spiritId ||
      !NATURES.some(n => n.id === proposal.natureId)) return null;
  const values = proposal.displayIvs;
  if (!QUICK_STATS.every(key => values?.[key] === 0 || values?.[key] === 60) ||
      QUICK_STATS.filter(key => values[key] > 0).length > 3) return null;
  return { ...member, natureId: proposal.natureId, ivsPending: false,
    displayIvs: Object.fromEntries(QUICK_STATS.map(key => [key, values[key]])) };
}

// The web roster inserts the moved member and shifts the slots in between,
// including any empty ones. Move the complete configuration as one object.
export function moveMember(team, to) {
  if (!team.members[team.slot] || !Number.isInteger(to) || to < 0 ||
      to >= team.members.length || to === team.slot) return null;
  const members = team.members.slice();
  members.splice(to, 0, members.splice(team.slot, 1)[0]);
  return { members, slot: to };
}

export function addToEmpty(team, member) {
  if (!member || team.members[team.slot] || team.members.some(m => m?.spiritId === member.spiritId)) return null;
  const { members } = changeMember(team, member);
  const next = members.map((_, i) => (team.slot + i + 1) % members.length).find(i => !members[i]);
  return { members, slot: next ?? team.slot };
}

export function setMove(snapshot, member, slot, id) {
  const four = member.skills.four.slice();
  if (id && four.some((entry, i) => i !== slot && idOf(entry) === id)) throw new Error("技能已在其他位置");
  const replaceSingle = idOf(member.skills.single) === idOf(four[slot]);
  four[slot] = id;
  const single = (replaceSingle ? id : member.skills.single) ?? four.find(Boolean) ?? null;
  const next = { ...member, skills: { four, single } };
  if (id && getBossBloodlineConflicts(snapshot, next).some(skill => skill.id === id)) {
    throw new Error("首领不能携带血脉技能");
  }
  return next;
}

export function readCode(text, snapshot) {
  const team = importLineupCode(text, snapshot, mapping);
  const members = team.members.map(m => m && memberFrom(snapshot, m));
  return { ...team, members, slot: members.findIndex(Boolean) };
}

export function writeCode(team, snapshot) {
  const { spirits } = getSnapshotIndexes(snapshot);
  team.members.forEach((m, i) => {
    if (!m) return;
    const name = (i + 1) + " 位" + (spirits[m.spiritId]?.fullName ?? "");
    const selected = QUICK_STATS.filter(key => m.displayIvs?.[key] > 0).length;
    if (selected > 3) throw new Error(name + "已选 " + selected + " 项个体，阵容码最多 3 项");
    if (m.skills.four.slice(4).some(idOf)) throw new Error(name + "超过四个技能，请先调整第 5–7 招");
    const slot = m.skills.four.findIndex(entry => idOf(entry)?.startsWith("calculator_wish_power_"));
    if (slot >= 0) throw new Error(name + "第 " + (slot + 1) + " 招愿力冲击没有游戏 ID，请先换招");
  });
  return exportLineupCode(team, snapshot, mapping).code;
}

// Preserve independent choices even when the same form occurs in two slots.
// A change from the legacy defense sheet replaces only the edited slots.
const drafts = new WeakMap();
const keyFor = ({ snapshot }) =>
  "rock-calculator.miniapp.squad.v1." + (snapshot.meta?.serverId ?? "cn") + "." + (snapshot.meta?.seasonId ?? "default");

// A shortlist is shared across teams but separate from their saved lineups.
// Leave unknown IDs intact across catalog revisions and protect unreadable data.
export function loadCandidates(ctx, storage) {
  try {
    const raw = storage.getStorageSync(keyFor(ctx) + ".candidates");
    const ids = raw == null || raw === "" ? [] : typeof raw === "string" ? JSON.parse(raw) : raw;
    if (Array.isArray(ids) && ids.every(id => typeof id === "string" && id)) return { ids: [...new Set(ids)] };
  } catch { /* read-only fallback */ }
  return { ids: [], readOnly: true };
}

export function toggleCandidate(ctx, storage, current, id) {
  const ids = current.ids.includes(id) ? current.ids.filter(item => item !== id) : [id, ...current.ids];
  if (current.readOnly) return { ids, readOnly: true };
  try {
    storage.setStorageSync(keyFor(ctx) + ".candidates", JSON.stringify(ids));
    return { ids };
  } catch { return { ids, temporary: true }; }
}

export function availableCandidates(snapshot, members, ids) {
  const { spirits } = getSnapshotIndexes(snapshot);
  const occupied = new Set(members.map(m => m?.spiritId));
  return ids.filter(id => spirits[id] && !occupied.has(id) &&
    !isSpiritDiscoveryHidden(spirits[id]) && !isSpiritSearchOnly(spirits[id]));
}

const normalize = text => String(text ?? "").normalize("NFKC").toLowerCase();
export function createDex(snapshot) {
  const { skills } = getSnapshotIndexes(snapshot);
  const index = createSpiritSearchIndex(snapshot);
  const moves = new Map();
  function names(id) {
    if (!moves.has(id)) moves.set(id, getRankedSkillIds(snapshot, id).map(key => skills[key]?.name).filter(Boolean));
    return moves.get(id);
  }
  return { items: index.items.filter(({ spirit }) => !isSpiritDiscoveryHidden(spirit)), names };
}

export function filterDex(ctx, dex, query, candidates) {
  const { snapshot } = ctx;
  const { type, secondary, resist, pool } = query;
  const terms = normalize(query.text).trim().split(/\s+/).filter(Boolean);
  const personal = new Set(ctx.configLibrary?.entries?.filter(e => !e.needsRepair).map(e => e.spiritId));
  const selected = new Map(candidates.map((id, i) => [id, i]));
  const result = [];
  for (const item of dex.items) {
    const { spirit: s, searchText, nameText, ownText } = item;
    const pending = isSpiritSearchOnly(s);
    if ((pending && !terms.length) || (type && !s.types?.includes(type)) ||
        (secondary && !s.types?.includes(secondary)) ||
        (pool === "候选" && !selected.has(s.id)) || (pool === "已配置" && !personal.has(s.id)) ||
        (pool === "终阶" && s.formRole !== "final") || (pool === "首领" && s.stage !== "首领") ||
        (pool === "本季新增" && !(s.introducedSeason === snapshot.meta?.seasonId ||
          s.previewIdentity?.catalogId === "s6-announcement" ||
          (s.changeInfo?.isNew && s.changeInfo.patch?.seasonId === snapshot.meta?.seasonId)))) continue;
    const multiplier = resist && s.types?.length ? getTypeMultiplier(resist, s.types, snapshot.typeChart) : null;
    if (resist && (multiplier == null || multiplier >= 1)) continue;
    const matched = [];
    const eligible = terms.every(term => {
      if (searchText.includes(term) || String(s.dexNo || "").includes(term)) return true;
      if (pending) return false;
      if (normalize(s.traitName).includes(term)) { matched.push(s.traitName); return true; }
      const move = dex.names(s.id).find(name => normalize(name).includes(term));
      if (move) matched.push(move);
      return !!move;
    });
    if (!eligible) continue;
    const rank = terms.reduce((sum, term) => sum + (nameText === term ? 0 : nameText.startsWith(term) ? 1 :
      ownText.includes(term) ? 2 : searchText.includes(term) ? 4 : 3), 0);
    result.push({ spirit: s, matched: [...new Set(matched)], multiplier, rank });
  }
  if (pool === "候选") result.sort((a, b) => selected.get(a.spirit.id) - selected.get(b.spirit.id));
  if (terms.length) result.sort((a, b) => a.rank - b.rank);
  return result;
}

// The defense sheet also returns six nulls when its own record is missing
// or unreadable. Only an explicit clear may empty a saved roster.
function legacyCleared(storage) {
  try {
    const raw = storage.getStorageSync(MINIAPP_TEAM_ANALYSIS_MEMBERS_KEY);
    const ids = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(ids) && ids.length === 6 && ids.every(id => id === null);
  } catch { return false; }
}

export function loadSquad(ctx, storage) {
  const ids = ctx.teamAnalysisMembers;
  const memory = drafts.get(ctx.store);
  let state;
  try {
    const raw = memory?.state ?? storage.getStorageSync(keyFor(ctx));
    const empty = raw == null || raw === "";
    state = empty ? null : typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!empty && (!Array.isArray(state?.teams) || !Number.isInteger(state.active) || !activeTeam(state) ||
        state.teams.some(t => !Array.isArray(t.members) || t.members.length !== 6 ||
          !Number.isInteger(t.slot) || t.slot < 0 || t.slot > 5 || typeof t.name !== "string" ||
          t.members.some(m => m && (!m.spiritId || !Array.isArray(m.skills?.four) || !m.displayIvs))))) {
      throw new Error();
    }
  } catch {
    return { error: "队伍存档读取失败，请返回重试" };
  }
  state ||= { teams: [emptyTeam("队伍 1")], active: 0 };
  const team = activeTeam(state);
  const unsynced = memory?.unsynced ?? state.unsynced;
  if (ids?.length === 6 && !unsynced && differentIds(memberIds(team), ids) &&
      (ids.some(Boolean) || legacyCleared(storage))) {
    const members = ids.map((id, i) => team.members[i]?.spiritId === id ? team.members[i] : pickMember(ctx, id));
    state = changeTeam(state, { members });
  }
  return { state, warning: memory?.warning ?? (unsynced ? "防守面同步失败，请重试" : "") };
}

export function saveSquad(ctx, storage, state, previous) {
  const ids = memberIds(activeTeam(state));
  const last = drafts.get(ctx.store);
  let unsynced = false;
  let warning = "";
  const sync = (last?.unsynced ?? previous.unsynced) || differentIds(ids, memberIds(activeTeam(previous)));
  const write = () => storage.setStorageSync(keyFor(ctx), JSON.stringify({ ...state, unsynced }));
  // Never replace the legacy IDs if the full configuration failed to save.
  try { write(); }
  catch {
    warning = "队伍保存失败，仅本次会话有效";
    drafts.set(ctx.store, { state, unsynced: sync, warning });
    return warning;
  }
  if (sync) {
    try {
      const saved = ctx.onTeamAnalysisMembersChange
        ? ctx.onTeamAnalysisMembersChange(ids)
        : ctx.services?.persistence?.setTeamAnalysisMembers?.(ids, ctx.snapshot);
      unsynced = saved === null;
    } catch { unsynced = true; }
  }
  if (unsynced) {
    warning = "防守面同步失败，请重试";
    try { write(); } catch { warning = "队伍已保存，防守面同步失败"; }
  }
  drafts.set(ctx.store, { state, unsynced, warning });
  return warning;
}

// Exactly the same resolution as a team preset, with the miniapp's level and
// matchup reset rules. Undo only while the calculator still has this state.
const applied = new WeakMap();
export function canRestore(store) {
  return applied.get(store)?.after === store.getState();
}
export function restoreBattle(store) {
  if (!canRestore(store)) return false;
  store.dispatch({ type: "state/replace", value: applied.get(store).before });
  applied.delete(store);
  return true;
}
export function applyMember({ store, snapshot }, member, side) {
  const spirit = getSnapshotIndexes(snapshot).spirits[member.spiritId];
  if (!spirit || isSpiritDiscoveryHidden(spirit) || isSpiritSearchOnly(spirit)) throw new Error("当前形态数据待确认");
  if (member.ivsPending) throw new Error("请先确认个体");
  if (getBossBloodlineConflicts(snapshot, member).length) throw new Error("请先更换首领的血脉技能");
  const initialState = createInitialState(snapshot);
  const before = store.getState();
  const { state } = applyConfiguration(before, member, { side, snapshot, initialState, source: "team", remember: false });
  const selected = withMiniappBattleLevelDefaults(snapshot, { sides: { [side]: state.sides[side] } });
  const value = { ...state, sides: { ...state.sides, [side]: selected.sides[side] }, negativeStatuses: initialState.negativeStatuses };
  store.dispatch({ type: "state/replace", value });
  applied.set(store, { before, after: store.getState() });
}

export function report(snapshot, members, includeWishPower = false) {
  const data = { ...snapshot, members, includeWishPower };
  const types = analyzeTeamTypes(data);
  const defense = analyzeTeamDefensiveTypes(data);
  return {
    ...defense, health: analyzeTeamHealth(snapshot, members),
    offense: types.types.map((type, i) => ({
      type, hits: types.members.filter(m => m.offense[i].multiplier > 1)
        .map(m => ({ ...m.offense[i], name: m.name, slot: m.slotIndex })),
    })),
  };
}

export function compare(snapshot, team, next, includeWishPower = false) {
  const members = changeMember(team, next).members;
  const before = report(snapshot, team.members, includeWishPower);
  const after = report(snapshot, members, includeWishPower);
  const defense = before.rows.flatMap((row, i) => {
    const count = r => [r.weakCount, r.resistanceCount + r.immunityCount];
    const from = count(row), to = count(after.rows[i]);
    return from[0] === to[0] && from[1] === to[1] ? [] : [{ type: row.type, from, to }];
  });
  return {
    defense, health: compareTeamHealth(snapshot, team.members, team.slot, next, before.health),
    gained: after.offense.filter((r, i) => r.hits.length && !before.offense[i].hits.length).map(r => r.type),
    lost: before.offense.filter((r, i) => r.hits.length && !after.offense[i].hits.length).map(r => r.type),
  };
}
