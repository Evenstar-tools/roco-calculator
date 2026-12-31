import { resolveAction, startRound, roundDriveTotal, isSlotUsable } from "./transmission.js";
export function initialRound(slots) {
  return { slots, round: 0, cooldown: null, drive: 0, log: [] };
}
export function available(state, index, trait) {
  return isSlotUsable(trait, index) && !(["有求必应", "一意孤行"].includes(trait) && state.cooldown === state.slots[index]?.id);
}
export function advanceRound(state, selected, trait, branch) {
  if (state.round && selected >= 0 && !available(state, selected, trait)) return { issue: "此技能当前不可用" };
  const action = state.round ? resolveAction(state.slots, selected, trait, branch) : null;
  if (action?.issue) return action;
  const result = startRound(action?.slots ?? state.slots, trait, action?.bonusLayers);
  if (result.issue) return result;
  const round = state.round + 1;
  const record = {
    round, label: action?.label, sources: result.sources,
    steps: [...(action?.steps ?? []), ...result.steps].map(step => step.slots.map(s => s.name)),
    slots: result.slots.map(s => s.name),
  };
  return {
    round, slots: result.slots, cooldown: action && selected >= 0 ? state.slots[selected].id : null,
    drive: state.drive + roundDriveTotal(result.sources), log: [record, ...state.log],
  };
}
