import { usesS3MidseasonRules } from "./season-rules.js";
import { s6MoeGainInput } from "./s6-status-skills.js";
const booleanInput = (key, label, extra = {}) => ({
  defaultValue: false,
  ...extra,
  key,
  label,
  type: "boolean",
});
const numberInput = (key, label, min = 0, max, defaultValue) => ({
  key,
  label,
  min,
  ...(max === undefined ? {} : { max }),
  ...(defaultValue === undefined ? {} : { defaultValue }),
  type: "number",
});

const overchargeCountInput = numberInput("s5OverchargeChargeCount", "聚能次数", 0, undefined, 0);
const [overchargeCountControl] = normalizeTriggerControls([overchargeCountInput], { source: "skill" });
const [legacyOverchargeControl] = normalizeTriggerControls([
  booleanInput("s5OverchargeActivated", "已聚能至少1次"),
], { source: "skill" });

export function readOverchargeCount(context = {}) {
  context ??= {};
  const hasCount = [overchargeCountControl.id, `skill.${overchargeCountControl.contextKey}`, overchargeCountControl.contextKey]
    .some(key => Object.hasOwn(context, key));
  const control = hasCount ? overchargeCountControl : legacyOverchargeControl;
  const value = projectTriggerContext(context, [control])[control.contextKey];
  return hasCount ? value : value === true ? 1 : 0;
}

export const SWEET_TRAP_ENERGY_RANGE = Object.freeze([0, 99]);

const choiceInput = (key, label, options, defaultValue) => ({
  defaultValue,
  key,
  label,
  options,
  type: "choice",
});

const tierPower = (contextKey, label, tiers, defaultValue) => ({
  inputs: [
    choiceInput(
      contextKey,
      label,
      tiers.map(({ label: optionLabel }) => ({
        label: optionLabel,
        value: optionLabel,
      })),
      defaultValue,
    ),
  ],
  ruleId: "tier_power",
  ruleParams: { contextKey, defaultValue, label, tiers },
});
const when = (input, key, equals, defaultValue) => ({
  ...input,
  when: { defaultValue, equals, key },
});

export const THUNDERSTORM_BURST_SOURCES = Object.freeze([
  {
    contextKey: "burstSourceBioelectric",
    description: "携带的电系技能获得迸发：能耗 -2。",
    group: "特性",
    inheritedCostReduction: 2,
    label: "生物电",
  },
  {
    contextKey: "burstSourceCurrentStimulus",
    description: "携带的攻击技能获得迸发：威力 +40。",
    group: "特性",
    inheritedFixedPowerAdd: 40,
    label: "电流刺激",
  },
  {
    contextKey: "burstSourceOverload",
    description: "攻击技能获得迸发：敌方全技能能耗 +1。",
    group: "特性",
    label: "超负荷",
  },
  {
    contextKey: "burstSourceContinuousLoad",
    description: "自身技能的迸发效果延长 1 回合。",
    group: "特性",
    label: "连续负荷",
  },
  {
    contextKey: "burstSourceHeavenSpin",
    description: "本次技能威力 +30。",
    group: "技能",
    inheritedFixedPowerAdd: 30,
    label: "天旋地转",
  },
  {
    contextKey: "burstSourceArc",
    description: "本次技能威力 +40。",
    group: "技能",
    inheritedFixedPowerAdd: 40,
    label: "电弧",
  },
  {
    contextKey: "burstSourceSuperconduct",
    description: "本技能能耗 -2。",
    group: "技能",
    inheritedCostReduction: 2,
    label: "超导",
  },
  {
    contextKey: "burstSourceLightningGuide",
    description: "本次技能威力 +20。",
    group: "技能",
    inheritedFixedPowerAdd: 20,
    label: "引雷",
  },
  {
    contextKey: "burstSourceDoublePulse",
    description: "本技能使用次数 +1。",
    group: "技能",
    label: "双联脉冲",
  },
  {
    contextKey: "burstSourceChargeMark",
    description: "每层蓄电印记使本次技能威力 +10。",
    group: "印记",
    label: "蓄电",
  },
]);

const burstSourceInput = ({ contextKey, description, group, label }) =>
  booleanInput(contextKey, label, {
    burstDescription: description,
    burstGroup: group,
    burstSource: true,
  });

const booleanAdd = (contextKey, label, add, extra = {}) => ({
  inputs: [
    booleanInput(contextKey, label, {
      defaultValue: extra.defaultValue ?? false,
    }),
  ],
  ruleId: "boolean_power_add",
  ruleParams: { add, contextKey, label, ...extra },
});

const counterMultiplier = (multiplier, extra = {}) => ({
  inputs: [booleanInput("counterTriggered", "触发应对")],
  ruleId: "counter_multiplier",
  ruleParams: {
    contextKey: "counterTriggered",
    label: "触发应对",
    multiplier,
    ...extra,
  },
});

const positionAdd = (positions, add) => ({
  inputs: [numberInput("skillPosition", "技能位置", 1, 4)],
  ruleId: "position_power_add",
  ruleParams: { add, contextKey: "skillPosition", positions },
});

const stackAdd = (contextKey, label, perStack, max = 20) => ({
  inputs: [numberInput(contextKey, label, 0, max ?? undefined, 0)],
  ruleId: "stack_scaled",
  ruleParams: { contextKey, defaultValue: 0, label, perStack },
});

const hitCountGrowth = (
  contextKey,
  label,
  baseHitCount,
  perStack,
  max = 20,
  defaultValue = 0,
) => ({
  inputs: [numberInput(contextKey, label, 0, max, defaultValue)],
  ruleId: "hit_count_scaled",
  ruleParams: {
    baseHitCount,
    contextKey,
    defaultValue,
    label,
    perStack,
  },
});

const exponentialGrowth = (
  contextKey,
  label,
  multiplier = 2,
  max = 10,
) => ({
  inputs: [numberInput(contextKey, label, 0, max, 0)],
  ruleId: "exponential_scaled",
  ruleParams: {
    contextKey,
    defaultValue: 0,
    label,
    multiplier,
  },
});

const booleanHitCount = (
  contextKey,
  label,
  baseHitCount,
  options,
) => ({
  inputs: [booleanInput(contextKey, label)],
  ruleId: "boolean_hit_count",
  ruleParams: {
    baseHitCount,
    contextKey,
    label,
    ...options,
  },
});

const thresholdMultiplier = (
  contextKey,
  label,
  threshold,
  multiplier,
  options = {},
) => ({
  inputs: [
    numberInput(
      contextKey,
      label,
      options.min ?? 0,
      options.max,
      options.defaultValue,
    ),
  ],
  ruleId: "threshold_power_multiplier",
  ruleParams: {
    contextKey,
    label,
    multiplier,
    threshold,
    ...options,
  },
});

const thresholdHitCount = (
  contextKey,
  label,
  threshold,
  baseHitCount,
  triggeredHitCount,
  options = {},
) => ({
  inputs: [
    numberInput(
      contextKey,
      label,
      options.min ?? 0,
      options.max,
      options.defaultValue,
    ),
  ],
  ruleId: "threshold_hit_count",
  ruleParams: {
    baseHitCount,
    contextKey,
    label,
    threshold,
    triggeredHitCount,
    ...options,
  },
});

const resonance = "本次触发共鸣";
const regionRules = {
  玫瑰斩: booleanHitCount("counterStateSucceeded", "应对状态成功", 1, { add: 1 }),
  复燃: stackAdd("s6RekindleCount", "此前应对状态成功次数", 50, null),
  复利: booleanAdd("enemyDebuffed", "敌方有减益", 50),
  追债: {
    inputs: [booleanInput("enemyHealed", "敌方本回合回复过生命")],
    ruleId: "boolean_power_multiplier",
    ruleParams: { contextKey: "enemyHealed", multiplier: 3, label: "敌方回复生命" },
  },
  空气弹: { inputs: [], ruleId: "hit_count_scaled", ruleParams: { baseHitCount: 4, perStack: 0, defaultValue: 0 } },
  投石: booleanAdd("s6Scatter", "散射（多个目标）", -30),
  魂飞魄散: booleanAdd("s6Scatter", "散射（多个目标）", -20),
  高能脉冲: booleanHitCount("s6Resonance", resonance, 2, { add: 2 }),
  扫描: booleanAdd("s6Resonance", resonance, 50),
  捕获叶: { ...stackAdd("s6Parasite", "敌方寄生层数", 0.2, 99), ruleId: "s6_parasite" },
};

const REVIEWED_EFFECTS = Object.freeze({
  糖酵解: stackAdd("s6EnergyRestored", "累计回复能量", 15, null),
  嗅迹: stackAdd("s6OtherCheapUses", "其他能耗不超过 1 的技能使用次数", 30, null),
  龙之传承: booleanAdd("enemySwitchedThisTurn", "敌方本回合先手更换精灵", 200),
  火龙卷: booleanHitCount("s6EnemyBurning", "敌方有灼烧", 2, { add: 3 }),
  未竟之念: thresholdMultiplier("enemyEnergy", "敌方能量", 5, 1, { operator: "lt", max: 10, add: 50 }),
  挠场: { inputs: [], ruleId: "hit_count_scaled", ruleParams: { baseHitCount: 2, perStack: 0, defaultValue: 0 } },
  恋恋不舍: booleanAdd("s5LovesickDebuffThresholdReached", "已使敌方获得至少3次减益", 30),
  维管束重构: {
    inputs: [booleanInput("s5VascularHealingThresholdReached", "累计回复生命已达40%")],
    ruleId: "conditional_energy_recovery",
    ruleParams: { contextKey: "s5VascularHealingThresholdReached", energyRecovery: 3 },
  },
  深红龙击: {
    inputs: [numberInput("s5ChargeEntryCount", "累计进入蓄力次数", 0, undefined, 0)],
    ruleId: "count_cost_reduction",
    ruleParams: { contextKey: "s5ChargeEntryCount", label: "蓄力永久减耗", perCount: 2, defaultValue: 0 },
  },
  碎银: {
    inputs: [numberInput("s5EnergySpentBeforeUse", "此前累计消耗能量", 0, undefined, 0)],
    ruleId: "count_cost_reduction",
    ruleParams: { contextKey: "s5EnergySpentBeforeUse", label: "累计耗能永久减耗", threshold: 10, reduction: 5, defaultValue: 0 },
  },
  过充电: {
    inputs: [overchargeCountInput],
    ruleId: "stack_scaled",
    ruleParams: { contextKey: "s5OverchargeChargeCount", label: "聚能次数", perStack: 30, maxStacks: 1, defaultValue: 0 },
  },
  离岸流: {
    inputs: [numberInput("s5WaterSkillUseCount", "此前水系技能次数", 0, undefined, 0)],
    ruleId: "count_cost_reduction",
    ruleParams: { contextKey: "s5WaterSkillUseCount", label: "水系技能永久减耗", threshold: 2, reduction: 3, defaultValue: 0 },
  },
  投毒: {
    inputs: [numberInput("s5PoisonPowerGrowthCount", "前置满足后已生效威力成长次数", 0, undefined, 0)],
    ruleId: "stack_scaled",
    ruleParams: { contextKey: "s5PoisonPowerGrowthCount", label: "已确认投毒威力成长", perStack: 25, defaultValue: 0 },
  },
  灵扰: {
    inputs: [numberInput("s5EnergyTheftHitGrowthCount", "偷能前置满足后已生效连击成长次数", 0, undefined, 0)],
    ruleId: "hit_count_scaled",
    ruleParams: { contextKey: "s5EnergyTheftHitGrowthCount", label: "已确认灵扰连击成长", baseHitCount: 3, perStack: 1, defaultValue: 0 },
  },
  龙之爪牙: {
    inputs: [],
    ruleId: "hit_count_scaled",
    ruleParams: { baseHitCount: 5, perStack: 0, defaultValue: 0 },
  },
  六自由度: {
    ruleId: "adjacent_power_difference",
  },
  钢钻: {
    ruleId: "adjacent_power_average",
  },
  闪击: { ruleId: "speed_difference" },
  鸣沙陷阱: { ruleId: "physical_defense_difference" },
  冰锋横扫: {
    ruleId: "enemy_total_skill_cost_power",
    ruleParams: {
      contextKey: "enemyTotalSkillCost",
      label: "敌方四技能总能耗",
      multiplier: 10,
    },
  },
  愿力冲击: {
    inputs: [
      booleanInput("enemyUsedStatusSkill", "目标本回合使用状态技能"),
    ],
    ruleId: "boolean_power_multiplier",
    ruleParams: {
      contextKey: "enemyUsedStatusSkill",
      label: "目标使用状态技能",
      multiplier: 2.5,
    },
  },
  炙热波动: {
    inputs: [booleanInput("counterTriggered", "触发应对")],
    ruleId: "counter_power_and_burn",
    ruleParams: {
      baseBurnStacks: 4,
      contextKey: "counterTriggered",
      multiplier: 2,
    },
  },
  魔能爆: {
    inputs: [numberInput("energy", "当前能量", 0, undefined, 10)],
    ruleId: "mana_burst",
  },
  吨位压制: tierPower(
    "targetWeightTier",
    "敌方体重挡位",
    [
      { label: "<4", power: 160 },
      { label: "4~13", power: 140 },
      { label: "14~29", power: 120 },
      { label: "30~59", power: 100 },
      { label: "60~119", power: 90 },
      { label: "120+", power: 80 },
    ],
    "30~59",
  ),
  以重制重: tierPower(
    "targetWeightTier",
    "敌方体重挡位",
    [
      { label: "<4", power: 80 },
      { label: "4~13", power: 90 },
      { label: "14~29", power: 100 },
      { label: "30~59", power: 120 },
      { label: "60~119", power: 140 },
      { label: "120+", power: 160 },
    ],
    "30~59",
  ),
  砂糖弹球: tierPower(
    "weightDifferenceTier",
    "双方体重差挡位",
    [
      { label: "0~10", power: 20 },
      { label: "11~20", power: 40 },
      { label: "21~30", power: 60 },
      { label: "31~60", power: 80 },
      { label: "61~100", power: 100 },
      { label: "101+", power: 120 },
    ],
    "31~60",
  ),

  钢铁洪流: positionAdd([1], 90),
  械斗: positionAdd([1], 60),
  离子震荡: positionAdd([3], 40),
  磁暴: positionAdd([1, 3], 30),
  传感器: {
    inputs: [numberInput("skillPosition", "技能位置", 1, 4)],
    ruleId: "position_hit_count",
    ruleParams: { baseHitCount: 2, positions: [1, 3], add: 1 },
  },

  偷袭: counterMultiplier(3),
  突袭: counterMultiplier(3),
  无影脚: counterMultiplier(2),
  爆冲: counterMultiplier(5),
  技巧打击: counterMultiplier(10),
  闪燃: counterMultiplier(4),
  龙卷风: counterMultiplier(1.5),
  虫击: counterMultiplier(2, { ignoreResistanceWhenTriggered: true }),

  怨力打击: {
    inputs: [numberInput("enemySkillPower", "敌方技能威力", 0)],
    ruleId: "enemy_skill_power_multiplier",
    ruleParams: {
      contextKey: "enemySkillPower",
      label: "敌方技能威力",
      multiplier: 3,
    },
  },
  垂死反击: {
    inputs: [numberInput("attackerHpPercent", "自身生命百分比", 0, 100)],
    ruleId: "hp_scaled",
    ruleParams: {
      changePerInterval: 5,
      contextKey: "attackerHpPercent",
      direction: "increase",
      interval: 5,
      label: "自身生命百分比",
    },
  },
  彗星: {
    inputs: [numberInput("attackerHpPercent", "自身生命百分比", 0, 100)],
    ruleId: "hp_scaled",
    ruleParams: {
      changePerInterval: 10,
      contextKey: "attackerHpPercent",
      direction: "decrease",
      interval: 5,
      label: "自身生命百分比",
    },
  },
  筛管奔流: booleanAdd("attackerHpAbove80", "自身生命高于 80%", 75),

  坟场搏击: {
    inputs: [numberInput("enemyEnergy", "敌方能量", 0, 10)],
    ruleId: "energy_percentage_decrease",
    ruleParams: {
      contextKey: "enemyEnergy",
      label: "敌方能量",
      percentPerEnergy: 0.1,
    },
  },
  碎冰冰: stackAdd("enemyFreezeStacks", "敌方冻结层数", 20, 99),
  极寒领域: booleanAdd("enemyFrozen", "敌方已有冻结", 60),
  牵连: stackAdd("enemyExhaustedCount", "敌方力竭精灵数", 30, 6),
  鸩毒: {
    inputs: [
      numberInput("enemyPoisonStacks", "敌方中毒层数", 0, 99),
      booleanInput("counterTriggered", "触发应对"),
    ],
    ruleId: "stack_plus_counter_add",
    ruleParams: {
      contextKey: "enemyPoisonStacks",
      counterKey: "counterTriggered",
      counterPerStack: 40,
      label: "敌方中毒层数",
      perStack: 10,
    },
  },
  燃尽: {
    inputs: [numberInput("defenderHpPercent", "敌方生命百分比", 0, 100)],
    ruleId: "hp_scaled",
    ruleParams: {
      changePerInterval: 5,
      contextKey: "defenderHpPercent",
      direction: "decrease",
      interval: 5,
      label: "敌方生命百分比",
    },
  },
  多维击打: hitCountGrowth(
    "enemyStarfallMarks",
    "敌方星陨印记",
    1,
    1,
    99,
  ),

  超级糖果: booleanAdd("attackerMoeActive", "自身获得萌化", 60),
  幼态延续: booleanAdd("attackerMoeActive", "自身拥有萌化", 60, {
    sproutFixedUnit: true,
  }),
  破罐破摔: booleanAdd("attackerDebuffed", "自身有减益", 60),

  逆袭: {
    inputs: [numberInput("actualSkillCost", "实际能耗", 1, 20)],
    ruleId: "cost_scaled",
    ruleParams: {
      contextKey: "actualSkillCost",
      direction: "increase",
      label: "实际能耗",
      perCost: 50,
    },
  },
  涌泉: {
    inputs: [numberInput("actualSkillCost", "实际能耗", 0, 20)],
    ruleId: "cost_scaled",
    ruleParams: {
      contextKey: "actualSkillCost",
      direction: "decrease",
      label: "实际能耗",
      perCost: 10,
    },
  },
  触底强击: booleanAdd(
    "energyDepletedAfterUse",
    "使用后能量耗尽",
    120,
  ),

  气势一击: booleanAdd("previousCounterSucceeded", "上回合应对成功", 180),
  见招拆招: booleanAdd("previousSkillWasStatus", "上回合使用状态技能", 55),
  当头棒喝: booleanAdd(
    "enemySwitchedThisTurn",
    "敌方本回合换精灵",
    100,
  ),
  草虫冲击: booleanAdd(
    "enemySwitchedThisTurn",
    "敌方本回合换精灵",
    90,
    { ignoreResistanceWhenTriggered: true },
  ),
  天旋地转: booleanAdd("burstTriggered", "触发迸发", 30, {
    defaultValue: true,
  }),
  扇风: {
    inputs: [booleanInput("actedBeforeEnemy", "先于敌方攻击")],
    ruleId: "boolean_power_percent_add",
    ruleParams: {
      add: 0.5,
      contextKey: "actedBeforeEnemy",
      label: "先于敌方攻击",
    },
  },
  色散: {
    inputs: [
      booleanInput("enemyIsMixedBloodline", "目标为混血精灵"),
    ],
    // The bonus stacks additively with light power buffs such as Sunny.
    ruleId: "boolean_power_percent_add",
    ruleParams: {
      add: 0.5,
      contextKey: "enemyIsMixedBloodline",
      label: "混血精灵伤害加成",
    },
  },
  铁蒺藜: {
    inputs: [booleanInput("counterTriggered", "触发应对")],
    ruleId: "boolean_damage_multiplier",
    ruleParams: {
      contextKey: "counterTriggered",
      label: "应对伤害翻倍",
      multiplier: 2,
    },
  },
  电弧: booleanAdd("burstTriggered", "触发迸发", 40, {
    defaultValue: true,
  }),
  引雷: (() => {
    const effect = booleanAdd("burstTriggered", "触发迸发", 20, {
      defaultValue: true,
    });
    return {
      ...effect,
      ruleParams: { ...effect.ruleParams, hitCount: 2 },
    };
  })(),
  雷暴: {
    inputs: [
      booleanInput("burstTriggered", "触发迸发", { defaultValue: true }),
      ...THUNDERSTORM_BURST_SOURCES.map(burstSourceInput),
      {
        ...numberInput("activeBurstKinds", "迸发种类数", 0, 20, 0),
        derivedTrueContextKeys: THUNDERSTORM_BURST_SOURCES.map(
          (source) => source.contextKey,
        ),
      },
    ],
    ruleId: "thunderstorm_burst",
    ruleParams: {
      conditionKey: "burstTriggered",
      contextKey: "activeBurstKinds",
      defaultValue: 0,
      label: "迸发种类数",
      perStack: 10,
      inheritedCostReductions: THUNDERSTORM_BURST_SOURCES.flatMap(
        ({ contextKey, inheritedCostReduction }) =>
          Number.isFinite(inheritedCostReduction)
            ? [{ contextKey, reduction: inheritedCostReduction }]
            : [],
      ),
      inheritedFixedPowerAdds: THUNDERSTORM_BURST_SOURCES.flatMap(
        ({ contextKey, inheritedFixedPowerAdd }) =>
          Number.isFinite(inheritedFixedPowerAdd)
            ? [{ add: inheritedFixedPowerAdd, contextKey }]
            : [],
      ),
      sourceContextKeys: THUNDERSTORM_BURST_SOURCES.map(
        (source) => source.contextKey,
      ),
    },
  },
  超导: {
    inputs: [
      booleanInput("burstTriggered", "触发迸发", { defaultValue: true }),
    ],
    ruleId: "burst_cost_reduction",
    ruleParams: {
      contextKey: "burstTriggered",
      label: "迸发能耗",
      reduction: 2,
    },
  },

  乘胜追击: hitCountGrowth("skillUseCount", "此前使用次数", 1, 1),
  趁火打劫: hitCountGrowth("defeatedEnemyCount", "此前击败次数", 2, 2, 6),
  孢子爆散: hitCountGrowth("skillUseCount", "此前使用次数", 2, 2),
  叠势: hitCountGrowth("counterSuccessCount", "成功应对次数", 2, 2),
  月光合奏: hitCountGrowth("totalMoeStacks", "双方萌化总层数", 1, 1),
  飞断: {
    inputs: [numberInput("teamDonationCount", "己方队伍奉献次数", 0, 20, 0)],
    ruleId: "stack_scaled",
    ruleParams: {
      contextKey: "teamDonationCount",
      defaultValue: 0,
      label: "己方队伍奉献次数",
      legacyBooleanContextKey: "teamDonationActive",
      perStack: 20,
    },
  },
  啃咬: stackAdd("donationPowerCount", "威力奉献层数", 20),
  虫群: {
    inputs: [
      numberInput("donationPowerCount", "威力奉献层数", 0, 20, 0),
      numberInput("donationHitBonus", "连击奉献层数", 0, 20, 0),
      numberInput("donationPoisonCount", "中毒奉献层数", 0, 20, 0),
    ],
    ruleId: "swarm_donations",
  },

  迫近攻击: stackAdd("skillUseCount", "此前使用次数", 45),
  连续爪击: booleanHitCount(
    "counterTriggered",
    "触发应对",
    2,
    { multiplier: 2 },
  ),
  穿膛: thresholdMultiplier(
    "enemyEnergy",
    "敌方能量",
    2,
    5,
    { max: 10, operator: "lte" },
  ),
  能量刃: stackAdd("counterSuccessCount", "成功应对次数", 90),
  埋伏: booleanHitCount(
    "enemySwitchedThisTurn",
    "敌方本回合换精灵",
    3,
    { add: 3 },
  ),
  急中生智: booleanAdd("attackerDebuffed", "自身有减益", 40),
  光能聚集: stackAdd(
    "otherGrassSkillUseCount",
    "其他草系技能使用次数",
    60,
  ),
  甜蜜陷阱: stackAdd(
    "energy",
    "当前能量",
    10,
    SWEET_TRAP_ENERGY_RANGE[1],
  ),
  吹火: stackAdd("skillUseCount", "此前使用次数", 20),
  暖阳: stackAdd("otherFireSkillUseCount", "其他火系技能使用次数", 40),
  流星火雨: stackAdd("defeatedEnemyCount", "此前击败次数", 85, 6),
  山火: exponentialGrowth(
    "otherFireSkillUseCount",
    "其他火系技能使用次数",
  ),
  阳火增辉: exponentialGrowth(
    "defeatedEnemyCount",
    "此前击败次数",
    2,
    6,
  ),
  水波术: stackAdd("growthRoundCount", "已成长回合数", 20),
  叠浪: {
    inputs: [numberInput("actualSkillCost", "实际能耗", 0, 3, 3)],
    ruleId: "cost_scaled",
    ruleParams: {
      contextKey: "actualSkillCost",
      direction: "decrease",
      label: "实际能耗",
      perCost: 10,
    },
  },
  过曝: stackAdd("otherTypeCount", "已使用其他系别数", 30, 17),
  透镜实验: booleanAdd(
    "enemyCarriesLightSkill",
    "选择威力分支且敌方携带光系技能",
    50,
  ),
  齿轮扭矩: {
    inputs: [{
      ...numberInput("positionChangeCount", "位置变化次数", 0, undefined, 0),
      // 保留原控件 ID，移除上限后仍能读取已有队伍和分享中的次数。
      id: "skill.positionChangeCount.30de2dc0",
    }],
    ruleId: "stack_scaled",
    ruleParams: {
      contextKey: "positionChangeCount",
      defaultValue: 0,
      label: "位置变化次数",
      perStack: 15,
    },
  },
  微型斥候: stackAdd(
    "resistedAttackCount",
    "受到抵抗攻击次数",
    20,
  ),
  地陷: counterMultiplier(2),
  滚雪球: counterMultiplier(2),
  雪原狩猎: booleanAdd("blizzardWeather", "当前为暴风雪天气", 50),
  吹炎: counterMultiplier(2),
  绵里藏针: stackAdd(
    "nonAttackPreviousTurnCount",
    "上回合未攻击触发次数",
    20,
  ),
  落雷: stackAdd("entryCount", "此前入场次数", 40),
  过敏原: booleanHitCount(
    "enemyPoisoned",
    "敌方有中毒",
    1,
    { add: 2 },
  ),
  虫群过境: hitCountGrowth(
    "teamDonationCount",
    "己方奉献次数",
    2,
    1,
  ),
  虫鸣: {
    inputs: [{
      ...numberInput("teamBugChantCount", "队伍携带虫鸣数量", 1, undefined, 1),
      drivesHitCount: true,
    }],
    ruleId: "hit_count_scaled",
    ruleParams: {
      baseHitCount: 0,
      contextKey: "teamBugChantCount",
      defaultValue: 1,
      label: "队伍携带虫鸣数量",
      perStack: 1,
    },
  },
  散手: booleanHitCount(
    "counterTriggered",
    "触发应对",
    2,
    { triggeredHitCount: 6 },
  ),
  反击拳: booleanHitCount(
    "actedAfterEnemy",
    "后于敌方攻击",
    2,
    { triggeredHitCount: 3 },
  ),
  回旋踢: {
    inputs: [booleanInput("enemySwitchedThisTurn", "敌方本回合换精灵")],
    ruleId: "boolean_power_multiplier",
    ruleParams: {
      contextKey: "enemySwitchedThisTurn",
      label: "敌方本回合换精灵",
      multiplier: 2,
    },
  },
  疾风刺: booleanHitCount(
    "actedBeforeEnemy",
    "先于敌方攻击",
    1,
    { triggeredHitCount: 3 },
  ),
  远行: stackAdd("actedFirstCount", "此前先手次数", 25),
  拆礼物: booleanAdd("enemyMoeActive", "敌方有萌化", 100),
  背袭: thresholdMultiplier(
    "enemyEnergy",
    "敌方能量",
    0,
    20,
    { max: 10, operator: "eq" },
  ),
  灵光: booleanHitCount(
    "enemySwitchedThisTurn",
    "敌方本回合换精灵",
    3,
    { multiplier: 2 },
  ),
  撕咬: thresholdHitCount(
    "attackerHpPercent",
    "自身生命百分比",
    50,
    3,
    5,
    { defaultValue: 100, max: 100, operator: "lt" },
  ),
  暗突袭: counterMultiplier(2),
  血契: {
    inputs: [
      numberInput(
        "attackerHpPercent",
        "自身生命百分比",
        0,
        100,
        100,
      ),
    ],
    ruleId: "hp_scaled",
    ruleParams: {
      changePerInterval: 15,
      contextKey: "attackerHpPercent",
      defaultValue: 100,
      direction: "increase",
      interval: 10,
      label: "自身生命百分比",
    },
  },
  星痕: booleanAdd("enemyHasMark", "敌方有印记", 40),
  天体吸积: stackAdd("enemyMarkStacks", "敌方印记层数", 20),

  友谊满溢: {
    inputs: [
      choiceInput(
        "friendshipMode",
        "选择效果",
        [
          { label: "威力成长", value: "growth" },
          { label: "应对翻倍", value: "counter" },
        ],
        "growth",
      ),
      numberInput("skillUseCount", "此前使用次数", 0, 20, 0),
      when(
        booleanInput("counterTriggered", "触发应对"),
        "friendshipMode",
        "counter",
        "growth",
      ),
    ],
    ruleId: "friendship_choice",
    ruleParams: {
      choiceKey: "friendshipMode",
      defaultChoice: "growth",
    },
  },
  撒花: {
    inputs: [
      choiceInput(
        "flowerMode",
        "选择效果",
        [
          { label: "生命加威", value: "power" },
          { label: "应对回血", value: "heal" },
        ],
        "power",
      ),
      when(
        numberInput("attackerHpPercent", "自身生命百分比", 0, 100, 100),
        "flowerMode",
        "power",
        "power",
      ),
      when(
        booleanInput("counterTriggered", "触发应对"),
        "flowerMode",
        "heal",
        "power",
      ),
    ],
    ruleId: "flower_choice",
    ruleParams: { choiceKey: "flowerMode", defaultChoice: "power" },
  },
  轮班: {
    inputs: [
      choiceInput(
        "shiftMode",
        "选择效果",
        [
          { label: "1号位加威", value: "power" },
          { label: "额外传动", value: "drive" },
        ],
        "power",
      ),
      when(
        numberInput("skillPosition", "技能位置", 1, 4),
        "shiftMode",
        "power",
        "power",
      ),
    ],
    ruleId: "shift_choice",
    ruleParams: { choiceKey: "shiftMode", defaultChoice: "power" },
  },
  驱赶: {
    inputs: [
      choiceInput(
        "driveOutMode",
        "选择效果",
        [
          { label: "稳定加威", value: "steady" },
          { label: "应对加威", value: "counter" },
        ],
        "steady",
      ),
      when(
        booleanInput("counterTriggered", "触发应对"),
        "driveOutMode",
        "counter",
        "steady",
      ),
    ],
    ruleId: "drive_out_choice",
    ruleParams: {
      choiceKey: "driveOutMode",
      defaultChoice: "steady",
    },
  },
  试飞: {
    inputs: [
      choiceInput(
        "flightMode",
        "选择成长",
        [
          { label: "威力成长", value: "power" },
          { label: "连击成长", value: "hits" },
        ],
        "power",
      ),
      numberInput("skillUseCount", "此前使用次数", 0, 20, 0),
    ],
    ruleId: "test_flight_choice",
    ruleParams: { choiceKey: "flightMode", defaultChoice: "power" },
  },
  灾厄: {
    inputs: [booleanInput("counterTriggered", "触发应对")],
    ruleId: "calamity_target",
  },
  下注: {
    inputs: [
      choiceInput(
        "betMode",
        "选择效果",
        [
          { label: "固定加威", value: "fixed" },
          { label: "低血加威", value: "lowHp" },
        ],
        "fixed",
      ),
      when(
        numberInput("attackerHpPercent", "自身生命百分比", 0, 100, 100),
        "betMode",
        "lowHp",
        "fixed",
      ),
    ],
    ruleId: "bet_choice",
    ruleParams: { choiceKey: "betMode", defaultChoice: "fixed" },
  },
});

const SEASON_ANNOUNCEMENT_REVISION_11_RULE_NAMES = new Set([
  "草虫冲击",
  "流星火雨",
  "雷暴",
  "雪原狩猎",
  "孢子爆散",
  "超导",
]);

const S5_OFFICIAL_VIDEO_RULE_NAMES = new Set([
  "深红龙击", "碎银", "过充电", "离岸流", "投毒", "灵扰", "龙之爪牙", "恋恋不舍", "维管束重构",
]);

function inputsForExplicitRule(ruleId, params = {}) {
  switch (ruleId) {
    case "mana_burst":
      return [numberInput("energy", "当前能量", 0, undefined, 10)];
    case "counter_multiplier":
      return [
        booleanInput(
          params.contextKey ?? "counterTriggered",
          params.label ?? "触发应对",
        ),
      ];
    case "hp_scaled":
      return [
        numberInput(
          params.contextKey ?? "currentHpPercent",
          params.label ?? "当前生命百分比",
          0,
          100,
        ),
      ];
    case "energy_scaled":
      return [
        numberInput(
          params.contextKey ?? "energy",
          params.label ?? "当前能量",
          0,
        ),
      ];
    case "stack_scaled":
      return [
        numberInput(
          params.contextKey ?? "stackCount",
          params.label ?? "当前层数",
          0,
        ),
      ];
    default:
      return [];
  }
}

function s3MidseasonSkillEffect(skill) {
  const original = REVIEWED_EFFECTS[skill.name];
  if (!usesS3MidseasonRules(skill) || !original) return null;
  const params = original.ruleParams ?? {};
  const overrides = {
    草虫冲击: { ruleParams: { ...params, add: 50 } },
    孢子爆散: { ruleParams: { ...params, baseHitCount: 1 } },
    流星火雨: { ruleParams: { ...params, perStack: 75 } },
    雪原狩猎: { ruleId: "boolean_power_percent_add", ruleParams: { ...params, add: 0.5 } },
    超导: { ruleParams: { ...params, reduction: 1 } },
    血契: { ruleParams: { ...params, changePerInterval: 10 } },
  };
  if (skill.name === "雷暴") return {
    ...original,
    inputs: original.inputs.map((input) => input.key === "burstSourceSuperconduct"
      ? { ...input, burstDescription: "本技能能耗 -1。" } : input),
    ruleParams: { ...params, inheritedCostReductions: params.inheritedCostReductions.map((source) =>
      source.contextKey === "burstSourceSuperconduct" ? { ...source, reduction: 1 } : source) },
    source: "adopted-s3-midseason-2026-08-13",
  };
  return overrides[skill.name] ? { ...original, ...overrides[skill.name], source: "adopted-s3-midseason-2026-08-13" } : null;
}

export function getSkillEffectRule(skill) {
  if (!skill) return null;
  if (usesS3MidseasonRules(skill) && S5_OFFICIAL_VIDEO_RULE_NAMES.has(skill.name)) return null;
  if (skill.s6CardRule && Object.hasOwn(regionRules, skill.name)) return {
    ...regionRules[skill.name], source: "s6-region-card",
  };
  const baselineEffect = s3MidseasonSkillEffect(skill);
  if (baselineEffect) return baselineEffect;
  if (skill.ruleId) {
    return {
      inputs:
        REVIEWED_EFFECTS[skill.name]?.inputs ??
        inputsForExplicitRule(skill.ruleId, skill.ruleParams),
      ruleId: skill.ruleId,
      ruleParams: {
        ...(REVIEWED_EFFECTS[skill.name]?.ruleParams ?? {}),
        ...(skill.ruleParams ?? {}),
      },
      source: skill.provenance?.ruleId ?? "snapshot-rule",
    };
  }
  const reviewed = REVIEWED_EFFECTS[skill.name];
  if (skill.s6CardRule && skill.name === "乘胜追击") return {
    ...reviewed, inputs: [numberInput("skillUseCount", "此前使用次数", 0, undefined, 0)],
  };
  if (skill.s6Adjusted && skill.name === "垂死反击") return {
    ...reviewed, ruleParams: { ...reviewed.ruleParams, changePerInterval: 10 },
  };
  if (skill.s6Switch && skill.name === "回旋踢") {
    return booleanAdd("enemySwitchedThisTurn", "敌方本回合先手更换精灵", 80);
  }
  if (!reviewed) return null;
  return {
    ...reviewed,
    inputs: skill.s6Switch ? (reviewed.inputs ?? []).map(input =>
      input.key === "enemySwitchedThisTurn" ? { ...input, label: "敌方本回合先手更换精灵" } : input)
      : reviewed.inputs ?? [],
    ruleParams: reviewed.ruleParams ?? {},
    source: S5_OFFICIAL_VIDEO_RULE_NAMES.has(skill.name)
      ? "official-video:BV1SNxq6REfb:2026-10-31"
      : SEASON_ANNOUNCEMENT_REVISION_11_RULE_NAMES.has(skill.name)
      ? "feishu-doc:season-announcement-revision-11"
      : "reviewed-rule:rock-calculator-and-bwiki-2026-07-24",
  };
}

export function getSkillEffectInputs(skill) {
  const inputs = skill?.s6CardRule && skill.name === "感电" ? [
    numberInput("s6Exits", "离场次数", 0, 99, 0),
  ] : skill?.s6CardRule && skill.name === "双联脉冲" ? [
    booleanInput("burstTriggered", "触发迸发"),
  ] : skill?.s6CardRule && skill.name === "跳水" ? [
    numberInput("s6OtherWaterUses", "其他水系技能使用次数", 0, undefined, 0),
  ] : skill?.s6CardRule && skill.name === "怨灵" ? [
    numberInput("enemyEnergy", "敌方能量", 0, 10),
  ] : skill?.id === "skill_preview_s6_full_impact" ? [
    numberInput("s6ImpactUses", "此前使用次数", 0, undefined, 0),
  ] : skill?.s6CardRule && ["巴掌", "超级糖果"].includes(skill.name) ? [
    s6MoeGainInput,
  ] : skill?.s6CardRule && skill.name === "蹦跶" ? [
    booleanInput("attackerDebuffed", "自身有减益"),
  ] : skill?.s6CardRule && skill.name === "投毒" ? [
    numberInput("s5PoisonPowerGrowthCount", "投毒此前已成长次数", 0, undefined, 0),
  ] : getSkillEffectRule(skill)?.inputs ?? [];
  const pendingCost = skill?.id?.startsWith("skill_preview_s6_") && skill.cost == null && skill.name !== "怨灵";
  const controls = normalizeTriggerControls(pendingCost
    ? [...inputs, numberInput("s6BaseCost", "基础能耗（选填）", 0, 99)] : inputs, {
    source: "skill",
  });
  const controlsByContextKey = new Map(
    controls.map((control) => [control.contextKey, control]),
  );
  return controls.map((control) =>
    Array.isArray(control.derivedTrueContextKeys)
      ? {
          ...control,
          derivedTrueIds: control.derivedTrueContextKeys
            .map((contextKey) => controlsByContextKey.get(contextKey)?.id)
            .filter(Boolean),
        }
      : control,
  );
}

export function getDefaultHitCount(skill) {
  const reviewedRuleParams = getSkillEffectRule(skill)?.ruleParams;
  const reviewedHitCount =
    reviewedRuleParams?.hitCount ?? reviewedRuleParams?.baseHitCount;
  if (Number.isInteger(reviewedHitCount) && reviewedHitCount > 0) {
    return reviewedHitCount;
  }
  const match = String(skill?.description ?? "").match(/(\d+)\s*连击/u);
  return match ? Math.max(1, Number(match[1])) : 1;
}

export function getEditableHitCountInput(skill) {
  return getSkillEffectInputs(skill).find(
    (input) => input.drivesHitCount === true,
  ) ?? null;
}

export function hasDeclaredHitCount(skill) {
  return Boolean(getEditableHitCountInput(skill)) ||
    /(\d+)\s*连击/u.test(String(skill?.description ?? ""));
}
import { normalizeTriggerControls, projectTriggerContext } from "./trigger-controls.js";
