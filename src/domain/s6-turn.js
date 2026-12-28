import { projectTriggerContext } from "./trigger-controls.js";
import { skillForSpirit } from "./skill-loadout.js";
import { isDamageSkill } from "./wing-extension.js";

export const fieldShieldPercent = 60;
export const fieldShieldCooldown = "力场护盾 · 本回合防御技能冷却";

// 手动减伤留在原方向上。护盾随施放者计时，只在试算本次受击时乘入。
export function shieldedDirection(direction, target) {
  if (!target?.s6Turn?.fieldShield) return direction;
  return { ...direction, reduction: (direction?.reduction ?? 1) * (1 - fieldShieldPercent / 100) };
}

export function s6GateIssue(user, skill, mode, index, opponentSkill) {
  const stopped = user?.s6Turn?.interrupted;
  if (stopped && stopped.mode === mode && stopped.index === index && stopped.skillId === skill?.id) {
    return "硬门 · 本回合该技能被打断";
  }
  if (skill?.s6CardRule && skill.name === "硬门" && !isDamageSkill(opponentSkill)) {
    return "硬门 · 请先在对方选中被应对的攻击技能";
  }
  return null;
}

export function s6BlockedReason(user, skill, target) {
  if (target?.s6Turn?.leave && isDamageSkill(skill)) return "对方已离场，请先更换对方精灵";
  if (user?.s6Turn?.leave) return "已离场，请更换精灵";
  if (user?.s6Turn?.fieldShield === "next" && skill?.category === "defense") {
    return fieldShieldCooldown;
  }
  if (user?.s6Turn?.ban && skill?.type && !user.types?.includes(skill.type)) {
    return "画地为牢 · 非本系技能禁用，还剩" + user.s6Turn.ban + "回合";
  }
  return null;
}

export const flashChoices = ["超导", "感应起电", "天旋地转", "电弧", "引雷", "双联脉冲"];
export const firstActionTraits = ["噼啪！", "噼啪噼啪！"];

export function flashFor(user, skill) {
  if (user?.flashEquipped === false) return null;
  return skill.type === "光" && ["physical", "magical", "dual"].includes(skill.category) &&
    user?.traits?.some(t => t.name === "灵光一闪") ? user.s6Turn?.flash : null;
}

export function s6CostReduction(user, skill, context, controls) {
  const discount = (user.s6Turn?.discount ?? 0) + (user.s6Turn?.fin ? 3 : 0) + (flashFor(user, skill) === "超导" ? 2 : 0);
  if (!skill.s6CardRule) return discount;
  if (skill.name === "毒液渗透") return discount + (context?.s6PoisonLayers ?? 0);
  const fields = projectTriggerContext(context, controls);
  if (skill.name === "跳水") return discount + Math.max(0, Math.trunc(Number(fields.s6OtherWaterUses) || 0));
  if (skill.name === "巴掌" && fields.attackerMoeActive) return discount + 4;
  if (skill.name === "蹦跶" && fields.attackerDebuffed) return discount + 1;
  return discount;
}

export function s6TrackedCost(skill, context, controls, spiritId) {
  skill = skillForSpirit(skill, spiritId);
  if (skill.id === "skill_preview_s6_full_impact") {
    const { s6ImpactUses } = projectTriggerContext(context, controls);
    return { ...skill, cost: skill.cost + 2 * Math.max(0, Math.trunc(Number(s6ImpactUses) || 0)) };
  }
  if (skill.s6CardRule && skill.name === "怨灵") {
    const energy = projectTriggerContext(context, controls).enemyEnergy;
    return { ...skill, cost: Number.isInteger(energy) ? Math.max(0, energy - 3) : null };
  }
  if (skill.cost != null || !skill.id?.startsWith("skill_preview_s6_")) return skill;
  const input = projectTriggerContext(context, controls).s6BaseCost;
  return Number.isInteger(input) ? { ...skill, cost: input } : skill;
}

export function s6LinkedConditions(user, opponent, memory) {
  const turn = user.s6Turn, other = opponent.s6Turn;
  const linked = { ...memory?.linked };
  if (!memory) {
    if (turn?.moe) linked.attackerMoeActive = true;
    if (other?.moe) linked.enemyMoeActive = true;
    if (turn?.moe || other?.moe) linked.totalMoeStacks = (turn?.moe || 0) + (other?.moe || 0);
  }
  if (Number.isInteger(other?.energy)) linked.enemyEnergy = other.energy;
  if (turn?.donations) linked.teamDonationCount = turn.donations;
  return linked;
}
