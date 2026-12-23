import { usesS3MidseasonRules } from "./season-rules.js";
import { resolveRefractionEffects } from "./refraction.js";
import {
  normalizeTriggerControls,
  projectTriggerContext,
} from "./trigger-controls.js";
import { resolveSkillMarkApplications } from "./marks.js";
import { getDefaultHitCount } from "./skill-effects.js";
import { s6DispelEffects } from "./s6-dispel.js";
import { s6NewStatusEffects, s6PresetStatusEffects } from "./s6-status-skills.js";

const booleanInput = (key, label) => ({
  defaultValue: false,
  key,
  label,
  type: "boolean",
});

const numberInput = (key, label, min, max, defaultValue) => ({
  defaultValue,
  key,
  label,
  max,
  min,
  type: "number",
});

const STATUS_EFFECTS = Object.freeze({
  梦回童年: { operations: () => ({ targetMoeLayers: 5 }) },
  短休: {
    inputs: [booleanInput("s6ShortRestCharged", "已完成蓄力或免蓄力")],
    operations: context => context.s6ShortRestCharged ? { healPercent: 70 } : {},
    pendingReason: "请先确认已完成蓄力或免蓄力",
  },
  结网: {
    inputs: [booleanInput("defenseCounterSucceeded", "应对攻击成功")],
    requiresCounter: true,
    operations: () => ({ s6WebIgnoreResistance: true }),
  },
  玻璃珠: {
    inputs: [booleanInput("defenseCounterSucceeded", "应对攻击成功（对方当前选中的攻击技能）")],
    requiresCounter: true,
    operations: () => ({ s6GlassReplace: true }),
  },
  蜷缩: {
    inputs: [booleanInput("defenseCounterSucceeded", "应对攻击成功")],
    requiresCounter: true,
    operations: () => ({ markApplications: [
      { id: "thorn", polarity: "negative", stacks: 1, target: "opponent" },
    ] }),
  },
  ...s6NewStatusEffects,
  毛线团: {
    inputs: [booleanInput("defenseCounterSucceeded", "应对攻击成功")],
    requiresCounter: true,
    ownAttack: 5,
    operations: () => ({ ownMoeLayers: 1 }),
  },
  御风: {
    inputs: [booleanInput("counterDefenseSucceeded", "应对防御成功")],
    resolve: context => ({ ownHitCountAdd: context.counterDefenseSucceeded ? 4 : 1 }),
  },
  摇晃: { ownFixedPower: 30 },
  墓地鬼火: {
    inputs: [numberInput("enemyEnergy", "敌方能量", 0, 10)],
    ownAttackStat: "magical",
    resolve: context => context.enemyEnergy === undefined ? {} : { ownAttack: 14 - context.enemyEnergy },
    pendingReason: "请填写行动时的敌方能量（0–10）",
  },
  筑梦: { operations: () => ({ weather: "dream" }) },
  热桥: {
    inputs: [booleanInput("defenseCounterSucceeded", "应对攻击成功")],
    operations: (context) => ({ targetMagicalDefenseStageAdd: context.defenseCounterSucceeded === true ? -6 : 0 }),
  },
  地缚灵: {
    inputs: [booleanInput("enemySwitchedThisTurn", "敌方本回合更换精灵")],
    resolve: (context) => ({ targetDefense: -7, targetSpeedFlat: context.enemySwitchedThisTurn === true ? -50 : 0 }),
  },
  画龙点睛: {
    inputs: [booleanInput("s5DragonEyeChargeReady", "已完成蓄力或免蓄力")],
    resolve: (context) => context.s5DragonEyeChargeReady === true
      ? { ownAttack: 8, ownSpeedFlat: 30 } : {},
  },
  矿物置换: {
    operations: context => ({ ownMagicalAttackStageAdd: 12 + integerInput(context.sproutStacks, 0, 99, 0) }),
  },
  分光: {
    inputs: [numberInput("teamDistinctTypeCount", "队伍不同系别数", 0, 18, 0)],
    ownAttackStat: "magical",
    resolve: context => ({ ownAttack: Number(context.teamDistinctTypeCount) > 0
      ? 2 + integerInput(context.teamDistinctTypeCount, 1, 18, 1) : 0 }),
  },
  极限撕裂: {
    resolve: context => ({ ownAttack: Number(context.attackerHpPercent ?? 100) > 50 ? -5 : 0 }),
  },
  续杯: {
    resolve: context => ({ ownAttack: 5 * (1 + Math.max(0,
      integerInput(context.skillBaseCost, 0, 99, 2) - integerInput(context.effectiveSkillCost, 0, 99, 2))) }),
  },
  咒火: {
    inputs: [booleanInput("s5DragonBiteChargeReady", "已完成蓄力")],
    operations: context => ({ markApplications: context.s5DragonBiteChargeReady === true
      ? [{ id: "dragon-bite", polarity: "positive", stacks: 2, target: "self" }] : [] }),
  },
  落雨: { operations: () => ({ weather: "rain" }) },
  降雨: { operations: () => ({ weather: "rain" }) },
  惊雷: { operations: () => ({ weather: "thunder" }) },
  沙涌: { operations: () => ({ weather: "sandstorm" }) },
  冬至: { operations: () => ({ weather: "blizzard" }) },
  减压阀: {
    inputs: [numberInput("pressureValveUseCount", "已使用次数", 0, 20, 0)],
    operations: (context) => ({ pressureValveUseCountAdd: Number(context.pressureValveUseCount || 0) >= 20 ? 0 : 1 }),
  },
  贪婪: {
    operations(context) {
      return { lifestealPercent: stackedLifestealPercent(10, context) };
    },
  },
  等价交换: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    operations(context) {
      return {
        lifestealPercent: context.defenseCounterSucceeded === true
          ? stackedLifestealPercent(5, context)
          : 0,
      };
    },
    requiresCounter: true,
  },
  热身运动: { ownHitCountAdd: 3 },
  热身: {
    inputs: [booleanInput("counterDefenseSucceeded", "应对防御成功")],
    operations(context) {
      return {
        transientPowerPercentForAllAttacks:
          context.counterDefenseSucceeded === true ? 3 : 1,
      };
    },
  },
  惊鸿一瞥: { ownHitCountAdd: 1 },
  仰望夜空: { ownAttack: 7, ownAttackStat: "magical", ownDefense: 7 },
  重组: {
    inputs: [booleanInput("counterDefenseSucceeded", "应对防御成功")],
    operations(context) {
      return {
        markApplications: [
          {
            id: "reassembly",
            mode: "replace",
            polarity: "positive",
            stacks: context.counterDefenseSucceeded === true ? 3 : 1,
            target: "self",
          },
        ],
      };
    },
  },
  芳香诱引: { ownHitCountAdd: 2 },
  羽翼庇护: {
    inputs: [booleanInput("counterAttackSucceeded", "应对攻击成功")],
    resolve(context) {
      return {
        ownHitCountAdd: context.counterAttackSucceeded === true ? 2 : 0,
      };
    },
  },
  力量增效: { ownAttack: 10, ownAttackStat: "physical" },
  魔法增效: { ownAttack: 7, ownAttackStat: "magical" },
  快速移动: {
    inputs: [booleanInput("counterDefenseSucceeded", "应对防御成功")],
    resolve(context) {
      return {
        ownSpeedFlat: context.counterDefenseSucceeded === true ? 160 : 80,
      };
    },
  },
  咆哮: { targetAttack: -6, targetAttackStat: "physical" },
  锐利眼神: { targetDefense: -12 },
  预备势: {
    ownAttackStat: "physical",
    conditional: {
      key: "counterDefenseSucceeded",
      targetDefense: -8,
    },
    inputs: [booleanInput("counterDefenseSucceeded", "应对防御成功")],
    ownAttack: 8,
  },
  防反: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    ownAttack: 7,
    requiresCounter: true,
  },
  加固: { ownDefense: 14 },
  鼓劲: { ownDefense: 17 },
  三连破: { defaultHitCount: 3, ownAttackPerHit: 3, ownAttackStat: "physical" },
  嗜痛: {
    inputs: [
      booleanInput("defenseCounterSucceeded", "防御应对成功"),
      numberInput("incomingHitCount", "本次承受攻击次数", 0, 20, 0),
    ],
    ownAttackPerStack: 4,
    requiresCounter: true,
    stackKey: "incomingHitCount",
  },
  缓一缓: { ownAttack: 1, ownAttackStat: "magical", ownDefense: 1 },
  氧输送: { ownAttack: 7, ownAttackStat: "magical" },
  丰饶: { ownAttack: 14 },
  花炮: { defaultHitCount: 2, ownAttackPerHit: 6, ownAttackStat: "magical" },
  纤维化: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    ownDefense: 7,
    requiresCounter: true,
  },
  怒火: { ownAttack: 12, ownDefense: -4 },
  润泽: { ownAttack: 19, ownAttackStat: "magical" },
  水泡盾: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    operations: context => ({ ownMagicalAttackStageAdd: 7 + integerInput(context.sproutStacks, 0, 99, 0) }),
    requiresCounter: true,
  },
  伺机而动: { ownFixedPower: 70 },
  淬火: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    operations(context) {
      return {
        transientPowerPercentForAllAttacks:
          context.defenseCounterSucceeded === true ? 1 : 0,
      };
    },
  },
  暖气: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    ownFixedPower: 50,
    requiresCounter: true,
  },
  流沙: {
    conditional: {
      key: "counterDefenseSucceeded",
      targetDefense: -6,
    },
    inputs: [booleanInput("counterDefenseSucceeded", "应对防御成功")],
  },
  刺盾: {
    targetAttackStat: "physical",
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    requiresCounter: true,
    targetAttack: -7,
  },
  钧势: { ownDefense: 14, ownSpeedFlat: -30 },
  不动如山: {
    ownAttackStat: "physical",
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    ownAttack: 5,
    requiresCounter: true,
  },
  沙石阵: {
    resolve(context) {
      return {
        ownDefense: context.choiceTrait ? 18 : 9,
        ownSpeedFlat: -20,
      };
    },
  },
  霜冻: { targetDefense: -10 },
  寒风吹: {
    operations() {
      return { targetMagicalDefenseStageAdd: -5 };
    },
  },
  龙吟: { ownAttack: 15, ownSpeedFlat: 80 },
  麻痹: {
    conditional: {
      key: "counterDefenseSucceeded",
      targetAttack: -7,
    },
    inputs: [booleanInput("counterDefenseSucceeded", "应对防御成功")],
  },
  电离爆破: { targetAttack: -2, targetAttackStat: "magical" },
  破绽: {
    ownAttackStat: "physical",
    conditional: {
      key: "counterDefenseSucceeded",
      ownAttack: 7,
    },
    inputs: [booleanInput("counterDefenseSucceeded", "应对防御成功")],
    targetDefense: -7,
  },
  破防: { targetDefense: -7 },
  气沉丹田: { ownAttack: 13, ownAttackStat: "physical" },
  耍赖: { ownAttack: 1 },
  嘲弄: {
    ownAttackStat: "magical",
    inputs: [booleanInput("enemySwitchedThisTurn", "敌方本回合更换精灵")],
    resolve(context) {
      return {
        ownAttack: 9,
        ownSpeedFlat: context.enemySwitchedThisTurn === true ? 70 : 0,
      };
    },
  },
  虚化: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    ownDefense: 7,
    requiresCounter: true,
  },
  魔镜: { targetDefense: -5 },
  野火: {
    inputs: [
      booleanInput(
        "applyDefenseReduction",
        "选择物防-90%（不勾为灼烧7层）",
      ),
    ],
    operations() {
      return { appliedNonDamageStatus: true };
    },
    resolve(context) {
      const selected = context.applyDefenseReduction === true;
      const multiplier =
        context.choiceTrait === "一意孤行"
          ? selected ? 2 : 0
          : context.choiceTrait === "有求必应"
            ? 1
            : selected ? 1 : 0;
      return { targetDefense: -9 * multiplier };
    },
  },
  蒸汽进行曲: {
    ownAttackStat: "physical",
    inputs: [
      booleanInput("applySpeedBoost", "速度+60"),
      booleanInput("applyAttackBoost", "物攻+90%"),
    ],
    resolve(context, speed = 60) {
      let speedMultiplier = context.applySpeedBoost === true ? 1 : 0;
      let attackMultiplier = context.applyAttackBoost === true ? 1 : 0;
      if (context.choiceTrait === "有求必应") {
        if (speedMultiplier > 0 || attackMultiplier > 0) {
          speedMultiplier = 1;
          attackMultiplier = 1;
        }
      } else if (context.choiceTrait === "一意孤行") {
        speedMultiplier *= 2;
        attackMultiplier *= 2;
      }
      return {
        ownAttack: attackMultiplier * 9,
        ownSpeedFlat: speedMultiplier * speed,
      };
    },
  },
  焚尽: {
    ownAttackStat: "physical",
    inputs: [numberInput("dispelledMarkStacks", "驱散印记层数", 0, 99, 0)],
    resolve(context) {
      const stacks = integerInput(context.dispelledMarkStacks, 0, 99);
      return { ownAttack: stacks * 5 };
    },
  },
  焚毁: {
    ownAttackStat: "physical",
    inputs: [numberInput("dispelledMarkStacks", "驱散印记层数", 0, 99, 0)],
    resolve(context) {
      const stacks = integerInput(context.dispelledMarkStacks, 0, 99);
      return { ownAttack: stacks * 2 };
    },
  },
  啮合传递: {
    ownAttackStat: "physical",
    inputs: [numberInput("skillSlot", "技能栏位", 1, 4, 1)],
    resolve(context) {
      const slot = integerInput(context.skillSlot, 1, 4, 1);
      return {
        ownAttack: slot === 1 || slot === 3 ? 8 : 0,
        ownSpeedFlat: 30,
      };
    },
  },
  泥浆铠甲: {
    ownAttackStat: "physical",
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    operations(context) {
      return {
        doublePositiveOwnBuffs: context.defenseCounterSucceeded === true,
      };
    },
    ownAttack: 6,
    ownDefense: 6,
  },
  石肤术: {
    inputs: [
      booleanInput("applyDefenseRise", "物防+160%"),
      booleanInput("applyDefenseDrop", "魔防-60%"),
    ],
    resolve(context) {
      return {
        ownDefense:
          (context.applyDefenseRise === true ? 16 : 0) +
          (context.applyDefenseDrop === true ? -6 : 0),
      };
    },
  },
  以毒攻毒: {
    ownAttackStat: "magical",
    inputs: [numberInput("poisonStacks", "中毒层数", 0, 99, 0)],
    resolve(context) {
      return {
        ownAttack: integerInput(context.poisonStacks, 0, 99) * 3,
      };
    },
  },
  不可接触: {
    inputs: [numberInput("poisonStacks", "中毒层数", 0, 99, 0)],
  },
  腐化: {
    inputs: [numberInput("poisonStacks", "中毒层数", 0, 99, 0)],
    resolve(context) {
      return {
        targetAttack: integerInput(context.poisonStacks, 0, 99) * -3,
      };
    },
  },
  贮藏: {
    inputs: [numberInput("zeroCostSkillCount", "0能耗技能数量", 0, 4, 0)],
    resolve(context) {
      return {
        ownAttack:
          5 + integerInput(context.zeroCostSkillCount, 0, 4) * 5,
      };
    },
  },
  马步: {
    ownAttackStat: "physical",
    inputs: [
      booleanInput("applyAttackBoost", "选择物攻+150%"),
      numberInput("attackerHpPercent", "自身生命百分比", 0, 100, 100),
    ],
    resolve(context) {
      const selected = context.applyAttackBoost === true;
      const multiplier =
        context.choiceTrait === "有求必应"
          ? 1
          : context.choiceTrait === "一意孤行"
            ? selected ? 2 : 0
            : selected ? 1 : 0;
      return {
        ownAttack:
          multiplier > 0 && Number(context.attackerHpPercent) > 80
            ? 15 * multiplier
            : 0,
      };
    },
  },
  暗箱操作: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    resolve(context) {
      return context.defenseCounterSucceeded === true
        ? { targetAttack: -12, targetDefense: -12 }
        : { ownAttack: -5, ownDefense: -5 };
    },
  },
  盛开: {
    inputs: [booleanInput("counterDefenseSucceeded", "应对防御成功")],
    resolve(context) {
      return {
        ownFixedPower: context.counterDefenseSucceeded === true ? 60 : 30,
      };
    },
  },
  漫反射: {
    operations() {
      return { fixedPowerOncePerType: 35 };
    },
  },
  放晴: {
    inputs: [booleanInput("counterDefenseSucceeded", "应对防御成功")],
    operations(context) {
      const sproutBonus = integerInput(context.sproutStacks, 0, 99, 0) * 0.1;
      return {
        powerPercentForType:
          (context.counterDefenseSucceeded === true ? 1 : 0.5) + sproutBonus,
        powerPercentType: "光",
      };
    },
  },
  点亮: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    operations(context) {
      return {
        powerPercentForType:
          0.5 + integerInput(context.sproutStacks, 0, 99, 0) * 0.1,
        powerPercentType: "光",
      };
    },
    requiresCounter: true,
  },
  暴风眼: {
    operations(context) {
      return {
        hitCountPercentForAllAttacks:
          1 + integerInput(context.sproutStacks, 0, 99, 0),
      };
    },
  },
  化劲: { ownFixedPower: 40 },
  提气: {
    inputs: [booleanInput("enemySwitched", "敌方本回合更换精灵")],
    resolve(context) {
      return { ownFixedPower: 40 + (context.enemySwitched === true ? 50 : 0) };
    },
  },
  防御反击: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    ownFixedPower: 40,
    requiresCounter: true,
  },
  力量吞噬: { ownFixedPower: 20, targetFixedPower: -20 },
  羽化加速: { ownFixedPower: 20 },
  撒娇: { ownFixedPower: 10 },
  超声波: {
    inputs: [booleanInput("defenseCounterSucceeded", "防御应对成功")],
    resolve(context) {
      return {
        ownFixedPower: 20 + (context.choiceTrait ? 20 : 0),
      };
    },
  },
  乘风: { ownSpeedFlat: 120 },
  示弱: { ownSpeedFlat: 130 },
  地陷: {
    inputs: [booleanInput("counterTriggered", "触发应对状态")],
    resolve(context) {
      return { ownDefense: context.counterTriggered === true ? 14 : 7 };
    },
  },
  砂石冲撞: {
    inputs: [booleanInput("enemySwitchedThisTurn", "敌方本回合更换精灵")],
    resolve(context) {
      return {
        ownDefense: context.enemySwitchedThisTurn === true ? 10 : 0,
      };
    },
  },
  崩拳: {
    ownAttackStat: "physical",
    inputs: [booleanInput("counterTriggered", "触发应对状态")],
    resolve(context) {
      return { ownAttack: context.counterTriggered === true ? 10 : 0 };
    },
  },
  超导加速: { ownSpeedFlat: 30 },
  坍缩: {
    ownAttackStat: "magical",
    inputs: [booleanInput("defeatedEnemy", "本次击败敌方")],
    resolve(context) {
      return { ownAttack: context.defeatedEnemy === true ? 7 : 0 };
    },
  },
  跌落: {
    ownAttackStat: "physical",
    inputs: [booleanInput("counterTriggered", "触发应对状态")],
    resolve(context) {
      return { ownAttack: context.counterTriggered === true ? 5 : -5 };
    },
  },
});

function integerInput(value, min, max, fallback = 0) {
  const numeric = Number(value);
  const normalized = Number.isFinite(numeric) ? Math.floor(numeric) : fallback;
  return Math.min(max, Math.max(min, normalized));
}

function stackedLifestealPercent(baseLayers, context) {
  const sproutStacks = integerInput(context?.sproutStacks, 0, 99, 0);
  return (baseLayers + sproutStacks) * 10;
}

function normalizeDeltas(deltas = {}) {
  const number = (value) => {
    const normalized = Number(value ?? 0);
    return normalized === 0 ? 0 : normalized;
  };
  return {
    ownAttack: number(deltas.ownAttack),
    ownDefense: number(deltas.ownDefense),
    ownFixedPower: number(deltas.ownFixedPower),
    ownHitCountAdd: number(deltas.ownHitCountAdd),
    ownSpeedFlat: number(deltas.ownSpeedFlat),
    targetAttack: number(deltas.targetAttack),
    targetDefense: number(deltas.targetDefense),
    targetFixedPower: number(deltas.targetFixedPower),
    targetHitCountAdd: number(deltas.targetHitCountAdd),
    targetSpeedFlat: number(deltas.targetSpeedFlat),
  };
}

export function isPureStatusSkill(skill) {
  return skill?.category === "status" &&
    Math.max(0, Number(skill?.basePower) || 0) === 0;
}

function repeatableStatusEffect(effect) {
  if (!effect) return false;
  return ![
    "conditional",
    "inputs",
    "operations",
    "ownAttackPerStack",
    "ownDefensePerStack",
    "requiresCounter",
    "resolve",
    "stackKey",
  ].some((key) => Boolean(effect[key]));
}

export function supportsRepeatedStatusTrigger(skill) {
  return isPureStatusSkill(skill) &&
    repeatableStatusEffect(getSkillStatusEffect(skill));
}

export function hasStatusHitCountCoefficient(skill) {
  if (!isPureStatusSkill(skill)) return false;
  const effect = getSkillStatusEffect(skill);
  return Boolean(
    effect && (
      Number(effect.defaultHitCount ?? 0) > 0 ||
      Number(effect.ownAttackPerHit ?? 0) !== 0
    ),
  );
}

function triggerCount(value) {
  return Math.min(99, Math.max(1, Math.floor(Number(value) || 1)));
}

function multiplyDeltas(deltas, count) {
  if (count === 1) return deltas;
  return Object.fromEntries(
    Object.entries(deltas).map(([key, value]) => [key, value * count]),
  );
}

const STATUS_DELTA_LABELS = Object.freeze([
  ["ownEnergyGain", "己方能量", ""],
  ["ownMoeLayers", "己方萌化", "层"],
  ["targetMoeLayers", "敌方萌化", "层"],
  ["s6Donations", "随机奉献", "次"],
  ["healPercent", "己方生命", "%"],
  ["ownAttack", "己方双攻", "层"],
  ["ownDefense", "己方双防", "层"],
  ["ownFixedPower", "全技能威力", ""],
  ["ownHitCountAdd", "己方连击", ""],
  ["ownSpeedFlat", "己方速度", ""],
  ["targetAttack", "敌方双攻", "层"],
  ["targetDefense", "敌方双防", "层"],
  ["targetFixedPower", "敌方技能威力", ""],
  ["targetHitCountAdd", "敌方连击", ""],
  ["targetSpeedFlat", "敌方速度", ""],
]);

const ATTACK_OPERATION_LABELS = Object.freeze([
  ["ownPhysicalAttackStageAdd", "己方物攻", "层"],
  ["ownMagicalAttackStageAdd", "己方魔攻", "层"],
  ["targetPhysicalAttackStageAdd", "敌方物攻", "层"],
  ["targetMagicalAttackStageAdd", "敌方魔攻", "层"],
]);

function describeDeltas(deltas = {}, operations = {}) {
  const values = { ...deltas, ...operations };
  const labels = [...STATUS_DELTA_LABELS, ...ATTACK_OPERATION_LABELS].flatMap(([key, label, unit]) => {
    const value = Number(values[key] ?? 0);
    if (!Number.isFinite(value) || value === 0) return [];
    return [`${label} ${value > 0 ? "+" : ""}${value}${unit}`];
  });
  if (operations.s6BanTurns) labels.push(`敌方非本系禁用 ${operations.s6BanTurns} 回合`);
  if (operations.s6Discount) labels.push(`全技能能耗 -${operations.s6Discount}`);
  if (operations.s6StealEnergy) labels.push(`偷取能量 ${operations.s6StealEnergy}`);
  return labels.join(" · ");
}

export function getStatusSkillTriggerPreview(skill, {
  context = {},
  hitCount: requestedHitCount,
  triggerCount: requestedTriggerCount = 1,
} = {}) {
  if (!isPureStatusSkill(skill)) return null;
  const repeatable = supportsRepeatedStatusTrigger(skill);
  const count = repeatable ? triggerCount(requestedTriggerCount) : 1;
  const hitCountConfigurable = hasStatusHitCountCoefficient(skill);
  const effect = getSkillStatusEffect(skill);
  const defaultHitCount = Math.max(
    1,
    Number(effect?.defaultHitCount) || getDefaultHitCount(skill),
  );
  const hitCount = hitCountConfigurable
    ? triggerCount(requestedHitCount ?? defaultHitCount)
    : 1;
  const unitResolution = resolveSkillStatusActivation(skill, {
    ...context,
    effectiveHitCount: hitCount,
    statusTriggerCount: 1,
  });
  const totalResolution = repeatable
    ? resolveSkillStatusActivation(skill, {
        ...context,
        effectiveHitCount: hitCount,
        statusTriggerCount: count,
      })
    : unitResolution;
  const valveEffect = skill.name === "减压阀" && unitResolution?.applied ? "被动威力+20" : "";
  const unitEffect = valveEffect || describeDeltas(unitResolution?.deltas, unitResolution?.operations);
  const cumulativeEffect = valveEffect || describeDeltas(totalResolution?.deltas, totalResolution?.operations);
  return {
    count,
    cumulativeEffect: cumulativeEffect || "待满足触发条件",
    defaultHitCount,
    hitCount,
    hitCountConfigurable,
    repeatable,
    unitEffect: unitEffect || "待满足触发条件",
  };
}

const SPROUT_POSITIVE_STEPS = Object.freeze({
  ownAttack: 1,
  ownDefense: 1,
  ownFixedPower: 10,
  ownHitCountAdd: 1,
  ownSpeedFlat: 10,
});

function applySproutToPositiveDeltas(deltas, sproutStacks) {
  const stacks = integerInput(sproutStacks, 0, 99, 0);
  if (stacks === 0) return deltas;
  return Object.fromEntries(
    Object.entries(deltas).map(([key, value]) => [
      key,
      value > 0 && SPROUT_POSITIVE_STEPS[key]
        ? value + SPROUT_POSITIVE_STEPS[key] * stacks
        : value,
    ]),
  );
}

function stageDeltas(effect, multiplier, context) {
  const conditional = effect.conditional;
  const effectiveHitCount = Math.max(
    1,
    Math.floor(
      Number(context.effectiveHitCount) ||
        Number(effect.defaultHitCount) ||
        1,
    ),
  );
  return {
    ownAttack:
      Number(effect.ownAttack ?? 0) +
      Number(effect.ownAttackPerHit ?? 0) * effectiveHitCount +
      Number(effect.ownAttackPerStack ?? 0) * multiplier +
      (conditional && context[conditional.key] === true
        ? Number(conditional.ownAttack ?? 0)
        : 0),
    ownDefense:
      Number(effect.ownDefense ?? 0) +
      Number(effect.ownDefensePerStack ?? 0) * multiplier +
      (conditional && context[conditional.key] === true
        ? Number(conditional.ownDefense ?? 0)
        : 0),
    ownFixedPower:
      Number(effect.ownFixedPower ?? 0) +
      (conditional && context[conditional.key] === true
        ? Number(conditional.ownFixedPower ?? 0)
        : 0),
    ownHitCountAdd:
      Number(effect.ownHitCountAdd ?? 0) +
      (conditional && context[conditional.key] === true
        ? Number(conditional.ownHitCountAdd ?? 0)
        : 0),
    ownSpeedFlat:
      Number(effect.ownSpeedFlat ?? 0) +
      (conditional && context[conditional.key] === true
        ? Number(conditional.ownSpeedFlat ?? 0)
        : 0),
    targetAttack:
      Number(effect.targetAttack ?? 0) +
      (conditional && context[conditional.key] === true
        ? Number(conditional.targetAttack ?? 0)
        : 0),
    targetDefense:
      Number(effect.targetDefense ?? 0) +
      (conditional && context[conditional.key] === true
        ? Number(conditional.targetDefense ?? 0)
        : 0),
    targetFixedPower:
      Number(effect.targetFixedPower ?? 0) +
      (conditional && context[conditional.key] === true
        ? Number(conditional.targetFixedPower ?? 0)
        : 0),
  };
}

export function getSkillStatusEffect(skill) {
  if (skill?.s6CardRule && Object.hasOwn(s6DispelEffects, skill.name)) return s6DispelEffects[skill.name];
  if (skill?.s6CardRule && ["引力偏转", "电磁偏转"].includes(skill.name)) return {
    inputs: [booleanInput("defenseCounterSucceeded", "应对攻击成功")],
  };
  if (skill?.s6CardRule && skill.name === "泥浆铠甲") return {
    ...STATUS_EFFECTS.泥浆铠甲, inputs: [booleanInput("defenseCounterSucceeded", "应对防御成功")],
  };
  if (skill?.s6CardRule && skill.name === "耍赖") return {
    defaultHitCount: 2, ownAttackPerHit: 1,
    inputs: [booleanInput("attackerDebuffed", "自身有减益")],
    resolve: context => ({ ownAttack: context.effectiveHitCount ?? (context.attackerDebuffed ? 3 : 2) }),
  };
  if (skill?.s6CardRule && Object.hasOwn(s6PresetStatusEffects, skill.name)) return s6PresetStatusEffects[skill.name];
  if (usesS3MidseasonRules(skill) && ["筑梦", "热桥", "地缚灵", "画龙点睛", "矿物置换", "分光", "续杯", "咒火"].includes(skill?.name)) return null;
  const effect = STATUS_EFFECTS[skill?.name] ?? null;
  if (skill?.s6Adjusted) {
    switch (skill.name) {
      case "快速移动": return { ...effect, resolve: context => ({
        ownSpeedFlat: context.counterDefenseSucceeded === true ? 140 : 70,
      }) };
      case "示弱": return { ownSpeedFlat: 80 };
      case "加固": return { ownDefense: 12 };
      case "鼓劲": return { ownDefense: 14 };
      case "焚尽": return { ...effect, resolve: context => ({
        ownAttack: integerInput(context.dispelledMarkStacks, 0, 99) * 3,
      }) };
      case "蒸汽进行曲": return { ...effect,
        inputs: [booleanInput("applySpeedBoost", "速度+90"), effect.inputs[1]],
        resolve: context => effect.resolve(context, 90),
      };
    }
  }
  if (skill?.s6Switch && effect?.inputs) return { ...effect,
    inputs: effect.inputs.map(input => input.key === "enemySwitchedThisTurn"
      ? { ...input, label: "敌方本回合先手更换精灵" } : input),
  };
  // 焚毁在国服 S5 改为魔攻，历史/国际服仍为物攻；以该实体的当期明确文案选择。
  if (skill?.name === "焚毁" && /获得魔攻/u.test(skill.description ?? "")) {
    return { ...effect, ownAttackStat: "magical" };
  }
  if (usesS3MidseasonRules(skill) && skill.name === "暗箱操作") return {
    ...effect, resolve: (context) => context.defenseCounterSucceeded === true
      ? { targetAttack: -10, targetDefense: -10 } : { ownAttack: -10, ownDefense: -10 },
  };
  if (usesS3MidseasonRules(skill) && skill.name === "超声波") return {
    ...effect, resolve: (context) => ({
      ownFixedPower: (context.defenseCounterSucceeded === true ? 50 : 30) + (context.choiceTrait ? 30 : 0),
    }),
  };
  return effect;
}

export function pressureValveUseCount(skill, context = {}) {
  const projected = projectTriggerContext(context, getSkillStatusEffectInputs(skill));
  return Math.min(20, Math.max(0, Math.floor(Number(projected.pressureValveUseCount) || 0)));
}

export function advancePressureValveContext(skill, context) {
  const inputs = getSkillStatusEffectInputs(skill);
  const control = inputs.find((input) => input.contextKey === "pressureValveUseCount");
  const count = Math.min(20, pressureValveUseCount(skill, context) + 1);
  return {
    ...context,
    pressureValveUseCount: count,
    ...(control && Object.hasOwn(context, control.id) ? { [control.id]: count } : {}),
  };
}

export function getSkillStatusEffectInputs(skill) {
  return normalizeTriggerControls(getSkillStatusEffect(skill)?.inputs ?? [], {
    source: "skill",
  });
}

export function getDefenseSkillReductionPercent(skill, context = {}) {
  if (skill?.category !== "defense") return null;
  const match = String(skill.description ?? "").match(
    /减伤\s*(\d+(?:\.\d+)?)\s*[%％]/,
  );
  if (!match) return null;
  const projected = projectTriggerContext(context, getSkillStatusEffectInputs(skill));
  const poisonBonus = skill.name === "不可接触" ? integerInput(projected.poisonStacks, 0, 99) * 10 : 0;
  return Math.min(100, Math.max(0, Number(match[1]) + poisonBonus));
}

// Permanent type buffs follow the attacking skill's type, even after a skill change.
export function addPowerPercentForType(current, { powerPercentType, powerPercentForType }) {
  const amount = Number(powerPercentForType);
  if (!powerPercentType || !Number.isFinite(amount) || amount === 0) return current;
  return { ...current, [powerPercentType]: Number(current?.[powerPercentType] ?? 0) + amount };
}

export function resolveSkillStatusActivation(skill, context = {}) {
  const refraction = resolveRefractionEffects({
    carriedSkills: context.carriedSkills,
    selectedSkill: skill,
    sproutStacks: context.sproutStacks,
  });
  if (refraction) {
    return {
      applied: refraction.types.length > 0,
      deltas: normalizeDeltas(refraction.deltas),
      operations: refraction.operations,
      reason: refraction.types.length > 0
        ? null
        : "请再携带至少一个其他系别技能",
    };
  }
  const effect = getSkillStatusEffect(skill);
  const defenseReductionPercent = getDefenseSkillReductionPercent(skill, context);
  // Charge marks are applied only after their explicit completion condition.
  const markApplications = skill?.name === "咒火" ? [] : resolveSkillMarkApplications(skill);
  if (
    !effect &&
    defenseReductionPercent === null &&
    markApplications.length === 0
  ) return null;
  if (!effect) {
    const applied = defenseReductionPercent > 0 || markApplications.length > 0;
    return {
      applied,
      deltas: normalizeDeltas({}),
      operations: {
        ...(defenseReductionPercent === null ? {} : { defenseReductionPercent }),
        ...(markApplications.length > 0 ? { markApplications } : {}),
      },
      reason:
        applied
          ? null
          : "该防御技能没有可应用的减伤数值",
    };
  }
  context = projectTriggerContext(
    { ...context, skillBaseCost: skill.cost },
    getSkillStatusEffectInputs(skill),
  );

  if (
    effect.requiresCounter &&
    context.defenseCounterSucceeded !== true
  ) {
    if (defenseReductionPercent !== null) {
      return {
        applied: defenseReductionPercent > 0,
        deltas: normalizeDeltas({}),
        operations: { defenseReductionPercent },
        reason: null,
      };
    }
    return {
      applied: false,
      reason: "请先勾选防御应对成功",
    };
  }

  const multiplier = effect.stackKey
    ? Math.max(0, Math.floor(Number(context[effect.stackKey]) || 0))
    : 1;
  if (effect.stackKey && multiplier === 0) {
    return {
      applied: false,
      reason: "请先填写本次触发层数",
    };
  }

  const resolvedDeltas = applySproutToPositiveDeltas(
    normalizeDeltas(
      typeof effect.resolve === "function"
        ? effect.resolve(context)
        : stageDeltas(effect, multiplier, context),
    ),
    context.sproutStacks,
  );
  const useLegacyHitCountAsTrigger =
    context.statusTriggerCount === undefined &&
    !hasStatusHitCountCoefficient(skill);
  const repeatedTriggerCount = supportsRepeatedStatusTrigger(skill)
    ? triggerCount(
      context.statusTriggerCount ??
      (useLegacyHitCountAsTrigger ? context.effectiveHitCount : 1),
    )
    : 1;
  const deltas = repeatedTriggerCount > 1
    ? multiplyDeltas(
        resolvedDeltas,
        repeatedTriggerCount,
      )
    : resolvedDeltas;
  const operations =
    typeof effect.operations === "function" ? effect.operations(context) : {};
  // 手动层数始终同时影响双攻；明确单攻的技能在条件、萌芽和重复次数结算后单独落账。
  for (const side of ["own", "target"]) {
    const stat = effect[`${side}AttackStat`];
    const field = `${side}Attack`;
    if (!["physical", "magical"].includes(stat) || deltas[field] === 0) continue;
    const operation = `${side}${stat === "physical" ? "Physical" : "Magical"}AttackStageAdd`;
    operations[operation] = Number(operations[operation] ?? 0) + deltas[field];
    deltas[field] = 0;
  }
  if (defenseReductionPercent !== null) {
    operations.defenseReductionPercent = defenseReductionPercent;
  }
  if (markApplications.length > 0) {
    operations.markApplications = markApplications;
  }
  const applied =
    Boolean(operations.weather) ||
    Object.values(deltas).some((value) => value !== 0) ||
    markApplications.length > 0 ||
    (operations.markApplications ?? []).length > 0 ||
    Object.values(operations).some(
      (value) => value === true || (Number.isFinite(Number(value)) && Number(value) !== 0),
    );
  return {
    applied,
    deltas,
    operations,
    triggerCount: repeatedTriggerCount,
    reason:
      applied
        ? null
        : skill?.name === "分光"
          ? "请填写队伍不同系别数（1–18）"
        : skill?.name === "马步" && context.applyAttackBoost === true
          ? "自身生命需高于80%"
          : effect.pendingReason ?? "该技能当前没有可应用的能力或威力变化",
  };
}
