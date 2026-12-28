import { getSkill } from "../domain/calculator-view-model.js";
import { s6GateIssue } from "../domain/s6-turn.js";
import { resolveSkillStatusActivation } from "../domain/skill-status-effects.js";
import { isDamageSkill as isAttack } from "../domain/wing-extension.js";
import { selectFourSkill, selectSingleSkill } from "./calculator-session.js";

const directionOf = side => side === "attacker" ? "forward" : "reverse";

function slot(state, side, mode, index) {
  const skills = state.sides[side].skills;
  return mode === "single" ? skills.single : skills.four[index];
}

function setSlot(state, side, mode, index, entry) {
  const owner = state.sides[side];
  const skills = { ...owner.skills };
  if (mode === "single") skills.single = entry;
  else skills.four = skills.four.map((item, i) => i === index ? entry : item);
  return { ...state, sides: { ...state.sides, [side]: { ...owner, skills } } };
}

function counterTarget(state, snapshot, side, mode) {
  const other = side === "attacker" ? "defender" : "attacker";
  const direction = directionOf(other);
  const index = mode === "single" ? 0 : state.directions[direction].selectedSkillIndex ?? 0;
  const entry = slot(state, other, mode, index);
  return { side: other, index, entry, skill: getSkill(snapshot, entry) };
}

export function s6DefenseIssue(state, { snapshot, side, skill, skillMode, skillIndex }) {
  if (skill?.name === "硬门" || state.sides[side].s6Turn?.interrupted) {
    const target = counterTarget(state, snapshot, side, skillMode);
    const gate = s6GateIssue(state.sides[side], skill, skillMode, skillIndex, target.skill);
    if (gate) return gate;
  }
  if (skill?.name !== "玻璃珠") return null;
  const context = skillMode === "single" ? state.directions[directionOf(side)].context
    : slot(state, side, skillMode, skillIndex)?.context;
  if (!resolveSkillStatusActivation(skill, context)?.operations?.s6GlassReplace) return null;
  if (!isAttack(counterTarget(state, snapshot, side, skillMode).skill)) {
    return "请先在对方选中被应对的攻击技能";
  }
  return snapshot.skills.some(item => item.name === "透射") ? null : "当前数据缺少透射";
}

export function canUseS6DefenseFollowUp(state, side, skill, mode, index) {
  return isAttack(skill) && (state.sides[side].s6Turn?.web === true ||
    (skill.name === "透射" && Boolean(slot(state, side, mode, index)?.overrides?.s6GlassOriginal)));
}

// 只保存被替换的技能槽。撤回透射不回滚同时发生的生命、增益或其他技能变化。
function changeGlassSlot(state, snapshot, side, mode, index, replacement, original) {
  const entry = slot(state, side, mode, index);
  const direction = directionOf(side);
  const before = state.directions[direction];
  const skillId = replacement.id;
  const single = mode === "single";
  const next = single ? selectSingleSkill(state, { snapshot, side, direction, skillId }).state
    : selectFourSkill(state, { snapshot, side, index, skillId }).state;
  const backup = { entry };
  if (single) {
    // 单技能的临时威力与能耗挂在方向上，不跟随技能记忆。
    const active = next.directions[direction];
    const overrides = { ...active.overrides };
    backup.manual = {};
    for (const key of ["powerOverride", "costOverride"]) {
      if (before.overrides?.[key] != null) backup.manual[key] = before.overrides[key];
      if (original?.manual?.[key] != null) overrides[key] = original.manual[key];
      else delete overrides[key];
    }
    next.directions[direction] = { ...active, overrides };
  }
  if (original) return setSlot(next, side, mode, index, original.entry);
  const selected = slot(next, side, mode, index);
  return setSlot(next, side, mode, index, {
    ...selected, overrides: { ...selected.overrides, s6GlassOriginal: backup },
  });
}

export function applyS6DefenseUse(state, { snapshot, side, skill, skillMode, skillIndex, context }) {
  const owner = state.sides[side];
  if (skill.s6CardRule && skill.name === "硬门") {
    const target = counterTarget(state, snapshot, side, skillMode);
    if (!isAttack(target.skill)) return state;
    const opponent = state.sides[target.side];
    const interrupted = { mode: skillMode, index: target.index, skillId: target.skill.id };
    return { ...state, sides: { ...state.sides, [target.side]: {
      ...opponent, s6Turn: { ...opponent.s6Turn, interrupted },
    } } };
  }
  const counter = ["玻璃珠", "结网"].includes(skill.name)
    ? resolveSkillStatusActivation(skill, context)?.operations : null;
  if (counter?.s6GlassReplace) {
    const target = counterTarget(state, snapshot, side, skillMode);
    const beam = snapshot.skills.find(item => item.name === "透射");
    if (!beam || !isAttack(target.skill) || target.skill.id === beam.id) return state;
    return changeGlassSlot(state, snapshot, target.side, skillMode, target.index, beam);
  }
  let next = state;
  if (counter?.s6WebIgnoreResistance || (isAttack(skill) && owner.s6Turn?.web)) {
    const s6Turn = { ...owner.s6Turn, web: Boolean(counter?.s6WebIgnoreResistance) };
    next = { ...state, sides: { ...state.sides, [side]: { ...owner, s6Turn } } };
  }
  if (skill.name !== "透射") return next;
  const original = slot(next, side, skillMode, skillIndex)?.overrides?.s6GlassOriginal;
  const restored = getSkill(snapshot, original?.entry);
  if (!isAttack(restored) || restored.id === skill.id) return next;
  return changeGlassSlot(next, snapshot, side, skillMode, skillIndex, restored, original);
}
