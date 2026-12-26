import { sanitizeGainSources } from "../domain/gain-provenance.js";
import { pvpDefault } from "./pvp-defaults.js";
import { sanitizeSkillActivations } from "../domain/skill-gain-summary.js";
import { memoryGainedKey } from "../domain/s6-card-traits.js";
import { carryS6Switch, setS6Moe } from "./s6-turn.js";
import {
  getDefaultHitCount,
  getSkillEffectInputs,
  readOverchargeCount,
} from "../domain/skill-effects.js";
import { getSkillStatusEffectInputs } from "../domain/skill-status-effects.js";
import { getNegativeStatusInputs } from "../domain/negative-status-rules.js";
import { normalizeTriggerControls } from "../domain/trigger-controls.js";
import {
  chooseDefaultSkillIds,
  getSkillChoices,
  getUserPreviewDefaultSkillIds,
} from "../domain/skill-loadout.js";
import {
  getSkill,
  getSpirit,
  getTraitView,
} from "../domain/calculator-view-model.js";
import { normalizeNatureId } from "../domain/natures.js";
import { getNatureMultipliers } from "../domain/natures.js";
import { getBattleFormChoices, isValidBattleForm, moeRoute } from "../domain/battle-form.js";
import { calculateAllPanelStats, hasCompleteRaceStats } from "../domain/stat.js";
import { resolveS5PreviewBattleLevel, supportsS5PreviewBattleLevel } from "../domain/battle-level.js";
import { createInitialState } from "./defaults.js";
import { calculatorReducer } from "./reducer.js";
import { isValidS6Turn } from "./s6-turn-storage.js";
import { reconcileWeatherAction } from "./weather.js";
import { getServerRelease } from "../domain/server-environment.js";
import { materializeTraitContext } from "./trait-values.js";
import {
  removeTriggerControlValues,
  sanitizeTriggerContext,
  transitionTriggerContext,
} from "./trigger-context.js";
import { getChoiceTraitInput } from "../domain/choice-skill-sequence.js";
import { getGaleTurbineCompanionControl } from "../domain/wing-extension.js";
import { hasMoonMemoryTrait } from "../domain/moon-memory.js";
import { abilityLevelMultiplier as domainAbilityLevelMultiplier } from "../domain/skill-result/numeric.js";
import { getLegacyAbuLevelInputs, getLegacyMinggulongLevelInputs } from "../features/s5-preview/level-input-migration.js";
import { getGoldChargeCountInput } from "../features/s5-preview/charge-input-migration.js";
import { getSilverEnergySpentInput } from "../features/s5-preview/energy-input-migration.js";
import { correctS5PreviewDiceInputs, getS5SixFaceDiceInput } from "../features/s5-preview/dice-input-migration.js";

function isGlobalDraft(snapshot) {
  return snapshot?.meta?.serverId === "global" &&
    (!snapshot.meta.id || snapshot.meta.status === "unverified" || Boolean(snapshot.meta.placeholderSource));
}

function isCalculatingSession(state, serverId) {
  const release = getServerRelease(serverId);
  return release.capabilities.calculate && (serverId === "cn" ||
    (state.versions?.data === release.dataVersion && state.versions?.rules === release.rulesVersion));
}

const S5_COUNTER_IDS = new Set(["attacker", "defender"].flatMap(role =>
  [getGoldChargeCountInput(role).id, getSilverEnergySpentInput(role).id, getS5SixFaceDiceInput(role).id]));
const CONFIGURATION_SOURCES = new Set(["personal", "team", "share"]);
const REMEMBERED_SIDE_ACTIONS = new Set([
  "side/apply-preset",
  "side/set-four-skill",
  "side/set-iv",
  "side/set-nature",
  "side/set-single-skill",
]);
const ADJACENT_POWER_SKILLS = new Set(["六自由度", "钢钻"]);
const ADJACENT_POWER_CONTEXT_KEYS = [
  "adjacentLeftDisplayedPowerOverride",
  "adjacentRightDisplayedPowerOverride",
];

export function abilityLevelMultiplier(attackStage, defenseStage) {
  // 会话层输入先取整，公式本体以 domain/skill-result/numeric.js 为唯一权威。
  return domainAbilityLevelMultiplier(
    Math.floor(Number(attackStage) || 0),
    Math.floor(Number(defenseStage) || 0),
  );
}

// Project HP on the supplied snapshot only. App calls this with official stats;
// the trial model may call it on its transient custom snapshot without saving it.
export function projectBattleLevelHealth(state, { snapshot, side, hpInputMode, force = false }) {
  const configuration = state.sides[side];
  const variableLevel = supportsS5PreviewBattleLevel(snapshot, configuration);
  if (!force && !variableLevel) return state;
  const spirit = getSpirit(snapshot, configuration);
  if (!hasCompleteRaceStats(spirit?.raceStats)) return state;
  const panel = calculateAllPanelStats({ raceStats: spirit.raceStats, egg: spirit.moeEgg && !spirit.moePending,
    displayIvs: configuration.displayIvs, natureMultipliers: getNatureMultipliers(configuration.nature),
    level: resolveS5PreviewBattleLevel(snapshot, state, side) });
  const direction = side === "attacker" ? "reverse" : "forward";
  const current = state.directions[direction];
  const percent = current.context?.currentHpPercent;
  const hasPercent = typeof percent === "number" && Number.isFinite(percent);
  const hasHp = typeof current.currentHp === "number" && Number.isFinite(current.currentHp);
  const implicitFull = current.currentHp == null && (!hasPercent || percent === 100);
  const hp = implicitFull ? current.currentHp : hpInputMode === "percent" && hasPercent
    ? Math.round(panel.hp * Math.min(100, Math.max(0, percent)) / 100)
    : hasHp ? Math.min(panel.hp, Math.max(0, current.currentHp)) : current.currentHp;
  // Only resync a custom percentage when a level or form changes its HP basis.
  const syncRatio = variableLevel || (force && hasHp && hasPercent);
  const hpPercent = syncRatio ? (hp == null ? 100 : hp / panel.hp * 100) : percent;
  if (hp === current.currentHp && hpPercent === percent) return state;
  return { ...state, directions: { ...state.directions, [direction]: {
    ...current, currentHp: hp,
    context: hpPercent === percent ? current.context : { ...current.context, currentHpPercent: hpPercent },
  } } };
}

export function sameConfigurationVersions(left, right) {
  return left.data === right.data && left.rules === right.rules;
}

export { shareHashFromInput } from "./share-input.js";

export function migrateSharedConfiguration(sharedState, versions, snapshot) {
  sharedState = correctS5PreviewDiceInputs(sharedState);
  const migrated = {
    ...sharedState,
    versions,
    sides: Object.fromEntries(
      Object.entries(sharedState.sides).map(([side, value]) => [
        side,
        { ...value, nature: normalizeNatureId(value.nature) },
      ]),
    ),
  };
  if (!snapshot) return migrated;
  const migrateEntry = (entry) => {
    if (!entry || typeof entry === "string") return entry;
    const memoryBySkill = Object.fromEntries(
      Object.entries(entry.memoryBySkill ?? {}).map(([skillId, memory]) => [
        skillId,
        {
          ...memory,
          context: migrateSkillContext(
            memory?.context,
            getSkill(snapshot, skillId),
          ),
        },
      ]),
    );
    return {
      ...entry,
      context: migrateSkillContext(
        entry.context,
        getSkill(snapshot, entrySkillId(entry)),
      ),
      ...(Object.keys(memoryBySkill).length > 0 ? { memoryBySkill } : {}),
    };
  };
  const sides = Object.fromEntries(
    Object.entries(migrated.sides).map(([side, value]) => [
      side,
      {
        ...value,
        skills: {
          four: value.skills.four.map(migrateEntry),
          single: migrateEntry(value.skills.single),
        },
      },
    ]),
  );
  const directions = { ...migrated.directions };
  for (const [side, direction] of [
    ["attacker", "forward"],
    ["defender", "reverse"],
  ]) {
    const skillContext = migrateSkillContext(
      directions[direction].context,
      getSkill(snapshot, entrySkillId(sides[side].skills.single)),
    );
    // Absence is meaningful to the existing legacy percentage migration. Never
    // invent a new explicit zero that would override an unresolved old total.
    const traitControls = directionTraitControls(snapshot, sides, direction).map(control =>
      S5_COUNTER_IDS.has(control.id) ? { ...control, defaultValue: undefined } : control);
    directions[direction] = {
      ...directions[direction],
      context: replaceSlotControls(
        skillContext,
        traitControls,
        sanitizeTriggerContext(skillContext, traitControls),
      ),
    };
  }
  const next = { ...migrated, directions, sides };
  // 仅归一化本轮新增天气，旧配置的正式天气迁移保持原有结构。
  return Object.hasOwn(directions.forward.context ?? {}, "weatherDream")
    ? reconcileWeatherAction(migrated, next, { type: "state/replace" }) : next;
}

export function assertSnapshotReferences(sharedState, snapshot) {
  const spiritIds = new Set(snapshot.spirits.map((spirit) => spirit.id));
  const skillIds = new Set(snapshot.skills.map((skill) => skill.id));
  const traitsById = new Map(
    (snapshot.traits ?? []).map((trait) => [trait.id, trait]),
  );
  for (const side of Object.values(sharedState.sides)) {
    if (!side.spiritId || !spiritIds.has(side.spiritId)) {
      throw new TypeError("分享配置包含当前数据中不存在的精灵");
    }
    if (!isValidBattleForm(snapshot, side)) {
      throw new TypeError("分享配置包含无效的本场形态或分支");
    }
    if (Object.hasOwn(side, "s6Turn") && (snapshot.meta?.seasonId !== "S6" || !isValidS6Turn(side.s6Turn) ||
        side.s6Turn.steps?.some(id => !skillIds.has(id)) ||
        (side.s6Turn.interrupted && !skillIds.has(side.s6Turn.interrupted.skillId)))) {
      throw new TypeError("分享配置包含无效的 S6 回合记录");
    }
    for (const input of [side.skills.single, ...side.skills.four]) {
      const skillId =
        typeof input === "string" ? input : input?.skillId ?? input?.id;
      if (skillId && !skillIds.has(skillId)) {
        throw new TypeError("分享配置包含当前数据中不存在的技能");
      }
      const original = input?.overrides?.s6GlassOriginal;
      if (original && (snapshot.meta?.seasonId !== "S6" || getSkill(snapshot, input)?.name !== "透射" ||
          !skillIds.has(entrySkillId(original.entry)))) {
        throw new TypeError("分享配置包含无效的玻璃珠原技能");
      }
      for (const rememberedSkillId of Object.keys(input?.memoryBySkill ?? {})) {
        if (!skillIds.has(rememberedSkillId)) {
          throw new TypeError("分享配置包含当前数据中不存在的技能");
        }
      }
    }
    const acquiredTraitIds = side.acquiredTraitIds ?? [];
    if (acquiredTraitIds.some((traitId) => !traitsById.has(traitId))) {
      throw new TypeError("分享配置包含当前数据中不存在的特性");
    }
    const spirit = snapshot.spirits.find(
      (candidate) => candidate.id === side.spiritId,
    );
    const nativeTraits = (spirit?.traitIds ?? [])
      .map((traitId) => traitsById.get(traitId))
      .filter(Boolean);
    if (acquiredTraitIds.length > 0 && !hasMoonMemoryTrait(nativeTraits)) {
      throw new TypeError("分享配置中的精灵不具备吞噬特性能力");
    }
    if (
      Object.keys(side.acquiredTraitValues ?? {}).some(
        (traitId) => !acquiredTraitIds.includes(traitId),
      )
    ) {
      throw new TypeError("分享配置包含未选中的吞噬特性参数");
    }
  }
}

export function createProductInitialState(snapshot) {
  const state = createInitialState(snapshot);
  const unverified = isGlobalDraft(snapshot);
  const emptySkills = {
    single: null,
    four: [null, null, null, null],
  };

  return {
    ...state,
    mode: "four",
    sides: {
      attacker: {
        ...state.sides.attacker,
        spiritId: null,
        nature: unverified ? null : "neutral",
        displayIvs: {
          hp: unverified ? null : 60,
          speed: unverified ? null : 60,
          physicalAttack: unverified ? null : 60,
          magicalAttack: unverified ? null : 60,
          physicalDefense: unverified ? null : 60,
          magicalDefense: unverified ? null : 60,
        },
        skills: { ...emptySkills, four: [...emptySkills.four] },
      },
      defender: {
        ...state.sides.defender,
        spiritId: null,
        nature: unverified ? null : "neutral",
        displayIvs: {
          hp: unverified ? null : 60,
          speed: unverified ? null : 60,
          physicalAttack: unverified ? null : 60,
          magicalAttack: unverified ? null : 60,
          physicalDefense: unverified ? null : 60,
          magicalDefense: unverified ? null : 60,
        },
        skills: { ...emptySkills, four: [...emptySkills.four] },
      },
    },
    directions: {
      forward: { ...state.directions.forward, context: {} },
      reverse: { ...state.directions.reverse, context: {} },
    },
  };
}

function cloneDirection(direction) {
  return {
    ...direction,
    context: { ...(direction.context ?? {}) },
    overrides: { ...(direction.overrides ?? {}) },
  };
}

function cloneMarks(marks) {
  return Object.fromEntries(
    Object.entries(marks ?? {}).map(([side, slots]) => [
      side,
      Object.fromEntries(
        Object.entries(slots ?? {}).map(([polarity, slot]) => [
          polarity,
          slot && typeof slot === "object" ? { ...slot } : slot,
        ]),
      ),
    ]),
  );
}

function createDefaultSpiritSide(initialSide, snapshot, spiritId) {
  if (isGlobalDraft(snapshot)) {
    return {
      ...cloneDraft(initialSide),
      spiritId,
      nature: null,
      displayIvs: Object.fromEntries(Object.keys(initialSide.displayIvs).map((key) => [key, null])),
      skills: { single: null, four: [null, null, null, null] },
    };
  }
  const four = chooseDefaultSkillIds(snapshot, spiritId);
  const previewDefaults = (snapshot.spirits ?? []).find(
    (spirit) => spirit.id === spiritId,
  )?.previewDefaults;
  return {
    ...initialSide,
    displayIvs: {
      ...(previewDefaults?.displayIvs ?? initialSide.displayIvs),
    },
    natureId: normalizeNatureId(
      previewDefaults?.natureId ?? initialSide.nature,
    ),
    skills: { four, single: four.find(Boolean) ?? null },
    spiritId,
  };
}

function singleSkillMemory(entry, controls = null) {
  if (!entry || typeof entry !== "object") return null;
  const memory = {
    context: controls
      ? sanitizeTriggerContext(entry.context ?? {}, controls)
      : { ...(entry.context ?? {}) },
    hitCount: Number.isFinite(Number(entry.hitCount))
      ? Number(entry.hitCount)
      : 1,
    overrides: { ...(entry.overrides ?? {}) },
  };
  if (
    Number.isInteger(entry.statusTriggerCount) &&
    entry.statusTriggerCount >= 1 &&
    entry.statusTriggerCount <= 99
  ) {
    memory.statusTriggerCount = entry.statusTriggerCount;
  }
  return memory;
}

function entrySkillId(entry) {
  if (typeof entry === "string") return entry;
  return entry?.skillId ?? entry?.id ?? null;
}

function skillTriggerControls(skill) {
  const choiceTraitInput = getChoiceTraitInput(skill);
  const galeTurbineInput = getGaleTurbineCompanionControl(skill);
  return normalizeTriggerControls([
    ...getSkillEffectInputs(skill),
    ...getSkillStatusEffectInputs(skill),
    ...getNegativeStatusInputs(skill),
    ...(choiceTraitInput ? [choiceTraitInput] : []),
    ...(galeTurbineInput ? [galeTurbineInput] : []),
  ], { source: "skill" }).filter((control) => control.scope !== "battle");
}

function cloneSingleMemories(entry) {
  if (!entry || typeof entry !== "object") return {};
  return Object.fromEntries(
    Object.entries(entry.memoryBySkill ?? {}).map(([skillId, memory]) => {
      const cloned = {
        context: { ...(memory?.context ?? {}) },
        hitCount: Math.max(1, Math.floor(Number(memory?.hitCount) || 1)),
        overrides: { ...(memory?.overrides ?? {}) },
      };
      if (
        Number.isInteger(memory?.statusTriggerCount) &&
        memory.statusTriggerCount >= 1 &&
        memory.statusTriggerCount <= 99
      ) {
        cloned.statusTriggerCount = memory.statusTriggerCount;
      }
      return [skillId, cloned];
    }),
  );
}

function sanitizeStoredSkillEntry(
  entry,
  snapshot,
  additionalControls = [],
) {
  if (!entry || typeof entry === "string") return entry;
  const skillId = entrySkillId(entry);
  const skill = getSkill(snapshot, skillId);
  const controls = [
    ...skillTriggerControls(skill),
    ...additionalControls,
  ].filter((control) => control.scope !== "battle");
  const memoryBySkill = Object.fromEntries(
    Object.entries(entry.memoryBySkill ?? {}).map(([rememberedSkillId, memory]) => [
      rememberedSkillId,
      {
        ...memory,
        context: sanitizeTriggerContext(
          memory?.context ?? {},
          skillTriggerControls(getSkill(snapshot, rememberedSkillId)),
        ),
        overrides: { ...(memory?.overrides ?? {}) },
      },
    ]),
  );
  return {
    ...entry,
    context: {
      ...sanitizeTriggerContext(entry.context ?? {}, controls),
      ...preserveSkillRuleContext(entry.context, skill),
    },
    ...(Object.keys(memoryBySkill).length > 0 ? { memoryBySkill } : {}),
    overrides: { ...(entry.overrides ?? {}) },
  };
}

function sanitizePresetSkills(state, snapshot) {
  let nextState = state;
  for (const [side, direction] of [
    ["attacker", "forward"],
    ["defender", "reverse"],
  ]) {
    const traitControls = directionTraitControls(
      snapshot,
      nextState.sides,
      direction,
    );
    const current = nextState.sides[side];
    nextState = {
      ...nextState,
      sides: {
        ...nextState.sides,
        [side]: {
          ...current,
          skills: {
            four: current.skills.four.map((entry) =>
              sanitizeStoredSkillEntry(entry, snapshot),
            ),
            single: sanitizeStoredSkillEntry(
              current.skills.single,
              snapshot,
              traitControls,
            ),
          },
        },
      },
    };
  }
  return nextState;
}

function singlePowerOverrides(overrides = {}, { includeTemporary = true } = {}) {
  const selected = {
    hitCount: overrides.hitCount ?? null,
    basePower: overrides.basePower ?? null,
    displayedPower: overrides.displayedPower ?? null,
    powerMode: overrides.powerMode ?? "base",
  };
  if (
    includeTemporary &&
    overrides.powerOverride &&
    (overrides.powerOverride.mode === "static" ||
      overrides.powerOverride.mode === "actual" ||
      overrides.powerOverride.mode === "panel") &&
    Number.isFinite(Number(overrides.powerOverride.value))
  ) {
    selected.powerOverride = {
      mode: overrides.powerOverride.mode,
      value: Number(overrides.powerOverride.value),
    };
  }
  return selected;
}

function replaceSlotControls(context, previousControls, nextValues) {
  return {
    ...removeTriggerControlValues(context, previousControls),
    ...nextValues,
  };
}

function preserveTraitSlotContext(context = {}) {
  return Object.fromEntries(
    Object.entries(context).filter(([key]) =>
      key.startsWith("attackerTrait.") || key.startsWith("defenderTrait."),
    ),
  );
}

function preserveSkillRuleContext(context = {}, skill) {
  if (!ADJACENT_POWER_SKILLS.has(skill?.name)) return {};
  return Object.fromEntries(
    ADJACENT_POWER_CONTEXT_KEYS.flatMap((key) => {
      const value = Number(context[key]);
      return Number.isFinite(value) && value >= 0 && value <= 9999
        ? [[key, value]]
        : [];
    }),
  );
}

function directionTraitControls(snapshot, sides, direction) {
  const attackerSide = direction === "forward" ? sides.attacker : sides.defender;
  const defenderSide = direction === "forward" ? sides.defender : sides.attacker;
  const attacker = getSpirit(snapshot, attackerSide);
  const defender = getSpirit(snapshot, defenderSide);
  return [
    ...(attacker ? getTraitView(
      snapshot,
      attacker,
      "attacker",
    )?.inputs ?? [] : []),
    ...(defender ? getTraitView(
      snapshot,
      defender,
      "defender",
    )?.inputs ?? [] : []),
  ];
}

function applyMatchupTraitDefaults(state, snapshot) {
  let nextState = state;
  for (const direction of ["forward", "reverse"]) {
    const attackerSide =
      direction === "forward"
        ? nextState.sides.attacker
        : nextState.sides.defender;
    const defenderSide =
      direction === "forward"
        ? nextState.sides.defender
        : nextState.sides.attacker;
    const attacker = getSpirit(snapshot, attackerSide);
    const defender = getSpirit(snapshot, defenderSide);
    const trait = attacker
      ? getTraitView(snapshot, attacker, "attacker")
      : null;
    if (trait?.name !== "月光审判") continue;
    const activation = trait.inputs.find(
      (control) => control.contextKey === "traitActivated",
    );
    if (!activation) continue;
    nextState = calculatorReducer(nextState, {
      direction,
      type: "direction/update",
      value: {
        context: {
          [activation.id]: defender?.stage === "首领",
        },
      },
    });
  }
  return nextState;
}

function migrateSkillContext(context, skill) {
  const controls = skillTriggerControls(skill);
  const overcharge = controls.find(control => control.contextKey === "s5OverchargeChargeCount");
  if (overcharge) context = { ...context, [overcharge.id]: readOverchargeCount(context) };
  return replaceSlotControls(
    context ?? {},
    controls,
    sanitizeTriggerContext(context ?? {}, controls),
  );
}

function persistence(rememberSide = null) {
  return { rememberSide };
}

function cloneDraft(value) {
  return typeof globalThis.structuredClone === "function"
    ? globalThis.structuredClone(value) : JSON.parse(JSON.stringify(value));
}

function draftConfigurationSide(configuration) {
  // Repository metadata stays in the repository, while draft parameters are copied verbatim.
  const side = cloneDraft(configuration);
  side.nature = Object.hasOwn(side, "natureId") ? side.natureId : side.nature ?? null;
  for (const key of ["natureId", "updatedAt", "presetBaseline", "needsRepair", "repairReason", "ivsPending", "lineupSource", "bloodlineType", "battleRole"]) delete side[key];
  return side;
}

function draftSkillReference(current, skillId) {
  if (skillId == null) return null;
  return current && typeof current === "object" ? { ...cloneDraft(current), skillId } : skillId;
}

function reduceSessionState(state, action, serverId) {
  getServerRelease(serverId);
  if (isCalculatingSession(state, serverId)) return calculatorReducer(state, action);
  // Global drafts preserve user data. No CN weather, stat or trigger rules run here.
  switch (action.type) {
    case "state/replace":
      if (!action.value || typeof action.value !== "object" || Array.isArray(action.value)) {
        throw new TypeError("替换状态必须是已校验的配置对象");
      }
      return action.value;
    case "sides/swap": {
      const swap = (pair) => ({ ...pair, attacker: pair.defender, defender: pair.attacker });
      return {
        ...state,
        sides: swap(state.sides),
        ...(state.negativeStatuses ? { negativeStatuses: swap(state.negativeStatuses) } : {}),
        ...(state.marks ? { marks: swap(state.marks) } : {}),
      };
    }
    case "mode/set":
      if (!["single", "four"].includes(action.value)) throw new TypeError("技能模式必须是 single 或 four");
      return { ...state, mode: action.value };
    case "calculation-option/set-negative-status":
      return { ...state, calculationOptions: { ...state.calculationOptions, includeNegativeStatusSettlement: Boolean(action.value) } };
    case "direction/update": {
      const value = action.value;
      const keys = value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];
      const side = action.direction === "forward" ? "attacker" : "defender";
      if (!["forward", "reverse"].includes(action.direction) || keys.length === 0 ||
        keys.some((key) => key !== "selectedSkillIndex" && key !== "selectedDamageSource") ||
        (Object.hasOwn(value, "selectedDamageSource") && value.selectedDamageSource !== "skill") ||
        (Object.hasOwn(value, "selectedSkillIndex") && (!Number.isInteger(value.selectedSkillIndex) ||
          value.selectedSkillIndex < 0 || value.selectedSkillIndex >= state.sides[side].skills.four.length))) {
        throw Object.assign(new TypeError("国际服规则尚未核验，不能应用此计算动作"), { code: "SERVER_DATA_UNVERIFIED" });
      }
      return { ...state, directions: { ...state.directions, [action.direction]: { ...state.directions[action.direction], ...value } } };
    }
    case "side/apply-preset":
    case "side/set-nature":
    case "side/set-iv":
    case "side/set-single-skill":
    case "side/set-four-skill": {
      if (!["attacker", "defender"].includes(action.side)) throw new TypeError("无效阵营");
      const current = state.sides[action.side];
      let side;
      if (action.type === "side/apply-preset") {
        side = draftConfigurationSide(action.value);
      } else if (action.type === "side/set-nature") {
        if (action.value !== null && typeof action.value !== "string") throw new TypeError("性格输入无效");
        side = { ...current, nature: action.value };
      } else if (action.type === "side/set-iv") {
        if (!Object.hasOwn(current.displayIvs, action.stat) ||
          (action.value !== null && (!Number.isSafeInteger(action.value) || action.value < 0))) throw new TypeError("个体输入无效");
        side = { ...current, displayIvs: { ...current.displayIvs, [action.stat]: action.value } };
      } else if (action.type === "side/set-single-skill") {
        side = { ...current, skills: { ...current.skills, single: cloneDraft(action.value) } };
      } else {
        if (!Number.isInteger(action.index) || action.index < 0 || action.index >= current.skills.four.length) throw new RangeError("技能槽位索引无效");
        const four = [...current.skills.four];
        four[action.index] = cloneDraft(action.value);
        side = { ...current, skills: { ...current.skills, four } };
      }
      return { ...state, sides: { ...state.sides, [action.side]: side } };
    }
    default:
      throw Object.assign(new TypeError("国际服规则尚未核验，不能应用此计算动作"), { code: "SERVER_DATA_UNVERIFIED" });
  }
}

export function reduceSessionAction(state, action, { serverId = "cn" } = {}) {
  const nextState = reduceSessionState(state, action, serverId);
  const rememberSide =
    action.remember !== false &&
    action.side &&
    (!isCalculatingSession(state, serverId) || !(nextState.sides[action.side]?.battleForm || nextState.sides[action.side]?.s6Turn?.moe)) &&
    REMEMBERED_SIDE_ACTIONS.has(action.type)
      ? action.side
      : null;
  return { persistence: persistence(rememberSide), state: nextState };
}

// A new opponent resets the matchup, but not the standing spirit's settled
// gains. Attack and defense are stored on opposite damage directions.
function retainS6Actor(before, next, snapshot, side) {
  const outgoing = side === "attacker" ? "forward" : "reverse";
  const owner = before.sides[side];
  const context = before.directions[outgoing].context;
  const spirit = getSpirit(snapshot, owner);
  if (!spirit) return next;
  const trait = getTraitView(snapshot, spirit, "attacker");
  // 定向保护属于留场者，记录在对方攻击的方向。
  const incoming = outgoing === "forward" ? "reverse" : "forward";
  for (const guard of getTraitView(snapshot, spirit, "defender")?.inputs ?? []) {
    if (!["s6GuardHits", "s6GuardType"].includes(guard.contextKey) ||
        !Object.hasOwn(before.directions[incoming].context, guard.id)) continue;
    next = updateMirroredTraitContext(next, {
      direction: incoming, key: guard.id, value: before.directions[incoming].context[guard.id],
    }).state;
  }
  // 龙炎记的是本回合已发生的事件，敌方换人仅清除离场者本身的萌化。
  for (const control of trait?.inputs ?? []) {
    if (!["s6CrossStepActive", "s6CounterReady"].includes(control.contextKey) && control.id !== memoryGainedKey("attacker")) continue;
    if (Object.hasOwn(context, control.id)) {
      next = updateMirroredTraitContext(next, { direction: outgoing, key: control.id, value: context[control.id] }).state;
    }
  }

  for (const direction of ["forward", "reverse"]) {
    const previous = before.directions[direction].overrides ?? {};
    const patch = {};
    const ledger = {};
    for (const [field, entry] of Object.entries(sanitizeGainSources(previous.gainSources))) {
      const defense = ["defenseLevelStage", "magicalDefenseLevelStageAdd", "defenderSpeedFlat"].includes(field);
      if (direction === outgoing ? defense : !defense) continue;
      const [key, slot] = field.split(".");
      const value = slot ? previous[key]?.[slot] : previous[key];
      if (value !== entry.value || value <= 0 || entry.sources.some(source => source.transient)) continue;
      if (!entry.sources.some(source => source.kind === "trait" ||
          (source.kind === "skill" && source.id.startsWith(side + ":")))) continue;
      if (slot) (patch[key] ??= {})[slot] = value;
      else patch[key] = value;
      ledger[field] = entry;
    }
    if (Object.keys(ledger).length) patch.gainSources = ledger;

    const values = {};
    if (direction === outgoing) {
      // Four-skill progression lives in its slot. Single-skill activations update
      // the live direction and can be newer than the persisted loadout.
      const controls = skillTriggerControls(getSkill(snapshot, owner.skills.single)).filter(input =>
        ["s6ImpactUses", "s6EnergyRestored", "s6OtherCheapUses", "s6OtherWaterUses", "skillUseCount", "s5PoisonPowerGrowthCount"].includes(input.contextKey))
        .map(input => ({ ...input, defaultValue: undefined }));
      // Both wolf traits count exhausted allies/opponents independently of the target.
      if (trait?.name === "悲悯" || trait?.name === "悼亡") {
        controls.push(...trait.inputs.map(input => ({ ...input, defaultValue: undefined })));
      }
      Object.assign(values, sanitizeTriggerContext(context, controls));
      const uses = Object.entries(sanitizeSkillActivations(previous.skillActivations));
      if (uses.length) patch.skillActivations = Object.fromEntries(
        uses.map(([id, { count, successCount }]) => [id, { count, successCount }]));
    }
    if (Object.keys(patch).length || Object.keys(values).length) {
      next = calculatorReducer(next, { type: "direction/update", direction, value: { context: values, overrides: patch } });
    }
  }
  return next;
}

export function applyConfiguration(
  state,
  configuration,
  { initialState, remember, side, snapshot, source } = {},
) {
  if (!CONFIGURATION_SOURCES.has(source)) {
    throw new TypeError("configuration source 必须是 personal、team 或 share");
  }
  if (typeof remember !== "boolean") {
    throw new TypeError("configuration remember 必须显式指定");
  }
  if (side !== "attacker" && side !== "defender") {
    throw new TypeError("configuration side 必须是 attacker 或 defender");
  }
  if (!initialState?.directions) {
    throw new TypeError("configuration initialState 无效");
  }
  if (isGlobalDraft(snapshot)) {
    return {
      activeDirection: "forward",
      persistence: persistence(remember ? side : null),
      source,
      state: reduceSessionState(state, { type: "side/apply-preset", side, value: configuration }, "global"),
    };
  }

  let nextState = {
    ...state,
    marks: cloneMarks(initialState.marks),
    directions: {
      forward: cloneDirection(initialState.directions.forward),
      reverse: cloneDirection(initialState.directions.reverse),
    },
  };
  nextState = calculatorReducer(nextState, {
    side,
    type: "side/apply-preset",
    value: configuration,
  });
  if (snapshot) {
    nextState = sanitizePresetSkills(nextState, snapshot);
  }
  for (const [configuredSide, direction] of [
    ["attacker", "forward"],
    ["defender", "reverse"],
  ]) {
    const entry = nextState.sides[configuredSide].skills.single;
    const controls = snapshot
      ? [
          ...skillTriggerControls(getSkill(snapshot, entrySkillId(entry))),
          ...directionTraitControls(snapshot, nextState.sides, direction),
        ].filter((control) => control.scope !== "battle")
      : null;
    const rememberedSingle = singleSkillMemory(entry, controls);
    if (rememberedSingle) {
      nextState = calculatorReducer(nextState, {
        direction,
        type: "direction/update",
        value: rememberedSingle,
      });
    } else if (snapshot) {
      const skill = getSkill(snapshot, entrySkillId(entry));
      if (skill?.id?.startsWith("skill_preview_s5_")) {
        // S5 defaults arrive as bare ids; keep their declared hits, editable or not yet calculable.
        nextState = calculatorReducer(nextState, {
          direction,
          type: "direction/update",
          value: { hitCount: getDefaultHitCount(skill) },
        });
      }
    }
  }
  if (snapshot && configuration.traitValues) {
    for (const direction of ["forward", "reverse"]) {
      const role = direction === "forward"
        ? side === "attacker" ? "attacker" : "defender"
        : side === "attacker" ? "defender" : "attacker";
      const traitContext = materializeTraitContext(
        configuration.traitValues,
        snapshot,
        configuration.spiritId,
        role,
      );
      nextState = calculatorReducer(nextState, {
        direction,
        type: "direction/update",
        value: { context: traitContext },
      });
    }
  }
  if (snapshot) {
    // The unchanged owner's current level belongs to both damage directions.
    // Its saved single-skill entry restores only the outgoing copy after a
    // matchup reset, so restore the incoming mirror from the live owner input.
    const unchangedSide = side === "attacker" ? "defender" : "attacker";
    if (supportsS5PreviewBattleLevel(snapshot, state.sides[unchangedSide])) {
      const direction = unchangedSide === "attacker" ? "forward" : "reverse";
      const owner = getSpirit(snapshot, state.sides[unchangedSide]);
      const control = getTraitView(snapshot, owner, "attacker")?.inputs
        .find(input => input.contextKey.endsWith("S5BattleLevel"));
      if (control) {
        const values = sanitizeTriggerContext(state.directions[direction].context,
          [{ ...control, defaultValue: undefined }]);
        if (Object.hasOwn(values, control.id)) nextState = updateMirroredTraitContext(nextState, {
          direction, key: control.id, value: values[control.id],
        }).state;
      }
    }
    if (snapshot.meta?.seasonId === "S6" && state.sides[side].spiritId !== configuration.spiritId) {
      nextState = retainS6Actor(state, nextState, snapshot, unchangedSide);
    }
    nextState = applyMatchupTraitDefaults(nextState, snapshot);
  }

  return {
    activeDirection: "forward",
    persistence: persistence(remember ? side : null),
    source,
    state: carryS6Switch(state, nextState, snapshot, side),
  };
}

export function selectSpirit(
  state,
  { initialState, personalConfiguration, side, snapshot, spiritId },
) {
  const configuration = personalConfiguration ??
    pvpDefault(snapshot, spiritId) ??
    createDefaultSpiritSide(initialState.sides[side], snapshot, spiritId);
  return applyConfiguration(state, configuration, {
    initialState,
    remember: false,
    side,
    snapshot,
    source: "personal",
  });
}

export function switchBattleForm(state, { side, snapshot, spiritId }) {
  if (side !== "attacker" && side !== "defender") throw new TypeError("无效阵营");
  const current = state.sides[side];
  if (snapshot.meta?.seasonId === "S6") {
    const steps = moeRoute(snapshot, current).findIndex(row => row.id === spiritId);
    if (steps >= 0 && (steps || current.s6Turn?.moe)) {
      return { persistence: persistence(), state: setS6Moe(state, snapshot, side, steps) };
    }
  }
  if ((current.battleForm?.spiritId ?? current.spiritId) === spiritId) {
    return { persistence: persistence(), state };
  }
  const target = getBattleFormChoices(snapshot.spirits, current).find((spirit) => spirit.id === spiritId);
  if (!target) throw new TypeError("请选择当前分支的同族形态");
  const branchId = current.battleForm?.branchId ?? current.spiritId;
  const branch = snapshot.spirits.find((spirit) => spirit.id === branchId);
  const nextSide = {
    ...current,
    battleForm: {
      spiritId,
      branchId: (target.evolutionChainIds?.length ?? 1) < (branch.evolutionChainIds?.length ?? 1) ? spiritId : branchId,
    },
  };
  const healthDirection = side === "attacker" ? "reverse" : "forward";
  const health = state.directions[healthDirection];
  const nextSides = { ...state.sides, [side]: nextSide };
  const maxHp = calculateAllPanelStats({ raceStats: target.raceStats, displayIvs: current.displayIvs,
    natureMultipliers: getNatureMultipliers(current.nature),
    level: resolveS5PreviewBattleLevel(snapshot, { ...state, sides: nextSides }, side) }).hp;
  const clampHp = Number.isFinite(health.currentHp) && health.currentHp > maxHp;
  return {
    persistence: persistence(),
    state: {
      ...state,
      sides: nextSides,
      directions: clampHp ? { ...state.directions, [healthDirection]: {
        ...health, currentHp: maxHp, context: { ...health.context, currentHpPercent: 100 },
      } } : state.directions,
    },
  };
}

export function replaceConfiguration(state, configuration, { remember, source, serverId = "cn" } = {}) {
  if (source !== "share") {
    throw new TypeError("完整 configuration source 必须是 share");
  }
  if (remember !== false) {
    throw new TypeError("share configuration remember 必须是 false");
  }
  return {
    persistence: persistence(),
    source,
    state: reduceSessionState(state, {
      type: "state/replace",
      value: configuration,
    }, serverId),
  };
}

export function patchFourSkill(state, { index, patch, side, snapshot }) {
  const current = state.sides[side].skills.four[index];
  const skillId =
    typeof current === "string" ? current : current?.skillId ?? current?.id;
  const details = current && typeof current === "object" ? current : { skillId };
  let value = {
    ...details,
    ...patch,
    skillId,
    context: { ...(details.context ?? {}), ...(patch.context ?? {}) },
    overrides: { ...(details.overrides ?? {}), ...(patch.overrides ?? {}) },
  };
  if (isGlobalDraft(snapshot)) {
    return reduceSessionAction(state, { index, side, type: "side/set-four-skill", value }, { serverId: "global" });
  }
  if (snapshot && patch.context) {
    const skill = getSkill(snapshot, entrySkillId(value));
    const controls = skillTriggerControls(skill);
    value = {
      ...value,
      context: {
        ...preserveTraitSlotContext(value.context),
        ...sanitizeTriggerContext(value.context, controls),
        ...preserveSkillRuleContext(value.context, skill),
      },
    };
  }
  return reduceSessionAction(state, {
    index,
    side,
    type: "side/set-four-skill",
    value,
  });
}

// Choosing the low-HP branch is a calculator input shortcut, not a skill use.
// Commit the choice and its real owner HP together so undo/share keep one state.
export function selectBetLowHp(state, { side, skill, index, key, value, snapshot }) {
  const choice = skill?.name === "下注"
    ? getSkillEffectInputs(skill).find((input) => input.contextKey === "betMode")
    : null;
  if (!choice || ![choice.id, choice.contextKey].includes(key) || value !== "lowHp") return null;

  const direction = side === "attacker" ? "forward" : "reverse";
  const result = index == null
    ? rememberSingleSkill(updateMirroredTraitContext(state, { direction, key, value }).state,
      { direction, side, skillId: skill.id, snapshot })
    : patchFourSkill(state, { side, index, patch: { context: { [key]: value } }, snapshot });
  const spirit = getSpirit(snapshot, state.sides[side]);
  if (!hasCompleteRaceStats(spirit?.raceStats)) return result;
  const maxHp = calculateAllPanelStats({ raceStats: spirit.raceStats, egg: spirit.moeEgg && !spirit.moePending,
    displayIvs: state.sides[side].displayIvs,
    natureMultipliers: getNatureMultipliers(state.sides[side].nature),
    level: resolveS5PreviewBattleLevel(snapshot, state, side) }).hp;
  const healthDirection = side === "attacker" ? "reverse" : "forward";
  const health = state.directions[healthDirection];
  const percent = health.context?.currentHpPercent ?? ((health.currentHp ?? maxHp) / maxHp) * 100;
  // Existing low HP, including 49.x%, must never be raised by this shortcut.
  if (percent < 50) return result;
  result.state = calculatorReducer(result.state, { type: "direction/update", direction: healthDirection,
    value: { currentHp: Math.round(maxHp * 0.49), context: { currentHpPercent: 49 } } });
  return result;
}

export function selectFourSkill(
  state,
  { index, side, skillId, snapshot },
) {
  const current = state.sides[side].skills.four[index];
  if (isGlobalDraft(snapshot)) {
    return reduceSessionAction(state, {
      index, side, type: "side/set-four-skill", value: draftSkillReference(current, skillId),
    }, { serverId: "global" });
  }
  const currentSkillId = entrySkillId(current);
  if (currentSkillId === skillId) {
    return { persistence: persistence(side), state };
  }
  const currentSkill = getSkill(snapshot, currentSkillId);
  const nextSkill = getSkill(snapshot, skillId);
  const previousControls = skillTriggerControls(currentSkill);
  const nextControls = skillTriggerControls(nextSkill);
  const currentContext =
    current && typeof current === "object" ? current.context ?? {} : {};
  const context = {
    ...preserveTraitSlotContext(currentContext),
    ...transitionTriggerContext(
      currentContext,
      previousControls,
      nextControls,
    ),
  };
  const selected = reduceSessionAction(state, {
    index,
    side,
    type: "side/set-four-skill",
    value: {
      context,
      hitCount: getDefaultHitCount(nextSkill),
      overrides: {},
      skillId,
    },
  });
  const direction = side === "attacker" ? "forward" : "reverse";
  const counts = {
    ...(selected.state.directions[direction].context
      ?.negativeStatusUseCountsBySlot ?? {}),
  };
  delete counts[index + 1];
  const repeats = {
    ...(selected.state.directions[direction].context?.negativeStatusRepeatSkillsBySlot ?? {}),
  };
  delete repeats[index + 1];
  return {
    ...selected,
    state: calculatorReducer(selected.state, {
      direction,
      type: "direction/update",
      value: {
        context: { negativeStatusUseCountsBySlot: counts,
          ...(selected.state.directions[direction].context?.negativeStatusRepeatSkillsBySlot
            ? { negativeStatusRepeatSkillsBySlot: repeats } : {}),
        },
      },
    }),
  };
}

// Explicit defaults can be restored on request; empty legacy saves carry no
// provenance that could distinguish a former empty pool from a deliberate clear.
export function getRestorableDefaultSkills(state, { side, snapshot }) {
  const configured = state.sides[side];
  if (!configured?.spiritId || configured.battleForm || configured.s6Turn?.moe) return null;
  const learnset = snapshot.learnsets?.find(entry => entry.spiritId === configured.spiritId);
  const preset = pvpDefault(snapshot, configured.spiritId);
  if (!preset && !Array.isArray(learnset?.defaultSkillIds) && !getUserPreviewDefaultSkillIds(snapshot, configured.spiritId)) return null;
  const defaults = preset?.skills.four ?? chooseDefaultSkillIds(snapshot, configured.spiritId);
  return defaults.some(Boolean) && defaults.some((id, index) => id !== entrySkillId(configured.skills.four[index]))
    ? defaults : null;
}

export function restoreDefaultSkills(state, { side, snapshot }) {
  const defaults = getRestorableDefaultSkills(state, { side, snapshot });
  if (!defaults) return { persistence: persistence(), state };
  let next = state;
  for (const [index, skillId] of defaults.entries()) {
    next = selectFourSkill(next, { index, side, skillId, snapshot }).state;
  }
  return { persistence: persistence(side), state: next };
}

export function updateGlobalRain(state, value) {
  const weatherRainTurns = Math.min(
    8,
    Math.max(0, Math.floor(Number(value) || 0)),
  );
  let nextState = state;
  for (const direction of ["forward", "reverse"]) {
    nextState = calculatorReducer(nextState, {
      direction,
      type: "direction/update",
      value: { context: {
        weatherRainTurns,
        weatherThunder: false,
        weatherSandstorm: false,
        weatherBlizzard: false,
        weatherDream: false,
        weatherTurns: weatherRainTurns,
      } },
    });
  }
  return { persistence: persistence(), state: nextState };
}

export function updateGlobalWeather(state, weather) {
  const nextWeather = ["rain", "thunder", "sandstorm", "blizzard", "dream"].includes(weather) ? weather : "none";
  let nextState = state;
  for (const direction of ["forward", "reverse"]) {
    nextState = calculatorReducer(nextState, {
      direction,
      type: "direction/update",
      value: {
        context: {
          weatherRainTurns: nextWeather === "rain" ? 8 : 0,
          weatherThunder: nextWeather === "thunder",
          weatherSandstorm: nextWeather === "sandstorm",
          weatherBlizzard: nextWeather === "blizzard",
          weatherDream: nextWeather === "dream",
          weatherTurns: nextWeather === "none" ? 0 : 8,
        },
      },
    });
  }
  return { persistence: persistence(), state: nextState };
}

export function updateMirroredTraitContext(state, { direction, key, value }) {
  let nextState = calculatorReducer(state, {
    direction,
    type: "direction/update",
    value: { context: { [key]: value } },
  });
  const source = key.startsWith("attackerTrait")
    ? "attackerTrait"
    : key.startsWith("defenderTrait")
      ? "defenderTrait"
      : null;
  const target = source === "attackerTrait"
    ? "defenderTrait"
    : source === "defenderTrait"
      ? "attackerTrait"
      : null;
  const separatorIndex = key.indexOf(".");
  const stableContextKey = separatorIndex >= 0
    ? key.slice(separatorIndex + 1)
    : null;
  const mirroredContextKey = stableContextKey?.startsWith(source)
    ? `${target}${stableContextKey.slice(source.length)}`
    : stableContextKey;
  const mirroredKey = target
    ? stableContextKey
      ? `${target}.${mirroredContextKey}`
      : key.replace(source, target)
    : null;
  if (mirroredKey) {
    nextState = calculatorReducer(nextState, {
      direction: direction === "forward" ? "reverse" : "forward",
      type: "direction/update",
      value: { context: { [mirroredKey]: value } },
    });
  }
  if (stableContextKey?.startsWith(`${source}S5BattleLevel.`)) {
    const otherDirection = direction === "forward" ? "reverse" : "forward";
    for (const [name, role] of [[direction, source === "attackerTrait" ? "attacker" : "defender"],
      [otherDirection, source === "attackerTrait" ? "defender" : "attacker"]]) {
      nextState = { ...nextState, directions: { ...nextState.directions, [name]: {
        ...nextState.directions[name],
        context: removeTriggerControlValues(nextState.directions[name].context,
          [...getLegacyMinggulongLevelInputs(role), ...getLegacyAbuLevelInputs(role)]),
      } } };
    }
  }
  return { persistence: persistence(), state: nextState };
}

export function rememberSingleSkill(
  state,
  { direction, side, skillId = null, snapshot },
) {
  if (isGlobalDraft(snapshot)) return { persistence: persistence(side), state };
  const latestDirection = state.directions[direction];
  const currentEntry = state.sides[side].skills.single;
  const currentSkillId =
    typeof currentEntry === "string"
      ? currentEntry
      : currentEntry?.skillId ?? currentEntry?.id;
  const resolvedSkillId = skillId ?? currentSkillId ?? null;
  const controls = snapshot
    ? skillTriggerControls(getSkill(snapshot, resolvedSkillId))
    : [];
  const skillContext = controls.length > 0
    ? sanitizeTriggerContext(latestDirection.context, controls)
    : {};
  const context = {
    ...preserveTraitSlotContext(latestDirection.context),
    ...skillContext,
  };
  const overrides = singlePowerOverrides(latestDirection.overrides);
  if (currentSkillId === resolvedSkillId && currentEntry?.overrides?.s6GlassOriginal) {
    overrides.s6GlassOriginal = currentEntry.overrides.s6GlassOriginal;
  }
  const memoryBySkill = cloneSingleMemories(currentEntry);
  if (resolvedSkillId) {
    memoryBySkill[resolvedSkillId] = {
      context: skillContext,
      hitCount: latestDirection.hitCount,
      overrides: singlePowerOverrides(latestDirection.overrides, {
        includeTemporary: false,
      }),
      ...(Number.isInteger(latestDirection.statusTriggerCount) &&
        latestDirection.statusTriggerCount >= 1 &&
        latestDirection.statusTriggerCount <= 99
        ? { statusTriggerCount: latestDirection.statusTriggerCount }
        : {}),
    };
  }
  return reduceSessionAction(state, {
    side,
    type: "side/set-single-skill",
    value: {
      context,
      hitCount: latestDirection.hitCount,
      memoryBySkill,
      overrides,
      skillId: resolvedSkillId,
      ...(Number.isInteger(latestDirection.statusTriggerCount) &&
        latestDirection.statusTriggerCount >= 1 &&
        latestDirection.statusTriggerCount <= 99
        ? { statusTriggerCount: latestDirection.statusTriggerCount }
        : {}),
    },
  });
}

export function selectSingleSkill(
  state,
  { direction, side, skillId, snapshot },
) {
  const currentEntry = state.sides[side].skills.single;
  if (isGlobalDraft(snapshot)) {
    return reduceSessionAction(state, {
      side, type: "side/set-single-skill", value: draftSkillReference(currentEntry, skillId),
    }, { serverId: "global" });
  }
  const currentSkill =
    getSkill(snapshot, currentEntry) ??
    (state.sides[side].spiritId
      ? getSkillChoices(snapshot, state.sides[side].spiritId)[0]
      : null) ??
    snapshot.skills[0];
  const nextSkill = getSkill(snapshot, skillId);
  const currentControls = skillTriggerControls(currentSkill);
  const nextControls = skillTriggerControls(nextSkill);
  const currentDirection = state.directions[direction];
  const currentMemories = cloneSingleMemories(currentEntry);
  const currentSkillId = entrySkillId(currentEntry) ?? currentSkill?.id;
  if (currentSkillId) {
    currentMemories[currentSkillId] = {
      context: sanitizeTriggerContext(currentDirection.context, currentControls),
      hitCount: currentDirection.hitCount,
      overrides: singlePowerOverrides(currentDirection.overrides, {
        includeTemporary: false,
      }),
      ...(Number.isInteger(currentDirection.statusTriggerCount) &&
        currentDirection.statusTriggerCount >= 1 &&
        currentDirection.statusTriggerCount <= 99
        ? { statusTriggerCount: currentDirection.statusTriggerCount }
        : {}),
    };
  }
  const remembered = currentMemories[skillId];
  const nextSlotContext = remembered
    ? sanitizeTriggerContext(remembered.context, nextControls)
    : transitionTriggerContext(
        currentDirection.context,
        currentControls,
        nextControls,
      );
  const nextContext = replaceSlotControls(
    currentDirection.context,
    [...currentControls, ...nextControls],
    nextSlotContext,
  );
  if (nextContext.negativeStatusRepeatSkillsBySlot) {
    const repeats = { ...nextContext.negativeStatusRepeatSkillsBySlot };
    delete repeats.single;
    nextContext.negativeStatusRepeatSkillsBySlot = repeats;
  }
  if (nextContext.negativeStatusUseCountsBySlot) {
    const counts = { ...nextContext.negativeStatusUseCountsBySlot };
    delete counts.single;
    nextContext.negativeStatusUseCountsBySlot = counts;
  }
  const nextOverrides = remembered
    ? {
        ...singlePowerOverrides(remembered.overrides, {
          includeTemporary: false,
        }),
        powerOverride: null,
      }
    : {
        hitCount: null,
        basePower: null,
        displayedPower: null,
        powerMode: "base",
        powerOverride: null,
      };
  let nextState = calculatorReducer(state, {
    direction,
    type: "direction/set-context",
    value: nextContext,
  });
  nextState = calculatorReducer(nextState, {
    direction,
    type: "direction/update",
    value: {
      hitCount: getDefaultHitCount(nextSkill),
      statusTriggerCount: undefined,
      overrides: nextOverrides,
    },
  });
  if (remembered) {
    nextState = calculatorReducer(nextState, {
      direction,
      type: "direction/update",
      value: {
        hitCount: remembered.hitCount,
        statusTriggerCount: remembered.statusTriggerCount,
      },
    });
  }
  const result = rememberSingleSkill(nextState, {
    direction,
    side,
    skillId,
    snapshot,
  });
  const selectedEntry = result.state.sides[side].skills.single;
  return {
    ...result,
    state: calculatorReducer(result.state, {
      side,
      type: "side/set-single-skill",
      value: {
        ...selectedEntry,
        memoryBySkill: {
          ...(selectedEntry.memoryBySkill ?? {}),
          ...currentMemories,
        },
      },
    }),
  };
}

export function toggleDirection(direction) {
  return direction === "forward" ? "reverse" : "forward";
}
