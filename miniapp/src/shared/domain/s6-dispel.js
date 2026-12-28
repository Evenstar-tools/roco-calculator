import { createEmptyMarkSlot, normalizeMarkSlot } from "./marks.js";

const choices = [
  ["", "请选择"], ["none", "未驱散"], ["attackLevelStage", "双攻"], ["physicalAttackLevelStageAdd", "物攻"],
  ["magicalAttackLevelStageAdd", "魔攻"], ["defenseLevelStage", "双防"], ["magicalDefenseLevelStageAdd", "魔防"],
  ["attackerSpeedFlat", "速度"], ["fixedPowerAdd", "固定威力"], ["hitCountAdd", "连击数"],
  ["hitCountPercentAdd", "连击比例"], ["lifestealPercent", "吸血"], ["discount", "能耗降低"],
];

function markStacks({ ownerMarks, dispelledMarkStacks }) {
  const recorded = normalizeMarkSlot(ownerMarks?.positive, "positive").stacks +
    normalizeMarkSlot(ownerMarks?.negative, "negative").stacks;
  // For a reconstructed battle a manual total may be supplied in lieu of marks.
  return recorded || Math.min(198, Math.max(0, Math.trunc(Number(dispelledMarkStacks) || 0)));
}

export const s6DispelEffects = {
  飞羽: {
    inputs: [{
      key: "s6Dispel", label: "实际驱散的增益", type: "choice",
      options: choices.map(([value, label]) => ({ value, label })),
    }],
    pendingReason: "请选择实际驱散的增益",
    operations: context => context.s6Dispel ? { s6Dispel: context.s6Dispel, s6DispelConfirmed: true } : {},
  },
  焚尽: {
    ownAttackStat: "physical",
    inputs: [{ key: "dispelledMarkStacks", label: "无印记记录时手填层数", type: "number", min: 0, max: 198, defaultValue: 0 }],
    resolve: context => ({ ownAttack: markStacks(context) * 3 }),
    operations: context => ({ s6ClearMarks: markStacks(context) > 0 }),
    pendingReason: "请先添加印记或填写驱散层数",
  },
};

export function applyS6Dispel(state, { operations, side }) {
  if (operations.s6ClearMarks && state.marks?.[side]) {
    state.marks[side] = { positive: createEmptyMarkSlot(), negative: createEmptyMarkSlot() };
  }
  const key = operations.s6Dispel;
  if (!key || key === "none") return;
  const target = side === "attacker" ? "defender" : "attacker";
  const outgoing = state.directions[side === "attacker" ? "reverse" : "forward"].overrides;
  const incoming = state.directions[side === "attacker" ? "forward" : "reverse"].overrides;
  if (key === "discount") {
    const turn = state.sides[target].s6Turn;
    if (turn) turn.discount = 0;
    if (outgoing.refractionStatuses) {
      outgoing.refractionStatuses = outgoing.refractionStatuses.filter(record => !/^全技能能耗-\d+$/u.test(record.label));
    }
    return;
  }
  // Only clear the selected recorded gain, never a debuff or the user's marks.
  const values = ["defenseLevelStage", "magicalDefenseLevelStageAdd"].includes(key) ? incoming : outgoing;
  if (values[key] > 0) {
    values[key] = 0;
    if (key === "attackerSpeedFlat") incoming.defenderSpeedFlat = 0;
  }
}
