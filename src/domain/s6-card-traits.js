import { normalizeTriggerControls } from "./trigger-controls.js";
import { projectTraitRuntimeContext } from "./trait-runtime.js";
import { ELEMENT_TYPES } from "./type-chart.js";

const memory = "诞生时的记忆";
const pencil = "魔法彩铅";
const eraser = "修正擦除";

// 被动效果及独立操作栏的说明保留在精灵卡上，精简版的彩铅选项跟随具体技能。
export function showTraitPanel(trait, { compact = false } = {}) {
  return Boolean(trait && !["伏击", "噼啪！", "噼啪噼啪！", "膨化", "抓到你了", "灵光一闪", "乌龟塔理论"].includes(trait.name) && (!compact || trait.name !== pencil));
}

// 本次技能的“触发应对”与上次应对留下的增益分开，不把加成提前算进触发招。
const responseLabels = {
  野性感官: "已应对 · 下次先手+1",
  思维之盾: "已应对 · 下次能耗-5",
  圣火骑士: "已应对 · 下次攻击威力+100%",
};
const isResponseTrait = trait => trait?.introducedSeason === "S6" &&
  Object.hasOwn(responseLabels, trait.name);

export function s6Response(traits, context) {
  const trait = traits.find(isResponseTrait);
  if (!trait) return null;
  const inputs = getS6CardInputs(trait, "attacker");
  const ready = projectTraitRuntimeContext(context, trait, inputs).s6CounterReady;
  return { name: trait.name, key: inputs[0].id, ready };
}

const yarnForms = new Map([
  ["理毛线", { target: "梭织团团", nextTrait: "团毛球", physicalStages: 5 }],
  ["团毛球", { target: "针织哼哼", nextTrait: "理毛线", healPercent: 50 }],
]);

export function getYarnTransformation(traitName) {
  return yarnForms.get(traitName);
}

export function isPencilAttack(skill) {
  return skill?.type === "普通" && ["physical", "magical", "dual"].includes(skill.category);
}

export function showPencilChoice(input, skill, defenderTrait) {
  return input.contextKey !== "s6PencilDamageType" ||
    (isPencilAttack(skill) && defenderTrait?.name !== eraser);
}

const pencilInputs = normalizeTriggerControls([{
  contextKey: "s6PencilDamageType", label: "魔法彩铅伤害系别", type: "choice", scope: "slot",
  options: [{ value: "", label: "请选择随机结果" }, ...ELEMENT_TYPES.map(value => ({ value, label: value }))],
}], { source: "attackerTrait" });

function memoryInputs(role) {
  const source = role + "Trait";
  const prefix = source + "S6";
  return normalizeTriggerControls([
    { key: prefix + "MoeLayers", type: "number", label: "自身萌化层数", min: 0, defaultValue: 0 },
    { key: prefix + "EnemyMoeLayers", type: "number", label: "敌方萌化层数", min: 0, defaultValue: 0 },
    { key: prefix + "EnemyMoeGained", type: "boolean", label: "本回合敌方获得萌化" },
    { key: prefix + "EggForm", type: "choice", label: "精灵蛋", options: [
      { value: "", label: "无" }, { value: "own", label: "自身" },
      { value: "enemy", label: "敌方" }, { value: "both", label: "双方" },
    ] },
  ], { source });
}

const memoryControls = { attacker: memoryInputs("attacker"), defender: memoryInputs("defender") };

const whaleInputs = normalizeTriggerControls([{
  key: "s6WhaleAscended", type: "boolean", label: "首领化当回合", defaultValue: false,
}], { source: "attackerTrait" });

export const whaleTurnControl = whaleInputs[0].id;

// 官片中首领化当回合的天洪为 1 费。鲸涛自身的 -3 也参与翻倍。
export function s6SlotCost(user, position, context) {
  const whale = user.traits?.find(trait => trait.name === "鲸涛");
  const ascended = whale && projectTraitRuntimeContext(context, whale, whaleInputs).s6WhaleAscended;
  const accelerated = (position === 3 || position === 4) && user.traits?.some(t => t.name === "向心加速度");
  const doubled = whale || user.traits?.some(t => t.name === "倾轧" && t.s6Adjusted);
  return { factor: doubled ? 2 : 1, discount: (ascended ? 3 : 0) + (accelerated ? 1 : 0),
    source: whale ? "鲸涛" : doubled ? "倾轧" : accelerated ? "向心加速度" : null };
}

export function getS6CardInputs(trait, role) {
  if (trait?.name === "鲸涛") return role === "attacker" ? whaleInputs : [];
  if (isResponseTrait(trait)) return role === "attacker" ? normalizeTriggerControls([{
    key: "s6CounterReady", type: "boolean", label: responseLabels[trait.name], scope: "battle",
  }], { source: "attackerTrait" }) : [];
  if (trait?.name === memory) return memoryControls[role].filter(c => c.contextKey.endsWith("EnemyMoeGained"));
  if (trait?.name === pencil) return role === "attacker" ? pencilInputs : [];
  const yarn = getYarnTransformation(trait?.name);
  if (yarn) {
    const source = role + "Trait";
    return normalizeTriggerControls([{
      key: source + "S6YarnTransform", type: "boolean", action: "s6-yarn-transform",
      label: "已获2层萌化 · 变为" + yarn.target,
    }], { source });
  }
  return trait?.name === eraser ? [] : null;
}

// 伤害系别用于克制判定。技能本身仍保留原系别，供本系、威力和技能条件使用。
export function resolveS6DamageType(attacker, defender, skill, context) {
  if (defender.traits.some(t => t.name === eraser)) return { type: "普通", source: eraser };
  const trait = attacker.traits.find(t => t.name === pencil);
  if (!trait || !isPencilAttack(skill)) return { type: skill.type };
  const { s6PencilDamageType } = projectTraitRuntimeContext(context, trait, pencilInputs);
  return { type: ELEMENT_TYPES.includes(s6PencilDamageType) ? s6PencilDamageType : null, source: pencil };
}

export function readS6Memory(role, context, trait) {
  const fields = projectTraitRuntimeContext(context, trait, memoryControls[role]);
  const prefix = role + "TraitS6";
  const layers = key => Math.max(0, Math.trunc(Number(fields[prefix + key]) || 0));
  return {
    own: layers("MoeLayers"), enemy: layers("EnemyMoeLayers"),
    gained: fields[prefix + "EnemyMoeGained"] === true, egg: fields[prefix + "EggForm"],
  };
}

// 旧分享使用特性上下文。新对局的层数只跟随场上精灵，龙炎只记回合触发条件。
export function memoryGainedKey(role) {
  return memoryControls[role].find(input => input.contextKey.endsWith("EnemyMoeGained")).id;
}

export function resolveS6Memory(attacker, defender, context) {
  const own = attacker.traits.find(t => t.name === memory);
  const enemy = defender.traits.find(t => t.name === memory);
  if (!own && !enemy) return null;
  const a = own && readS6Memory("attacker", context, own);
  const b = enemy && readS6Memory("defender", context, enemy);
  const selfLayers = attacker.s6Turn?.moe ?? Math.max(a?.own ?? 0, b?.enemy ?? 0);
  const enemyLayers = defender.s6Turn?.moe ?? Math.max(a?.enemy ?? 0, b?.own ?? 0);
  return {
    egg: Boolean((a?.egg || b?.egg) && attacker.s6Turn?.moe == null && defender.s6Turn?.moe == null),
    linked: {
      ...(selfLayers ? { attackerMoeActive: true } : {}),
      ...(enemyLayers ? { enemyMoeActive: true } : {}),
      ...(selfLayers + enemyLayers ? { totalMoeStacks: selfLayers + enemyLayers } : {}),
    },
  };
}
