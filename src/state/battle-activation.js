import { absorbGrating, usedReassembly, withoutReassembly } from "../domain/marks.js";
import { applyS6Dispel } from "../domain/s6-dispel.js";
import { projectS6Sting, s6DefenseGain } from "../domain/s6-buffs.js";
import { applyS6DefenseUse, canUseS6DefenseFollowUp, s6DefenseIssue } from "./s6-defense-use.js";
import { afterS6Action, hasStarfallDefense, needsS6Action, s6ActivationContext, s6EnergyShortfall, setS6Moe } from "./s6-turn.js";
import { s6BlockedReason } from "../domain/s6-turn.js";
import { isS6PoisonSkill } from "../domain/s6-poison.js";
import { getBattleFormChoices, withS6BossSkills } from "../domain/battle-form.js";
import { isDamageSkill } from "../domain/wing-extension.js";
import { getYarnTransformation, s6Response } from "../domain/s6-card-traits.js";
import {
  clampStage,
  getSkill,
  getSpirit,
  getTraitView,
} from "../domain/calculator-view-model.js";
import {
  buildChoiceSkillSequence,
  getChoiceTraitInput,
  hasPersistentSkillProgression,
  isChoiceSkill,
  supportsChoiceTrait,
} from "../domain/choice-skill-sequence.js";
import {
  copyPositiveAbilityStages,
  hasFairPigeonBalance,
} from "../domain/fair-pigeon.js";
import { recordRefractionUsage } from "../domain/refraction.js";
import { applyAttackStageChanges, positiveAttackStageGains, postAttackStageChanges } from "../domain/attack-stages.js";
import { expireTransientGainSources, recordGainChanges, recordSkillAndPostAttackGains } from "../domain/gain-provenance.js";
import { recordSkillActivation } from "../domain/skill-gain-summary.js";
import { getNatureMultipliers } from "../domain/natures.js";
import { normalizeNegativeStatusSide } from "../domain/negative-status.js";
import { getNegativeStatusInputs, hasNegativeStatusSkillApplication, resolveNegativeStatusApplications } from "../domain/negative-status-rules.js";
import { linkedNegativeStatusContext } from "../domain/negative-status-context.js";
import { addPowerPercentForType, advancePressureValveContext, getSkillStatusEffectInputs, resolveSkillStatusActivation } from "../domain/skill-status-effects.js";
import { calculateAllPanelStats } from "../domain/stat.js";
import { getS5SkillBattleLevelChange, getS5SkillBattleLevelControl, resolveS5PreviewBattleLevel } from "../domain/battle-level.js";
import { getEffectiveTraits } from "../domain/effective-traits.js";
import { projectBattleLevelHealth, switchBattleForm, updateGlobalWeather, updateMirroredTraitContext } from "./calculator-session.js";
import { getSkillEffectInputs } from "../domain/skill-effects.js";
import { normalizeTriggerControls, projectTriggerContext } from "../domain/trigger-controls.js";

// Compare only the selected skill's conditions. A confirmed use can update
// owner counters or weather without turning its next cancel into another use.
export function getSkillActivationContextSignature(skill, context = {}) {
  const choice = getChoiceTraitInput(skill);
  const controls = normalizeTriggerControls([
    ...getSkillEffectInputs(skill), ...getSkillStatusEffectInputs(skill),
    ...getNegativeStatusInputs(skill), ...(choice ? [choice] : []),
  ], { source: "skill" }).filter(control => control.scope !== "battle");
  const projected = projectTriggerContext(context, controls);
  return JSON.stringify(Object.fromEntries(controls.map(control => [control.contextKey, projected[control.contextKey]])));
}

export function matchesSkillActivationContext(skill, signature, context = {}) {
  if (typeof signature !== "string") return false;
  try {
    const previous = JSON.parse(signature);
    if (!previous || typeof previous !== "object" || Array.isArray(previous)) return false;
    // Existing sessions contain full raw context JSON; normalize those too.
    return getSkillActivationContextSignature(skill, previous) === getSkillActivationContextSignature(skill, context);
  } catch {
    return false;
  }
}

function clone(value) {
  if (typeof globalThis.structuredClone === "function") {
    return globalThis.structuredClone(value);
  }
  return JSON.parse(JSON.stringify(value));
}

function sideDirection(side) {
  return side === "attacker" ? "forward" : "reverse";
}

function oppositeDirection(direction) {
  return direction === "forward" ? "reverse" : "forward";
}

function oppositeSide(side) {
  return side === "attacker" ? "defender" : "attacker";
}

function skillContext(entry) {
  return entry && typeof entry === "object" ? entry.context ?? {} : {};
}

function carriedSkills(state, snapshot, side) {
  return state.sides[side].skills.four
    .map((entry) => getSkill(snapshot, entry))
    .filter(Boolean);
}

function updateDirection(state, direction, value) {
  const current = state.directions[direction];
  state.directions[direction] = {
    ...current,
    ...value,
    context: value.context
      ? { ...(current.context ?? {}), ...value.context }
      : current.context,
    overrides: value.overrides
      ? { ...(current.overrides ?? {}), ...value.overrides }
      : current.overrides,
  };
}

function skillEntryForMode(state, side, skillMode, index) {
  return skillMode === "single"
    ? state.sides[side].skills.single
    : state.sides[side].skills.four[index];
}

function updateSkillContext(state, side, index, context, skillMode) {
  if (skillMode === "single") {
    updateDirection(state, sideDirection(side), { context });
    return;
  }
  const current = skillEntryForMode(state, side, skillMode, index);
  const next = {
    ...(current && typeof current === "object" ? current : { skillId: current }),
    context,
  };
  state.sides[side].skills.four[index] = next;
}

function addBySlot(state, snapshot, side, current, predicate, amount) {
  const next = { ...(current ?? {}) };
  for (const [index, entry] of state.sides[side].skills.four.entries()) {
    const skill = getSkill(snapshot, entry);
    if (!skill || skill.category === "status" || skill.category === "defense") {
      continue;
    }
    if (!predicate(skill, index)) continue;
    const slot = String(index + 1);
    next[slot] = Number(next[slot] ?? 0) + amount;
  }
  return next;
}

function addFixedPowerToFirstAttackOfEachType(
  state,
  snapshot,
  side,
  current,
  amount,
) {
  const seen = new Set();
  return addBySlot(
    state,
    snapshot,
    side,
    current,
    (skill) => {
      if (seen.has(skill.type)) return false;
      seen.add(skill.type);
      return true;
    },
    amount,
  );
}

function abilityStagesForSide(state, side) {
  return side === "attacker"
    ? {
        attack: state.directions.forward.overrides?.attackLevelStage ?? 0,
        physicalAttack: state.directions.forward.overrides?.physicalAttackLevelStageAdd ?? 0,
        magicalAttack: state.directions.forward.overrides?.magicalAttackLevelStageAdd ?? 0,
        defense: state.directions.reverse.overrides?.defenseLevelStage ?? 0,
      }
    : {
        attack: state.directions.reverse.overrides?.attackLevelStage ?? 0,
        physicalAttack: state.directions.reverse.overrides?.physicalAttackLevelStageAdd ?? 0,
        magicalAttack: state.directions.reverse.overrides?.magicalAttackLevelStageAdd ?? 0,
        defense: state.directions.forward.overrides?.defenseLevelStage ?? 0,
      };
}

function setAbilityStagesForSide(state, side, stages) {
  const attackDirection = sideDirection(side);
  const defenseDirection = oppositeDirection(attackDirection);
  updateDirection(state, attackDirection, {
    overrides: { attackLevelStage: clampStage(stages.attack),
      physicalAttackLevelStageAdd: stages.physicalAttack ?? 0,
      magicalAttackLevelStageAdd: stages.magicalAttack ?? 0 },
  });
  updateDirection(state, defenseDirection, {
    overrides: { defenseLevelStage: clampStage(stages.defense) },
  });
}

function balanceIsTriggered(state, snapshot, side) {
  const spirit = getSpirit(snapshot, state.sides[side]);
  const inputId = getTraitView(snapshot, spirit, "attacker")?.inputs?.find(
    (input) => input.contextKey === "balanceTriggered",
  )?.id;
  if (!inputId) return false;
  return state.directions[sideDirection(side)].context?.[inputId] === true;
}

function panelStatsForSide(state, snapshot, side) {
  const configuration = state.sides[side];
  const spirit = getSpirit(snapshot, configuration);
  return calculateAllPanelStats({
    raceStats: spirit.raceStats, egg: spirit.moeEgg && !spirit.moePending,
    displayIvs: configuration.displayIvs,
    natureMultipliers: getNatureMultipliers(configuration.nature),
    level: resolveS5PreviewBattleLevel(snapshot, state, side),
  });
}

function positiveMarkStacks(state, side) {
  const mark = state.marks?.[side]?.positive;
  return mark?.id === "sprout"
    ? Math.min(99, Math.max(0, Math.floor(Number(mark.stacks) || 0)))
    : 0;
}

function applyMark(state, side, application) {
  const current = state.marks?.[side]?.[application.polarity];
  const requestedStacks = Math.max(
    0,
    Math.floor(Number(application.stacks) || 0),
  );
  const stacks = application.mode === "replace"
    ? requestedStacks
    : (current?.id === application.id ? Number(current.stacks) || 0 : 0) +
      requestedStacks;
  state.marks = state.marks ?? {};
  state.marks[side] = state.marks[side] ?? {};
  state.marks[side][application.polarity] = {
    id: application.id,
    stacks: Math.min(99, stacks),
    ...(application.id === "dragon-bite" ? {
      triggerCount: current?.id === application.id ? current.triggerCount ?? 0 : 0,
    } : {}),
  };
}

export function canApplyBattleActivation(skill, context = {}, options = {}) {
  const effects = options.postAttackEffects;
  const currentHp = effects?.selfCurrentHpAfterSettlement;
  return Boolean(
    (options.levelChangeEnabled === true && getS5SkillBattleLevelChange(skill)) ||
      resolveSkillStatusActivation(skill, context) ||
      isChoiceSkill(skill) ||
      hasPersistentSkillProgression(skill) ||
      Number(effects?.attackLevelStageAdd) > 0 ||
      (currentHp !== undefined && currentHp !== null && Number.isFinite(Number(currentHp))) ||
      (options.negativeStatusEnabled === true &&
        ["status", "defense"].includes(skill?.category) &&
        (hasNegativeStatusSkillApplication(skill) || options.negativeStatusCanApply === true)),
  );
}

export function canToggleNegativeStatusActivation(skill, context = {}, options = {}) {
  return options.negativeStatusEnabled === true &&
    ["status", "defense"].includes(skill?.category) &&
    (hasNegativeStatusSkillApplication(skill) || options.negativeStatusCanApply === true) &&
    !canApplyBattleActivation(skill, context, { postAttackEffects: options.postAttackEffects });
}

export function applyBalanceTraitTrigger({ side, state }) {
  const next = clone(state);
  const copied = copyPositiveAbilityStages(
    abilityStagesForSide(next, oppositeSide(side)),
    abilityStagesForSide(next, side),
  );
  setAbilityStagesForSide(next, side, copied);
  return recordGainChanges(state, next, { kind: "trait", id: "balance", name: "衡量" });
}

// 特性换形只作用于本场。清除旧技能手填的萌化条件，避免覆盖清零后的结果。
function clearYarnSkillConditions(state, side, layers) {
  for (const owner of [side, oppositeSide(side)]) {
    const active = owner === side ? "attackerMoeActive" : "enemyMoeActive";
    const clear = context => {
      for (const key of Object.keys(context ?? {})) {
        const field = key.replace(/^skill\./u, "").split(".")[0];
        if (field === active) context[key] = false;
        if (field === "totalMoeStacks") context[key] = Math.max(0, (Number(context[key]) || 0) - layers);
      }
    };
    const direction = state.directions[sideDirection(owner)];
    const { single, four } = state.sides[owner].skills;
    for (const entry of [direction, single, ...four]) {
      clear(entry?.context);
      clear(entry?.overrides?.context);
    }
  }
}

export function applyYarnTransformation(state, { snapshot, side }) {
  const current = getSpirit(snapshot, state.sides[side]);
  const form = getYarnTransformation(current?.traitName);
  const target = form && getBattleFormChoices(snapshot.spirits, state.sides[side]).find(entry =>
    entry.fullName === form.target && entry.traitName === form.nextTrait);
  if (!target) return { state, reason: "当前形态暂无可用的萌化路线" };

  const direction = sideDirection(side);
  const incoming = oppositeDirection(direction);
  const opponent = state.sides[oppositeSide(side)];
  const dragon = getSpirit(snapshot, opponent);
  const memory = dragon?.traitName === "诞生时的记忆" && !opponent.ignoreTraits;
  const recorded = state.sides[side].s6Turn?.moe;
  if ((memory || recorded != null) && !(recorded >= 2)) return { state, reason: "请先确认自身已获得 2 层萌化" };
  if (current.moeEgg) return { state, reason: "请先解除精灵蛋形态" };

  let next = clone(switchBattleForm(state, { side, snapshot, spiritId: target.id }).state);
  clearYarnSkillConditions(next, side, recorded ?? 2);
  if (next.sides[side].s6Turn) Object.assign(next.sides[side].s6Turn, { moe: 0, egg: false });
  if (form.physicalStages) {
    updateDirection(next, direction, {
      overrides: applyAttackStageChanges(next.directions[direction].overrides, { physical: form.physicalStages }),
    });
    recordGainChanges(state, next, { kind: "trait", id: current.traitName, name: current.traitName });
  }
  const health = next.directions[incoming];
  if (form.healPercent || Number.isFinite(health.currentHp)) {
    const { hp } = panelStatsForSide(next, snapshot, side);
    const currentHp = Math.min(hp, Math.round((health.currentHp ?? hp) + hp * (form.healPercent ?? 0) / 100));
    updateDirection(next, incoming, { currentHp, context: { currentHpPercent: currentHp / hp * 100 } });
  }
  return { state: next, target: target.fullName };
}

export function applyS6MoeOperations(state, { operations, snapshot, side }) {
  let next = state;
  const transfer = operations.transferMoe ? state.sides[side].s6Turn?.moe ?? 0 : 0;
  for (const [key, gain, clear] of [
    [side, operations.ownMoeLayers, operations.clearOwnMoe || transfer],
    [oppositeSide(side), operations.targetMoeLayers || transfer],
  ]) {
    if (!gain && !clear) continue;
    const layers = next.sides[key].s6Turn?.moe ?? 0;
    next = setS6Moe(next, snapshot, key, clear ? 0 : layers + gain, { gained: !clear });
    const member = next.sides[key];
    if (member.s6Turn.moe >= 2 && !member.ignoreTraits && getYarnTransformation(getSpirit(snapshot, member)?.traitName)) {
      next = applyYarnTransformation(next, { snapshot, side: key }).state;
    }
  }
  return next;
}

export function applyBattleActivation(input) {
  const projected = withS6BossSkills(input.snapshot, input.state);
  if (projected === input.state) return applyCasts(input);
  const outcome = applyCasts({ ...input, state: projected });
  if (!outcome.state || outcome.state === projected) return { ...outcome, state: input.state };
  // 只把被临时替换的格子还原。其余格子的实际出招记录继续保留。
  const sides = { ...outcome.state.sides };
  for (const key of ["attacker", "defender"]) {
    if (projected.sides[key] === input.state.sides[key]) continue;
    const { skills } = sides[key];
    const original = input.state.sides[key].skills.four[0];
    sides[key] = { ...sides[key], skills: { ...skills, four: [original, ...skills.four.slice(1)] } };
  }
  return { ...outcome, state: { ...outcome.state, sides } };
}

function applyCasts(input) {
  const result = input.calculation?.[sideDirection(input.side)]?.results?.[input.skillIndex];
  const casts = result?.casts ?? [result];
  const firstAction = input.state.sides[input.side].s6Turn?.firstAction;
  let state = input.state;
  let applied;
  const notices = [];
  for (let i = 0; i < casts.length; i++) {
    const step = applySkillOnce({ ...input, state }, casts[i], input.projectedIndex ?? i,
      firstAction, input.preview || casts.length > 1);
    if (!step.skillUsed) return applied ?? step;
    applied = step;
    // 已出招才消耗旧重组。预演使用独立状态，状态技和本招新施加的印记保留。
    const { side } = input;
    if (state.marks?.[side]?.positive?.id === "reassembly") {
      const spent = casts[i] ? usedReassembly(casts[i]) : isDamageSkill(getSkill(input.snapshot,
        skillEntryForMode(state, side, input.skillMode, input.skillIndex)));
      const refreshed = step.operations?.markApplications?.some(mark => mark.target === "self" && mark.id === "reassembly");
      if (spent && !refreshed) {
        const marks = step.state.marks;
        applied = { ...step, state: { ...step.state, marks: { ...marks, [side]: withoutReassembly(marks[side]) } } };
      }
    }
    state = applied.state;
    if (step.notice) notices.push(step.notice);
  }
  if (casts.length === 1) return applied;
  const label = result.castLabel + (casts.length === 2 ? " · 使用两次" : " · 使用 " + casts.length + " 次");
  return { ...applied, notice: [label, ...new Set(notices)].join(" · ") };
}

function applySkillOnce(input, result, castIndex, firstAction, repeated) {
  const extraCast = castIndex > 0;
  const { snapshot, side, skillMode = "four", skillIndex, state, calculation } = input;
  const entry = skillEntryForMode(state, side, skillMode, skillIndex);
  const skill = getSkill(snapshot, entry);
  const tracked = needsS6Action(state, snapshot, side, skill);
  const followUp = skill && canUseS6DefenseFollowUp(state, side, skill, skillMode, skillIndex);
  if (!tracked && !followUp) return activateSkill({ ...input, skillResult: result, castIndex });
  const direction = sideDirection(side);
  const context = skillMode === "single" ? state.directions[direction].context : skillContext(entry);
  const args = { snapshot, side, skill, skillMode, skillIndex, context };
  const config = state.sides[side];
  const reason = s6BlockedReason({ ...config, types: config.types ?? getSpirit(snapshot, config).types }, skill, state.sides[oppositeSide(side)])
    ?? s6DefenseIssue(state, args);
  if (reason) return { applied: false, reason, state };
  if (skill.s6CardRule && skill.name === "万毒鸩羽" && !result?.venom) {
    return { applied: false, reason: "请先填写万毒鸩羽的威力", state };
  }
  if (skill.name === "充分燃烧" && !state.calculationOptions?.includeNegativeStatusSettlement) {
    return { applied: false, reason: "请在进阶设置开启异常状态结算，查看灼烧翻倍和即时伤害", state };
  }
  if (skill.s6CardRule && skill.name === "反弹" && !config.s6Turn?.moe) {
    return { applied: false, reason: "自身暂无可转移的萌化", state };
  }
  const breakingEgg = config.s6Turn?.egg && isDamageSkill(skill);
  const actionState = breakingEgg ? setS6Moe(state, snapshot, side, config.s6Turn.moe - 1) : state;
  const applied = activateSkill({ ...input, state: actionState, skillResult: result, castIndex, allowNoEffectUse: true });
  if (!applied.skillUsed) return breakingEgg ? { ...applied, state } : applied;
  const missing = !input.preview && !extraCast && s6EnergyShortfall(state, side, result);
  if (missing) return { applied: false, reason: "还差 " + missing + " 点能量，请调整当前能量或留空试算", state };
  // 受击按整招记一次，连击不逐段记，独立追加施放会再次触发。
  if (result?.mainDamage > 0 && hasStarfallDefense(state, snapshot, oppositeSide(side))) {
    applyMark(applied.state, side, { id: "starfall", polarity: "negative", stacks: 2 });
  }
  const used = afterS6Action(applied.state, { ...args, calculation, result, extraCast, firstAction, repeated,
    operations: applied.operations });
  let next = applyS6DefenseUse(used.state, args);
  if (used.clearEnemy) {
    const target = oppositeSide(side);
    clearYarnSkillConditions(next, target, state.sides[target].s6Turn?.moe ?? 0);
  }
  return { ...applied, state: next, notice: [breakingEgg && "已破壳，回到初始形态", used.notice].filter(Boolean).join(" · ") };
}

function activateSkill({
  castIndex = 0,
  allowNoEffectUse = false,
  side,
  skillIndex,
  skillMode = "four",
  skillResult,
  snapshot,
  state,
}) {
  let next = clone(projectBattleLevelHealth(state, { snapshot, side }));
  const selfDirection = sideDirection(side);
  const targetDirection = oppositeDirection(selfDirection);
  const targetSide = oppositeSide(side);
  const entry = skillEntryForMode(next, side, skillMode, skillIndex);
  const skill = getSkill(snapshot, entry);
  if (!skill) {
    return { applied: false, reason: "请先选择技能", state };
  }
  let negativeStatusApplied = false;
  let negativeStatusCancelled = false;
  const spirit = getSpirit(snapshot, next.sides[side]);
  const effectiveTraits = getEffectiveTraits(snapshot, { ...next.sides[side], spirit });
  const applicationContext = linkedNegativeStatusContext(next, side, {
    ...next.directions[selfDirection].context,
    ...(skillMode === "four" ? skillContext(entry) : {}),
  });
  const negativeStatusApplication = resolveNegativeStatusApplications({
    baselineStatuses: normalizeNegativeStatusSide(next.negativeStatuses?.[targetSide]),
    context: applicationContext,
    effectiveHitCount: skillResult?.hitCount,
    selectedSkills: carriedSkills(next, snapshot, side),
    skill: { ...skill, cost: skillResult?.skillCost ?? skill.cost },
    skillIndex,
    traits: effectiveTraits.map((trait) => ({ ...trait, name: trait.displayName ?? trait.name })),
  });
  if (next.calculationOptions?.includeNegativeStatusSettlement === true &&
      !isS6PoisonSkill(skill) &&
      !(skill.s6CardRule && skill.name === "热失控") &&
      ["status", "defense"].includes(skill.category) &&
      (hasNegativeStatusSkillApplication(skill) || negativeStatusApplication.sources.length > 0 || negativeStatusApplication.special)) {
    const counts = next.directions[selfDirection].context?.negativeStatusUseCountsBySlot ?? {};
    const key = skillMode === "single" ? "single" : String(skillIndex + 1);
    const useCount = castIndex ? castIndex + 1 : canToggleNegativeStatusActivation(skill, applicationContext, {
      negativeStatusEnabled: true,
      negativeStatusCanApply: negativeStatusApplication.sources.length > 0 || Boolean(negativeStatusApplication.special),
      postAttackEffects: skillResult?.postAttackEffects,
    }) && Number(counts[key]) > 0 ? 0 : 1;
    updateDirection(next, selfDirection, { context: {
      negativeStatusUseCountsBySlot: { ...counts, [key]: useCount },
      negativeStatusRepeatSkillsBySlot: next.directions[selfDirection].context
        ?.negativeStatusRepeatSkillsBySlot ?? {},
    } });
    negativeStatusCancelled = useCount === 0;
    negativeStatusApplied = useCount > 0;
  }
  const previousReduction = Number(
    next.directions[targetDirection]?.reduction ?? 1,
  );
  const activeStatus = next.directions[selfDirection].overrides?.activeDefenseStatus;
  const timedShield = skill.s6CardRule && skill.name === "力场护盾";
  const preserveReduction = (timedShield || next.sides[side].s6Turn?.fieldShield) &&
    (!activeStatus || activeStatus.fieldShield);
  let stateChanged = !preserveReduction && previousReduction !== 1;
  if (!preserveReduction) updateDirection(next, targetDirection, { reduction: 1 });

  const context = s6ActivationContext(next, side, skill, skillMode === "single"
    ? next.directions[selfDirection].context ?? {}
    : skillContext(entry));
  const response = snapshot.meta?.seasonId === "S6" && s6Response(effectiveTraits, next.directions[selfDirection].context);
  if (activeStatus) {
    const remaining = { ...next.directions[selfDirection].overrides.skillPowerPercentAddsBySlot };
    for (const [slot, amount] of Object.entries(activeStatus.powerPercentAddsBySlot ?? {})) {
      const value = Number(remaining[slot] ?? 0) - Number(amount);
      if (Math.abs(value) < 1e-9) delete remaining[slot];
      else remaining[slot] = value;
    }
    updateDirection(next, selfDirection, {
      overrides: { activeDefenseStatus: null, skillPowerPercentAddsBySlot: remaining },
    });
    expireTransientGainSources(next.directions[selfDirection].overrides);
    stateChanged = true;
    if (!castIndex && activeStatus.skillId === skill.id && activeStatus.slotIndex === skillIndex &&
      matchesSkillActivationContext(skill, activeStatus.contextSignature, context)) {
      if (response) next = updateMirroredTraitContext(next, {
        direction: selfDirection, key: response.key, value: Boolean(activeStatus.responseBefore),
      }).state;
      if (skill.s6CardRule && skill.name === "淬火") {
        next.sides[side].s6Turn = { ...next.sides[side].s6Turn, quench: Boolean(activeStatus.quenchBefore) };
      }
      if (activeStatus.fieldShield) {
        next.sides[side].s6Turn = { ...next.sides[side].s6Turn, fieldShield: null };
      }
      if (negativeStatusApplied) {
        const counts = next.directions[selfDirection].context?.negativeStatusUseCountsBySlot ?? {};
        updateDirection(next, selfDirection, { context: { negativeStatusUseCountsBySlot: {
          ...counts, [skillMode === "single" ? "single" : String(skillIndex + 1)]: 0,
        } } });
      }
      return { applied: true, reason: null, state: next };
    }
  }
  if (negativeStatusCancelled) return { applied: true, reason: null, state: next };
  const statusTriggerCount = skillMode === "single"
    ? next.directions[selfDirection].statusTriggerCount
    : entry && typeof entry === "object"
      ? entry.statusTriggerCount
      : undefined;
  const s6 = snapshot.meta?.seasonId === "S6";
  const stingAttack = s6 && isDamageSkill(skill) && effectiveTraits.some(t => t.name === "飞身刺");
  if (stingAttack) {
    const sting = projectS6Sting(next.directions[selfDirection].overrides, next.directions[targetDirection].overrides, next.sides[side].s6Turn);
    next.directions[selfDirection].overrides = sting.attack;
    next.directions[targetDirection].overrides = sting.defense;
    if (sting.turn) next.sides[side].s6Turn = sting.turn;
    const input = getTraitView(snapshot, spirit, "attacker")?.inputs.find(item => item.contextKey === "s6StingStacks");
    if (input) next = updateMirroredTraitContext(next, { direction: selfDirection, key: input.id, value: 0 }).state;
  }
  const gainBaseline = clone(next);
  const traitName = effectiveTraits
    .map((trait) => trait?.displayName ?? trait?.name)
    .find(supportsChoiceTrait) ?? null;
  const choiceTrait = context.choiceTraitTriggered === true &&
      supportsChoiceTrait(traitName)
    ? traitName
    : null;
  const panelStats = panelStatsForSide(next, snapshot, side);
  const healthDirection = next.directions[targetDirection];
  const storedHpPercent = Number(healthDirection.context?.currentHpPercent);
  const attackerHpPercent = Number.isFinite(storedHpPercent)
    ? storedHpPercent
    : ((healthDirection.currentHp ?? panelStats.hp) / Math.max(1, panelStats.hp)) *
      100;
  const sproutStacks = positiveMarkStacks(next, side);
  const resolution = resolveSkillStatusActivation(skill, {
    ...context,
    venom: skillResult?.venom,
    ownerMarks: next.marks?.[side],
    attackerHpPercent,
    carriedSkills: carriedSkills(next, snapshot, side),
    choiceTrait,
    effectiveHitCount: skillResult?.hitCount,
    effectiveSkillCost: skillResult?.skillCost ?? skill.cost,
    sproutStacks,
    statusTriggerCount,
  });

  const sequence = buildChoiceSkillSequence({
    context,
    skill,
    sproutStacks,
    traitName,
  });
  const postAttackEffects = skillResult?.postAttackEffects;
  const postAttackStageAdd = Math.max(
    0,
    Math.floor(Number(postAttackEffects?.attackLevelStageAdd) || 0),
  );
  const postAttackStages = postAttackStageChanges(postAttackEffects);
  const rawPostAttackCurrentHp =
    postAttackEffects?.selfCurrentHpAfterSettlement;
  const postAttackCurrentHp = Number(rawPostAttackCurrentHp);
  const hasPostAttackCurrentHp =
    rawPostAttackCurrentHp !== undefined &&
    rawPostAttackCurrentHp !== null &&
    Number.isFinite(postAttackCurrentHp);

  // 崩拳未应对时仍会攻击，消耗本次驱散，但不获得下一次的物攻。
  if (!resolution || (stingAttack && skill.name === "崩拳" && !resolution.applied)) {
    const levelControl = getS5SkillBattleLevelControl(snapshot, next, side, skill);
    if (levelControl) {
      const previousLevel = resolveS5PreviewBattleLevel(snapshot, next, side);
      const level = Math.max(levelControl.min, Math.min(levelControl.max, previousLevel + getS5SkillBattleLevelChange(skill)));
      next = updateMirroredTraitContext(next, { direction: selfDirection, key: levelControl.id, value: level }).state;
      next = projectBattleLevelHealth(next, { snapshot, side });
      recordSkillActivation(next, side, skill, context);
      return { applied: true, reason: null, state: next, skillUsed: true };
    }
    if (postAttackStageAdd > 0 || hasPostAttackCurrentHp) {
      const selfOverrides = next.directions[selfDirection].overrides ?? {};
      if (postAttackStageAdd > 0) {
        updateDirection(next, selfDirection, {
          overrides: applyAttackStageChanges(selfOverrides, postAttackStages),
        });
      }
      if (hasPostAttackCurrentHp) {
        updateDirection(next, targetDirection, {
          currentHp: postAttackCurrentHp,
          context: {
            currentHpPercent:
              postAttackCurrentHp / Math.max(1, panelStats.hp) * 100,
          },
        });
      }
      recordGainChanges(gainBaseline, next, { kind: "trait", id: postAttackEffects?.source ?? skill.id, name: postAttackEffects?.source ?? skill.name });
      recordSkillActivation(next, side, skill, context);
      return { applied: true, reason: null, state: next, skillUsed: true };
    }
    if (!isChoiceSkill(skill) && !hasPersistentSkillProgression(skill)) {
      if (negativeStatusApplied || allowNoEffectUse) {
        recordSkillActivation(next, side, skill, context);
        return { applied: true, reason: null, state: next, skillUsed: true };
      }
      return {
        applied: false,
        reason: "该技能没有可应用的状态",
        state: next,
        stateChanged,
      };
    }
    updateSkillContext(
      next,
      side,
      skillIndex,
      sequence.nextContext,
      skillMode,
    );
    recordSkillActivation(next, side, skill, context);
    return { applied: true, reason: null, state: next, skillUsed: true };
  }
  if (!resolution.applied) {
    return {
      applied: false,
      reason: resolution.reason,
      state: next,
      stateChanged,
    };
  }

  const selfOverrides = next.directions[selfDirection].overrides ?? {};
  const targetOverrides = next.directions[targetDirection].overrides ?? {};
  const { deltas, operations = {} } = resolution;
  absorbGrating(next.marks?.[targetSide], deltas, operations);
  const doublePositive = (value) =>
    operations.doublePositiveOwnBuffs && value > 0 ? value * 2 : value;
  const targetSpirit = getSpirit(snapshot, next.sides[targetSide]);
  const ownShift = s6 && effectiveTraits.some(t => t.name === "转守为攻");
  const enemyShift = s6 && getEffectiveTraits(snapshot, { ...next.sides[targetSide], spirit: targetSpirit })
    .some(t => t.name === "转守为攻");
  const defenseGain = (ownShift || enemyShift || (s6 && skill.s6CardRule)) && deltas.ownDefense
    ? s6DefenseGain(skill, deltas.ownDefense, ownShift, enemyShift) : null;
  const ownAttackStages = applyAttackStageChanges(selfOverrides, {
    attack: deltas.ownAttack + postAttackStages.attack,
    physical: Number(operations.ownPhysicalAttackStageAdd ?? 0) + postAttackStages.physical + (defenseGain?.ownAttack ?? 0),
    magical: operations.ownMagicalAttackStageAdd,
    doublePositive: operations.doublePositiveOwnBuffs,
  });
  const ownDefenseStage = clampStage(doublePositive(
    Number(targetOverrides.defenseLevelStage ?? 0) + (defenseGain?.physical ?? deltas.ownDefense),
  ));
  const ownMagicalDefenseStage = defenseGain && clampStage(doublePositive(
    Number(targetOverrides.defenseLevelStage ?? 0) + Number(targetOverrides.magicalDefenseLevelStageAdd ?? 0) + defenseGain.magical,
  ));
  const ownFixedPower = doublePositive(
    Number(selfOverrides.fixedPowerAdd ?? 0) + deltas.ownFixedPower,
  );
  let fixedPowerAddsBySlot = selfOverrides.fixedPowerAddsBySlot ?? {};
  if (operations.fixedPowerOncePerType) {
    fixedPowerAddsBySlot = addFixedPowerToFirstAttackOfEachType(
      next,
      snapshot,
      side,
      fixedPowerAddsBySlot,
      Number(operations.fixedPowerOncePerType),
    );
  }
  let skillPowerPercentAddsBySlot =
    selfOverrides.skillPowerPercentAddsBySlot ?? {};
  if (operations.powerPercentForAllAttacks) {
    skillPowerPercentAddsBySlot = addBySlot(
      next,
      snapshot,
      side,
      skillPowerPercentAddsBySlot,
      () => true,
      Number(operations.powerPercentForAllAttacks),
    );
  }
  const transientPowerPercent = Number(operations.transientPowerPercentForAllAttacks);
  const defenseReductionPercent = Number(operations.defenseReductionPercent);
  let additions = {};
  if (Number.isFinite(transientPowerPercent) && transientPowerPercent !== 0) {
    additions = addBySlot(next, snapshot, side, {}, () => true, transientPowerPercent);
    for (const [slot, amount] of Object.entries(additions)) {
      skillPowerPercentAddsBySlot = {
        ...skillPowerPercentAddsBySlot,
        [slot]: Number(skillPowerPercentAddsBySlot[slot] ?? 0) + amount,
      };
    }
  }
  if (((skillMode === "single" || snapshot.meta?.seasonId === "S6") && Number.isFinite(defenseReductionPercent)) ||
      (Number.isFinite(transientPowerPercent) && transientPowerPercent !== 0)) {
    updateDirection(next, selfDirection, {
      overrides: {
        activeDefenseStatus: {
          ...(operations.s6FieldShield && { fieldShield: true }),
          ...(response?.ready ? { responseBefore: true } : {}),
          ...(next.sides[side].s6Turn?.quench ? { quenchBefore: true } : {}),
          contextSignature: getSkillActivationContextSignature(skill, context),
          powerPercentAddsBySlot: additions,
          skillId: skill.id,
          slotIndex: skillIndex,
        },
      },
    });
  }
  const ownSpeedFlat = doublePositive(
    Number(selfOverrides.attackerSpeedFlat ?? 0) + deltas.ownSpeedFlat,
  );

  updateDirection(next, selfDirection, {
    overrides: {
      ...ownAttackStages,
      attackerSpeedFlat: ownSpeedFlat,
      defenderSpeedFlat:
        Number(selfOverrides.defenderSpeedFlat ?? 0) +
        Number(deltas.targetSpeedFlat ?? 0),
      defenseLevelStage: clampStage(
        Number(selfOverrides.defenseLevelStage ?? 0) + deltas.targetDefense,
      ),
      magicalDefenseLevelStageAdd: clampStage(
        Number(selfOverrides.magicalDefenseLevelStageAdd ?? 0) +
          Number(operations.targetMagicalDefenseStageAdd ?? 0),
      ),
      fixedPowerAdd: ownFixedPower,
      fixedPowerAddsBySlot,
      hitCountAdd: Math.floor(
        Number(selfOverrides.hitCountAdd ?? 0) + deltas.ownHitCountAdd,
      ),
      hitCountPercentAdd:
        Number(selfOverrides.hitCountPercentAdd ?? 0) +
        Number(operations.hitCountPercentForAllAttacks ?? 0),
      lifestealPercent:
        Number(selfOverrides.lifestealPercent ?? 0) +
        Number(operations.lifestealPercent ?? 0),
      refractionStatuses: [
        ...(selfOverrides.refractionStatuses ?? []),
        ...(operations.refractionStatuses ?? []),
      ],
      skillPowerPercentAddsBySlot,
      ...(operations.powerPercentForType ? {
        skillPowerPercentAddsByType: addPowerPercentForType(selfOverrides.skillPowerPercentAddsByType, operations),
      } : {}),
    },
  });
  updateDirection(next, targetDirection, {
    overrides: {
      ...applyAttackStageChanges(targetOverrides, {
        attack: deltas.targetAttack,
        physical: Number(operations.targetPhysicalAttackStageAdd ?? 0) + (defenseGain?.enemyAttack ?? 0),
        magical: operations.targetMagicalAttackStageAdd,
      }),
      attackerSpeedFlat:
        Number(targetOverrides.attackerSpeedFlat ?? 0) +
        Number(deltas.targetSpeedFlat ?? 0),
      defenderSpeedFlat: ownSpeedFlat,
      defenseLevelStage: ownDefenseStage,
      ...(defenseGain ? { magicalDefenseLevelStageAdd: ownMagicalDefenseStage - ownDefenseStage } : {}),
      fixedPowerAdd:
        Number(targetOverrides.fixedPowerAdd ?? 0) + deltas.targetFixedPower,
      hitCountAdd: Math.floor(
        Number(targetOverrides.hitCountAdd ?? 0) +
        Number(deltas.targetHitCountAdd ?? 0),
      ),
    },
  });

  applyS6Dispel(next, { operations, side });
  recordSkillAndPostAttackGains(gainBaseline, next, { kind: "skill", id: `${side}:${skill.id}`, name: skill.name, countDelta: resolution.triggerCount, transient: Number.isFinite(transientPowerPercent) && transientPowerPercent !== 0 }, { direction: selfDirection, effects: postAttackEffects });
  if (
    hasFairPigeonBalance(targetSpirit) &&
    balanceIsTriggered(next, snapshot, targetSide)
  ) {
    const gained = {
      ...positiveAttackStageGains(selfOverrides, ownAttackStages),
      defense: Math.max(
        0,
        ownDefenseStage - Number(targetOverrides.defenseLevelStage ?? 0),
      ),
    };
    if (gained.attack > 0 || gained.physicalAttack > 0 || gained.magicalAttack > 0 || gained.defense > 0) {
      const copied = copyPositiveAbilityStages(
        gained,
        abilityStagesForSide(next, targetSide),
        { sourceIsDelta: true },
      );
      const beforeCopy = clone(next);
      setAbilityStagesForSide(next, targetSide, copied);
      recordGainChanges(beforeCopy, next, { kind: "trait", id: "balance", name: "衡量" });
    }
  }

  const healPercent = Number(operations.healPercent ?? 0);
  if (healPercent > 0) {
    const currentHp = Math.min(
      panelStats.hp,
      Math.max(
        0,
        Math.round(
          Number(healthDirection.currentHp ?? panelStats.hp) +
            panelStats.hp * healPercent / 100,
        ),
      ),
    );
    updateDirection(next, targetDirection, {
      currentHp,
      context: { currentHpPercent: currentHp / panelStats.hp * 100 },
    });
  }
  if (hasPostAttackCurrentHp) {
    updateDirection(next, targetDirection, {
      currentHp: postAttackCurrentHp,
      context: {
        currentHpPercent:
          postAttackCurrentHp / Math.max(1, panelStats.hp) * 100,
      },
    });
  }

  if (operations.targetFreezeStacks > 0) {
    const statuses = normalizeNegativeStatusSide(next.negativeStatuses?.[targetSide]);
    next.negativeStatuses = { ...next.negativeStatuses, [targetSide]: normalizeNegativeStatusSide({
      ...statuses, freeze: statuses.freeze + operations.targetFreezeStacks,
    }) };
  }
  const starfallStacks = Number(operations.targetStarfallStacks ?? 0);
  if (starfallStacks > 0) {
    applyMark(next, targetSide, {
      id: "starfall",
      polarity: "negative",
      stacks: starfallStacks,
    });
  }
  for (const application of operations.markApplications ?? []) {
    applyMark(
      next,
      application.target === "self" ? side : targetSide,
      application,
    );
  }
  if (operations.s6FieldShield) {
    next.sides[side].s6Turn = { ...next.sides[side].s6Turn, fieldShield: operations.s6FieldShield };
  } else if (Number.isFinite(defenseReductionPercent)) {
    if (next.sides[side].s6Turn?.fieldShield) {
      next.sides[side].s6Turn = { ...next.sides[side].s6Turn, fieldShield: null };
    }
    next.directions[targetDirection].reduction = Math.max(
      0,
      1 - defenseReductionPercent / 100,
    );
  }

  if (skill.name === "折射") {
    const settled = next.directions[selfDirection].overrides;
    settled.refractionUsage = recordRefractionUsage(selfOverrides, settled, {
      types: operations.refractionTypes, sproutStacks,
    });
  }
  updateSkillContext(
    next,
    side,
    skillIndex,
    operations.pressureValveUseCountAdd
      ? advancePressureValveContext(skill, sequence.nextContext)
      : sequence.nextContext,
    skillMode,
  );
  next = applyS6MoeOperations(next, { operations, snapshot, side, effectiveTraits });
  recordSkillActivation(next, side, skill, context, operations, resolution.triggerCount);
  return {
    applied: true,
    skillUsed: true,
    reason: null,
    operations,
    state: operations.weather ? updateGlobalWeather(next, operations.weather).state : next,
    stateChanged: true,
  };
}
