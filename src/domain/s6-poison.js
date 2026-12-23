const statusCounter = { key: "counterStateSucceeded", label: "应对状态成功", type: "boolean" };
const defenseCounter = { key: "counterDefenseSucceeded", label: "应对防御成功", type: "boolean" };

function applyPoison(layers, marks = 0) {
  return {
    targetPoisonLayers: layers,
    ...(marks ? { markApplications: [{ target: "opponent", id: "poison", polarity: "negative", stacks: marks }] } : {}),
  };
}

export const s6PoisonEffects = {
  绝情蛊: {
    inputs: [statusCounter],
    operations: context => context.counterStateSucceeded ? applyPoison(0, 1) : applyPoison(1),
  },
  花香瘴: {
    inputs: [defenseCounter],
    operations: context => context.counterDefenseSucceeded ? applyPoison(0, 2) : applyPoison(2),
  },
  万毒鸩羽: {
    operations: ({ venom }) => venom ? { ...applyPoison(venom.layers, venom.marks), appliedNonDamageStatus: true } : {},
    pendingReason: "请先填写万毒鸩羽的威力",
  },
  剧毒: {
    inputs: [defenseCounter],
    operations: context => applyPoison(context.counterDefenseSucceeded || context.negativeStatusCounterDefense ? 8 : 3),
  },
  毒孢子: { operations: () => applyPoison(5) },
  连续毒针: { operations: c => applyPoison(c.effectiveHitCount ?? 2) },
  坏死: {
    inputs: [
      { key: "enemySwitchedThisTurn", type: "boolean", label: "敌方本回合先手更换精灵" },
      { key: "s6PreviousPoison", type: "number", label: "离场精灵中毒层数", min: 0, max: 99, defaultValue: 0 },
    ],
    operations: c => applyPoison(3 + (c.enemySwitchedThisTurn ? (c.s6PreviousPoison ?? 0) : 0)),
  },
  毒囊: {
    inputs: [statusCounter],
    operations: context => applyPoison(context.counterStateSucceeded || context.negativeStatusCounterState ? 6 : 2),
  },
  毒液渗透: { operations: () => applyPoison(1) },
};

export function isS6PoisonSkill(skill) {
  return skill?.s6CardRule && Object.hasOwn(s6PoisonEffects, skill.name);
}

// 减伤后分别向下取整。消除浮点误差，500 威力减伤 80% 仍够 10 层及 1 个印记。
export function venomFeathers(power, multiplier) {
  if (!Number.isFinite(power)) return null;
  const effective = Number(Math.max(0, power * multiplier).toFixed(10));
  return { layers: Math.floor(effective / 10), marks: Math.floor(effective / 100) };
}

export function poisonCastReady(user, layers) {
  return user?.s6Turn?.poisonApplications >= 2 && layers > 0;
}
