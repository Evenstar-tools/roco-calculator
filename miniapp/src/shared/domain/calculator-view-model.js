import { withS6BossSkills } from "./battle-form.js";
import { getServerRelease } from "./server-environment.js";
import { withS5PreviewBattleLevels } from "./battle-level.js";
import { resolveS5PreviewTraitEffect } from "./s5-preview-traits.js";
import { carriedSkillTotalCost } from "./skill-result/loadout.js";
import { abilityAdjustedStat } from "./skill-result/numeric.js";
import { calculateMatchup } from "./calculate.js";
import { linkedNegativeStatusContext } from "./negative-status-context.js";
import { resolveBattleSpirit } from "./battle-form.js";
import { getNatureMultipliers } from "./natures.js";
import { getSkillChoices, skillForSpirit } from "./skill-loadout.js";
import { calculateAllPanelStats, hasCompleteRaceStats } from "./stat.js";
import { getSnapshotIndexes } from "./snapshot-indexes.js";
import {
  analyzeDefensiveTypes,
  analyzeSkillTypeCoverage,
} from "./type-chart.js";
import { resolveWingExtensionSkill } from "./wing-extension.js";
import { getEffectiveTraits } from "./effective-traits.js";
import {
  calculateNegativeStatusSettlement,
  projectNegativeStatusTurns,
} from "./negative-status.js";
import {
  resolveNegativeStatusApplications,
  resolveNegativeStatusModifiers,
  resolveNegativeStatusRepeatNextTurn,
  shouldPreviewNegativeStatusApplications,
} from "./negative-status-rules.js";
import {
  getInheritedDamageTraits,
  getTraitAutomaticStack,
  getTraitEffectInputs,
  getTraitSkillPowerBonuses,
  hasDiscSwapBroadcast,
} from "./trait-effects.js";

function isGlobalDraft(snapshot) {
  return snapshot?.meta?.serverId === "global" &&
    (!snapshot.meta.id || snapshot.meta.status === "unverified" || Boolean(snapshot.meta.placeholderSource));
}

const STAT_VIEW = [
  { key: "physicalAttack", label: "物攻" },
  { key: "magicalAttack", label: "魔攻" },
  { key: "speed", label: "速度" },
  { key: "hp", label: "HP" },
  { key: "physicalDefense", label: "物防" },
  { key: "magicalDefense", label: "魔防" },
];

export function getAppliedWeatherLabel(weather, result) {
  if (weather === "dream") return "霞光梦境";
  if (result?.status !== "exact") return null;
  const hasGain = (group, name) => result.gainSources?.[group]?.some(
    (source) => source.name === name && Number.isFinite(source.amount) && source.amount !== 0,
  );
  if (weather === "rain") return hasGain("powerPercent", "雨天") || hasGain("attack", "得寸进尺") ? "雨天" : null;
  if (weather === "blizzard") return hasGain("powerPercent", "冰雪魂魄") || hasGain("condition", "雪原狩猎") ? "暴风雪" : null;
  if (weather === "sandstorm") return result.sandstormCostReduction > 0 || result.traitContributions?.some(
    ({ source, values }) => source.name === "流沙统治者" &&
      [values.attackerSpeedFlatBonus, values.defenderSpeedFlatBonus].some((value) => Number.isFinite(value) && value !== 0),
  ) ? "沙暴" : null;
  const settlement = result.negativeStatusSettlement;
  return weather === "thunder" && settlement && !settlement.skipped && settlement.breakdown?.some(
    (entry) => entry.id === "electrified" && !entry.immune && entry.stacks > 0,
  ) ? "雷鸣" : null;
}

export function clampStage(value) {
  return Math.min(99, Math.max(-99, Math.floor(Number(value) || 0)));
}

export function stageMultiplier(stage) {
  const normalizedStage = clampStage(stage);
  return normalizedStage >= 0
    ? 1 + normalizedStage * 0.1
    : 1 / (1 + Math.abs(normalizedStage) * 0.1);
}

export function getSkill(snapshot, entry) {
  const id = typeof entry === "string" ? entry : entry?.skillId ?? entry?.id;
  return getSnapshotIndexes(snapshot).skills[id] ?? null;
}

// A Broadcast panel value is for one opponent. A saved single-spirit preset
// has no target, so its live copy must return to automatic power on load.
export function clearChangedTargetPower(state, next, side, snapshot, loadPreset = false) {
  if (!snapshot) return next;
  if (loadPreset) next = clearBroadcastPanel(next, side, snapshot);
  const target = value => value.battleForm?.spiritId ?? value.spiritId;
  return target(state.sides[side]) === target(next.sides[side]) ? next
    : clearBroadcastPanel(next, side === "attacker" ? "defender" : "attacker", snapshot);
}

function clearBroadcastPanel(next, source, snapshot) {
  const owner = next.sides[source];
  const { single, four } = owner.skills;
  const direction = source === "attacker" ? "forward" : "reverse";
  const hasPanel = value => value?.powerOverride?.mode === "panel" || value?.powerMode === "displayed";
  const locked = entry => hasPanel(entry) || hasPanel(entry?.overrides);
  const broadcast = entry => getSkill(snapshot, entry)?.name === "广播";
  const memoryId = Object.keys(single?.memoryBySkill ?? {})
    .find(id => locked(single.memoryBySkill[id]) && broadcast(id));
  if (!memoryId && !locked(single) && !locked(next.directions[direction]) && !four.some(locked)) return next;
  // An ignored trait may be re-enabled after changing targets.
  if (!getEffectiveTraits(snapshot, { ...owner, spirit: getSpirit(snapshot, owner), ignoreTraits: false })
    .some(hasDiscSwapBroadcast)) return next;

  function clearPanel(value) {
    // 旧存档可同时有 displayedPower 和新覆盖。只清面板锁，保留静态覆盖。
    if (value?.powerMode === "displayed") value = { ...value, powerMode: "base", displayedPower: null };
    return value?.powerOverride?.mode === "panel" ? { ...value, powerOverride: null } : value;
  }
  function clear(entry) {
    const clean = clearPanel(entry);
    return hasPanel(clean?.overrides) ? { ...clean, overrides: clearPanel(clean.overrides) } : clean;
  }
  const clearSingle = broadcast(single);
  let nextSingle = clearSingle ? clear(single) : single;
  if (memoryId) {
    const memory = single.memoryBySkill;
    nextSingle = { ...nextSingle, memoryBySkill: { ...memory, [memoryId]: clear(memory[memoryId]) } };
  }
  const skills = { ...owner.skills, single: nextSingle,
    four: four.map(entry => broadcast(entry) ? clear(entry) : entry) };
  return {
    ...next,
    sides: { ...next.sides, [source]: { ...owner, skills } },
    directions: clearSingle ? { ...next.directions, [direction]: clear(next.directions[direction]) } : next.directions,
  };
}

export function getSkillSlotView(snapshot, entry) {
  const skill = getSkill(snapshot, entry);
  if (!skill) return null;
  if (!entry || typeof entry !== "object") return skill;
  return {
    ...skill,
    ...(entry.fixedSlotSource ? { fixedSlotSource: entry.fixedSlotSource } : {}),
    slotContext: entry.context ?? {},
    slotHitCount: entry.hitCount,
    slotPowerOverride: entry.overrides?.powerOverride ?? null,
    slotLegacyBasePowerOverride:
      entry.overrides?.basePower ?? entry.basePowerOverride,
  };
}

function negativeStatusContext(state, targetSideKey, enabled) {
  const targetNegativeMark = state.marks?.[targetSideKey]?.negative;
  return {
    ...linkedNegativeStatusContext(state, targetSideKey === "attacker" ? "defender" : "attacker"),
    s6ParasiteLayers: state.negativeStatuses?.[targetSideKey]?.parasitism ?? 0,
    s6PoisonLayers: state.negativeStatuses?.[targetSideKey]?.poison ?? 0,
    targetPoisonMarkStacks:
      enabled && targetNegativeMark?.id === "poison"
        ? Math.max(0, Math.floor(Number(targetNegativeMark.stacks) || 0))
        : 0,
  };
}

function withManagedStatusContext(entry, context) {
  if (!entry) return entry;
  if (typeof entry === "string") return { context: { ...context }, skillId: entry };
  return {
    ...entry,
    context: { ...(entry.context ?? {}), ...context },
    ...(entry.overrides
      ? {
          overrides: {
            ...entry.overrides,
            context: { ...(entry.overrides.context ?? {}), ...context },
          },
        }
      : {}),
  };
}

export function buildCombatState(state, serverId = "cn") {
  const enabled = state.calculationOptions?.includeNegativeStatusSettlement === true;
  const contexts = {
    forward: negativeStatusContext(state, "defender", enabled),
    reverse: negativeStatusContext(state, "attacker", enabled),
  };
  const sideContexts = {
    attacker: contexts.forward,
    defender: contexts.reverse,
  };
  return {
    ...state,
    ...(serverId === "global" ? { serverId } : {}),
    directions: Object.fromEntries(
      Object.entries(state.directions).map(([direction, value]) => [
        direction,
        {
          ...value,
          context: { ...(value.context ?? {}), ...contexts[direction] },
          overrides: {
            ...(value.overrides ?? {}),
            context: {
              ...(value.overrides?.context ?? {}),
              ...contexts[direction],
            },
          },
        },
      ]),
    ),
    sides: Object.fromEntries(
      Object.entries(state.sides).map(([side, value]) => [
        side,
        {
          ...value,
          natureMultipliers: getNatureMultipliers(value.nature),
          skills: {
            ...value.skills,
            four: (value.skills?.four ?? []).map((entry) =>
              withManagedStatusContext(entry, sideContexts[side]),
            ),
            single: withManagedStatusContext(
              value.skills?.single,
              sideContexts[side],
            ),
          },
        },
      ]),
    ),
  };
}

export function getSpirit(snapshot, side) {
  if (isGlobalDraft(snapshot)) return getSnapshotIndexes(snapshot).spirits[side?.spiritId] ?? null;
  return resolveBattleSpirit(snapshot, side);
}

function getSpiritCardView(snapshot, spirit) {
  const traitsById = getSnapshotIndexes(snapshot).traits;
  const primaryTrait =
    spirit.traitIds?.map((traitId) => traitsById[traitId]).find(Boolean) ?? null;
  const skillPowerBonuses = getTraitSkillPowerBonuses(primaryTrait);
  const traitDescription = describeTraitWithSkillPowerBonuses(
    primaryTrait?.description ?? spirit.traitDescription,
    skillPowerBonuses,
  );
  return {
    ...spirit,
    traitDescription,
    traitName:
      primaryTrait?.displayName ?? primaryTrait?.name ?? spirit.traitName,
  };
}

function describeTraitWithSkillPowerBonuses(description, bonuses) {
  if (bonuses.length === 0) return description;
  const details = bonuses
    .map(({ fixedPowerAdd, perHit, skillName }) =>
      `${skillName} ${perHit ? "每段" : ""}+${fixedPowerAdd}`,
    )
    .join("；");
  return `${description ?? ""} 固定基础威力：${details}。`.trim();
}

export function getPanelView(spirit, side, stages = {}) {
  const panel = calculateAllPanelStats({
    spirit, egg: spirit.moeEgg && !spirit.moePending,
    displayIvs: side.displayIvs,
    natureMultipliers: getNatureMultipliers(side.nature),
    level: typeof side.combatLevel === "number" ? side.combatLevel
      : typeof side.level === "number" ? side.level : 60,
  });

  return STAT_VIEW.map(({ key, label }) => {
    const stage =
      key === "physicalAttack" || key === "magicalAttack"
        ? stages.attack ?? 0
        : key === "physicalDefense" || key === "magicalDefense"
          ? stages.defense ?? 0
          : 0;
    const basePanel = panel[key];
    const roundPanel = key === "physicalAttack" || key === "magicalAttack" ||
      key === "physicalDefense" || key === "magicalDefense" ? Math.floor : Math.round;
    const fallbackPanel = roundPanel(
      abilityAdjustedStat(
        basePanel + (key === "speed" ? Number(stages.speedFlat ?? 0) : 0),
        stage,
      ),
    );
    const projectedPanel = Number(stages.finalStats?.[key]);
    const finalPanel = Number.isFinite(projectedPanel)
      ? roundPanel(projectedPanel)
      : fallbackPanel;
    const delta = finalPanel - basePanel;
    return {
      basePanel,
      change: delta > 0 ? "increase" : delta < 0 ? "decrease" : null,
      delta,
      displayIv: side.displayIvs[key],
      key,
      label,
      panel: finalPanel,
      race: spirit.raceStats[key],
    };
  });
}

// S5's explicitly confirmed stat gains exist before a skill is selected. Reuse
// their resolver; selected-skill projections remain authoritative when present.
function previewPanelForSide(snapshot, state, sideKey, panelStats) {
  const side = state.sides[sideKey];
  const outgoing = state.directions[sideKey === "attacker" ? "forward" : "reverse"];
  const incoming = state.directions[sideKey === "attacker" ? "reverse" : "forward"];
  const opponentKey = sideKey === "attacker" ? "defender" : "attacker";
  const ownTraits = getEffectiveTraits(snapshot, { ...side, spirit: getSpirit(snapshot, side) });
  const costSide = state.sides[opponentKey];
  const opponentCost = carriedSkillTotalCost({ ...costSide, traits: getEffectiveTraits(snapshot,
    { ...costSide, spirit: getSpirit(snapshot, costSide) }) }, state.mode,
    getSnapshotIndexes(snapshot).skills, state.directions[opponentKey === "attacker" ? "forward" : "reverse"].overrides,
    { requireKnown: true, costIncrease: ownTraits.some(trait => trait.name === "冰封") ? 1 : 0,
      directionContext: state.directions[opponentKey === "attacker" ? "forward" : "reverse"].context });
  let physical = Number(outgoing.overrides.physicalAttackLevelStageAdd ?? 0),
    magical = Number(outgoing.overrides.magicalAttackLevelStageAdd ?? 0),
    physicalDefense = 0, magicalDefense = 0, speedFlat = 0, speedStage = 0;
  if (side.s6Turn?.tailwind) speedFlat += 80;
  let hasPreviewTrait = physical !== 0 || magical !== 0 || speedFlat !== 0;
  const opponent = state.sides[opponentKey];
  const opponentDiceTraits = getEffectiveTraits(snapshot, { ...opponent, spirit: getSpirit(snapshot, opponent) })
    .filter(trait => trait.previewIdentity?.mechanicKey === "diliutun");
  for (const [trait, attackRole, defenseRole] of [
    ...ownTraits.map(trait => [trait, "attacker", "defender"]),
    ...opponentDiceTraits.map(trait => [trait, "defender", "attacker"]),
  ]) {
    const resolve = (role, category, direction) => resolveS5PreviewTraitEffect(trait, role, {
      context: { ...direction.context, ...direction.overrides?.context, automaticEnemyTotalSkillCost: opponentCost }, skill: { category },
    });
    const physicalEffect = resolve(attackRole, "physical", outgoing);
    if (!physicalEffect) continue;
    hasPreviewTrait = true;
    physical += physicalEffect.attackLevelBonus;
    magical += resolve(attackRole, "magical", outgoing).attackLevelBonus;
    physicalDefense += resolve(defenseRole, "physical", incoming).defenseLevelBonus;
    magicalDefense += resolve(defenseRole, "magical", incoming).defenseLevelBonus;
    speedFlat += physicalEffect.attackerSpeedFlatBonus;
    speedStage += physicalEffect.attackerSpeedLevelBonus;
  }
  const abilityStageBonuses = {
    attack: physical === magical ? physical : 0,
    attackByCategory: { physical, magical },
    defense: physicalDefense === magicalDefense ? physicalDefense : 0,
    ...(physicalDefense === magicalDefense ? {} : { defenseByCategory: { physical: physicalDefense, magical: magicalDefense } }),
  };
  if (!hasPreviewTrait || !panelStats) return { finalStats: null, abilityStageBonuses };
  const attackStage = Number(outgoing.overrides.attackLevelStage ?? 0);
  const defenseStage = Number(incoming.overrides.defenseLevelStage ?? 0);
  return {
    abilityStageBonuses,
    finalStats: {
      ...panelStats,
      physicalAttack: Math.floor(abilityAdjustedStat(panelStats.physicalAttack, attackStage + physical)),
      magicalAttack: Math.floor(abilityAdjustedStat(panelStats.magicalAttack, attackStage + magical)),
      physicalDefense: Math.floor(abilityAdjustedStat(panelStats.physicalDefense, defenseStage + physicalDefense)),
      magicalDefense: Math.floor(abilityAdjustedStat(panelStats.magicalDefense,
        defenseStage + magicalDefense + Number(incoming.overrides.magicalDefenseLevelStageAdd ?? 0))),
      speed: Math.round(abilityAdjustedStat(panelStats.speed + speedFlat + Number(outgoing.overrides.attackerSpeedFlat ?? 0), speedStage)),
    },
  };
}

function finalPanelStatsForSide(calculation, sideKey, fallback = null) {
  const attackDirection = sideKey === "attacker" ? "forward" : "reverse";
  const defenseDirection = sideKey === "attacker" ? "reverse" : "forward";
  const attackProjection =
    calculation[attackDirection]?.selectedResult?.combatPanel?.attacker;
  const defenseProjection =
    calculation[defenseDirection]?.selectedResult?.combatPanel?.defender;
  if (!attackProjection && !defenseProjection) return fallback;
  return {
    ...(fallback ?? {}),
    ...(defenseProjection ?? {}),
    ...(attackProjection ?? {}),
    speed:
      attackProjection?.speed ??
      defenseProjection?.speed ?? fallback?.speed,
  };
}

export function getTraitView(snapshot, spirit, role = "attacker", skills = []) {
  if (isGlobalDraft(snapshot)) return null;
  const traitsById = getSnapshotIndexes(snapshot).traits;
  const primaryTrait =
    spirit.traitIds?.map((traitId) => traitsById[traitId]).find(Boolean) ?? null;
  const fallbackTrait = primaryTrait ?? {
    description: spirit.traitDescription,
    name: spirit.traitName,
  };
  const candidates = [fallbackTrait, ...getInheritedDamageTraits(spirit)].filter(
    (candidate) => candidate?.name,
  );
  const traitEntity =
    candidates.find(
      (candidate) => getTraitEffectInputs(candidate, role).length > 0,
    ) ?? candidates[0];
  if (!traitEntity) return null;
  const inputs = getTraitEffectInputs(traitEntity, role);
  const skillPowerBonuses = getTraitSkillPowerBonuses(traitEntity);
  const condition = inputs.find((input) => input.type === "boolean");
  return {
    automaticStack: getTraitAutomaticStack(traitEntity, role, skills),
    conditionKey: condition?.id ?? null,
    conditionLabel: condition?.label ?? null,
    description: describeTraitWithSkillPowerBonuses(
      traitEntity.description ?? "按当前战斗条件自动判定。",
      skillPowerBonuses,
    ),
    inputs,
    name: traitEntity.displayName ?? traitEntity.name,
    previewTraitEntity: traitEntity,
    skillPowerBonuses,
  };
}

export function asResultRailModel({ calculation, direction, snapshot, state, includeTurnPreview = true }) {
  const isForward = direction === "forward";
  const attackSide = isForward ? state.sides.attacker : state.sides.defender;
  const defenseSide = isForward ? state.sides.defender : state.sides.attacker;
  const attacker = getSpirit(snapshot, attackSide);
  const defender = getSpirit(snapshot, defenseSide);
  const directionResult = calculation[direction];
  const selected = directionResult.selectedResult;
  const defenderPanels = calculateAllPanelStats({
    spirit: defender, egg: defender.moeEgg && !defender.moePending,
    displayIvs: defenseSide.displayIvs,
    natureMultipliers: getNatureMultipliers(defenseSide.nature),
    level: defenseSide.level,
  });
  const attackerPanels = calculateAllPanelStats({
    spirit: attacker, egg: attacker.moeEgg && !attacker.moePending,
    displayIvs: attackSide.displayIvs,
    natureMultipliers: getNatureMultipliers(attackSide.nature),
    level: attackSide.level,
  });
  const defenderHp = Math.min(
    defenderPanels.hp,
    Math.max(0, state.directions[direction].currentHp ?? defenderPanels.hp),
  );
  const skillEntries = attackSide.skills.four;
  const traits = getEffectiveTraits(snapshot, {
    ...attackSide,
    spirit: attacker,
  });
  const defenderTraits = getEffectiveTraits(snapshot, {
    ...defenseSide,
    spirit: defender,
  });
  const statusEnabled =
    state.calculationOptions?.includeNegativeStatusSettlement === true;
  const statusSideKey = isForward ? "defender" : "attacker";
  const baselineStatuses = state.negativeStatuses?.[statusSideKey];
  const targetNegativeMark = state.marks?.[statusSideKey]?.negative;
  const targetPoisonMarkStacks =
    targetNegativeMark?.id === "poison"
      ? Math.max(0, Math.floor(Number(targetNegativeMark.stacks) || 0))
      : 0;
  const directionState = state.directions[direction];
  const attackerCurrentHp = Math.min(
    attackerPanels.hp,
    Math.max(
      0,
      state.directions[isForward ? "reverse" : "forward"].currentHp ??
        attackerPanels.hp,
    ),
  );
  const globalStatusModifiers = resolveNegativeStatusModifiers([
    ...traits,
    ...defenderTraits,
  ]);
  const attackerStatusModifiers = resolveNegativeStatusModifiers(traits);
  const statusModifiers = {
    ...globalStatusModifiers,
    poisonBenchHealing: traits.some(t => t.name === "药毒同源"),
    healFromBurn: attackerStatusModifiers.healFromBurn,
    healFromPoison: attackerStatusModifiers.healFromPoison,
  };
  const selectedStatusSkills = skillEntries
    .map((entry) => getSkill(snapshot, entry))
    .filter(Boolean);
  const settleResult = (
    rawResult,
    index,
    entry,
    allowApplications = true,
    includeTurnPreview = false,
  ) => {
    if (!rawResult) return rawResult;
    const selectedSkill = getSkill(snapshot, entry);
    const settledSkillCost = [null, undefined, ""].includes(rawResult.skillCost)
      ? Number.NaN
      : Number(rawResult.skillCost);
    const settlementSkill =
      selectedSkill && Number.isFinite(settledSkillCost)
        ? { ...selectedSkill, cost: settledSkillCost }
        : selectedSkill;
    const context = {
      targetPoisonMarkStacks,
      s6FlowerPoison: attackSide.s6Turn?.flowerPoison ?? 0,
      ...(directionState.context ?? {}),
      ...(entry && typeof entry === "object" ? entry.context ?? {} : {}),
    };
    const potentialApplication = allowApplications
      ? resolveNegativeStatusApplications({
          baselineStatuses,
          context,
          effectiveHitCount: rawResult.hitCount,
          selectedSkills: selectedStatusSkills,
          skill: settlementSkill,
          skillIndex: index,
          traits,
        })
      : { sources: [], special: null, stacks: {} };
    const statusUseCount = Math.min(
      2,
      Math.max(
        0,
        Math.floor(
          Number(
            directionState.context?.negativeStatusUseCountsBySlot?.[state.mode === "four" ? index + 1 : "single"],
          ) || 0,
        ),
      ),
    );
    const application = allowApplications && shouldPreviewNegativeStatusApplications({
      enabled: statusEnabled, result: rawResult, skill: selectedSkill, useCount: statusUseCount,
    })
      ? potentialApplication
      : { sources: [], special: null, stacks: {} };
    const repeatNextTurn = allowApplications && statusEnabled && resolveNegativeStatusRepeatNextTurn({
      context: directionState.context, mode: state.mode, skill: selectedSkill,
      skillIndex: index, useCount: statusUseCount,
    });
    const hasStatusApplication =
      Object.values(application.stacks ?? {}).some(
        (stacks) => Number(stacks) > 0,
      ) || Boolean(application.special);
    const statusOnly =
      statusEnabled &&
      rawResult.status !== "exact" &&
      ["defense", "status"].includes(selectedSkill?.category) &&
      hasStatusApplication;
    const resultForSettlement = statusOnly
      ? {
          ...rawResult,
          hpPercent: 0,
          lethal: false,
          reason: null,
          status: "exact",
          statusOnly: true,
          totalDamage: 0,
        }
      : rawResult;
    const poisonImmediate = selectedSkill?.s6CardRule && selectedSkill.name === "破溃" && baselineStatuses?.poison > 0;
    const settlementInput = {
      applications: application.stacks,
      attacker: {
        currentHp: attackerCurrentHp,
        maxHp: attackerPanels.hp,
        types: attacker.types,
      },
      defender: {
        currentHp: defenderHp,
        maxHp: defenderPanels.hp,
        types: defender.types,
      },
      directDamage: resultForSettlement.totalDamage,
      enabled: (statusEnabled || poisonImmediate) && resultForSettlement.status === "exact",
      modifiers: {
        ...statusModifiers,
        poisonImmediate,
        poisonImmediateOnly: !statusEnabled,
        burnImmediateTriggers:
          application.special === "double-burn-and-trigger" ? 1 : 0,
      },
      statuses: statusEnabled ? baselineStatuses : { poison: baselineStatuses?.poison },
      thunderWeather: statusEnabled && context.weatherThunder === true,
      typeChart: snapshot.typeChart,
    };
    const negativeStatusSettlement = calculateNegativeStatusSettlement(
      settlementInput,
    );
    let turnProjection = null;
    if (
      includeTurnPreview &&
      negativeStatusSettlement &&
      Number(negativeStatusSettlement.stacks?.burn) > 0 &&
      !negativeStatusSettlement.lethal
    ) {
      let repeatDirectDamage = resultForSettlement.totalDamage;
      let repeatSkill = settlementSkill;
      let repeatHitCount = rawResult.hitCount;
      try {
        const projectedState = structuredClone(state);
        projectedState.negativeStatuses = {
          ...(projectedState.negativeStatuses ?? {}),
          [statusSideKey]: negativeStatusSettlement.nextStacks,
        };
        projectedState.directions = {
          ...projectedState.directions,
          [direction]: {
            ...projectedState.directions[direction],
            currentHp: negativeStatusSettlement.remainingHp,
          },
        };
        const projectedDirection = calculateMatchup(
          snapshot,
          buildCombatState(projectedState, snapshot.meta?.serverId ?? "cn"),
        )[direction];
        const projectedResult = directionState.selectedDamageSource === "bloodline"
          ? projectedDirection.bloodlineResult
          : directionState.selectedDamageSource === "trait"
            ? projectedDirection.traitResult
            : projectedDirection.selectedResult;
        if (Number.isFinite(Number(projectedResult?.totalDamage))) {
          repeatDirectDamage = Number(projectedResult.totalDamage);
        }
        if (projectedResult?.skillCost != null && Number.isFinite(Number(projectedResult.skillCost))) {
          repeatSkill = { ...settlementSkill, cost: Number(projectedResult.skillCost) };
        }
        if (Number.isFinite(Number(projectedResult?.hitCount))) repeatHitCount = Number(projectedResult.hitCount);
      } catch {
        repeatDirectDamage = resultForSettlement.totalDamage;
      }
      const repeatApplication = repeatNextTurn
        ? resolveNegativeStatusApplications({
            baselineStatuses: negativeStatusSettlement.nextStacks,
            context,
            effectiveHitCount: repeatHitCount,
            selectedSkills: selectedStatusSkills,
            skill: repeatSkill,
            skillIndex: index,
            traits,
          })
        : { stacks: {} };
      turnProjection = projectNegativeStatusTurns({
        ...settlementInput,
        repeatApplications: repeatApplication.stacks,
        repeatDirectDamage,
      });
    }
    if (negativeStatusSettlement && turnProjection) {
      negativeStatusSettlement.turnPreview = {
        focusStatusIds: ["burn"],
        next: repeatNextTurn
          ? turnProjection.nextWithRepeat
          : turnProjection.nextWithoutRepeat,
        repeated: repeatNextTurn,
      };
    }
    return {
      ...resultForSettlement,
      negativeStatusApplications: application,
      negativeStatusCanApply:
        potentialApplication.sources.length > 0 ||
        Boolean(potentialApplication.special),
      negativeStatusSettlement,
      negativeStatusCanRepeatNextTurn: Boolean(allowApplications && negativeStatusSettlement &&
        Number(negativeStatusSettlement.stacks?.burn) > 0 && !negativeStatusSettlement.lethal),
      negativeStatusRepeatNextTurn: Boolean(repeatNextTurn),
      negativeStatusUseCount: statusUseCount,
    };
  };
  const rawRows = [...directionResult.results];
  const enrichedRows = rawRows.map((row, index) =>
    settleResult(row, index, state.mode === "four" ? skillEntries[index] : attackSide.skills.single),
  );
  while (enrichedRows.length < 4) enrichedRows.push(null);
  const selectedSkillIndex = state.mode === "four"
    ? directionState.selectedSkillIndex
    : 0;
  const selectedEntry = state.mode === "four"
    ? skillEntries[selectedSkillIndex]
    : attackSide.skills.single;
  const enrichedSelected = settleResult(
    selected,
    selectedSkillIndex,
    selectedEntry,
    !["bloodline", "trait"].includes(directionState.selectedDamageSource),
    includeTurnPreview,
  );
  const enrichedBloodline = settleResult(
    directionResult.bloodlineResult, selectedSkillIndex, selectedEntry, false,
  );
  const enrichedTrait = settleResult(
    directionResult.traitResult, selectedSkillIndex, selectedEntry, false,
  );
  const effectiveSkills = skillEntries
    .map((entry) => getSkill(snapshot, entry))
    .filter(Boolean)
    .map((skill) => resolveWingExtensionSkill({ skill, traits }));

  return {
    attackerName: attacker.fullName,
    defenderHp,
    defenderHpPercent: Number(Number(state.directions[direction].context?.currentHpPercent ??
      (defenderHp / defenderPanels.hp) * 100).toFixed(1)),
    defenderMaxHp: defenderPanels.hp,
    defenderName: defender.fullName,
    mode: state.mode,
    results: enrichedRows,
    traitDamageResult: enrichedTrait,
    selectedResult: enrichedSelected,
    selectedSkillName: selected.skillName ?? "未选择技能",
    bloodlineResult: enrichedBloodline
      ? {
          damage: enrichedBloodline.totalDamage,
          hpPercent: enrichedBloodline.hpPercent,
          id: enrichedBloodline.skillId,
          name: enrichedBloodline.skillName,
          negativeStatusSettlement: enrichedBloodline.negativeStatusSettlement,
          selected:
            state.directions[direction].selectedDamageSource === "bloodline",
        }
      : null,
    traitResult: enrichedTrait
      ? {
          damage: enrichedTrait.totalDamage,
          hpPercent: enrichedTrait.hpPercent,
          id: enrichedTrait.skillId,
          name: enrichedTrait.skillName,
          negativeStatusSettlement: enrichedTrait.negativeStatusSettlement,
          selected:
            state.directions[direction].selectedDamageSource === "trait",
        }
      : null,
    typeAnalysis: {
      subjectName: attacker.fullName,
      defense: analyzeDefensiveTypes(attacker.types, snapshot.typeChart),
      offense: analyzeSkillTypeCoverage(effectiveSkills, snapshot.typeChart),
    },
    skillResults: enrichedRows.map((result, index) => ({
      damage: result?.totalDamage ?? null,
      hpPercent: result?.hpPercent ?? null,
      id: result?.skillId ?? `empty-${index}`,
      name: result?.skillName ?? `技能${index + 1}`,
      negativeStatusSettlement: result?.negativeStatusSettlement ?? null,
      statusOnly: result?.statusOnly === true,
      selected:
        state.directions[direction].selectedDamageSource === "skill" &&
        index ===
        (state.mode === "four"
          ? state.directions[direction].selectedSkillIndex
          : 0),
    })),
  };
}

function unresolvedCalculation(error) {
  const result = {
    formulaSteps: [],
    hpPercent: null,
    lethal: false,
    reason: error instanceof Error ? error.message : "计算条件无效",
    skillId: null,
    skillName: null,
    status: "unsupported",
    totalDamage: null,
  };
  return {
    forward: { results: [result], selectedResult: result },
    reverse: { results: [result], selectedResult: result },
  };
}

function healthView(direction, panelStats) {
  return {
    currentHp: direction.currentHp ?? panelStats.hp,
    maxHp: panelStats.hp,
    percent: Number(Number(direction.context?.currentHpPercent ??
      ((direction.currentHp ?? panelStats.hp) / panelStats.hp) * 100).toFixed(1)),
  };
}

export function buildCalculatorViewModel({
  activeDirection,
  completeSpiritIds = new Set(),
  favoriteSpiritIds = new Set(),
  snapshot,
  spiritIndex,
  state,
  serverId = snapshot?.meta?.serverId ?? snapshot?.serverId ?? "cn",
}) {
  // Owner levels are derived for this evaluation only; the saved session stays unchanged.
  state = withS5PreviewBattleLevels(snapshot, withS6BossSkills(snapshot, state));
  const spirits = spiritIndex?.values?.() ?? snapshot.spirits;
  const selectableSpirits = spirits.map((spirit) => ({
    ...getSpiritCardView(snapshot, spirit),
    favoriteState: favoriteSpiritIds.has(spirit.id)
      ? "manual"
      : completeSpiritIds.has(spirit.id)
        ? "complete"
        : null,
  }));
  const selectedSpirit = (side) => {
    const resolved = getSpirit(snapshot, side);
    if (!resolved) return undefined;
    return getSpiritCardView(snapshot, {
      ...selectableSpirits.find((spirit) => spirit.id === resolved.id),
      ...resolved,
    });
  };
  const attacker = selectedSpirit(state.sides.attacker);
  const defender = selectedSpirit(state.sides.defender);
  const selectionsReady = Boolean(attacker && defender);
  const pendingRaceStatSpirits = [attacker, defender].filter(
    (spirit) => spirit && !hasCompleteRaceStats(spirit.raceStats),
  );
  // Catalog editing is independent of calculation availability. Reference data
  // must never enter panel or damage computation, even if it contains numbers.
  const canCalculate = getServerRelease(serverId).capabilities.calculate && !isGlobalDraft(snapshot);
  const configurationReady =
    canCalculate && selectionsReady && pendingRaceStatSpirits.length === 0;
  const configurationEditable = configurationReady ||
    (serverId === "global" && Boolean(snapshot.meta?.placeholderSource) && selectionsReady);
  const configurationIssue = selectionsReady && pendingRaceStatSpirits.length > 0
    ? "种族值待确认"
    : null;
  const attackerPanelStats = configurationReady
    ? calculateAllPanelStats({
        spirit: attacker, egg: attacker.moeEgg && !attacker.moePending,
        displayIvs: state.sides.attacker.displayIvs,
        natureMultipliers: getNatureMultipliers(state.sides.attacker.nature),
        level: state.sides.attacker.level,
      })
    : null;
  const defenderPanelStats = configurationReady
    ? calculateAllPanelStats({
        spirit: defender, egg: defender.moeEgg && !defender.moePending,
        displayIvs: state.sides.defender.displayIvs,
        natureMultipliers: getNatureMultipliers(state.sides.defender.nature),
        level: state.sides.defender.level,
      })
    : null;
  const attackerHealth = configurationReady
    ? healthView(state.directions.reverse, attackerPanelStats)
    : null;
  const defenderHealth = configurationReady
    ? healthView(state.directions.forward, defenderPanelStats)
    : null;
  const attackSideKey = activeDirection === "forward" ? "attacker" : "defender";
  const defenseSideKey = activeDirection === "forward" ? "defender" : "attacker";
  const attackSide = state.sides[attackSideKey];
  const attackSpirit = attackSideKey === "attacker" ? attacker : defender;
  const defenseSpirit = defenseSideKey === "defender" ? defender : attacker;
  const attackerChoices = state.sides.attacker.spiritId
    ? getSkillChoices(snapshot, state.sides.attacker.spiritId)
    : [];
  const defenderChoices = state.sides.defender.spiritId
    ? getSkillChoices(snapshot, state.sides.defender.spiritId)
    : [];
  const activeChoices =
    attackSideKey === "attacker" ? attackerChoices : defenderChoices;
  const selectedSingle =
    skillForSpirit(getSkill(snapshot, attackSide.skills.single), attackSide.spiritId) ??
    (canCalculate ? activeChoices[0] ?? snapshot.skills[0] : null);
  let calculation;
  if (!configurationReady) {
    calculation = unresolvedCalculation(
      new Error(!canCalculate ? "国际服数据尚待核验" : configurationIssue ?? "请选择双方精灵"),
    );
  } else {
    try {
      calculation = calculateMatchup(snapshot, buildCombatState(state, serverId));
    } catch (error) {
      calculation = unresolvedCalculation(error);
    }
  }
  const result = configurationReady
    ? asResultRailModel({ calculation, direction: activeDirection, snapshot, state })
    : null;
  const skillResultsByDirection = {
    forward: calculation.forward.results,
    reverse: calculation.reverse.results,
    [activeDirection]: result?.results ?? calculation[activeDirection].results,
  };
  const traitResultsByDirection = {
    forward: calculation.forward.traitResult,
    reverse: calculation.reverse.traitResult,
    [activeDirection]: result?.traitDamageResult ?? calculation[activeDirection].traitResult,
  };
  if (configurationReady && state.calculationOptions?.includeNegativeStatusSettlement) {
    const otherDirection = activeDirection === "forward" ? "reverse" : "forward";
    const otherResult = asResultRailModel({
      calculation, direction: otherDirection, snapshot, state, includeTurnPreview: false,
    });
    skillResultsByDirection[otherDirection] = otherResult.results;
    traitResultsByDirection[otherDirection] = otherResult.traitDamageResult;
  }
  const attackerPreviewPanel = previewPanelForSide(snapshot, state, "attacker", attackerPanelStats);
  const defenderPreviewPanel = previewPanelForSide(snapshot, state, "defender", defenderPanelStats);
  const attackerFinalPanelStats = configurationReady
    ? finalPanelStatsForSide(calculation, "attacker", attackerPreviewPanel.finalStats)
    : null;
  const defenderFinalPanelStats = configurationReady
    ? finalPanelStatsForSide(calculation, "defender", defenderPreviewPanel.finalStats)
    : null;
  const currentDirection = state.directions[activeDirection];
  const weatherRainTurns = Math.min(
    8,
    Math.max(
      0,
      Math.floor(
        Number(
          state.directions.forward.context?.weatherRainTurns ??
            state.directions.reverse.context?.weatherRainTurns ??
            0,
        ) || 0,
      ),
    ),
  );

  return {
    active: {
      attackSide,
      attackSideKey,
      attackSpirit,
      defenseSideKey,
      defenseSpirit,
      direction: activeDirection,
    },
    calculation,
    configurationIssue,
    configurationReady,
    configurationEditable,
    currentDirection,
    environment: {
      attackLevelStage: currentDirection.overrides.attackLevelStage ?? 0,
      defenseLevelStage: currentDirection.overrides.defenseLevelStage ?? 0,
      weatherRainTurns,
    },
    result,
    skillResultsByDirection,
    traitResultsByDirection,
    selectableSpirits,
    sides: {
      attacker: {
        combatLevel: state.sides.attacker.level,
        finalPanelStats: attackerFinalPanelStats,
        abilityStageBonuses: attackerPreviewPanel.abilityStageBonuses,
        health: attackerHealth,
        panelStats: attackerPanelStats,
        spirit: attacker,
      },
      defender: {
        combatLevel: state.sides.defender.level,
        finalPanelStats: defenderFinalPanelStats,
        abilityStageBonuses: defenderPreviewPanel.abilityStageBonuses,
        health: defenderHealth,
        panelStats: defenderPanelStats,
        spirit: defender,
      },
    },
    skills: {
      activeChoices,
      attackerChoices,
      defenderChoices,
      selectedSingle,
    },
  };
}
