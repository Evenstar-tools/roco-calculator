import { buildCalculatorViewModel, getSkill } from "../shared/domain/calculator-view-model.js";
import { getSkillEffectInputs } from "../shared/domain/skill-effects.js";
import { withS6BossSkills } from "../shared/domain/battle-form.js";
import { skillEntriesForMode } from "../shared/domain/skill-result/loadout.js";
import { applyBattleActivation } from "../shared/state/battle-activation.js";
import { needsS6Action } from "../shared/state/s6-turn.js";
import { canUseS6DefenseFollowUp } from "../shared/state/s6-defense-use.js";
import { applyS5DiscountUse, prepareS5DiscountUse } from "../shared/features/s5-preview/cost-discount-use.js";
import { applyS5EnergyUse, prepareS5EnergyUse } from "../shared/features/s5-preview/energy-use.js";
import { applyMiniappS5Interaction } from "../state/s5-interaction.js";

export function trackedSkill(state, snapshot, side, index) {
  if (snapshot.meta?.seasonId !== "S6") return null;
  const projected = withS6BossSkills(snapshot, state);
  const skill = getSkill(snapshot, skillEntriesForMode(projected.sides[side], state.mode)[index]);
  if (!skill || skill.s5StatusEffectPending) return null;
  return needsS6Action(state, snapshot, side, skill) ||
    canUseS6DefenseFollowUp(state, side, skill, state.mode, index) ? skill : null;
}

// 结果面板和回合按钮共用。返回 null 时沿用原状态操作，打开面板不消耗一次出招。
export function activateTurnSkill({ state, snapshot, action, automatic = false }) {
  if (action.kind !== "skill") return null;
  const { side, slotIndex: index } = action;
  const skill = trackedSkill(state, snapshot, side, index);
  if (!skill) return null;
  if (automatic) return { state };
  const direction = side === "attacker" ? "forward" : "reverse";
  let message;
  const next = applyMiniappS5Interaction(state, snapshot, base => {
    // 反折鳍读取对手已选技能的结算能耗。两侧的结果必须来自同一次计算。
    const { calculation, configurationReady } = buildCalculatorViewModel({ activeDirection: direction, snapshot, state: base });
    const result = calculation?.[direction]?.results?.[index];
    if (!configurationReady || !result) {
      message = "请先选择双方精灵和技能";
      return base;
    }
    const applied = applyBattleActivation({
      calculation, side, skillIndex: index, skillMode: base.mode, snapshot, state: base,
    });
    if (!applied.applied) {
      message = applied.reason;
      return base;
    }
    const energy = applied.state.sides[side].s6Turn?.energy;
    message = [applied.skillUsed ? "本轮已用" + skill.name : skill.name + "已解除",
      applied.skillUsed && getSkillEffectInputs(skill).some(input => input.contextKey === "skillUseCount") && "此前次数不变",
      applied.skillUsed && Number.isInteger(energy) && "剩余 " + energy + " 能量", applied.notice].filter(Boolean).join(" · ");
    if (!applied.skillUsed) return applied.state;
    const args = { snapshot, side, skill, result };
    return applyS5DiscountUse(applyS5EnergyUse(applied.state, prepareS5EnergyUse(base, args)), prepareS5DiscountUse(base, args));
  });
  return { state: next, message };
}
