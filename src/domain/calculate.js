import { usedReassembly, withoutReassembly } from "./marks.js";
import { withS6BossSkills } from "./battle-form.js";
import { isTigerTrait } from "./s6-tiger.js";
import { firstActionTraits, flashFor, shieldedDirection } from "./s6-turn.js";
import { projectTriggerContext } from "./trigger-controls.js";
import { getSkillEffectInputs } from "./skill-effects.js";
import { getSkillStatusEffect } from "./skill-status-effects.js";
import { applyBattleActivation } from "../state/battle-activation.js";
import { mergeSkillUses } from "./skill-result/results.js";
import { RULES_VERSION } from "./constants.js";
import { getSnapshotIndexes } from "./snapshot-indexes.js";
import { s6Response } from "./s6-card-traits.js";
import { projectS6Sting } from "./s6-buffs.js";
import {
  calculateDirection,
  selectedAttackForCounter,
  withListenBridgeCounters,
} from "./skill-result/direction.js";
import { carriedSkillTotalCost, resolveCombatant, resolveSkillEntity, skillEntriesForMode } from "./skill-result/loadout.js";
import { finiteNumber } from "./skill-result/numeric.js";
import { attachSkillGainSummaries } from "./skill-gain-summary.js";
import { assertCalculationEnvironment } from "./server-environment.js";

const repeatSkills = new Set(["双联脉冲", "感电", "雷暴"]);

export function calculateMatchup(snapshot, battleInput) {
  assertCalculationEnvironment(snapshot, battleInput);
  return calculatePass(snapshot, withS6BossSkills(snapshot, battleInput), true);
}

// 各招从同一局面试算，追加施放只做单次计算，避免再次追加。
function calculatePass(snapshot, battleInput, allowRepeats) {
  const mode = battleInput.mode === "four" ? "four" : "single";
  const sides = battleInput.sides ?? {
    attacker: battleInput.attacker,
    defender: battleInput.defender,
  };
  const rawDirections = battleInput.directions ?? {
    forward: battleInput.forward,
    reverse: battleInput.reverse,
  };
  const directions = snapshot.meta?.seasonId === "S6" ? {
    forward: shieldedDirection(rawDirections.forward, sides.defender),
    reverse: shieldedDirection(rawDirections.reverse, sides.attacker),
  } : rawDirections;
  const indexes = getSnapshotIndexes(snapshot);
  const attacker = resolveCombatant(
    snapshot,
    sides.attacker,
    mode,
    indexes,
    directions.forward?.overrides,
    directions.forward?.context,
  );
  const defender = resolveCombatant(
    snapshot,
    sides.defender,
    mode,
    indexes,
    directions.reverse?.overrides,
    directions.reverse?.context,
  );
  for (const [owner, opponent, side, direction] of [
    [attacker, defender, sides.attacker, directions.forward],
    [defender, attacker, sides.defender, directions.reverse],
  ]) {
    if (snapshot.meta?.seasonId === "S6") {
      const index = mode === "four" ? direction?.selectedSkillIndex ?? 0 : 0;
      const entry = skillEntriesForMode(side, mode)[index];
      owner.selectedAction = resolveSkillEntity(entry, indexes.skills);
      if (owner.selectedAction?.name === "追债") owner.s6ActionContext = { ...direction.context, ...entry?.context };
      const response = s6Response(owner.traits, direction?.context);
      if (response?.ready) owner.s6NextAction = response.name;
      if (owner.traits.some(trait => trait.name === "飞身刺")) {
        const incoming = owner === attacker ? directions.reverse : directions.forward;
        owner.s6Sting = projectS6Sting(direction?.overrides, incoming?.overrides, owner.s6Turn);
      }
    }
    // An on-field Ice Seal applies to the opponent, including zero-cost skills.
    // Recompute per slot before reductions so empty slots and unknown costs stay intact.
    owner.skillCostIncrease = opponent.traits.some(trait => trait.name === "冰封") ? 1 : 0;
    const options = { costIncrease: owner.skillCostIncrease, directionContext: direction?.context };
    // 冰晶坠先加费，再触发虎啸。逐格重新算，固定费用和未知费用仍遵循各自的规则。
    if (snapshot.meta?.seasonId === "S6" && opponent.traits.some(isTigerTrait)) {
      owner.afterIceCost = carriedSkillTotalCost(owner, mode, indexes.skills, direction?.overrides,
        { ...options, requireKnown: true, costIncrease: owner.skillCostIncrease + 1 });
    }
    if (!owner.skillCostIncrease) continue;
    owner.totalSkillCost = carriedSkillTotalCost(owner, mode, indexes.skills, direction?.overrides, options);
    owner.confirmedTotalSkillCost = carriedSkillTotalCost(owner, mode, indexes.skills, direction?.overrides, { ...options, requireKnown: true });
  }
  // A legacy global level changes the damage coefficient only. Explicit owner
  // levels also generate that owner's panel in resolveCombatant.
  const legacyLevel = finiteNumber(battleInput.level) ?? 60;
  const forwardLevel = sides.attacker.level == null ? legacyLevel : attacker.level;
  const reverseLevel = sides.defender.level == null ? legacyLevel : defender.level;
  const marks = battleInput.marks ?? null;
  const baseForward = calculateDirection({
    snapshot,
    mode,
    direction: directions.forward ?? {},
    attackerSide: sides.attacker,
    attacker,
    attackerDefenseLevelStage: finiteNumber(
      directions.reverse?.overrides?.defenseLevelStage,
      directions.reverse?.defenseLevelStage,
    ),
    attackerCurrentHp: directions.reverse?.currentHp,
    attackerHpPercent: directions.reverse?.context?.currentHpPercent,
    defender,
    defenderCurrentHp: directions.forward?.currentHp,
    defenderHpPercent: directions.forward?.context?.currentHpPercent,
    skillsById: indexes.skills,
    level: forwardLevel,
    sourceMarks: marks?.attacker,
    sourceSide: "attacker",
    targetMarks: marks?.defender,
    targetSide: "defender",
  });
  const baseReverse = calculateDirection({
    snapshot,
    mode,
    direction: directions.reverse ?? {},
    attackerSide: sides.defender,
    attacker: defender,
    attackerDefenseLevelStage: finiteNumber(
      directions.forward?.overrides?.defenseLevelStage,
      directions.forward?.defenseLevelStage,
    ),
    attackerCurrentHp: directions.forward?.currentHp,
    attackerHpPercent: directions.forward?.context?.currentHpPercent,
    defender: attacker,
    defenderCurrentHp: directions.reverse?.currentHp,
    defenderHpPercent: directions.reverse?.context?.currentHpPercent,
    skillsById: indexes.skills,
    level: reverseLevel,
    sourceMarks: marks?.defender,
    sourceSide: "defender",
    targetMarks: marks?.attacker,
    targetSide: "attacker",
  });

  const forwardSourceAttack = mode === "four" ? selectedAttackForCounter({
    direction: directions.forward ?? {},
    directionResult: baseForward,
    side: sides.attacker,
    skillsById: indexes.skills,
  }) : null;
  const reverseSourceAttack = mode === "four" ? selectedAttackForCounter({
    direction: directions.reverse ?? {},
    directionResult: baseReverse,
    side: sides.defender,
    skillsById: indexes.skills,
  }) : null;
  const forward = withListenBridgeCounters({
    snapshot,
    direction: directions.forward ?? {},
    directionResult: baseForward,
    ownerSide: sides.attacker,
    owner: attacker,
    ownerCurrentHp: directions.reverse?.currentHp,
    ownerHpPercent: directions.reverse?.context?.currentHpPercent,
    opponent: defender,
    opponentCurrentHp: directions.forward?.currentHp,
    opponentHpPercent: directions.forward?.context?.currentHpPercent,
    sourceAttack: reverseSourceAttack,
    skillsById: indexes.skills,
    level: forwardLevel,
    sourceMarks: marks?.attacker,
    sourceSide: "attacker",
    targetMarks: marks?.defender,
    targetSide: "defender",
  });
  const reverse = withListenBridgeCounters({
    snapshot,
    direction: directions.reverse ?? {},
    directionResult: baseReverse,
    ownerSide: sides.defender,
    owner: defender,
    ownerCurrentHp: directions.forward?.currentHp,
    ownerHpPercent: directions.forward?.context?.currentHpPercent,
    opponent: attacker,
    opponentCurrentHp: directions.reverse?.currentHp,
    opponentHpPercent: directions.reverse?.context?.currentHpPercent,
    sourceAttack: forwardSourceAttack,
    skillsById: indexes.skills,
    level: reverseLevel,
    sourceMarks: marks?.defender,
    sourceSide: "defender",
    targetMarks: marks?.attacker,
    targetSide: "attacker",
  });

  const calculation = {
    forward: attachSkillGainSummaries(forward, { ...battleInput, directions, marks }, "attacker", snapshot.skills),
    reverse: attachSkillGainSummaries(reverse, { ...battleInput, directions, marks }, "defender", snapshot.skills),
    versions: {
      data: snapshot.meta.id,
      rules: snapshot.meta.rulesVersion ?? RULES_VERSION,
    },
  };
  if (allowRepeats && snapshot.meta?.seasonId === "S6") {
    for (const [side, direction, user, target] of [
      ["attacker", "forward", attacker, defender], ["defender", "reverse", defender, attacker],
    ]) {
      const opening = user.s6Turn?.firstAction && user.traits.some(t => firstActionTraits.includes(t.displayName ?? t.name));
      const ambush = user.traits.some(t => (t.displayName ?? t.name) === "伏击");
      const row = calculation[direction];
      if (!opening && !ambush && !user.s6Turn?.nextExtra && !user.flashEquipped &&
          !row.results.some(r => repeatSkills.has(r.skillName))) continue;
      const settings = directions[direction];
      const currentHp = finiteNumber(settings?.currentHp, target.currentHp, target.panelStats.hp);
      const entries = skillEntriesForMode(sides[side], mode);
      const results = row.results.map((first, skillIndex) => {
        const skill = resolveSkillEntity(entries[skillIndex], indexes.skills);
        if (!skill || !first.skillId) return first;
        const extra = extraUses(user, skill, first, entries[skillIndex], settings, opening, ambush);
        if (!extra) return first;
        const input = { state: battleInput, calculation, snapshot, side, skillMode: mode, skillIndex };
        const casts = projectCasts(input, direction, first, extra.count, user, target, skill);
        if (casts.length < 2) return first;
        if (first.status !== "exact") return { ...first, casts, castLabel: extra.label };
        return {
          ...mergeSkillUses(casts, target, currentHp),
          hitDamages: casts.flatMap(use => use.hitDamages ?? []),
          ...(casts.some(use => use.hitReductionMultipliers) ? {
            hitReductionMultipliers: casts.flatMap(use => use.hitReductionMultipliers ?? [use.damageReductionMultiplier]),
          } : {}),
          casts, castLabel: extra.label,
        };
      });
      const selected = row.results.indexOf(row.selectedResult);
      calculation[direction] = { ...row, results, selectedResult: results[selected] ?? row.selectedResult };
    }
  }
  return calculation;
}

// “使用次数 +1”按来源相加，使用次数和技能本身的连击数分别保留。
function extraUses(user, skill, result, entry, direction, opening, ambush) {
  const sources = [];
  let count = 0;
  function add(name, value = 1) {
    if (!(value > 0)) return;
    count += value;
    sources.push(name);
  }
  if (ambush && result.skillCost === 1) add("伏击");
  if (opening) add("首次行动");
  add("下次出招", user.s6Turn?.nextExtra ?? 0);
  if (flashFor(user, skill) === "双联脉冲") add("灵光一闪");
  if (repeatSkills.has(skill.name)) {
    const context = projectTriggerContext({
      ...direction?.context, ...entry?.context, ...direction?.overrides?.context, ...entry?.overrides?.context,
    }, getSkillEffectInputs(skill));
    if (skill.name === "双联脉冲" && context.burstTriggered) add("迸发");
    if (skill.name === "雷暴" && context.burstTriggered && context.burstSourceDoublePulse) add("双联脉冲");
    if (skill.name === "感电") add("感电", Math.min(99, Math.max(0, Math.floor(Number(context.s6Exits) || 0))));
  }
  return count ? { count, label: sources.join(" + ") } : null;
}

// 普通伤害沿用第一次数值，避免在全精灵承伤排行里重复计算整个对局。
function needsCastProjection(user, target, direction, skill, result) {
  return user.s6Turn?.web || user.s6Turn?.quench || user.s6Turn?.egg || target.s6Turn?.barrel ||
    direction?.overrides?.activeDefenseStatus || target.traits.some(t => t.name === "定向保护" || (t.name === "乌龟塔理论" && t.s6Adjusted)) ||
    result.postAttackEffects || getSkillStatusEffect(skill) || getSkillEffectInputs(skill).some(input =>
      input.contextKey === "skillUseCount" || input.contextKey === "s6ImpactUses");
}

function projectCasts(input, direction, first, count, user, target, skill) {
  const { state, side, skillIndex, snapshot } = input;
  if (first.status !== "exact" || !state.sides?.[side]?.skills?.four || !state.directions ||
      !needsCastProjection(user, target, state.directions[direction], skill, first)) {
    if (!usedReassembly(first)) return Array(count + 1).fill(first);
    // 仅重组发生变化时，重算一次无重组的后续攻击即可，避免按追加次数重复计算全局。
    const marks = { ...state.marks, [side]: withoutReassembly(state.marks[side]) };
    const following = calculatePass(snapshot, { ...state, marks }, false)[direction].results[skillIndex];
    return [first, ...Array(count).fill(following)];
  }
  const casts = [first];
  let current = input;
  for (let i = 0; i < count; i++) {
    const applied = applyBattleActivation({ ...current, preview: true, projectedIndex: i });
    if (!applied.skillUsed) break;
    const calculation = calculatePass(snapshot, applied.state, false);
    const next = calculation[direction].results[skillIndex];
    if (next?.skillId !== first.skillId || next.status !== "exact") break;
    casts.push(next);
    current = { ...input, state: applied.state, calculation };
  }
  return casts;
}
