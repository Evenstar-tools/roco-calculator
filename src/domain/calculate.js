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

export function calculateMatchup(snapshot, battleInput) {
  assertCalculationEnvironment(snapshot, battleInput);
  return calculatePass(snapshot, battleInput, true);
}

// 每个候选招式从同一个初始局面试算。第二次只跑基础计算，不再展开伏击。
function calculatePass(snapshot, battleInput, allowAmbush) {
  const mode = battleInput.mode === "four" ? "four" : "single";
  const sides = battleInput.sides ?? {
    attacker: battleInput.attacker,
    defender: battleInput.defender,
  };
  const directions = battleInput.directions ?? {
    forward: battleInput.forward,
    reverse: battleInput.reverse,
  };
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
    if (!owner.skillCostIncrease) continue;
    const options = { costIncrease: owner.skillCostIncrease, directionContext: direction?.context };
    owner.totalSkillCost = carriedSkillTotalCost(side, mode, indexes.skills, direction?.overrides, options);
    owner.confirmedTotalSkillCost = carriedSkillTotalCost(side, mode, indexes.skills, direction?.overrides, { ...options, requireKnown: true });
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
  if (allowAmbush && snapshot.meta?.seasonId === "S6") {
    for (const [side, direction, user, target] of [
      ["attacker", "forward", attacker, defender], ["defender", "reverse", defender, attacker],
    ]) {
      if (!user.traits.some(t => (t.displayName ?? t.name) === "伏击")) continue;
      const row = calculation[direction];
      const currentHp = finiteNumber(directions[direction]?.currentHp, target.currentHp, target.panelStats.hp);
      const results = row.results.map((first, skillIndex) => {
        if (first.skillCost !== 1) return first;
        const skill = indexes.skills[first.skillId];
        const second = first.status === "exact" && battleInput.sides?.[side]?.skills?.four &&
          battleInput.directions && needsAmbushProjection(user, target, directions[direction], skill, first)
          ? projectSecondUse({ state: battleInput, calculation, snapshot, side, skillMode: mode, skillIndex }, direction, first)
          : first;
        const ambush = [first, second];
        if (first.status !== "exact") return { ...first, ambush };
        return {
          ...mergeSkillUses(ambush, target, currentHp),
          hitDamages: ambush.flatMap(use => use.hitDamages ?? []),
          ambush,
        };
      });
      const selected = row.results.indexOf(row.selectedResult);
      calculation[direction] = { ...row, results, selectedResult: results[selected] ?? row.selectedResult };
    }
  }
  return calculation;
}

// 普通伤害沿用第一次数值，避免在全精灵承伤排行里重复计算整个对局。
function needsAmbushProjection(user, target, direction, skill, result) {
  return user.s6Turn?.web || user.s6Turn?.quench || user.s6Turn?.egg || target.s6Turn?.barrel ||
    direction?.overrides?.activeDefenseStatus || target.traits.some(t => t.name === "定向保护") ||
    result.postAttackEffects || getSkillStatusEffect(skill) || getSkillEffectInputs(skill).some(input =>
      input.contextKey === "skillUseCount" || input.contextKey === "s6ImpactUses");
}

function projectSecondUse(input, direction, first) {
  const applied = applyBattleActivation({ ...input, preview: true });
  if (!applied.skillUsed) return first;
  const next = calculatePass(input.snapshot, applied.state, false)[direction].results[input.skillIndex];
  return next?.skillId === first.skillId && next.status === "exact" ? next : first;
}
