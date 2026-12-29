import { usesS3MidseasonRules } from "./season-rules.js";
import { getS5PreviewTraitInputs, resolveS5PreviewTraitEffect } from "./s5-preview-traits.js";

const ATTACK_STACK_KEY = "attackerTraitStacks";
const DEFENSE_STACK_KEY = "defenderTraitStacks";

// 国服换碟 200287 → 20642350 → 2064235，目标技能 7070330。巧变是另一个效果。
export const DISC_SWAP_BROADCAST = Object.freeze({ fixedPowerAdd: 20, skillName: "广播" });

export const DISC_SWAP_SKILL_POWER_BONUSES = Object.freeze([
  Object.freeze({ fixedPowerAdd: 15, skillName: "音波弹" }),
  Object.freeze({ fixedPowerAdd: 20, skillName: "音爆" }),
  Object.freeze({ fixedPowerAdd: 20, skillName: "金属噪音" }),
  Object.freeze({ fixedPowerAdd: 5, perHit: true, skillName: "午夜噪音" }),
  DISC_SWAP_BROADCAST,
]);

const DISC_SWAP_POWER_BY_SKILL = Object.freeze(
  Object.fromEntries(
    DISC_SWAP_SKILL_POWER_BONUSES.map(({ fixedPowerAdd, skillName }) => [
      skillName,
      fixedPowerAdd,
    ]),
  ),
);

// S4 已能学习广播，但 S5 起才列入换碟。用当前特性定义区分，不按精灵名推断。
export function hasDiscSwapBroadcast(trait) {
  return trait?.name === "换碟" && trait.description?.includes(DISC_SWAP_BROADCAST.skillName) === true;
}

export function getTraitSkillPowerBonuses(trait) {
  if (trait?.name !== "换碟") return [];
  return DISC_SWAP_SKILL_POWER_BONUSES
    .filter(bonus => bonus !== DISC_SWAP_BROADCAST || hasDiscSwapBroadcast(trait))
    .map(bonus => ({ ...bonus }));
}

const PENETRATION_INHERITANCE = Object.freeze({
  description:
    "继承棋绮后的渗透层数，每层双攻双防+5%。",
  displayName: "渗透（进化继承）",
  id: "inherited_trait_penetration",
  inheritedFrom: "棋绮后",
  name: "渗透",
});

export function getInheritedDamageTraits(spirit) {
  spirit = spirit?.traitSourceSpirit ?? spirit;
  const isChessQueenBranch =
    spirit?.baseName === "棋契陛下" &&
    String(spirit?.variantName ?? spirit?.fullName ?? "").includes(
      "棋绮后分支",
    );
  return isChessQueenBranch ? [{ ...PENETRATION_INHERITANCE }] : [];
}

const trigger = (
  kind,
  effect,
  conditionLabel,
  effectLabel,
  extra = {},
) => ({
  condition: {
    defaultValue: extra.conditionDefaultValue ?? false,
    key: extra.conditionKey ?? "traitActivated",
    label: conditionLabel,
    scope: extra.conditionScope ?? "direction",
  },
  effect,
  effectLabel,
  kind,
  ...extra,
});

const stack = (
  kind,
  effect,
  stackLabel,
  effectLabel,
  extra = {},
) => ({
  effect,
  effectLabel,
  kind,
  stack: {
    defaultValue: 0,
    key: extra.stackKey ?? ATTACK_STACK_KEY,
    label: stackLabel,
    max: Object.hasOwn(extra, "max") ? extra.max : 20,
    min: 0,
    scope: "direction",
    ...(extra.stackId ? { id: extra.stackId } : {}),
  },
  ...extra,
});

const automatic = (kind, effect, effectLabel, extra = {}) => ({
  effect,
  effectLabel,
  kind,
  ...extra,
});

const RULES = Object.freeze({
  威慑: trigger(
    "attack_percent",
    30,
    "已打断敌方技能",
    "双攻加成",
  ),
  换碟: automatic("fixed_power", 15, "固定基础威力", {
    applies: ({ skill }, trait) =>
      Object.hasOwn(DISC_SWAP_POWER_BY_SKILL, skill?.name) &&
      (skill.name !== DISC_SWAP_BROADCAST.skillName || hasDiscSwapBroadcast(trait)),
    editableEffect: false,
    fixedPowerBySkillName: DISC_SWAP_POWER_BY_SKILL,
  }),
  旧玩具: stack(
    "attack_percent",
    10,
    "己方已使用不同技能系别数",
    "每种双攻",
    { editableEffect: false, max: 18 },
  ),
  秋收: trigger("power_percent", 50, "处于草系环境中", "机械系威力", {
    editableEffect: false,
    types: ["机械"],
  }),
  宇宙之眼: stack(
    "physical_defense_percent",
    10,
    "敌方星陨层数",
    "每层物防",
    {
      editableEffect: false,
      max: 99,
      roles: ["attacker", "defender"],
    },
  ),
  冷光源: trigger(
    "power_percent",
    100,
    "上回合双方使用过翼系技能",
    "冰系威力",
    {
      conditionKey: "previousTurnWingSkillUsed",
      conditionScope: "battle",
      editableEffect: false,
      types: ["冰"],
    },
  ),
  热成像: trigger(
    "power_percent",
    100,
    "上回合双方使用过火系技能",
    "虫系威力",
    {
      conditionKey: "previousTurnFireSkillUsed",
      conditionScope: "battle",
      editableEffect: false,
      types: ["虫"],
    },
  ),
  守护之心: stack(
    "physical_defense_percent",
    20,
    "不同增益种类",
    "每种物防",
    { max: 50, roles: ["attacker", "defender"] },
  ),
  保守派: trigger(
    "defense_percent",
    80,
    "总技能能耗小于4",
    "双防加成",
    { editableEffect: false, roles: ["attacker", "defender"] },
  ),
  囤积: stack(
    "defense_percent",
    10,
    "当前能量",
    "每点双防",
    { max: 99, roles: ["attacker", "defender"] },
  ),
  游弋: trigger(
    "defense_percent",
    100,
    "正在蓄力",
    "双防加成",
    { editableEffect: false, roles: ["attacker", "defender"] },
  ),
  惊吓: trigger(
    "damage_reduction_percent",
    100,
    "攻击方能量为0",
    "免疫伤害",
    {
      conditionKey: "attackerEnergyZero",
      conditionScope: "skill",
      editableEffect: false,
      role: "defender",
    },
  ),
  逐魂鸟: automatic("damage_reduction_percent", 100, "免疫伤害", {
    applies: ({ skill }) => Number(skill.cost) <= 1,
    editableEffect: false,
    role: "defender",
  }),
  构装契约者: trigger(
    "defense_percent",
    100,
    "敌方魔力为1",
    "双防加成",
    { editableEffect: false, roles: ["attacker", "defender"] },
  ),
  裁决: stack(
    "attack_defense_percent",
    20,
    "触发层数",
    "每层攻防",
    {
      roles: ["attacker", "defender"],
      speedEffect: 20,
      speedEffectLabel: "每层速度",
      speedMode: "percent",
    },
  ),
  滋养: stack(
    "attack_defense_percent",
    20,
    "触发层数",
    "每层攻防",
    {
      roles: ["attacker", "defender"],
      speedEffect: 20,
      speedEffectLabel: "每层速度",
      speedMode: "percent",
    },
  ),
  点燃: stack(
    "attack_defense_percent",
    20,
    "触发层数",
    "每层攻防",
    {
      roles: ["attacker", "defender"],
      speedEffect: 20,
      speedEffectLabel: "每层速度",
      speedMode: "percent",
    },
  ),
  净化: stack(
    "attack_defense_percent",
    20,
    "触发层数",
    "每层攻防",
    {
      roles: ["attacker", "defender"],
      speedEffect: 20,
      speedEffectLabel: "每层速度",
      speedMode: "percent",
    },
  ),
  挺起胸脯: automatic("power_percent", 50, "威力加成", {
    applies: ({ skill }) => Number(skill.cost) === 1,
  }),
  "“国王”的威严": automatic("power_percent", 50, "威力加成", {
    applies: ({ skill }) => Number(skill.cost) === 1,
  }),
  勇敢: automatic("power_percent", 40, "威力加成", {
    applies: ({ skill }) => Number(skill.cost) > 3,
  }),
  顺风: trigger(
    "power_percent",
    50,
    "先于敌方攻击",
    "触发加成",
    {
      conditionKey: "actedBeforeEnemy",
      conditionScope: "skill",
    },
  ),
  破空: trigger(
    "power_percent",
    75,
    "先于敌方攻击",
    "触发加成",
    {
      conditionKey: "actedBeforeEnemy",
      conditionScope: "skill",
    },
  ),
  目空: automatic("power_percent", 25, "威力加成", {
    applies: ({ skill }) => skill.type !== "光",
  }),
  夺目: automatic("power_percent", 25, "威力加成", {
    applies: ({ skill }) => skill.type !== "光",
  }),
  涂鸦: automatic("power_percent", 50, "威力加成", {
    applies: ({ attacker, skill }) =>
      !Array.isArray(attacker.types) || !attacker.types.includes(skill.type),
  }),
  不移: trigger(
    "power_percent",
    30,
    "技能无额外效果",
    "触发加成",
    { conditionScope: "skill" },
  ),
  专注力: trigger(
    "attack_percent",
    100,
    "入场首回合",
    "物攻加成",
    { categories: ["physical"] },
  ),
  全神贯注: stack(
    "decay_attack_percent",
    20,
    "已行动次数",
    "每次衰减",
    {
      baseEffect: 100,
      categories: ["physical"],
      max: 5,
    },
  ),
  助燃: stack(
    "attack_percent",
    20,
    "火系技能使用次数",
    "每层双攻",
  ),
  爆燃: stack(
    "attack_percent",
    30,
    "火系技能使用次数",
    "每层双攻",
  ),
  观星: stack(
    "power_percent",
    20,
    "敌方星陨层数",
    "每层威力",
    { max: 99, types: ["地"] },
  ),
  坠星: stack(
    "power_percent",
    20,
    "敌方星陨层数",
    "每层威力",
    { max: 99 },
  ),
  蓄电池: stack(
    "attack_percent",
    30,
    "入场次数",
    "每层双攻",
    { max: null, stackId: "attackerTrait.attackerTraitStacks.b0f10b7e" },
  ),
  超级电池: stack(
    "attack_percent",
    40,
    "入场次数",
    "每层双攻",
    { max: null, stackId: "attackerTrait.attackerTraitStacks.b0f10b7e" },
  ),
  冰钻: stack(
    "power_percent",
    10,
    "敌方技能总能耗",
    "每点威力",
    {
      stackKey: "enemyTotalSkillCost",
      useDefenderTotalCost: true,
    },
  ),
  月光审判: trigger(
    "power_percent",
    100,
    "敌方为首领血脉",
    "触发加成",
  ),
  绒粉星光: trigger(
    "power_percent",
    100,
    "敌方为非本系血脉",
    "触发加成",
  ),
  天通地明: trigger(
    "power_percent",
    100,
    "敌方为污染血脉",
    "触发加成",
  ),
  变形活画: stack(
    "power_percent",
    10,
    "敌方增益层数",
    "每层威力",
    {
      speedEffect: 5,
      speedEffectLabel: "每层速度",
      speedMode: "flat",
      stackKey: "enemyBuffStacks",
    },
  ),
  悲悯: stack(
    "attack_percent",
    30,
    "己方力竭数",
    "每层双攻",
    { max: 5 },
  ),
  悼亡: stack(
    "attack_percent",
    30,
    "双方力竭数",
    "每层双攻",
    {
      max: 99,
      stackId: "attackerTrait.attackerTraitStacks.b0f10b7e",
    },
  ),
  壮胆: trigger(
    "attack_percent",
    50,
    "队伍存在虫系精灵",
    "双攻加成",
  ),
  虫群鼓舞: stack(
    "attack_defense_percent",
    10,
    "其他虫系精灵数",
    "每层攻防速",
    {
      max: 8,
      roles: ["attacker", "defender"],
      speedEffect: 10,
      speedEffectLabel: "每层速度",
      speedMode: "percent",
    },
  ),
  虫群突袭: stack(
    "attack_defense_percent",
    15,
    "其他虫系精灵数",
    "每层攻防速",
    {
      max: 8,
      roles: ["attacker", "defender"],
      speedEffect: 15,
      speedEffectLabel: "每层速度",
      speedMode: "percent",
    },
  ),
  得寸进尺: trigger(
    "attack_percent",
    100,
    "雨天或水系环境",
    "双攻加成",
  ),
  最好的伙伴: stack(
    "attack_defense_percent",
    20,
    "触发层数",
    "每层攻防",
    {
      max: null,
      roles: ["attacker", "defender"],
      speedEffect: 20,
      speedEffectLabel: "每层速度",
      speedMode: "percent",
    },
  ),
  指挥家: stack(
    "attack_percent",
    30,
    "应对成功次数",
    "每层双攻",
    { max: null},
  ),
  身经百练: stack(
    "power_percent",
    20,
    "应对成功次数",
    "每层威力",
    {
      max: null,
      types: ["水", "武"],
      // 反击结算时已转成物理攻击，按原技能区分防御反击。
      applies: ({ skill }) => skill.name !== "听桥" && skill.name !== "硬门",
    },
  ),
  恶魔的晚宴: stack(
    "attack_percent",
    50,
    "击败精灵数",
    "每层双攻",
    { max: 5 },
  ),
  鼓气: stack(
    "attack_defense_percent",
    20,
    "能耗3技能使用次数",
    "每层攻防",
    { max: null, roles: ["attacker", "defender"] },
  ),
  三鼓作气: stack(
    "attack_defense_percent",
    20,
    "累计触发次数",
    "每层攻防",
    { max: null, roles: ["attacker", "defender"] },
  ),
  先知: stack(
    "attack_percent",
    50,
    "触发层数",
    "每层双攻",
    {
      speedEffect: 50,
      speedEffectLabel: "每层速度",
      speedMode: "flat",
    },
  ),
  预警: trigger(
    "speed_flat",
    50,
    "敌方技能足以击败自己",
    "速度加成",
    {
      roles: ["attacker", "defender"],
    },
  ),
  哨兵: trigger(
    "speed_flat",
    50,
    "敌方技能足以击败自己",
    "速度加成",
    {
      roles: ["attacker", "defender"],
    },
  ),
  流沙统治者: trigger(
    "speed_flat",
    50,
    "沙暴天气",
    "速度加成",
    {
      conditionKey: "sandstormWeather",
      conditionScope: "battle",
      roles: ["attacker", "defender"],
    },
  ),
  渗透: stack(
    "attack_defense_percent",
    5,
    "已使用武/地技能次数",
    "每层双攻双防",
    { max: 20, roles: ["attacker", "defender"] },
  ),
  草木苏醒时: stack(
    "attack_percent",
    20,
    "本次攻击前回复能量",
    "每点双攻",
    { max: null, stackId: "attackerTrait.attackerTraitStacks.e3e1d862" },
  ),
  合拍: stack(
    "attack_defense_percent",
    10,
    "累计相同项数",
    "每项物攻物防",
    {
      categories: ["physical"],
      max: 30,
      roles: ["attacker", "defender"],
    },
  ),
  和弦共振: stack(
    "attack_percent",
    50,
    "场上印记种类",
    "每种魔攻",
    { categories: ["magical"], max: 20 },
  ),
  共鸣: trigger(
    "fixed_power",
    20,
    "技能属于虫鸣",
    "触发威力",
    {
      conditionKey: "bugChirpSkill",
      conditionScope: "skill",
    },
  ),
  齐鸣: trigger(
    "fixed_power",
    20,
    "技能属于虫鸣",
    "触发威力",
    {
      conditionKey: "bugChirpSkill",
      conditionScope: "skill",
    },
  ),
  向心力: automatic("fixed_power", 30, "威力加成", {
    applies: ({ context }) =>
      Number(context.skillPosition) === 1 ||
      Number(context.skillPosition) === 2,
  }),
  张弛有度: trigger(
    "weekend_attack_weekday_defense_percent",
    40,
    "周末",
    "攻防加成",
    { editableEffect: false, roles: ["attacker", "defender"] },
  ),
  水翼飞升: trigger(
    "power_percent",
    30,
    "触发加成",
    "威力加成",
    {
      conditionKey: "waterWingAscentTriggered",
      conditionScope: "skill",
      editableEffect: false,
      roles: ["attacker", "defender"],
    },
  ),
  冻土: stack(
    "power_percent",
    10,
    "携带冰系技能数",
    "每层威力",
    {
      automaticStack: {
        label: "携带冰系技能数",
        skillTypes: ["冰"],
      },
      max: 4,
      types: ["地"],
    },
  ),
  拨浪鼓: stack(
    "fixed_power",
    10,
    "己方状态技能次数",
    "每层威力",
    { max: 20, types: ["毒", "萌"] },
  ),
  蒸汽膨胀: stack(
    "fixed_power",
    10,
    "己方火系技能次数",
    "每层威力",
    { max: 20 },
  ),
  蒸汽革命: stack(
    "fixed_power_physical_defense",
    10,
    "入场前己方火系技能次数",
    "每层威力",
    {
      defenseEffect: 5,
      defenseEffectLabel: "每层物防",
      max: 99,
      roles: ["attacker", "defender"],
    },
  ),
  定向精炼: stack(
    "power_percent",
    10,
    "己方防御技能次数",
    "每层威力",
    { max: 20, types: ["机械", "地"] },
  ),
  斗技: stack(
    "fixed_power",
    30,
    "应对成功次数",
    "每层威力",
    { max: null, stackId: "attackerTrait.attackerTraitStacks.b0f10b7e" },
  ),
  血型吸引: stack(
    "fixed_power",
    10,
    "敌方技能系别数",
    "每层威力",
    { max: 18 },
  ),
  搜刮: stack(
    "attack_percent",
    20,
    "敌方聚能或换宠次数",
    "每层魔攻",
    { categories: ["magical"], max: 20 },
  ),
  扫荡: stack(
    "split_attack_defense_percent",
    20,
    "敌方聚能或换宠次数",
    "每层魔攻",
    {
      categories: ["magical"],
      defenseEffect: 10,
      defenseEffectLabel: "每层魔防",
      max: 20,
      roles: ["attacker", "defender"],
    },
  ),
  冰雪魂魄: trigger(
    "power_percent",
    100,
    "暴风雪天气",
    "冰系威力",
    {
      conditionKey: "blizzardWeather",
      conditionScope: "battle",
      editableEffect: false,
      types: ["冰"],
    },
  ),
  淬炼火: stack(
    "attack_defense_percent",
    10,
    "己方火系技能次数",
    "每层攻防",
    {
      max: 10,
      roles: ["attacker", "defender"],
      speedEffect: 10,
      speedEffectLabel: "每层速度",
      speedMode: "flat",
    },
  ),
  猫精灵的礼物: stack(
    "attack_percent",
    40,
    "完整选择次数",
    "每层物攻",
    { categories: ["physical"], max: null, stackId: "attackerTrait.attackerTraitStacks.b0f10b7e" },
  ),
  贪得无厌: stack(
    "attack_percent",
    10,
    "每5%过量回复",
    "每层物攻",
    { categories: ["physical"], max: 20 },
  ),
  光度换算: stack(
    "fixed_power",
    30,
    "已使用火系技能次数",
    "每层威力",
    { max: 20, types: ["光"] },
  ),
  图书守卫者: trigger(
    "attack_percent",
    100,
    "入场时魔力为1",
    "双攻加成",
  ),
  圣火骑士: trigger(
    "power_percent",
    100,
    "应对成功",
    "触发加成",
    {
      conditionKey: "counterTriggered",
      conditionScope: "skill",
      editableEffect: false,
    },
  ),
  电流刺激: trigger(
    "fixed_power",
    40,
    "触发迸发",
    "触发威力",
    {
      conditionKey: "burstTriggered",
      conditionDefaultValue: true,
      conditionScope: "skill",
    },
  ),
  展翅: trigger(
    "final_damage_percent",
    25,
    "后于对手行动",
    "承伤增加",
    {
      conditionKey: "actedAfterEnemy",
      conditionScope: "skill",
      editableEffect: false,
      role: "defender",
    },
  ),
  狂欢开始: trigger(
    "final_damage_percent",
    25,
    "受到克制伤害",
    "承伤增加",
    {
      conditionKey: "receivedSuperEffectiveDamage",
      conditionScope: "skill",
      role: "defender",
    },
  ),
});

const LEGACY_EDITABLE_RULES = Object.freeze({
  偏振: automatic("damage_reduction_percent", 40, "减伤比例", {
    role: "defender",
  }),
  完全偏振: automatic("damage_reduction_percent", 50, "减伤比例", {
    role: "defender",
  }),
  绝对秩序: automatic("damage_reduction_percent", 50, "减伤比例", {
    role: "defender",
  }),
});

const DIRECT_DAMAGE_PATTERN =
  /(技能威力|威力|物攻|魔攻|双攻|伤害[-+]|受到.*伤害|攻防)/;
const INDIRECT_DAMAGE_PATTERN =
  /(对攻击自己的精灵造成|敌方获得(?:物攻|魔攻|双攻|攻防)|使(?:其|敌方)获得.*(?:物攻|魔攻|双攻|攻防).*[－-]|更换入场的精灵获得|受到致命伤害|保留1血|回复等量生命|随机奉献)/;

function numberFromDescription(description) {
  const match = String(description).match(/[+＋-](\d+)(%)?/);
  if (match) {
    return {
      effect: Number(match[1]),
      percent: match[2] === "%",
    };
  }
  if (String(description).includes("翻倍")) {
    return { effect: 100, percent: true };
  }
  return { effect: 0, percent: true };
}

function inferredRule(trait, role) {
  const description = trait?.description ?? "";
  if (!DIRECT_DAMAGE_PATTERN.test(description)) return null;
  if (INDIRECT_DAMAGE_PATTERN.test(description)) return null;
  const hasDefenseEffect =
    /(受到|承受|减伤|伤害[-－]|承伤)/.test(description);
  const hasOffenseEffect =
    /(技能威力|威力[+＋]|物攻[+＋]|魔攻[+＋]|双攻[+＋]|造成.*伤害)/.test(
      description,
    );
  if (role === "attacker" && hasDefenseEffect && !hasOffenseEffect) {
    return null;
  }
  if (role === "defender" && !hasDefenseEffect) return null;
  const { effect, percent } = numberFromDescription(description);
  if (effect <= 0) return null;
  const isDefense =
    role === "defender" &&
    /(受到|承受|伤害[-+])/.test(description);
  const kind = isDefense
    ? description.includes("伤害-")
      ? "damage_reduction_percent"
      : "final_damage_percent"
    : /(物攻|魔攻|双攻|攻防)/.test(description)
      ? "attack_percent"
      : percent
        ? "power_percent"
        : "fixed_power";
  if (/每.+(?:1|一)(?:次|层|只|点|种|个)/.test(description)) {
    return stack(
      kind,
      effect,
      "累计层数",
      percent ? "每层加成" : "每层威力",
      {
        role,
        stackKey: role === "defender" ? DEFENSE_STACK_KEY : ATTACK_STACK_KEY,
      },
    );
  }
  if (/(若|当|后|时|天气|队伍|应对成功|入场首回合)/.test(description)) {
    return trigger(
      kind,
      effect,
      "条件已触发",
      percent ? "触发加成" : "触发威力",
      { role },
    );
  }
  return automatic(
    kind,
    effect,
    percent ? "特性加成" : "特性威力",
    { role },
  );
}

export function getTraitEffectRule(trait, role = "attacker") {
  if (usesS3MidseasonRules(trait) && trait.name === "威慑") return null;
  if (getS5PreviewTraitInputs(trait, role) !== null) return null;
  const named = RULES[trait?.name] ?? LEGACY_EDITABLE_RULES[trait?.name];
  if (
    named &&
    ((named.roles ?? [named.role ?? "attacker"]).includes(role))
  ) {
    if (role === "defender" && named.stack) {
      return {
        ...named,
        stack: {
          ...named.stack,
          key:
            named.stack.key === ATTACK_STACK_KEY
              ? DEFENSE_STACK_KEY
              : named.stack.key,
        },
      };
    }
    return named;
  }
  if (
    trait?.provenance?.previewStatus?.adaptationStatus === "description-only"
  ) {
    return null;
  }
  return inferredRule(trait, role);
}

export function getTraitAutomaticStack(trait, role = "attacker", skills = []) {
  const automaticStack = getTraitEffectRule(trait, role)?.automaticStack;
  if (!automaticStack) return null;
  const matchingTypes = new Set(automaticStack.skillTypes ?? []);
  return {
    label: automaticStack.label,
    skillTypes: [...matchingTypes],
    value: skills.filter((skill) => matchingTypes.has(skill?.type)).length,
  };
}

export function hasNamedTraitEffectRule(trait, role = "attacker") {
  if (usesS3MidseasonRules(trait) && trait.name === "威慑") return false;
  const named = RULES[trait?.name];
  return Boolean(
    named &&
      (named.roles ?? [named.role ?? "attacker"]).includes(role),
  );
}

function traitSource(role) {
  return role === "defender" ? "defenderTrait" : "attackerTrait";
}

export function getTraitEffectInputs(trait, role = "attacker") {
  const previewInputs = getS5PreviewTraitInputs(trait, role);
  if (previewInputs !== null) return previewInputs;
  const hitCountInputs = getTraitHitCountInputs(trait, role);
  if (hitCountInputs.length > 0) return hitCountInputs;
  const source = traitSource(role);
  const inputs = traitControls(trait, role, source);
  return inputs.length ? normalizeTriggerControls(inputs, { source }) : inputs;
}

function traitOption({ value, label, summary }) {
  return { value, label: `${label}｜${summary}` };
}

function effectInput(defaultValue, key, label, max, percent) {
  return {
    defaultValue,
    key,
    label,
    max,
    min: 0,
    scope: "direction",
    suffix: percent ? "%" : "",
    type: "number",
  };
}

function traitControls(trait, role, source) {
  if (trait?.name === "戏耍" || trait?.name === "贪得无厌") {
    return [
      {
        contextKey: "attackerHpPercent",
        defaultValue: 100,
        label: "自身生命百分比",
        max: 100,
        min: 0,
        scope: "battle",
        type: "number",
      },
    ];
  }
  if (trait?.name === "衡量") {
    return [
      {
        contextKey: "balanceTriggered",
        defaultValue: false,
        label: "触发衡量",
        scope: "battle",
        type: "boolean",
      },
    ];
  }
  if (trait?.name === BEAST_FLOWER_TRAIT_NAME) {
    return [
      {
        contextKey: "bloodlineType",
        defaultValue: "",
        label: "血脉",
        options: [
          { value: "", label: "选择血脉" },
          ...BEAST_FLOWER_BLOODLINES.map(traitOption),
        ],
        scope: "direction",
        type: "choice",
      },
      {
        contextKey: "bloodlineActivated",
        defaultValue: false,
        label: "入场已触发",
        scope: "battle",
        type: "boolean",
      },
    ];
  }
  if (trait?.name === CONTRACT_SHAPE_TRAIT_NAME) {
    return [
      {
        contextKey: "contractBallType",
        defaultValue: "",
        label: "咕噜球",
        options: [
          { value: "", label: "选择咕噜球" },
          ...CONTRACT_BALLS.map(traitOption),
        ],
        scope: "direction",
        type: "choice",
      },
      {
        contextKey: "contractPrismEffect",
        defaultValue: "",
        label: "棱镜效果",
        options: [
          { value: "", label: "选择随机到的球" },
          ...CONTRACT_BALLS
            .filter(({ value }) => value !== "prism")
            .map(traitOption),
        ],
        scope: "direction",
        type: "choice",
        visibleWhen: {
          contextKey: "contractBallType",
          equals: "prism",
        },
      },
    ];
  }
  const rule = getTraitEffectRule(trait, role);
  if (!rule) return [];
  const inputs = [];
  if (trait?.name === "冰钻") {
    inputs.push({ key: "enemyTotalSkillCostAuto", label: "自动能耗", type: "boolean", defaultValue: true, scope: "direction" });
  }
  if (trait?.name === "得寸进尺") {
    return [
      { key: "rainWeather", label: "雨天", type: "boolean", defaultValue: false, scope: "battle" },
    ];
  }
  if (rule.condition) {
    inputs.push({ ...rule.condition, type: "boolean" });
  }
  if (rule.stack && !rule.automaticStack) {
    inputs.push({
      ...rule.stack,
      type: "number",
    });
  }
  if (rule.editableEffect !== false) {
    inputs.push(effectInput(
      rule.effect, source + "Effect", rule.effectLabel,
      rule.kind === "damage_reduction_percent" ? 100 : 500,
      rule.kind.includes("percent"),
    ));
  }
  if (rule.defenseEffect !== undefined) {
    inputs.push(effectInput(
      rule.defenseEffect, source + "SecondaryEffect", rule.defenseEffectLabel, 500, true,
    ));
  }
  if (rule.speedEffect !== undefined) {
    inputs.push(effectInput(
      rule.speedEffect, source + "SpeedEffect", rule.speedEffectLabel, 500,
      rule.speedMode === "percent",
    ));
  }
  return inputs;
}

function projectTraitInputs(context, trait, role) {
  const controls = getTraitEffectInputs(trait, role);
  return projectTraitRuntimeContext(context, trait, controls);
}

export function resolveBeastFlowerBloodlineTrait({
  traits = [],
  role = "attacker",
  context = {},
  skill = null,
} = {}) {
  const trait = traits.find(({ name }) => name === BEAST_FLOWER_TRAIT_NAME);
  if (!trait) return resolveBeastFlowerBloodline({ skill });

  const projected = projectTraitInputs(context, trait, role);
  return {
    ...resolveBeastFlowerBloodline({
      activated: projected.bloodlineActivated,
      bloodlineType: projected.bloodlineType,
      ownerRole: role,
      skill,
    }),
    traitId: trait.id,
  };
}

export function resolveContractShapeTrait({
  traits = [],
  role = "attacker",
  context = {},
  skill = null,
} = {}) {
  const trait = traits.find(({ name }) => name === CONTRACT_SHAPE_TRAIT_NAME);
  if (!trait) return resolveContractShape({ skill });

  const projected = projectTraitInputs(context, trait, role);
  return {
    ...resolveContractShape({
      ballType: projected.contractBallType,
      prismEffect: projected.contractPrismEffect,
      ownerRole: role,
      skill,
    }),
    traitId: trait.id,
  };
}

function finiteNumber(value, fallback) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function categoryMatches(rule, input) {
  if (!Array.isArray(rule.categories)) return true;
  if (rule.categories.includes(input.skill.category)) return true;
  if (input.skill.category !== "dual") return false;

  const physicalAttack = Number(input.attacker?.panelStats?.physicalAttack);
  const magicalAttack = Number(input.attacker?.panelStats?.magicalAttack);
  if (!Number.isFinite(physicalAttack) || !Number.isFinite(magicalAttack)) {
    return false;
  }
  const selectedCategory =
    physicalAttack >= magicalAttack ? "physical" : "magical";
  return rule.categories.includes(selectedCategory);
}

function typeMatches(rule, skill) {
  return !Array.isArray(rule.types) || rule.types.includes(skill.type);
}

function setAttack(result, amount) {
  result.attackLevelBonus = amount / 10;
  result.attackMultiplier = 1 + amount / 100;
}

function setDefense(result, side, amount, physicalInput) {
  result[side + "DefenseLevelBonus"] = amount / 10;
  if (side === "defender" && (!physicalInput || physicalInput.skill?.category === "physical")) {
    result.defenseLevelBonus = amount / 10;
  }
}

export function resolveTraitEffectRule(trait, role, input) {
  const previewEffect = resolveS5PreviewTraitEffect(trait, role, input);
  if (previewEffect !== null) return previewEffect;
  let rule;
  if (trait?.name !== BEAST_FLOWER_TRAIT_NAME && trait?.name !== CONTRACT_SHAPE_TRAIT_NAME) {
    rule = getTraitEffectRule(trait, role);
    if (!rule) return null;
  }
  const neutral = {
    attackLevelBonus: 0,
    attackerSpeedFlatBonus: 0,
    attackerSpeedLevelBonus: 0,
    attackerDefenseLevelBonus: 0,
    attackMultiplier: 1,
    defenseLevelBonus: 0,
    defenderDefenseLevelBonus: 0,
    defenderSpeedFlatBonus: 0,
    defenderSpeedLevelBonus: 0,
    damageReductionMultiplier: 1,
    finalDamageMultiplier: 1,
    fixedPowerAdd: 0,
    powerPercentAdd: 0,
    powerMultiplier: 1,
    step: null,
  };
  if (!rule) return neutral;
  input = {
    ...input,
    context: projectTraitInputs(input.context, trait, role),
  };
  if (trait?.name === "得寸进尺" && input.context.rainWeather === true) {
    input.context.traitActivated = true;
  }
  if (
    !categoryMatches(rule, input) ||
    !typeMatches(rule, input.skill) ||
    (rule.applies && !rule.applies(input, trait))
  ) {
    return neutral;
  }

  const triggered = rule.condition
    ? input.context[rule.condition.key] === true
    : true;
  const rawStacks = rule.stack
    ? rule.automaticStack
      ? (input.attacker.skillTypes ?? []).filter((type) =>
          rule.automaticStack.skillTypes.includes(type),
        ).length
      : input.context[rule.stack.key] ??
        (rule.useDefenderTotalCost ? input.defender.totalSkillCost : 0)
    : 1;
  const stacks = Math.max(0, Math.floor(finiteNumber(rawStacks, 0)));
  const isWeekendAttackWeekdayDefense =
    rule.kind === "weekend_attack_weekday_defense_percent";
  const active =
    (isWeekendAttackWeekdayDefense || triggered) &&
    (!rule.stack || stacks > 0 || rule.kind === "decay_attack_percent");
  const source = traitSource(role);
  const skillSpecificEffect = rule.fixedPowerBySkillName?.[input.skill?.name];
  const effect = Math.max(
    0,
    finiteNumber(
      skillSpecificEffect,
      finiteNumber(input.context[source + "Effect"], rule.effect),
    ),
  );
  const amount = active
    ? rule.kind === "decay_attack_percent"
      ? Math.max(0, finiteNumber(rule.baseEffect, 100) - stacks * effect)
      : effect * stacks
    : 0;
  const defenseEffect = Math.max(
    0,
    finiteNumber(
      input.context[source + "SecondaryEffect"],
      rule.defenseEffect ?? rule.effect,
    ),
  );
  const defenseAmount = active ? defenseEffect * stacks : 0;
  const speedEffect = Math.max(
    0,
    finiteNumber(input.context[source + "SpeedEffect"], rule.speedEffect ?? 0),
  );
  const speedAmount = active ? speedEffect * stacks : 0;
  // Keep the neutral result independent of fractional writes on active paths.
  const result = active ? Object.assign({}, neutral) : neutral;

  const attacking = role === "attacker";
  const side = attacking ? "attacker" : "defender";
  if (rule.kind === "attack_percent" || rule.kind === "decay_attack_percent") {
    setAttack(result, amount);
  } else if (rule.kind === "weekend_attack_weekday_defense_percent") {
    if (triggered && attacking) {
      setAttack(result, amount);
    }
    if (!triggered) {
      setDefense(result, side, amount);
    }
  } else if (rule.kind === "attack_defense_percent") {
    if (attacking) {
      setAttack(result, amount);
    }
    setDefense(result, side, amount);
  } else if (rule.kind === "split_attack_defense_percent") {
    if (attacking) {
      setAttack(result, amount);
    }
    setDefense(result, side, defenseAmount);
  } else if (rule.kind === "defense_percent") {
    setDefense(result, side, amount);
  } else if (rule.kind === "physical_defense_percent") {
    setDefense(result, side, amount, input);
  } else if (rule.kind === "power_percent") {
    result.powerPercentAdd = amount / 100;
    result.powerMultiplier = 1 + amount / 100;
  } else if (rule.kind === "fixed_power") {
    result.fixedPowerAdd = amount;
  } else if (rule.kind === "fixed_power_physical_defense") {
    if (attacking) {
      result.fixedPowerAdd = amount;
    }
    setDefense(result, side, defenseAmount, input);
  } else if (rule.kind === "damage_reduction_percent") {
    result.damageReductionMultiplier = Math.max(0, 1 - amount / 100);
  } else if (rule.kind === "final_damage_percent") {
    result.finalDamageMultiplier = 1 + amount / 100;
  } else if (rule.kind === "speed_flat") {
    result[side + "SpeedFlatBonus"] = amount;
  }

  if (rule.speedMode === "percent") {
    result[side + "SpeedLevelBonus"] = speedAmount / 10;
  } else if (rule.speedMode === "flat") {
    result[side + "SpeedFlatBonus"] = speedAmount;
  }

  if (!active) {
    return result;
  }
  result.step = {
    after:
      rule.kind === "fixed_power" ||
      (rule.kind === "fixed_power_physical_defense" && role === "attacker")
        ? result.fixedPowerAdd
        : rule.kind === "fixed_power_physical_defense"
          ? 1 + defenseAmount / 100
        : rule.kind === "speed_flat"
          ? amount
        : rule.kind === "attack_percent" ||
            rule.kind === "decay_attack_percent" ||
            rule.kind === "attack_defense_percent" ||
            rule.kind === "split_attack_defense_percent" ||
            rule.kind === "defense_percent" ||
            rule.kind === "physical_defense_percent" ||
            rule.kind === "weekend_attack_weekday_defense_percent"
          ? (rule.kind === "attack_defense_percent" ||
              rule.kind === "split_attack_defense_percent") &&
            role === "defender"
            ? 1 +
              (rule.kind === "split_attack_defense_percent"
                ? defenseAmount
                : amount) /
                100
            : rule.kind === "defense_percent" ||
                rule.kind === "physical_defense_percent"
              ? 1 + amount / 100
              : rule.kind === "weekend_attack_weekday_defense_percent"
                ? 1 + amount / 100
              : result.attackMultiplier
          : rule.kind === "power_percent"
            ? result.powerMultiplier
            : rule.kind === "damage_reduction_percent"
              ? result.damageReductionMultiplier
              : result.finalDamageMultiplier,
    before:
      rule.kind === "fixed_power" ||
      (rule.kind === "fixed_power_physical_defense" && role === "attacker") ||
      rule.kind === "speed_flat"
        ? 0
        : 1,
    input: rule.stack
      ? {
          ...(rule.defenseEffect === undefined ? {} : { defenseEffect }),
          effect,
          ...(rule.speedEffect === undefined ? {} : { speedEffect }),
          stacks,
        }
      : { effect, triggered },
    label: isWeekendAttackWeekdayDefense
      ? `${trait.name ?? trait.id} · ${triggered ? "周末双攻" : "平日双防"}`
      : rule.fixedPowerBySkillName
        ? `${trait.name ?? trait.id} · ${input.skill.name} +${effect}`
      : trait.name ?? trait.id,
    source: "reviewed-trait:interactive-effect-v1",
  };
  return result;
}

export const TRAIT_EFFECT_RULE_NAMES = Object.freeze(Object.keys(RULES));
import {
  BEAST_FLOWER_BLOODLINES,
  BEAST_FLOWER_TRAIT_NAME,
  resolveBeastFlowerBloodline,
} from "./beast-flower-bloodline.js";
import {
  CONTRACT_BALLS,
  CONTRACT_SHAPE_TRAIT_NAME,
  resolveContractShape,
} from "./contract-shape.js";
import { normalizeTriggerControls } from "./trigger-controls.js";
import { projectTraitRuntimeContext } from "./trait-runtime.js";
import { getTraitHitCountInputs } from "./trait-hit-count.js";
