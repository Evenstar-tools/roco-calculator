import { flashFor, s6BlockedReason, s6CostReduction, s6GateIssue, s6LinkedConditions, s6TrackedCost } from "../s6-turn.js";
import { resolveS6DamageType, resolveS6Memory, s6SlotCost } from "../s6-card-traits.js";
import { poisonCastReady, venomFeathers } from "../s6-poison.js";
import { guardSequence, tigerAttack, tigerStrike } from "../s6-tiger.js";
import {
  resolveBaronGreed,
  resolveBaronGreedHitSequence,
} from "../baron-greed.js";
import { resolveBloodlineMagicHealing } from "../bloodline-magic.js";
import { resolveClownTrickDamage } from "../clown-trick.js";
import { contractShapeSpeed } from "../contract-shape.js";
import {
  calculateDamage,
  floorEffectiveSkillPower,
  normalizeDamageHitCount,
  roundDisplayedPower,
} from "../damage.js";
import {
  normalizeMarkSlot,
  dragonBiteAttackLevelBonus,
  resolveSourceMarkEffects,
  starfallStacksFromMarkSlot,
  targetNegativeMarkSettlement,
} from "../marks.js";
import { buildRefractionHint, refractionEnergyReduction } from "../refraction.js";
import { getS5PreviewDiceSkillModifiers, getS5PreviewSkillCostReduction, getS5PreviewTraitEvaluation } from "../s5-preview-traits.js";
import { readSilverEnergySpent } from "../../features/s5-preview/energy-input-migration.js";
import { gainSourcesFor, limitGainSources, summarizeGains } from "../gain-provenance.js";
import { resolvePowerOverride } from "../power-override.js";
import {
  getDefaultHitCount,
  getEditableHitCountInput,
  getSkillEffectInputs,
  hasDeclaredHitCount,
} from "../skill-effects.js";
import { resolveSkillPower } from "../skill-rules.js";
import {
  getTraitEffectInputs,
  resolveBeastFlowerBloodlineTrait,
  resolveContractShapeTrait,
} from "../trait-effects.js";
import {
  resolveGlobalFixedHitCount,
  resolveTraitHitCountBonus,
} from "../trait-hit-count.js";
import { resolveTraitMultipliers } from "../traits.js";
import { projectTraitRuntimeContext } from "../trait-runtime.js";
import { projectTriggerContext } from "../trigger-controls.js";
import { getTypeMultiplier } from "../type-chart.js";
import { entryDetails, resolveSkillEntity, statKeysForCategory } from "./loadout.js";
import {
  abilityAdjustedStat,
  abilityLevelMultiplier,
  defenseStatForDamage,
  clampAbilityStage,
  asMultiplierList,
  finiteNumber,
  normalizedPower,
  product,
  traitAdjustedSpeed,
} from "./numeric.js";
import {
  emptySlotResult,
  formulaStep,
  unresolvedResult,
} from "./results.js";
import { starfallDamage } from "./starfall.js";
import { statusOrDefenseSkillResult } from "./status-skill.js";

function resolvesBurstTrigger({ context, skill, traits }) {
  const skillControls = getSkillEffectInputs(skill).filter(
    (control) => control.contextKey === "burstTriggered",
  );
  if (skillControls.some(
    (control) =>
      projectTriggerContext(context, [control]).burstTriggered === true,
  )) return true;
  return (traits ?? []).some((trait) => {
    const controls = getTraitEffectInputs(trait, "attacker").filter(
      (control) => control.contextKey === "burstTriggered",
    );
    return controls.length > 0 &&
      projectTraitRuntimeContext(context, trait, controls).burstTriggered === true;
  });
}

export function calculateSkillResult({
  snapshot,
  mode,
  skill,
  entry,
  direction,
  attacker,
  attackerDefenseLevelStage,
  attackerCurrentHp,
  attackerHpPercent,
  defender,
  defenderCurrentHp,
  defenderHpPercent,
  level,
  skillPosition,
  sourceMarks,
  sourceSide,
  targetMarks,
  targetSide,
  lockedPower,
}) {
  if (!skill) return emptySlotResult();
  if (skill.s5StatusEffectPending) return unresolvedResult(skill, {
    status: "unsupported", reason: skill.s5StatusEffectPending,
    source: skill.provenance?.previewStatus ?? skill.provenance,
  });
  const details = entryDetails(entry);
  const sting = ["physical", "magical", "dual"].includes(skill.category) && attacker.s6Sting;
  if (sting) {
    attacker = { ...attacker, s6Turn: sting.turn };
    attackerDefenseLevelStage = sting.defense.defenseLevelStage;
  }
  const directionOverrides = sting ? sting.attack : direction.overrides ?? {};
  const slotOverrides = details.overrides ?? {};
  const rawContext = {
    ...direction.context,
    ...details.context,
    ...directionOverrides.context,
    ...slotOverrides.context,
  };
  const blocked = s6BlockedReason(attacker, skill, defender) ??
    s6GateIssue(attacker, skill, mode, (skillPosition ?? 1) - 1, defender.selectedAction);
  if (blocked) return unresolvedResult(skill, { status: "unsupported", reason: blocked });
  const currentPanel = attacker.panelStats;
  // 攻击招式按破壳后初始形态的双攻计算。预览本身不改变场上形态。
  if (attacker.eggAttackStats && ["physical", "magical", "dual"].includes(skill.category)) {
    const { physicalAttack, magicalAttack } = attacker.eggAttackStats;
    attacker = { ...attacker, panelStats: { ...attacker.panelStats, physicalAttack, magicalAttack } };
  }
  const skillControls = getSkillEffectInputs(skill);
  const memory = resolveS6Memory(attacker, defender, rawContext);
  const linked = s6LinkedConditions(attacker, defender, memory);
  if (skill.s6CardRule && skill.name === "捕获叶" && rawContext.s6ParasiteLayers > 0) linked.s6Parasite = rawContext.s6ParasiteLayers;
  if (skill.s6CardRule && skill.name === "鸩毒" && rawContext.s6PoisonLayers != null) linked.enemyPoisonStacks = rawContext.s6PoisonLayers;
  if (skill.s6CardRule && ["巴掌", "超级糖果", "赤子之心"].includes(skill.name)) delete linked.attackerMoeActive;
  for (const { id, contextKey } of skillControls) {
    if (Object.hasOwn(linked, contextKey)) rawContext[id] = rawContext[contextKey] = linked[contextKey];
  }
  const linkedInputs = Object.keys(linked).length ? { linkedMoeConditions: linked } : {};
  skill = s6TrackedCost(skill, rawContext, skillControls, attacker.spiritId ?? attacker.spirit?.id);
  // 只减当前行动，不把整套携带技能的总能耗按四次减免处理。
  const shieldDiscount = attacker.s6NextAction === "思维之盾" ? 5 : 0;
  const anger = attacker.s6Turn?.anger;
  const enraged = anger?.turns && anger.skillId !== skill.id;
  const surcharge = (attacker.skillCostIncrease ?? 0) + (attacker.s6Turn?.costUp ?? 0) + (enraged ? 3 : 0);
  const fixedOne = skill.s6CardRule && skill.name === "捕捉足";
  const pendingCost = () => {
    const { factor, discount } = s6SlotCost(attacker, skillPosition ?? rawContext.skillPosition, rawContext);
    return fixedOne ? 1 : Math.max(0, skill.cost +
      (surcharge - shieldDiscount - discount - s6CostReduction(attacker, skill, rawContext, skillControls)) * factor);
  };
  const pendingPowerOverride =
    slotOverrides.powerOverride ??
    details.powerOverride ??
    (mode === "single" ? directionOverrides.powerOverride : undefined);
  const randomPower = skill.s6CardRule && skill.name === "占星术" && skill.basePower == null;
  const randomPanel = randomPower && finiteNumber(pendingPowerOverride?.value) !== undefined &&
    resolvePowerOverride({ current: pendingPowerOverride }).mode === "panel";
  if (skill.s6CardRule && skill.name === "投毒" && poisonCastReady(attacker, rawContext.s6PoisonLayers)) {
    const input = skillControls.find(row => row.contextKey === "s5PoisonPowerGrowthCount");
    const count = projectTriggerContext(rawContext, skillControls)[input.contextKey] ?? 0;
    rawContext[input.id] = rawContext[input.contextKey] = Number(count) + 1;
  }
  const pendingCategoryReady =
    typeof skill.type === "string" &&
    ["physical", "magical", "status", "defense"].includes(skill.category);
  const pendingAttackPowerReady =
    (skill.category === "status" || skill.category === "defense") ||
    randomPanel ||
    finiteNumber(skill.basePower) !== undefined ||
    (pendingPowerOverride?.mode === "static" &&
      finiteNumber(pendingPowerOverride.value) !== undefined);
  if (
    skill.calculationStatus === "pending-skill-data" &&
    (!pendingCategoryReady || !pendingAttackPowerReady ||
      // S5 official cards leave absent parameters blank; unknown cost is not zero.
      (skill.id?.startsWith("skill_preview_s5_") &&
        (finiteNumber(skill.cost) === undefined ||
          (finiteNumber(skill.basePower) === undefined &&
            !(pendingPowerOverride?.mode === "static" && finiteNumber(pendingPowerOverride.value) !== undefined)))))
  ) {
    return unresolvedResult(skill, {
      status: randomPower ? "needs_input" : "unsupported",
      reason: randomPower ? "请填写占星术本次静态威力或显示威力" : "技能参数待确认，暂不可计算",
      source: skill.provenance?.previewStatus ?? skill.provenance,
    }, { ...linkedInputs, ...(skill.cost != null && skill.introducedSeason === "S6" ? {
      skillCost: pendingCost(),
    } : {}) });
  }

  const usesLockedPower = finiteNumber(lockedPower) !== undefined;
  const markAttackLevelBonus = dragonBiteAttackLevelBonus(sourceMarks);
  const sourceNegativeMark = normalizeMarkSlot(
    sourceMarks?.negative,
    "negative",
  );
  for (const [owner, role] of [[attacker, "attacker"], [defender, "defender"]]) {
    for (const trait of owner.traits.filter(item => item.previewIdentity?.mechanicKey === "diliutun")) {
      const evaluation = getS5PreviewTraitEvaluation(trait, role, rawContext);
      if (evaluation?.blockingReason) return unresolvedResult(skill, { status: "unsupported", reason: evaluation.blockingReason });
    }
  }
  for (const [owner, opponent, role] of [[attacker, defender, "attacker"], [defender, attacker, "defender"]]) {
    const trait = owner.traits.find(item => /^s5(?:[-_:]|$)/iu.test(item.previewIdentity?.catalogId ?? "") &&
      item.previewIdentity?.mechanicKey === "boss-ice-bruce");
    if (!trait || opponent.confirmedTotalSkillCost !== null) continue;
    const evaluation = getS5PreviewTraitEvaluation(trait, role,
      { ...rawContext, automaticEnemyTotalSkillCost: null });
    if (evaluation?.blockingReason) return unresolvedResult(skill, {
      status: "unsupported", reason: evaluation.blockingReason,
    });
  }
  // These conditions belong to the attacking trait holder. Reuse already
  // incurred owner counters, including pending turn-end gains, without counting
  // this use in advance or reading the defending holder's mirrored inputs.
  if (skill.name === "碎银") {
    const trait = attacker.traits.find(item => /^s5(?:[-_:]|$)/iu.test(item.previewIdentity?.catalogId ?? "") &&
      item.previewIdentity?.mechanicKey === "underground-silver-dragon");
    const control = getSkillEffectInputs(skill).find(input => input.contextKey === "s5EnergySpentBeforeUse");
    const spent = trait ? readSilverEnergySpent(rawContext, "attacker", trait) : null;
    if (trait && control && spent !== null) {
      rawContext[control.id] = spent ?? 0;
      rawContext[control.contextKey] = spent ?? 0;
    }
  }
  if (skill.name === "过充电") {
    const trait = attacker.traits.find(item => /^s5(?:[-_:]|$)/iu.test(item.previewIdentity?.catalogId ?? "") &&
      item.previewIdentity?.mechanicKey === "gold-vein-dragon");
    const control = getSkillEffectInputs(skill).find(input => input.contextKey === "s5OverchargeChargeCount");
    const evaluation = trait && getS5PreviewTraitEvaluation(trait, "attacker", rawContext);
    if (control && evaluation?.calcStatus === "ready") {
      rawContext[control.id] = evaluation.totalCount;
      rawContext[control.contextKey] = evaluation.totalCount;
    }
  }
  const positionControl = skillControls.find(
    (input) => input.contextKey === "skillPosition",
  );
  const positionContext = mode === "four"
    ? { ...details.context, ...slotOverrides.context }
    : rawContext;
  const resolvedPosition = finiteNumber(
    (positionControl
      ? projectTriggerContext(positionContext, [positionControl])
      : positionContext).skillPosition,
    skillPosition,
  );
  rawContext.skillPosition = resolvedPosition;
  if (positionControl) rawContext[positionControl.id] = resolvedPosition;
  const positionTrait = mode === "single" && attacker.traits.find(trait =>
    trait.name === "向心加速度" || (trait.name === "向心力" && skill.category !== "status" && skill.category !== "defense"));
  const positionInputs = positionTrait
    ? [{ key: "skillPosition", label: "技能位置", type: "number", min: 1, max: 4 }]
    : [];
  if (positionInputs.length > 0 && finiteNumber(rawContext.skillPosition) === undefined) {
    return unresolvedResult(skill, {
      status: "needs_input",
      reason: positionTrait.name + "需要技能位置才能确定加成",
      inputs: positionInputs,
    });
  }
  const attackerBloodline = resolveBeastFlowerBloodlineTrait({
    traits: attacker.traits,
    role: "attacker",
    context: rawContext,
    skill,
  });
  const defenderBloodline = resolveBeastFlowerBloodlineTrait({
    traits: defender.traits,
    role: "defender",
    context: rawContext,
    skill,
  });
  const attackerContract = resolveContractShapeTrait({
    traits: attacker.traits,
    role: "attacker",
    context: rawContext,
    skill,
  });
  const defenderContract = resolveContractShapeTrait({
    traits: defender.traits,
    role: "defender",
    context: rawContext,
    skill,
  });
  const attackerSpeed =
    contractShapeSpeed(attacker.panelStats.speed, attackerContract) + (attacker.s6Turn?.tailwind ? 80 : 0) +
    (finiteNumber(directionOverrides.attackerSpeedFlat) ?? 0) +
    attackerBloodline.ownerSpeedFlat +
    defenderBloodline.targetSpeedFlat +
    defenderContract.targetSpeedFlat;
  const defenderSpeed =
    contractShapeSpeed(defender.panelStats.speed, defenderContract) + (defender.s6Turn?.tailwind ? 80 : 0) +
    (finiteNumber(directionOverrides.defenderSpeedFlat) ?? 0) +
    defenderBloodline.ownerSpeedFlat +
    attackerBloodline.targetSpeedFlat +
    attackerContract.targetSpeedFlat;
  const markedAttackerSpeed =
    attackerSpeed -
    (sourceNegativeMark.id === "slow"
      ? sourceNegativeMark.stacks * 10
      : 0);
  const enemyStarfallMarks = starfallStacksFromMarkSlot(targetMarks?.negative);
  const enemyStarfallInputId = getSkillEffectInputs(skill).find(
    (input) => input.contextKey === "enemyStarfallMarks",
  )?.id;
  const chargeBurstSourceInputId = getSkillEffectInputs(skill).find(
    (input) => input.contextKey === "burstSourceChargeMark",
  )?.id;
  const chargeBurstSourceActive =
    sourceMarks?.positive?.id === "charge" && sourceMarks.positive.stacks > 0;
  const context = {
    attackerSpeed: markedAttackerSpeed,
    defenderSpeed,
    attackerPhysicalDefense: attacker.panelStats.physicalDefense,
    defenderPhysicalDefense: defender.panelStats.physicalDefense,
    enemyTotalSkillCost: defender.confirmedTotalSkillCost === null ? undefined : defender.totalSkillCost,
    skillPosition,
    ...rawContext,
    automaticEnemyTotalSkillCost: defender.totalSkillCost,
    enemyStarfallMarks,
    attackerEnemyStarfallStacks: enemyStarfallMarks,
    defenderEnemyStarfallStacks: starfallStacksFromMarkSlot(sourceMarks?.negative),
    ...(enemyStarfallInputId
      ? { [enemyStarfallInputId]: enemyStarfallMarks }
      : {}),
    ...(chargeBurstSourceInputId
      ? {
          burstSourceChargeMark: chargeBurstSourceActive,
          [chargeBurstSourceInputId]: chargeBurstSourceActive,
        }
      : {}),
    attackerHpPercent:
      finiteNumber(attackerHpPercent) ??
      (Math.min(
          attacker.panelStats.hp,
          Math.max(
            0,
            finiteNumber(
              attackerCurrentHp,
              attacker.currentHp,
              attacker.panelStats.hp,
            ) ?? 0,
          ),
        ) /
          Math.max(1, attacker.panelStats.hp)) *
        100,
    defenderHpPercent:
      finiteNumber(defenderHpPercent) ??
      (Math.min(
          defender.panelStats.hp,
          Math.max(
            0,
            finiteNumber(
              defenderCurrentHp,
              defender.currentHp,
              defender.panelStats.hp,
            ) ?? 0,
          ),
        ) /
          Math.max(1, defender.panelStats.hp)) *
        100,
  };
  const attackerMaximumHp = Math.max(0, Number(attacker.panelStats.hp) || 0);
  const normalizedAttackerCurrentHp = Math.min(
    attackerMaximumHp,
    Math.max(
      0,
      finiteNumber(
        attackerCurrentHp,
        attacker.currentHp,
        attackerMaximumHp,
      ) ?? 0,
    ),
  );
  const defenderMaximumHp = Math.max(0, Number(defender.panelStats.hp) || 0);
  const normalizedDefenderCurrentHp = Math.min(
    defenderMaximumHp,
    Math.max(
      0,
      finiteNumber(
        defenderCurrentHp,
        defender.currentHp,
        defenderMaximumHp,
      ) ?? 0,
    ),
  );
  const bloodlineMagicHealing = resolveBloodlineMagicHealing({
    context,
    maximumHp: attackerMaximumHp,
  });
  const bloodlineHealingSources = bloodlineMagicHealing.active
    ? [
        {
          amount: bloodlineMagicHealing.healing,
          label: bloodlineMagicHealing.sourceLabel,
        },
      ]
    : [];
  const clownTrickFor = (mainDamage) => resolveClownTrickDamage({
    attackerTraits: attacker.traits,
    attackerCurrentHp: normalizedAttackerCurrentHp,
    attackerMaximumHp,
    context,
    mainDamage,
    externalHealingSources: bloodlineHealingSources,
    persistentLifestealPercent: directionOverrides.lifestealPercent,
    skill,
    targetCurrentHp: normalizedDefenderCurrentHp,
  });
  const baronGreedFor = (mainDamage) => resolveBaronGreed({
    attackerTraits: attacker.traits,
    attackerCurrentHp: normalizedAttackerCurrentHp,
    attackerMaximumHp,
    context,
    mainDamage,
    persistentLifestealPercent: directionOverrides.lifestealPercent,
    skill,
    targetCurrentHp: normalizedDefenderCurrentHp,
  });
  const ordinaryTraitHitCount = resolveTraitHitCountBonus({
    moeLayers: attacker.s6Turn?.moe,
    traits: attacker.traits,
    context,
    skill,
  });
  const fixedHitCount = resolveGlobalFixedHitCount({
    attackerTraits: attacker.traits,
    defenderTraits: defender.traits,
    context,
    skill,
  });
  const declaredHitCount = hasDeclaredHitCount(skill);
  const diceModifiers = getS5PreviewDiceSkillModifiers({ attackerTraits: attacker.traits, defenderTraits: defender.traits, context });
  const traitHitCount = declaredHitCount ? {
    hitCountAdd: ordinaryTraitHitCount.hitCountAdd + diceModifiers.hitCountAdd,
    steps: [...ordinaryTraitHitCount.steps, ...diceModifiers.hitCountSteps],
    sources: [...ordinaryTraitHitCount.sources, ...diceModifiers.sources],
  } : ordinaryTraitHitCount;
  const editableHitCountInput = getEditableHitCountInput(skill);
  const hitCountMaximum = editableHitCountInput
    ? editableHitCountInput.max ?? Number.POSITIVE_INFINITY
    : skill.name === "多维击打" ? 100 : 99;
  const persistentHitCountAdd = declaredHitCount
    ? finiteNumber(directionOverrides.hitCountAdd) ?? 0
    : 0;
  const persistentHitCountPercentAdd = declaredHitCount
    ? Math.max(0, finiteNumber(directionOverrides.hitCountPercentAdd) ?? 0)
    : 0;
  const bloodlineHitCountAdd = declaredHitCount
    ? attackerBloodline.hitCountAdd + defenderBloodline.targetHitCountAdd
    : 0;
  const contractHitCountAdd = declaredHitCount
    ? attackerContract.hitCountAdd + defenderContract.targetHitCountAdd
    : 0;
  const rawAutomaticHitCountAdd = Math.floor(
    persistentHitCountAdd +
      bloodlineHitCountAdd +
      contractHitCountAdd +
      traitHitCount.hitCountAdd,
  );
  const automaticHitCountAdd = fixedHitCount ? 0 : rawAutomaticHitCountAdd;
  const resolveHitCount = (baseHitCount, automaticAdd) =>
    Math.min(
      hitCountMaximum,
      Math.max(
        1,
        Math.floor(
          (baseHitCount + automaticAdd) *
            (1 + persistentHitCountPercentAdd),
        ),
      ),
    );
  const crabCostReduction = getS5PreviewSkillCostReduction(attacker.traits, context, skill);
  const slotCost = s6SlotCost(attacker, resolvedPosition, rawContext);
  const costIncrease = surcharge * slotCost.factor;
  const cardDiscount = s6CostReduction(attacker, skill, rawContext, skillControls);
  const traitCostReduction = crabCostReduction + diceModifiers.costReduction + cardDiscount + shieldDiscount + slotCost.discount;
  const totalCostReduction = (refractionEnergyReduction(directionOverrides) + traitCostReduction) * slotCost.factor;
  const sandstormCostApplies = context.weatherSandstorm === true && skill.type === "地";
  const hasCostAdjustment = totalCostReduction > 0 || sandstormCostApplies || costIncrease > 0;
  const fixedReducedCost = (cost) => {
    if (finiteNumber(cost) === undefined) return undefined;
    return Math.max(0, Number(cost) + costIncrease - totalCostReduction);
  };
  // Resolve a skill's own dynamic cost and fixed reductions first. Sandstorm
  // halves the remaining Earth cost once; an explicit actual cost is final.
  const reducedCost = (cost) => {
    if (fixedOne) return 1;
    const reduced = fixedReducedCost(cost);
    return reduced === undefined ? undefined : sandstormCostApplies ? Math.floor(reduced / 2) : reduced;
  };
  const sandstormReduction = (cost) => sandstormCostApplies && fixedReducedCost(cost) !== undefined
    ? fixedReducedCost(cost) - reducedCost(cost) : 0;
  const costFormulaSteps = (cost, manualCost) => {
    if (fixedOne) return [formulaStep("捕捉足固定能耗", {}, 1, 1, "s6-region-card")];
    if (manualCost !== undefined) return [formulaStep("实际能耗（手动）", { reduction: 0 }, cost, manualCost, "manual-cost")];
    if (!hasCostAdjustment || reducedCost(cost) === undefined) return [];
    return [
      ...(costIncrease > 0 ? [formulaStep(
        slotCost.factor === 2 ? slotCost.source + "·能耗+" + costIncrease : attacker.s6Turn?.costUp ? "全技能能耗+" + costIncrease : enraged ? "激怒等能耗增加" : "冰封·能耗+1",
        { increase: costIncrease }, cost, cost + costIncrease,
        attacker.s6Turn?.costUp ? "s6-region-card" : enraged ? "trait:s6-anger" : "trait:ice-seal",
      )] : []),
      ...(totalCostReduction > 0 ? [formulaStep(
        `能耗减免（${[slotCost.source, refractionEnergyReduction(directionOverrides) > 0 ? "折射·水" : null,
          shieldDiscount > 0 ? "思维之盾" : null, cardDiscount > 0 ? "技能效果" : null,
          crabCostReduction > 0 ? "蟹蟹椰" : null, diceModifiers.costReduction > 0 ? "游戏的本质" : null].filter(Boolean).join("、")}）`,
        { reduction: totalCostReduction }, cost + costIncrease, fixedReducedCost(cost),
        traitCostReduction > 0 ? "s5-trait-cost" : "refraction-energy",
      )] : []),
      ...(sandstormCostApplies ? [formulaStep("沙暴·地系能耗减半", { multiplier: 0.5, method: "floor" },
        fixedReducedCost(cost), reducedCost(cost), "weather:sandstorm")] : []),
    ];
  };
  const pending = attacker.spirit?.moePending || defender.spirit?.moePending;
  const moeIssue = pending ? pending + "种族值待确认" : memory?.egg ? "请重新确认旧存档中的精灵蛋形态" : null;
  if (skill.category === "status" || skill.category === "defense") {
    const skillCost = reducedCost(skill.cost);
    const result = statusOrDefenseSkillResult({
      level, targetSide, typeChart: snapshot.typeChart, moeIssue,
      attacker,
      attackerBloodline,
      attackerContract,
      automaticHitCountAdd,
      baronGreedFor,
      clownTrickFor,
      context,
      defender,
      defenderBloodline,
      defenderContract,
      defenderCurrentHp,
      details,
      direction,
      directionOverrides,
      fixedHitCount,
      mode,
      rawAutomaticHitCountAdd,
      resolveHitCount,
      skill: { ...skill, cost: skillCost },
      slotOverrides,
      traitHitCount,
      markAttackLevelBonus,
    });
    return { ...result, ...linkedInputs, skillCost,
      ...(sandstormReduction(skill.cost) > 0 ? { sandstormCostReduction: sandstormReduction(skill.cost) } : {}),
      formulaSteps: [...costFormulaSteps(skill.cost), ...(result.formulaSteps ?? [])],
    };
  }
  if (moeIssue) return unresolvedResult(skill, {
    status: "unsupported", reason: moeIssue, skillCost: reducedCost(skill.cost),
  });
  const damageType = resolveS6DamageType(attacker, defender, skill, rawContext);
  if (damageType.source && !damageType.type) return unresolvedResult(skill, {
    status: "needs_input", reason: "魔法彩铅：请选择本次随机的伤害系别",
  }, { typeLabel: "随机" });
  const sourceMarkEffects = resolveSourceMarkEffects({
    actedBeforeEnemy: context.actedBeforeEnemy,
    weatherDream: context.weatherDream === true,
    attackerSpeed,
    burstTriggered: resolvesBurstTrigger({
      context: rawContext,
      skill,
      traits: attacker.traits,
    }),
    defenderSpeed,
    marks: sourceMarks,
    side: sourceSide,
    skill,
  });
  const legacyBasePower = finiteNumber(
    slotOverrides.basePower,
    slotOverrides.basePowerOverride,
    details.basePowerOverride,
    mode === "single" ? directionOverrides.basePower : undefined,
    mode === "single" ? directionOverrides.basePowerOverride : undefined,
  );
  const powerOverride = resolvePowerOverride({
    current: pendingPowerOverride,
    legacyBasePower,
    legacyDisplayedPower:
      slotOverrides.displayedPower ??
      details.displayedPower ??
      (mode === "single" ? directionOverrides.displayedPower : undefined),
    legacyPowerMode:
      slotOverrides.powerMode ??
      details.powerMode ??
      (mode === "single" ? directionOverrides.powerMode : undefined),
  });
  if (
    powerOverride.mode === "legacy-base" ||
    (
      skill.calculationStatus === "pending-skill-data" &&
      powerOverride.mode === "static"
    )
  ) {
    context.basePowerOverride = powerOverride.value;
  }

  const costInput = getSkillEffectInputs(skill).find((input) => input.contextKey === "actualSkillCost");
  const manualCostInput = costInput ? finiteNumber(rawContext[costInput.id], rawContext.actualSkillCost) : undefined;
  let effectiveCostInput;
  if (costInput && (hasCostAdjustment || manualCostInput !== undefined)) {
    effectiveCostInput = manualCostInput === undefined ? reducedCost(skill.cost)
      : Math.min(costInput.max ?? Infinity, Math.max(0, manualCostInput));
    context.actualSkillCost = effectiveCostInput;
    context[costInput.id] = effectiveCostInput;
  }
  const costResolution = resolveSkillPower(skill, context);
  const resolvedSkillCost = effectiveCostInput ?? reducedCost(finiteNumber(
    costResolution.resolvedCost,
    skill.cost,
  ));
  const skillForCostConditions = Object.is(resolvedSkillCost, skill.cost)
    ? skill
    : { ...skill, cost: resolvedSkillCost };

  // 童心只忽略对方攻防的能力等级。保留自己的等级、技能威力、系别与伤害修正。
  const ignoreAttackStages = defender.traits.some(trait => trait.name === "童心");
  const ignoreDefenseStages = attacker.traits.some(trait => trait.name === "童心");
  const attackLevelStage = finiteNumber(
    slotOverrides.attackLevelStage,
    directionOverrides.attackLevelStage,
    direction.attackLevelStage,
  );
  const defenseLevelStage = finiteNumber(
    slotOverrides.defenseLevelStage,
    directionOverrides.defenseLevelStage,
    direction.defenseLevelStage,
  );
  const magicalDefenseLevelStageAdd = finiteNumber(
    directionOverrides.magicalDefenseLevelStageAdd,
  ) ?? 0;
  const traitResolutionForCategory = (category, resolvedType = damageType.type) =>
    resolveTraitMultipliers({
      attackerTraits: attacker.traits,
      defenderTraits: defender.traits,
      skill: { ...skillForCostConditions, category, damageType: resolvedType },
      attacker,
      defender,
      context,
    });
  const categoryTraitResolutions = {
    magical: traitResolutionForCategory("magical"),
    physical: traitResolutionForCategory("physical"),
  };
  const categoryAttackStageAdd = (category) => finiteNumber(
    slotOverrides[`${category}AttackLevelStageAdd`],
    directionOverrides[`${category}AttackLevelStageAdd`],
  ) ?? 0;
  const attackStageForCategory = (category) => {
    if (ignoreAttackStages) return 0;
    const categoryResolution = categoryTraitResolutions[category];
    return (
      (attackLevelStage ?? 0) +
      categoryAttackStageAdd(category) +
      markAttackLevelBonus +
      (categoryResolution?.status === "exact"
        ? categoryResolution.attackLevelBonus
        : 0) +
      attackerBloodline.attackLevelBonusByCategory[category] +
      defenderBloodline.targetAttackLevelBonusByCategory[category] +
      attackerContract.attackLevelBonusByCategory[category] +
      defenderContract.targetAttackLevelBonusByCategory[category]
    );
  };
  const resolvedSkillCategory =
    skill.category === "dual"
      ? abilityAdjustedStat(
          attacker.panelStats.physicalAttack,
          attackStageForCategory("physical"),
        ) >=
        abilityAdjustedStat(
          attacker.panelStats.magicalAttack,
          attackStageForCategory("magical"),
        )
        ? "physical"
        : "magical"
      : skill.category;
  const traitResolution =
    categoryTraitResolutions[resolvedSkillCategory] ??
    traitResolutionForCategory(resolvedSkillCategory);
  if (traitResolution.status !== "exact") {
    return unresolvedResult(skill, traitResolution);
  }

  context.attackerSpeed = traitAdjustedSpeed(
    context.attackerSpeed,
    traitResolution.attackerSpeedLevelBonus,
    traitResolution.attackerSpeedFlatBonus,
  );
  context.defenderSpeed = traitAdjustedSpeed(
    context.defenderSpeed,
    traitResolution.defenderSpeedLevelBonus,
    traitResolution.defenderSpeedFlatBonus,
  );

  context.attackerPhysicalDefense = Math.floor(
    abilityAdjustedStat(
      attacker.panelStats.physicalDefense,
      ignoreAttackStages ? 0 : (finiteNumber(attackerDefenseLevelStage) ?? 0) + categoryTraitResolutions.physical.attackerDefenseLevelBonus,
    ),
  );
  context.defenderPhysicalDefense = Math.floor(
    abilityAdjustedStat(
      defender.panelStats.physicalDefense,
      ignoreDefenseStages ? 0 : (defenseLevelStage ?? 0) + categoryTraitResolutions.physical.defenderDefenseLevelBonus,
    ),
  );

  // 占星术只知道本次面板时，主招直接使用面板。重组另取克制前威力，不能用面板代替。
  if (randomPanel && sourceMarkEffects.reassemblyMultiplier > 0) {
    return unresolvedResult(skill, { status: "needs_input", reason: "占星术触发重组，请填写本次静态威力" },
      { ...linkedInputs, skillCost: resolvedSkillCost });
  }
  const powerResolution = usesLockedPower || randomPanel
    ? {
        status: "exact",
        steps: [],
        value: randomPanel ? powerOverride.value : finiteNumber(lockedPower) ?? 0,
      }
    : resolveSkillPower(skill, context);
  if (powerResolution.status !== "exact") {
    return unresolvedResult(skill, powerResolution,
      skill.introducedSeason === "S6" ? { ...linkedInputs, skillCost: resolvedSkillCost } : {});
  }

  // 听桥采用来招已结算的显示威力，反击方不再叠加固定威力。
  const baseFixedPowerAdd = usesLockedPower ? 0 : finiteNumber(
    slotOverrides.fixedPowerAdd,
    details.fixedPowerAdd,
    directionOverrides.fixedPowerAdd,
    direction.fixedPowerAdd,
  ) ?? 0;
  const scopedFixedPowerAdd = usesLockedPower ? 0 : finiteNumber(
    directionOverrides.fixedPowerAddsBySlot?.[skillPosition],
    0,
  ) ?? 0;
  // 下劈仅把正向威力增益多计一份。基础威力、减益和物攻能力等级照常计算。
  const chop = skill.s6CardRule && skill.name === "下劈";
  const chopFixed = chop ? Math.max(0, baseFixedPowerAdd) + Math.max(0, scopedFixedPowerAdd) : 0;
  const flash = usesLockedPower ? null : flashFor(attacker, skill);
  const fixedPowerAdd = baseFixedPowerAdd + scopedFixedPowerAdd + chopFixed +
    (flash === "天旋地转" ? 30 : flash === "电弧" ? 40 : flash === "引雷" ? 20 : 0);
  const inheritedBurstFixedPowerAdd =
    finiteNumber(powerResolution.inheritedFixedPowerAdd) ?? 0;
  const markFixedPowerAdd = usesLockedPower ? 0 : sourceMarkEffects.fixedPowerAdd;
  const inheritedChargeFixedPowerAdd =
    powerResolution.selectedBurstSources?.includes("burstSourceChargeMark")
      ? markFixedPowerAdd
      : 0;
  const externalMarkFixedPowerAdd =
    markFixedPowerAdd - inheritedChargeFixedPowerAdd;
  const skillPercentageAdds = asMultiplierList(
    powerResolution.powerPercentAdds,
  );
  const typeStatusPercent = finiteNumber(directionOverrides.skillPowerPercentAddsByType?.[skill.type]) ?? 0;
  const quenchPercent = attacker.s6Turn?.quench ? 1 : 0;
  const statusPercentageAdds = [
    ...asMultiplierList(direction.skillPowerPercentAdds),
    ...asMultiplierList(directionOverrides.skillPowerPercentAdds),
    ...asMultiplierList(details.skillPowerPercentAdds),
    ...asMultiplierList(slotOverrides.skillPowerPercentAdds),
    ...(typeStatusPercent === 0 ? [] : [typeStatusPercent]),
    ...(quenchPercent ? [quenchPercent] : []),
    ...asMultiplierList(
      directionOverrides.skillPowerPercentAddsBySlot?.[skillPosition],
    ),
  ];
  const chopPercent = chop ? statusPercentageAdds.reduce((total, value) => total + Math.max(0, value), 0) : 0;
  if (chopPercent) statusPercentageAdds.push(chopPercent);
  const traitPercentageAdds =
    traitResolution.powerPercentAdd === 0
      ? []
      : [traitResolution.powerPercentAdd];
  const weatherRainTurns = Math.min(
    8,
    Math.max(0, Math.floor(finiteNumber(context.weatherRainTurns) ?? 0)),
  );
  const rainPowerPercentAdd = weatherRainTurns > 0 && skill.type === "水" ? 0.75 : 0;
  const weatherPercentageAdds = rainPowerPercentAdd === 0 ? [] : [rainPowerPercentAdd];
  const nonMarkPercentageAdds = [
    ...skillPercentageAdds,
    ...statusPercentageAdds,
    ...traitPercentageAdds,
  ];
  const hiddenPanelPowerPercentAdd =
    sourceMarkEffects.hiddenPanelPowerPercentAdd ?? 0;
  const visibleMarkPowerPercentAdd =
    sourceMarkEffects.powerPercentAdd - hiddenPanelPowerPercentAdd;
  const visiblePercentageAdds = [
    ...nonMarkPercentageAdds,
    ...(visibleMarkPowerPercentAdd === 0 ? [] : [visibleMarkPowerPercentAdd]),
  ];
  const percentageAddsWithoutWeather = [
    ...visiblePercentageAdds,
    ...(hiddenPanelPowerPercentAdd === 0
      ? []
      : [hiddenPanelPowerPercentAdd]),
  ];
  const percentageAdds = [...percentageAddsWithoutWeather, ...weatherPercentageAdds];
  const powerAfterFixed = powerResolution.value + fixedPowerAdd;
  const powerAfterInheritedBurstFixed =
    powerAfterFixed + inheritedBurstFixedPowerAdd;
  const powerAfterMarkFixed = powerAfterInheritedBurstFixed + markFixedPowerAdd;
  const traitFixedPowerAdd = usesLockedPower ? 0 : traitResolution.fixedPowerAdd;
  const powerAfterTraitFixed =
    powerAfterMarkFixed + traitFixedPowerAdd;
  const bloodlineFixedPowerAdd = usesLockedPower ? 0 : attackerBloodline.fixedPowerAdd;
  const powerAfterBloodlineFixed =
    powerAfterTraitFixed + bloodlineFixedPowerAdd;
  const contractFixedPowerAdd = usesLockedPower ? 0 : attackerContract.fixedPowerAdd;
  const powerAfterContractFixed =
    powerAfterBloodlineFixed + contractFixedPowerAdd;
  // 虎啸按需读取对方能耗，手动模式不能把派生的 enemyTotalSkillCost 当作输入值。
  const tiger = tigerAttack(attacker, defender, rawContext, skill, sourceMarkEffects.momentumPowerPercent);
  const automaticActualPower =
    powerAfterContractFixed *
    (1 + percentageAdds.reduce((sum, value) => sum + (Number(value) || 0), 0));
  const automaticStaticPower =
    (powerAfterInheritedBurstFixed + inheritedChargeFixedPowerAdd) *
    (1 + [...skillPercentageAdds, ...statusPercentageAdds].reduce(
      (sum, value) => sum + (Number(value) || 0),
      0,
    ));
  // 占星术填的是这次摇出的静态威力。仅其他未公布数值的预览卡用手填值代替基础威力。
  const missingPreviewBase = !randomPower && skill.id?.startsWith("skill_preview_s6_") &&
    skill.calculationStatus === "pending-skill-data" && skill.basePower == null;
  const staticPowerOverride = powerOverride.mode === "static" && !missingPreviewBase;
  const staticPower = normalizedPower(
    staticPowerOverride
      ? powerOverride.value
      : floorEffectiveSkillPower(automaticStaticPower),
  );
  const manualPowerAfterMarkFixed = staticPower + externalMarkFixedPowerAdd;
  const manualPowerAfterTraitFixed =
    manualPowerAfterMarkFixed + traitFixedPowerAdd;
  const manualPowerAfterBloodlineFixed =
    manualPowerAfterTraitFixed + bloodlineFixedPowerAdd;
  const manualPowerAfterContractFixed =
    manualPowerAfterBloodlineFixed + contractFixedPowerAdd;
  const manualVisiblePercentageAdds = [
    ...traitPercentageAdds,
    ...(visibleMarkPowerPercentAdd === 0 ? [] : [visibleMarkPowerPercentAdd]),
  ];
  const manualPercentageAddsWithoutWeather = [
    ...manualVisiblePercentageAdds,
    ...(hiddenPanelPowerPercentAdd === 0
      ? []
      : [hiddenPanelPowerPercentAdd]),
  ];
  const manualPercentageAdds = [...manualPercentageAddsWithoutWeather, ...weatherPercentageAdds];
  const manualActualPower =
    manualPowerAfterContractFixed *
    (1 + manualPercentageAdds.reduce(
      (sum, value) => sum + (Number(value) || 0),
      0,
    ));
  const actualPower = floorEffectiveSkillPower(
    staticPowerOverride ? manualActualPower : automaticActualPower,
  );
  const reductionWithTrait = (multiplier) =>
    Math.max(0, finiteNumber(direction.reduction) ?? 1) *
    multiplier *
    Math.max(
      0,
      finiteNumber(
        slotOverrides.damageReductionMultiplier,
        directionOverrides.damageReductionMultiplier,
      ) ?? 1,
    );
  const damageReductionMultiplier = reductionWithTrait(traitResolution.damageReductionMultiplier);
  const traitAdjustedPower = actualPower;

  const baseCombatPanel = {
    attacker: {
      magicalAttack: Math.floor(
        abilityAdjustedStat(
          currentPanel.magicalAttack,
          attackStageForCategory("magical"),
        ),
      ),
      physicalAttack: Math.floor(
        abilityAdjustedStat(
          currentPanel.physicalAttack,
          attackStageForCategory("physical"),
        ),
      ),
      speed: context.attackerSpeed,
    },
    defender: {
      magicalDefense: Math.floor(
        abilityAdjustedStat(
          defender.panelStats.magicalDefense,
          ignoreDefenseStages ? 0 : (defenseLevelStage ?? 0) + categoryTraitResolutions.magical.defenseLevelBonus + magicalDefenseLevelStageAdd,
        ),
      ),
      physicalDefense: Math.floor(
        abilityAdjustedStat(
          defender.panelStats.physicalDefense,
          ignoreDefenseStages ? 0 : (defenseLevelStage ?? 0) + categoryTraitResolutions.physical.defenseLevelBonus,
        ),
      ),
      speed: context.defenderSpeed,
    },
  };

  const statKeys = statKeysForCategory(
    resolvedSkillCategory,
    attacker.panelStats,
  );
  if (!statKeys) {
    return unresolvedResult(skill, {
      status: "unsupported",
      reason: `技能分类 ${skill.category} 的攻防取值规则尚未验证`,
      source: skill.provenance,
    }, { combatPanel: baseCombatPanel });
  }

  const baseAttackerStat = finiteNumber(
    slotOverrides.attackerStat,
    directionOverrides.attackerStat,
    attacker.panelStats[statKeys.attack],
  );
  const baseDefenderDefense = finiteNumber(
    slotOverrides.defenderDefense,
    directionOverrides.defenderDefense,
    defender.panelStats[statKeys.defense],
  );
  const stabMultiplier =
    finiteNumber(
      slotOverrides.stabMultiplier,
      slotOverrides.stab,
      directionOverrides.stabMultiplier,
      directionOverrides.stab,
      direction.stabMultiplier,
      direction.stab,
    ) ?? (attacker.types.includes(skill.type) ? 1.25 : 1);
  const resolvedTypeMultiplier =
    finiteNumber(
      slotOverrides.typeMultiplier,
      slotOverrides.typeEffectivenessMultiplier,
      slotOverrides.typeEffectiveness,
      directionOverrides.typeMultiplier,
      directionOverrides.typeEffectivenessMultiplier,
      directionOverrides.typeEffectiveness,
      direction.typeMultiplier,
      direction.typeEffectiveness,
    ) ??
    getTypeMultiplier(damageType.type, defender.types, snapshot.typeChart);
  const webPierces = attacker.s6Turn?.web === true && resolvedTypeMultiplier < 1;
  const typeMultiplier =
    webPierces || (powerResolution.ignoreResistance && resolvedTypeMultiplier < 1)
      ? 1
      : resolvedTypeMultiplier;
  const categoryKey =
    statKeys.attack === "magicalAttack" ? "magical" : "physical";
  const categoryAttackLevelStageAdd = categoryAttackStageAdd(categoryKey);
  const categoryDefenseLevelStageAdd = categoryKey === "magical" ? magicalDefenseLevelStageAdd : 0;
  const bloodlineAttackLevelBonus =
    attackerBloodline.attackLevelBonusByCategory[categoryKey] +
    defenderBloodline.targetAttackLevelBonusByCategory[categoryKey];
  const bloodlineDefenseLevelBonus =
    defenderBloodline.defenseLevelBonusByCategory[categoryKey] +
    attackerBloodline.targetDefenseLevelBonusByCategory[categoryKey];
  const contractAttackLevelBonus =
    attackerContract.attackLevelBonusByCategory[categoryKey] +
    defenderContract.targetAttackLevelBonusByCategory[categoryKey];
  const contractDefenseLevelBonus =
    defenderContract.defenseLevelBonusByCategory[categoryKey] +
    attackerContract.targetDefenseLevelBonusByCategory[categoryKey];
  const hasStageInput =
    markAttackLevelBonus !== 0 ||
    categoryAttackLevelStageAdd !== 0 ||
    categoryDefenseLevelStageAdd !== 0 ||
    attackLevelStage !== undefined ||
    defenseLevelStage !== undefined ||
    traitResolution.attackLevelBonus !== 0 ||
    traitResolution.defenseLevelBonus !== 0 ||
    bloodlineAttackLevelBonus !== 0 ||
    bloodlineDefenseLevelBonus !== 0 ||
    contractAttackLevelBonus !== 0 ||
    contractDefenseLevelBonus !== 0;
  const totalAttackLevelStage = ignoreAttackStages ? 0 :
    (attackLevelStage ?? 0) +
    categoryAttackLevelStageAdd +
    markAttackLevelBonus +
    traitResolution.attackLevelBonus +
    bloodlineAttackLevelBonus +
    contractAttackLevelBonus;
  const totalDefenseLevelStage = ignoreDefenseStages ? 0 :
    (defenseLevelStage ?? 0) +
    categoryDefenseLevelStageAdd +
    traitResolution.defenseLevelBonus +
    bloodlineDefenseLevelBonus +
    contractDefenseLevelBonus;
  const attackDefenseLevelMultiplier = hasStageInput
    ? abilityLevelMultiplier(
        totalAttackLevelStage,
        totalDefenseLevelStage,
      )
    : finiteNumber(
        slotOverrides.attackDefenseLevelMultiplier,
        directionOverrides.attackDefenseLevelMultiplier,
        direction.attackDefenseLevelMultiplier,
      ) ??
      product([
        finiteNumber(direction.attackLevelMultiplier) ?? 1,
        finiteNumber(direction.defenseLevelMultiplier) ?? 1,
      ]);
  const usesActualCombatPanelForDamage = hasStageInput;
  const attackerStat = usesActualCombatPanelForDamage
    ? Math.floor(abilityAdjustedStat(baseAttackerStat, totalAttackLevelStage))
    : baseAttackerStat;
  const defenderDefense = usesActualCombatPanelForDamage
    ? defenseStatForDamage(baseDefenderDefense, totalDefenseLevelStage)
    : baseDefenderDefense;
  const otherPowerMultiplier =
    product([
      ...asMultiplierList(direction.otherPowerMultipliers),
      ...asMultiplierList(directionOverrides.otherPowerMultipliers),
      ...asMultiplierList(details.otherPowerMultipliers),
      ...asMultiplierList(slotOverrides.otherPowerMultipliers),
    ]);
  const powerAfterStab = traitAdjustedPower * stabMultiplier;
  const powerAfterType = powerAfterStab * typeMultiplier;
  const powerAfterLevels = powerAfterType * attackDefenseLevelMultiplier;
  const automaticPanelPower = powerAfterLevels * otherPowerMultiplier;
  const panelPowerOverride = powerOverride.mode === "panel";
  const panelPower = panelPowerOverride
    ? powerOverride.value
    : roundDisplayedPower(automaticPanelPower);
  if (skill.s6CardRule && skill.name === "万毒鸩羽") {
    // 显示威力已计入攻防能力等级，施毒不再乘伤害减免。
    const venom = venomFeathers(panelPower);
    return unresolvedResult(skill, { status: "exact", reason: null }, {
      ...linkedInputs, venom, staticPower, actualPower, panelPower, displayPower: panelPower,
      powerSource: powerOverride.source, skillCost: resolvedSkillCost, totalDamage: 0, hpPercent: 0, statusOnly: true,
      venomHint: "显示威力 " + panelPower + " · 中毒 " + venom.layers + " 层 · 中毒印记 " + venom.marks + " 层",
    });
  }
  // 手动显示威力已包含初始能力等级，只替换主技能，追加伤害仍用实际攻防。
  const mainAttackerStat = panelPowerOverride ? baseAttackerStat : attackerStat;
  const mainDefenderDefense = panelPowerOverride ? baseDefenderDefense : defenderDefense;
  const calculationPower = panelPowerOverride
    ? panelPower
    : usesActualCombatPanelForDamage
      ? powerAfterType * otherPowerMultiplier
      : automaticPanelPower;
  const displayedPower = panelPower;
  const manualHitCount = finiteNumber(
    slotOverrides.hitCount,
    mode === "single" ? directionOverrides.hitCount : undefined,
  );
  const baseHitCount =
    finiteNumber(
      manualHitCount,
      powerResolution.hitCount,
      details.hitCount,
      mode === "single" ? direction.hitCount : undefined,
      getDefaultHitCount(skill),
    ) ?? 1;
  const hitCount =
    fixedHitCount?.hitCount ??
    resolveHitCount(baseHitCount, automaticHitCountAdd);
  const fixedHitCountSteps = fixedHitCount
    ? [
        {
          after: fixedHitCount.hitCount,
          before: resolveHitCount(baseHitCount, rawAutomaticHitCountAdd),
          input: { fixedHitCount: fixedHitCount.hitCount },
          label: fixedHitCount.traitName,
          source: fixedHitCount.sources[0],
        },
      ]
    : [];
  const externalFinalMultiplier =
    Math.max(
      0,
      finiteNumber(
        slotOverrides.finalDamageMultiplier,
        directionOverrides.finalDamageMultiplier,
        direction.finalDamageMultiplier,
      ) ?? 1,
    );
  const finalDamageMultiplier = externalFinalMultiplier * traitResolution.finalDamageMultiplier *
    Math.max(
      0,
      finiteNumber(powerResolution.finalDamageMultiplier) ?? 1,
    );
  const mainInput = {
    attackerStat: mainAttackerStat,
    displayedPower: calculationPower,
    defenderDefense: mainDefenderDefense,
    damageReductionMultiplier,
    hitCount,
    finalDamageMultiplier,
    level,
  };
  const guard = hitCount > 1 && guardSequence(context, defender.traits, damageType.type, damageReductionMultiplier);
  const calculateHit = guard?.calculate ?? calculateDamage;
  const hitArithmetic = [];
  const baronGreedSequence = hitCount > 1
    ? resolveBaronGreedHitSequence({
        attackerCurrentHp: normalizedAttackerCurrentHp,
        attackerMaximumHp,
        attackerTraits: attacker.traits,
        calculateHit: ({ attackLevelStageAdd }) => {
          const sequentialAttackerStat =
            panelPowerOverride
              ? mainAttackerStat
              : usesActualCombatPanelForDamage &&
            resolvedSkillCategory === "physical"
              ? Math.floor(
                  abilityAdjustedStat(
                    baseAttackerStat,
                    totalAttackLevelStage + attackLevelStageAdd,
                  ),
                )
              : attackerStat;
          const sequentialLevelMultiplier = resolvedSkillCategory === "physical"
            ? hasStageInput
              ? abilityLevelMultiplier(
                  totalAttackLevelStage + attackLevelStageAdd,
                  totalDefenseLevelStage,
                )
              : attackDefenseLevelMultiplier *
                abilityLevelMultiplier(attackLevelStageAdd, 0)
            : attackDefenseLevelMultiplier;
          let manualPanelHitMultiplier = 1;
          if (panelPowerOverride && resolvedSkillCategory === "physical" && attackLevelStageAdd !== 0) {
            // 初始等级已包含在手动威力中，后续段只补本次溢出新增的相对强化。
            if (usesActualCombatPanelForDamage) {
              if (attackerStat > 0) {
                manualPanelHitMultiplier = Math.floor(abilityAdjustedStat(baseAttackerStat, totalAttackLevelStage + attackLevelStageAdd)) / attackerStat;
              }
            } else {
              manualPanelHitMultiplier = abilityLevelMultiplier(attackLevelStageAdd, 0);
            }
          }
          const sequentialPower = panelPowerOverride
            ? calculationPower * manualPanelHitMultiplier
            : usesActualCombatPanelForDamage
              ? calculationPower
              : calculationPower *
                sequentialLevelMultiplier /
                Math.max(Number.EPSILON, attackDefenseLevelMultiplier);
          const arithmetic = calculateHit({
            attackerStat: sequentialAttackerStat,
            displayedPower: sequentialPower,
            defenderDefense: mainDefenderDefense,
            damageReductionMultiplier,
            hitCount: 1,
            finalDamageMultiplier,
            level,
          });
          hitArithmetic.push(arithmetic);
          return arithmetic;
        },
        context,
        hitCount,
        persistentLifestealPercent: directionOverrides.lifestealPercent,
        skill,
        targetCurrentHp: normalizedDefenderCurrentHp,
      })
    : null;
  const hasSequentialBaronSettlement =
    baronGreedSequence?.hitDamages?.length === hitCount;
  if (guard && !hasSequentialBaronSettlement) {
    for (let i = 0; i < hitCount; i++) hitArithmetic.push(calculateHit({ ...mainInput, hitCount: 1 }));
  }
  const mainDamage = hitArithmetic.length
    ? {
        ...hitArithmetic[0],
        multiHit: hitArithmetic.reduce((sum, hit) => sum + hit.oneHit, 0),
        total: hitArithmetic.reduce((sum, hit) => sum + hit.total, 0),
      }
    : calculateDamage(mainInput);
  const hitDamages = hitArithmetic.length
    ? hitArithmetic.map(hit => hit.total)
    : Array(normalizeDamageHitCount(hitCount)).fill(mainDamage.finalOneHit);
  const targetNegativeMark = normalizeMarkSlot(
    targetMarks?.negative,
    "negative",
  );
  const legacyStarfallStacks =
    !targetNegativeMark.id && !targetMarks
      ? Math.max(0, Math.floor(Number(direction.starfallStacks) || 0))
      : 0;
  const baseStarfallStacks =
    targetNegativeMark.id === "starfall"
      ? targetNegativeMark.stacks
      : legacyStarfallStacks;
  const starfallStacks = Math.min(
    99,
    Math.max(
      0,
      baseStarfallStacks +
        attackerBloodline.targetStarfallStacksAdd +
        attackerContract.targetStarfallStacksAdd,
    ),
  );
  // 星陨、重组按幻系独立吃保护，整招结束时只记录主攻系别。
  const reassemblyMultiplier = sourceMarkEffects.reassemblyMultiplier;
  const separateGuard = (starfallStacks || reassemblyMultiplier) && damageType.type !== "幻" &&
    defender.traits.some(trait => trait.name === "定向保护");
  const additionalDamageInput = {
    skill,
    category: categoryKey,
    attackerStat,
    defenderDefense,
    defenderTypes: defender.types,
    typeChart: snapshot.typeChart,
    damageReductionMultiplier: separateGuard
      ? reductionWithTrait(traitResolutionForCategory(resolvedSkillCategory, "幻").damageReductionMultiplier)
      : damageReductionMultiplier,
    finalDamageMultiplier,
    level,
    attackDefenseLevelMultiplier: usesActualCombatPanelForDamage
      ? 1
      : attackDefenseLevelMultiplier,
    otherPowerMultiplier,
  };
  const additionalDamage = starfallDamage({
    ...additionalDamageInput,
    stacks: starfallStacks,
  });
  // 雨天仅增强水系主技能，不转移到独立的幻系重组追加段。
  const reassemblyPower = rainPowerPercentAdd === 0 ? actualPower : floorEffectiveSkillPower(
    (staticPowerOverride ? manualPowerAfterContractFixed : powerAfterContractFixed) *
      (1 + (staticPowerOverride ? manualPercentageAddsWithoutWeather : percentageAddsWithoutWeather)
        .reduce((sum, value) => sum + (Number(value) || 0), 0)),
  );
  const reassemblyStab = attacker.types.includes("幻") ? 1.25 : 1;
  const reassembly = starfallDamage({
    ...additionalDamageInput,
    stacks: reassemblyMultiplier,
    powerOverride: reassemblyPower * reassemblyMultiplier * reassemblyStab,
  });
  const defenseStageFor = (category) => ignoreDefenseStages ? 0 :
    (defenseLevelStage ?? 0) +
    (category === "magical" ? magicalDefenseLevelStageAdd : 0) +
    (categoryTraitResolutions[category]?.status === "exact"
      ? categoryTraitResolutions[category].defenseLevelBonus
      : 0) +
    defenderBloodline.defenseLevelBonusByCategory[category] +
    attackerBloodline.targetDefenseLevelBonusByCategory[category] +
    defenderContract.defenseLevelBonusByCategory[category] +
    attackerContract.targetDefenseLevelBonusByCategory[category];
  const triggeredTiger = mainDamage.total > 0 ? tiger : undefined;
  const resolvedCost = effectiveCostInput ?? reducedCost(finiteNumber(powerResolution.resolvedCost, costResolution.resolvedCost, skill.cost));
  if (triggeredTiger?.cost === null) return unresolvedResult(skill, {
    status: "needs_input", reason: triggeredTiger.name + " · 请补齐敌方技能能耗，或关闭自动能耗填写合计",
  }, { ...linkedInputs, skillCost: resolvedCost, combatPanel: baseCombatPanel });
  const roar = !triggeredTiger ? null : tigerStrike({
    ...triggeredTiger, attacker, defender, context, typeChart: snapshot.typeChart, level,
    attackerStat: Math.floor(abilityAdjustedStat(attacker.panelStats.physicalAttack, attackStageForCategory("physical"))),
    defenderDefense: defenseStatForDamage(defender.panelStats.physicalDefense, defenseStageFor("physical")),
    reduction: reductionWithTrait(1), finalMultiplier: externalFinalMultiplier, resolveDefense: resolveTraitMultipliers,
  });
  const clownTrick = clownTrickFor(mainDamage.total);
  const baronGreed = hasSequentialBaronSettlement
    ? baronGreedSequence
    : baronGreedFor(mainDamage.total);
  const targetMarkSettlement = targetNegativeMarkSettlement({
    additionalDamage: additionalDamage.total,
    markSlot:
      targetNegativeMark.id === "starfall" || targetNegativeMark.id
        ? targetNegativeMark
        : legacyStarfallStacks > 0
          ? { id: "starfall", stacks: legacyStarfallStacks }
          : null,
    side: targetSide,
    skill,
  });
  const reassemblySettlement = reassemblyMultiplier > 0
    ? {
        damage: reassembly.total,
        markId: "reassembly",
        name: "重组",
        side: sourceSide,
        stacks: reassemblyMultiplier,
        status: "applied",
        text: reassemblyMultiplier >= 3
          ? `重组（应对防御）：追加 300% 幻系伤害 ${reassembly.total}`
          : `重组：追加 100% 幻系伤害 ${reassembly.total}`,
      }
    : null;
  const markSettlements = [
    ...sourceMarkEffects.settlements,
    ...(reassemblySettlement ? [reassemblySettlement] : []),
    ...(targetMarkSettlement ? [targetMarkSettlement] : []),
  ];
  const traitSettlements = [
    attackerBloodline,
    defenderBloodline,
    attackerContract,
    defenderContract,
  ]
    .filter(({ active, settlement }) => active && settlement)
    .map(({ settlement, traitId }) => ({
      ...settlement,
      traitId,
      text:
        settlement.bloodlineType === "illusion" &&
        settlement.status === "applied"
          ? `${settlement.text} · 追加 ${additionalDamage.total} 伤害`
          : settlement.effectiveBallType === "sand" &&
              settlement.status === "applied"
            ? `${settlement.text} · 追加 ${additionalDamage.total} 伤害`
          : settlement.text,
    }));
  if (clownTrick.settlement) {
    traitSettlements.push(clownTrick.settlement);
  }
  if (roar) {
    const lines = [
      `${roar.name} · 敌方总能耗 ${roar.cost} × ${roar.factor} = ${roar.basePower} 威力`,
      ...(roar.momentumPercent ? [`蓄势试算 +${roar.momentumPercent}% · 每次威力 ${roar.power}`] : []),
      `追加冰系物伤 ${roar.hitDamages.join(" + ")}`,
    ];
    traitSettlements.push({ ...roar, status: "applied", side: sourceSide, lines, text: lines.join(" · ") });
  }
  if (baronGreed.settlement) {
    traitSettlements.push(baronGreed.settlement);
  }
  const totalDamage =
    mainDamage.total +
    additionalDamage.total +
    reassembly.total +
    (roar?.damage ?? 0) +
    clownTrick.damage;
  const currentHp = Math.min(
    defender.panelStats.hp,
    Math.max(
      0,
      finiteNumber(
        direction.currentHp,
        defender.currentHp,
        defender.panelStats.hp,
      ) ?? 0,
    ),
  );
  const maximumHp = Math.max(0, Number(defender.panelStats.hp) || 0);
  const hpPercent = maximumHp > 0 ? totalDamage / maximumHp * 100 : 0;
  const powerFormulaSteps = panelPowerOverride
    ? [
        formulaStep(
          "手动显示威力",
          powerOverride.value,
          powerOverride.value,
          panelPower,
          "battle-input",
        ),
      ]
    : staticPowerOverride
    ? [
        formulaStep(
          "手动静态威力",
          powerOverride.value,
          powerOverride.value,
          staticPower,
          "battle-input",
        ),
        formulaStep(
          "外部固定威力",
          {
            bloodline: bloodlineFixedPowerAdd,
            contract: contractFixedPowerAdd,
            mark: externalMarkFixedPowerAdd,
            trait: traitFixedPowerAdd,
          },
          staticPower,
          manualPowerAfterContractFixed,
          "automatic",
        ),
        formulaStep(
          "外部威力加成",
          manualPercentageAdds,
          manualPowerAfterContractFixed,
          actualPower,
          manualPercentageAdds.length === 0 ? "default" : "battle-input",
        ),
        formulaStep(
          "本系",
          stabMultiplier,
          traitAdjustedPower,
          powerAfterStab,
          "automatic",
        ),
        formulaStep(
          "属性克制",
          defender.types,
          powerAfterStab,
          powerAfterType,
          snapshot.typeChart?.source ?? "builtin-type-chart-v1",
        ),
        formulaStep(
          "攻防等级",
          attackDefenseLevelMultiplier,
          powerAfterType,
          powerAfterLevels,
          "direction-state",
        ),
        formulaStep(
          "其他威力乘区",
          otherPowerMultiplier,
          powerAfterLevels,
          automaticPanelPower,
          "direction-state",
        ),
        formulaStep(
          "显示威力",
          { method: "floor" },
          automaticPanelPower,
          panelPower,
          "damage-formula-v1",
        ),
      ]
    : [
        ...(usesLockedPower
          ? [
              formulaStep(
                "继承显示威力",
                powerResolution.value,
                powerResolution.value,
                powerResolution.value,
                "listen-bridge-counter-v1",
              ),
            ]
          : [
              ...powerResolution.steps,
              formulaStep(
                "基础威力",
                skill.basePower,
                skill.basePower,
                powerResolution.value,
                skill.provenance?.basePower ??
                  skill.provenance ??
                  "snapshot-skill",
              ),
            ]),
        formulaStep(
          "固定威力增加",
          fixedPowerAdd,
          powerResolution.value,
          powerAfterFixed,
          fixedPowerAdd === 0 ? "default" : "battle-input",
        ),
        formulaStep(
          "继承迸发固定威力",
          inheritedBurstFixedPowerAdd,
          powerAfterFixed,
          powerAfterInheritedBurstFixed,
          inheritedBurstFixedPowerAdd === 0
            ? "default"
            : "reviewed-rule:thunderstorm-burst-v4",
        ),
        formulaStep(
          "印记固定威力",
          markFixedPowerAdd,
          powerAfterInheritedBurstFixed,
          powerAfterMarkFixed,
          markFixedPowerAdd === 0 ? "default" : "reviewed-mark-system-v1",
        ),
        formulaStep(
          "特性固定威力",
          traitFixedPowerAdd,
          powerAfterMarkFixed,
          powerAfterTraitFixed,
          traitFixedPowerAdd === 0
            ? "default"
            : "reviewed-trait:interactive-effect-v1",
        ),
        ...(bloodlineFixedPowerAdd === 0
          ? []
          : [
              formulaStep(
                `${attackerBloodline.label}血脉`,
                `+${bloodlineFixedPowerAdd} 固定威力`,
                powerAfterTraitFixed,
                powerAfterBloodlineFixed,
                "reviewed-trait:beast-flower-bloodline-v1",
              ),
            ]),
        ...(contractFixedPowerAdd === 0
          ? []
          : [
              formulaStep(
                attackerContract.label,
                `+${contractFixedPowerAdd} 固定威力`,
                powerAfterBloodlineFixed,
                powerAfterContractFixed,
                "reviewed-trait:contract-shape-v1",
              ),
            ]),
        formulaStep(
          "技能威力百分比",
          percentageAdds,
          powerAfterContractFixed,
          actualPower,
          percentageAdds.length === 0 ? "default" : "battle-input",
        ),
        formulaStep(
          "本系",
          stabMultiplier,
          traitAdjustedPower,
          powerAfterStab,
          "automatic",
        ),
        formulaStep(
          "属性克制",
          defender.types,
          powerAfterStab,
          powerAfterType,
          snapshot.typeChart?.source ?? "builtin-type-chart-v1",
        ),
        formulaStep(
          "攻防等级",
          attackDefenseLevelMultiplier,
          powerAfterType,
          powerAfterLevels,
          "direction-state",
        ),
        ...traitResolution.steps,
        formulaStep(
          "其他威力乘区",
          otherPowerMultiplier,
          powerAfterLevels,
          automaticPanelPower,
          "direction-state",
        ),
        formulaStep(
          "显示威力",
          { method: "floor" },
          automaticPanelPower,
          displayedPower,
          "damage-formula-v1",
        ),
      ];
  const formulaSteps = [
    ...costFormulaSteps(finiteNumber(costResolution.resolvedCost, skill.cost), manualCostInput === undefined ? undefined : effectiveCostInput),
    formulaStep(
      "攻击面板",
      statKeys.attack,
      attacker.panelStats[statKeys.attack],
      mainAttackerStat,
      "panel-stat",
    ),
    ...(damageType.source ? [formulaStep(damageType.source + "·伤害系别", skill.type,
      skill.type, damageType.type, "trait")] : []),
    ...(webPierces ? [formulaStep("结网·无视系别抵抗", damageType.type,
      resolvedTypeMultiplier, typeMultiplier, "skill")] : []),
    ...powerFormulaSteps,
    ...(manualHitCount !== undefined && !fixedHitCount ? [
      formulaStep("手动连击", manualHitCount, powerResolution.hitCount ?? getDefaultHitCount(skill), baseHitCount, "manual-override"),
    ] : []),
    ...traitHitCount.steps,
    ...fixedHitCountSteps,
    formulaStep(
      "等级系数与攻防比",
      {
        level,
        coefficient: mainDamage.coefficient,
        attackerStat: mainAttackerStat,
        calculationPower,
        damageReductionMultiplier,
        defenderDefense: mainDefenderDefense,
        displayedPower,
        roundedNumerator: mainDamage.numerator,
        unroundedNumerator: mainDamage.unroundedNumerator,
        unroundedOneHit: mainDamage.unroundedOneHit,
      },
      mainDamage.unroundedNumerator,
      mainDamage.oneHit,
      "damage-formula-v1",
    ),
    formulaStep(
      "减伤、连击与最终倍率",
      {
        damageReductionMultiplier,
        hitCount: normalizeDamageHitCount(hitCount),
        finalDamageMultiplier,
        oneHitAfterFinal: mainDamage.finalOneHit,
        ...(guard ? { hitDamages, hitReductionMultipliers: guard.hitReductionMultipliers } : {}),
      },
      mainDamage.oneHit,
      mainDamage.total,
      "damage-formula-v1",
    ),
    formulaStep(
      "星陨追加伤害",
      {
        stacks: starfallStacks,
        power: additionalDamage.power,
        typeMultiplier: additionalDamage.typeMultiplier,
        hitFormula: additionalDamage.hitFormula,
      },
      mainDamage.total,
      additionalDamage.total,
      "reviewed-rule:starfall-v1",
    ),
    ...(reassemblyMultiplier > 0
      ? [
          formulaStep(
            "重组追加伤害",
            {
              multiplier: reassemblyMultiplier,
              basePower: reassemblyPower,
              excludesRain: rainPowerPercentAdd !== 0,
              stab: reassemblyStab,
              hitFormula: reassembly.hitFormula,
              power: reassembly.power,
              typeMultiplier: reassembly.typeMultiplier,
            },
            mainDamage.total + additionalDamage.total,
            reassembly.total,
            "reviewed-rule:reassembly-v1",
          ),
        ]
      : []),
    ...(roar ? [formulaStep(roar.name + "追加冰系物伤", roar, mainDamage.total, roar.damage, "reviewed-trait:s6-tiger")] : []),
    ...(clownTrick.active
      ? [
          formulaStep(
            "戏耍特性伤害",
            {
              actualHealing: clownTrick.actualHealing,
              lifestealPercent: clownTrick.lifestealPercent,
              missingHp: clownTrick.missingHp,
              requestedHealing: clownTrick.requestedHealing,
            },
            mainDamage.total + additionalDamage.total,
            clownTrick.damage,
            "reviewed-trait:clown-trick-v1",
          ),
        ]
      : []),
    ...(baronGreed.active
      ? [
          formulaStep(
            "贪得无厌溢出回复",
            {
              hitDamages: baronGreed.hitDamages,
              lifestealPercent: baronGreed.effectiveLifestealPercent,
              missingHp: baronGreed.missingHp,
              overflowHealing: baronGreed.overflowHealing,
              requestedHealing: baronGreed.requestedHealing,
            },
            mainDamage.total,
            baronGreed.attackLevelStageAdd,
            "reviewed-trait:baron-greed-v2",
          ),
        ]
      : []),
  ];
  const sources = [
    skill.provenance,
    powerResolution.ruleSource ?? costResolution.ruleSource,
    snapshot.typeChart?.source,
    ...traitResolution.sources,
    ...traitHitCount.sources,
    ...(fixedHitCount?.sources ?? []),
    ...(attackerBloodline.active || defenderBloodline.active
      ? ["reviewed-trait:beast-flower-bloodline-v1"]
      : []),
    ...(attackerContract.active || defenderContract.active
      ? ["reviewed-trait:contract-shape-v1"]
      : []),
    ...(clownTrick.active ? ["reviewed-trait:clown-trick-v1"] : []),
    ...(roar ? ["reviewed-trait:s6-tiger"] : []),
    ...(baronGreed.active ? ["reviewed-trait:baron-greed-v2"] : []),
  ].filter(Boolean);

  const attackStageFor = (category) => attackStageForCategory(category);
  const combatPanel = {
    attacker: {
      ...baseCombatPanel.attacker,
      magicalAttack: Math.floor(
        abilityAdjustedStat(
          currentPanel.magicalAttack,
          attackStageFor("magical"),
        ),
      ),
      physicalAttack: Math.floor(
        abilityAdjustedStat(
          currentPanel.physicalAttack,
          attackStageFor("physical"),
        ),
      ),
      speed: context.attackerSpeed,
    },
    defender: {
      ...baseCombatPanel.defender,
      magicalDefense: Math.floor(
        abilityAdjustedStat(
          defender.panelStats.magicalDefense,
          defenseStageFor("magical"),
        ),
      ),
      physicalDefense: Math.floor(
        abilityAdjustedStat(
          defender.panelStats.physicalDefense,
          defenseStageFor("physical"),
        ),
      ),
      speed: context.defenderSpeed,
    },
  };

  let usageSummary;
  if (skill.name === "折射") {
    const usage = directionOverrides.refractionUsage;
    const skillsById = Object.fromEntries(snapshot.skills.map((item) => [item.id, item]));
    usageSummary = {
      count: usage?.count ?? 0,
      powerGain: usage?.powerGain ?? 0,
      hitCountGain: usage?.hitCountGain ?? 0,
      scope: "persistent",
      sources: usage?.sources ?? [],
      nextHint: buildRefractionHint({
        selectedSkill: skill,
        carriedSkills: (attacker.skills?.four ?? []).map((candidate) => resolveSkillEntity(candidate, skillsById)),
        sproutStacks: sourceMarks?.positive?.id === "sprout" ? sourceMarks.positive.stacks : 0,
      }),
      historyIncomplete: usage?.historyIncomplete ?? Boolean(
        directionOverrides.fixedPowerAdd || directionOverrides.hitCountAdd ||
          directionOverrides.refractionStatuses?.length,
      ),
    };
  } else if (getSkillEffectInputs(skill).some(({ contextKey }) => contextKey === "skillUseCount")) {
    // 复用同一规则的零次结果作基准，保留分支、触发条件和最终连击上限。
    const usageContext = projectTriggerContext(context, getSkillEffectInputs(skill));
    const baseline = resolveSkillPower(skill, { ...usageContext, skillUseCount: 0 });
    if (Number.isFinite(baseline.value) && Number.isFinite(powerResolution.value)) {
      usageSummary = {
        count: Math.max(0, Math.floor(Number(usageContext.skillUseCount) || 0)),
        powerGain: staticPowerOverride || usesLockedPower ? 0 : powerResolution.value - baseline.value,
        hitCountGain: fixedHitCount ? 0 : hitCount - resolveHitCount(
          baseline.hitCount ?? baseHitCount, automaticHitCountAdd,
        ),
        scope: "skill",
        ruleSteps: (powerResolution.steps ?? []).map(({ label, before, after }) => ({ label, before, after })),
      };
    }
  }

  if (usageSummary) {
    usageSummary.hitCountLimit = Number.isFinite(hitCountMaximum) ? hitCountMaximum : null;
    usageSummary.hitCountCapped = declaredHitCount && !fixedHitCount && hitCount >= hitCountMaximum;
    usageSummary.hitCountEligible = declaredHitCount && !fixedHitCount;
    usageSummary.manualPower = Boolean(staticPowerOverride || powerOverride.mode === "panel");
    const signed = (value) => `${value > 0 ? "+" : ""}${Number(value.toFixed(2))}`;
    const currentEffects = [];
    const add = (label, value, unit = "") => {
      if (Number.isFinite(value) && Number(value.toFixed(2)) !== 0) currentEffects.push(`${label} ${signed(value)}${unit}`);
    };
    if (powerOverride.mode === "panel") {
      currentEffects.push(`显示威力 ${normalizedPower(panelPower)}（手动）`);
    } else {
      if (staticPowerOverride) currentEffects.push(`静态威力 ${staticPower}（手动）`);
      else add("静态威力", staticPower - powerResolution.value + (usageSummary.scope === "skill" ? usageSummary.powerGain : 0));
      add("附加威力", actualPower - staticPower);
      add(resolvedSkillCategory === "magical" ? "魔攻" : "物攻", clampAbilityStage(totalAttackLevelStage), " 层");
      add(resolvedSkillCategory === "magical" ? "敌方魔防" : "敌方物防", clampAbilityStage(totalDefenseLevelStage), " 层");
      if (rainPowerPercentAdd !== 0) currentEffects.push("雨天 威力 +75%");
    }
    add("速度", context.attackerSpeed - Number(attacker.panelStats.speed));
    if (refractionEnergyReduction(directionOverrides) > 0) currentEffects.push(`全技能能耗 -${refractionEnergyReduction(directionOverrides)}`);
    add("敌方速度", context.defenderSpeed - Number(defender.panelStats.speed));
    const manualHits = finiteNumber(manualHitCount, details.hitCount, mode === "single" ? direction.hitCount : undefined);
    if (!fixedHitCount && (manualHitCount !== undefined || powerResolution.hitCount === undefined && manualHits !== undefined && manualHits !== getDefaultHitCount(skill))) currentEffects.push(`最终连击 ${hitCount}（手动）`);
    else add("连击", hitCount - getDefaultHitCount(skill));
    usageSummary.currentEffects = currentEffects;
    const recordedCounts = new Map();
    for (const { label, type } of directionOverrides.refractionStatuses ?? []) {
      if (type === "水") continue;
      recordedCounts.set(label, (recordedCounts.get(label) ?? 0) + 1);
    }
    usageSummary.recordedEffects = [...recordedCounts].map(([label, count]) => `${label}${count > 1 ? ` ×${count}次` : ""}`);
  }
  const namedGain = (name, amount, kind = "trait", count = 0) => amount
    ? [{ kind, id: name, name, amount, count }] : [];
  const stateGains = (field, value, overridden = false) => overridden
    ? namedGain("手动", value, "manual")
    : gainSourcesFor(directionOverrides, field, value);
  const traitGains = (field, neutral = 0) => (traitResolution.contributions ?? [])
    .filter(({ values }) => Number.isFinite(values[field]) && values[field] !== neutral)
    .map(({ source, values }) => ({ ...source, amount: values[field] - neutral }));
  const scopedPercent = asMultiplierList(directionOverrides.skillPowerPercentAddsBySlot?.[skillPosition]).reduce((sum, value) => sum + Number(value || 0), 0);
  const staticPercentSources = [
    ...stateGains(`skillPowerPercentAddsBySlot.${skillPosition}`, scopedPercent),
    ...stateGains(`skillPowerPercentAddsByType.${skill.type}`, typeStatusPercent),
    ...namedGain("淬火", quenchPercent, "skill"),
    ...namedGain("下劈", chopPercent, "skill"),
    ...namedGain(skill.name, skillPercentageAdds.reduce((sum, value) => sum + value, 0), "skill"),
  ];
  const extraStatusPercent = statusPercentageAdds.reduce((sum, value) => sum + value, 0) - scopedPercent - typeStatusPercent - quenchPercent - chopPercent;
  staticPercentSources.push(...namedGain("未记录", extraStatusPercent, "unknown"));
  const gainSources = {
    fixed: panelPowerOverride || staticPowerOverride ? [] : [
      ...stateGains("fixedPowerAdd", baseFixedPowerAdd, slotOverrides.fixedPowerAdd !== undefined || details.fixedPowerAdd !== undefined),
      ...stateGains(`fixedPowerAddsBySlot.${skillPosition}`, scopedFixedPowerAdd),
      ...namedGain("下劈", chopFixed, "skill"),
    ],
    staticPercent: panelPowerOverride || staticPowerOverride ? [] : staticPercentSources,
    powerPercent: panelPowerOverride ? [] : [
      ...traitGains("powerPercentAdd"),
      ...(tiger && sourceMarkEffects.momentumPowerPercent ? namedGain("蓄势", sourceMarkEffects.momentumPowerPercent / 100, "mark") : []),
      ...namedGain("雨天", rainPowerPercentAdd, "weather"),
    ],
    traitFixed: panelPowerOverride || usesLockedPower ? [] : [
      ...traitGains("fixedPowerAdd"),
      ...namedGain(attackerBloodline.label, bloodlineFixedPowerAdd),
      ...namedGain(attackerContract.label, contractFixedPowerAdd),
    ],
    attack: panelPowerOverride ? [] : limitGainSources([
      ...stateGains("attackLevelStage", attackLevelStage ?? 0, slotOverrides.attackLevelStage !== undefined),
      ...stateGains(`${categoryKey}AttackLevelStageAdd`, categoryAttackLevelStageAdd,
        slotOverrides[`${categoryKey}AttackLevelStageAdd`] !== undefined),
      ...traitGains("attackLevelBonus"),
      ...namedGain(attackerBloodline.label || defenderBloodline.label || "血脉", bloodlineAttackLevelBonus),
      ...namedGain(attackerContract.label || defenderContract.label || "契约形态", contractAttackLevelBonus),
    ], -99, 99),
    defense: panelPowerOverride ? [] : limitGainSources([
      ...stateGains("defenseLevelStage", defenseLevelStage ?? 0, slotOverrides.defenseLevelStage !== undefined),
      ...stateGains("magicalDefenseLevelStageAdd", categoryDefenseLevelStageAdd),
      ...traitGains("defenseLevelBonus"),
      ...namedGain(defenderBloodline.label || attackerBloodline.label || "血脉", bloodlineDefenseLevelBonus),
      ...namedGain(defenderContract.label || attackerContract.label || "契约形态", contractDefenseLevelBonus),
    ], -99, 99),
    hits: fixedHitCount ? namedGain(fixedHitCount.traitName, hitCount - getDefaultHitCount(skill)) : limitGainSources([
      ...stateGains("hitCountAdd", persistentHitCountAdd),
      ...traitHitCount.steps.flatMap((step) => namedGain(step.label, step.after - step.before)),
      ...namedGain(attackerBloodline.label || defenderBloodline.label || "血脉", bloodlineHitCountAdd),
      ...namedGain(attackerContract.label || defenderContract.label || "契约形态", contractHitCountAdd),
    ], 1 - baseHitCount, Math.max(0, hitCountMaximum - baseHitCount)),
    hitPercent: !fixedHitCount && hitCount !== Math.min(hitCountMaximum, Math.max(1, baseHitCount + automaticHitCountAdd))
      ? stateGains("hitCountPercentAdd", persistentHitCountPercentAdd) : [],
    reduction: traitGains("damageReductionMultiplier", 1),
    final: traitGains("finalDamageMultiplier", 1),
    condition: !panelPowerOverride && !staticPowerOverride && !usesLockedPower
      ? namedGain(skill.name, powerResolution.value - Number(skill.basePower || 0), "skill", usageSummary?.scope === "skill" ? usageSummary.count : 0) : [],
    weather: [],
    manual: panelPowerOverride || staticPowerOverride ? namedGain("手动", 1, "manual") : [],
  };
  return {
    gainSources,
    traitContributions: traitResolution.contributions ?? [],
    automaticHitCount: fixedHitCount?.hitCount ?? resolveHitCount(powerResolution.hitCount ?? getDefaultHitCount(skill), automaticHitCountAdd),
    ...(positionInputs.length > 0 ? { inputs: positionInputs } : {}),
    ...linkedInputs,
    gainSummary: summarizeGains(gainSources),
    ...(usageSummary ? { usageSummary } : {}),
    skillId: skill.id,
    skillName: skill.name,
    resolvedPower: randomPanel ? undefined : powerResolution.value,
    staticPower: randomPanel ? undefined : staticPower,
    staticPowerPercentAdds: staticPowerOverride
      ? []
      : [...skillPercentageAdds, ...statusPercentageAdds],
    staticPowerSourceAdds: staticPowerOverride
      ? { inheritedBurst: 0, mark: 0 }
      : {
          inheritedBurst: inheritedBurstFixedPowerAdd,
          mark: inheritedChargeFixedPowerAdd,
        },
    actualPower: randomPanel ? undefined : actualPower,
    displayPower: panelPower,
    panelPower,
    powerSource: powerOverride.source,
    donationPoisonStacks: powerResolution.donationPoisonStacks,
    ...(effectiveCostInput !== undefined ? { effectiveCostInput, manualCostOverride: manualCostInput !== undefined } : {}),
    skillCost: resolvedCost,
    ...(manualCostInput === undefined && sandstormReduction(finiteNumber(powerResolution.resolvedCost, costResolution.resolvedCost, skill.cost)) > 0
      ? { sandstormCostReduction: sandstormReduction(finiteNumber(powerResolution.resolvedCost, costResolution.resolvedCost, skill.cost)) } : {}),
    skillPower: randomPanel ? undefined : actualPower,
    effectivePower: panelPower,
    automaticHitCountAdd,
    hitCount: normalizeDamageHitCount(hitCount),
    hitDamages,
    ...(guard ? { hitReductionMultipliers: guard.hitReductionMultipliers } : {}),
    totalDamage,
    mainDamage: mainDamage.total,
    damageReductionMultiplier,
    additionalDamage: additionalDamage.total,
    reassemblyDamage: reassembly.total,
    traitDamage: clownTrick.damage + (roar?.damage ?? 0),
    combatPanel,
    markSettlements,
    traitSettlements,
    postAttackEffects: baronGreed.active
      ? {
          attackLevelStageAdd: baronGreed.attackLevelStageAdd,
          selfCurrentHpAfterSettlement:
            baronGreed.currentHpAfterSettlement,
          selfDamageAfterHealing: baronGreed.selfDamageAfterHealing,
          source: "贪得无厌",
        }
      : undefined,
    hpPercent,
    lethal: currentHp <= totalDamage,
    status: "exact",
    formulaSteps,
    sources,
    typeLabel: damageType.type,
    typeMultiplier,
    warnings: traitResolution.warnings,
  };
}
