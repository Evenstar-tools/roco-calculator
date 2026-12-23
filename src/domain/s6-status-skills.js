import { s6PoisonEffects } from "./s6-poison.js";

// S6 官图随机结果由玩家填写。仅在层数合计正确时提交，避免重算或撤回时重新抽取。
function splitLayers(count, keys, resolve) {
  return {
    inputs: keys.map(([key, label]) => ({
      key, label, type: "number", min: 0, max: count, defaultValue: 0,
    })),
    pendingReason: "请按实际随机结果填写，合计 " + count + " 层",
    resolve(context) {
      const layers = keys.map(([key]) => context[key]);
      return layers.reduce((sum, value) => sum + value, 0) === count
        ? resolve(...layers)
        : {};
    },
  };
}

const uncertainty = splitLayers(3, [
  ["s6PowerLayers", "威力层数"],
  ["s6HitLayers", "连击层数"],
  ["s6CostLayers", "减耗层数"],
], (power, hits, cost) => ({
  ownFixedPower: power * 10, ownHitCountAdd: hits, s6Discount: cost,
}));

export const s6NewStatusEffects = {
  画地为牢: { operations: () => ({ s6BanTurns: 3 }) },
  测不准原理: {
    ...uncertainty,
    operations(context) {
      const { s6Discount } = uncertainty.resolve(context);
      return s6Discount ? { s6Discount } : {};
    },
  },
  合劲: {
    ownAttack: 8,
    ownAttackStat: "physical",
    inputs: [{ key: "s6GatherResponded", type: "boolean", label: "上回合应对成功" }],
    operations: context => context.s6GatherResponded ? { ownEnergyGain: 6 } : {},
  },
};

// 本次成功获得萌化，与使用技能前已有萌化分别记录。伤害和使用技能共用同一控件。
export const s6MoeGainInput = { key: "attackerMoeActive", type: "boolean", label: "本次成功获得萌化" };
const attackMoeGain = {
  inputs: [s6MoeGainInput],
  operations: context => context.attackerMoeActive ? { ownMoeLayers: 1 } : { appliedNonDamageStatus: true },
};

// 与 S5 同名同 ID 的配招，只有抢先版才接入回合、能量和萌化结算。
export const s6PresetStatusEffects = {
  ...s6PoisonEffects,
  泡沫幻影: { inputs: [{ key: "defenseCounterSucceeded", type: "boolean", label: "应对攻击成功" }] },
  淬火: {
    inputs: [{ key: "defenseCounterSucceeded", type: "boolean", label: "防御应对成功" }],
    operations: context => ({ s6Quench: context.defenseCounterSucceeded === true }),
  },
  退化: { operations: () => ({ targetMoeLayers: 1 }) },
  反弹: { operations: () => ({ transferMoe: true }) },
  甜心续航: { operations: () => ({ ownMoeLayers: 1, targetMoeLayers: 1, healPercent: 40 }) },
  捧杀: {
    inputs: [{ key: "defenseCounterSucceeded", type: "boolean", label: "应对攻击成功" }],
    requiresCounter: true,
    operations: () => ({ targetMoeLayers: 1 }),
  },
  转圈圈: {
    inputs: [{ key: "enemySwitchedThisTurn", type: "boolean", label: "敌方本回合先手更换精灵" }],
    operations: context => context.enemySwitchedThisTurn ? { targetMoeLayers: 1 } : { appliedNonDamageStatus: true },
  },
  示弱: { ownSpeedFlat: 80, operations: () => ({ ownMoeLayers: 1 }) },
  撒娇: { ownFixedPower: 10, operations: () => ({ ownMoeLayers: 1 }) },
  巴掌: attackMoeGain,
  超级糖果: attackMoeGain,
  赤子之心: {
    inputs: [s6MoeGainInput],
    operations: context => context.attackerMoeActive ? { ownMoeLayers: 1, s6Discount: 2 } : {},
    pendingReason: "请先确认本次成功获得萌化",
  },
  蹦跶: {
    inputs: [{ key: "s6BounceMoe", type: "choice", label: "萌化选择", options: [
      { value: "gain", label: "获得萌化" },
      { value: "clear", label: "解除萌化" },
    ] }],
    operations: context => context.s6BounceMoe === "clear" ? { clearOwnMoe: true } : { ownMoeLayers: 1 },
  },
  离魂术: { operations: () => ({ s6StealEnergy: 2 }) },
  虫茧: { operations: () => ({ healPercent: 20, lifestealPercent: 10 }) },
  信息素: {
    inputs: [{ key: "s6EarthLastTurn", type: "boolean", label: "上回合任一方用过地系技能" }],
    operations: context => ({ s6Donations: context.s6EarthLastTurn ? 4 : 1 }),
  },
  叠加态: splitLayers(16, [
    ["s6AttackLayers", "双攻层数"],
    ["s6DefenseLayers", "双防层数"],
    ["s6SpeedLayers", "速度层数"],
  ], (attack, defense, speed) => ({
    ownAttack: attack, ownDefense: defense, ownSpeedFlat: speed * 10,
  })),
};
