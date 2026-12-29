import { withS6BossSkills } from "../shared/domain/battle-form.js";
import { getSkill, getSpirit } from "../shared/domain/calculator-view-model.js";
import { getEffectiveTraits } from "../shared/domain/effective-traits.js";
import { skillEntriesForMode } from "../shared/domain/skill-result/loadout.js";
import { burnDecayLayers } from "../shared/domain/s6-burn-lifesteal.js";
import { getYarnTransformation, readS6Memory, whaleTurnControl } from "../shared/domain/s6-card-traits.js";
import { s6PoisonEffects } from "../shared/domain/s6-poison.js";
import { fieldShieldPercent, firstActionTraits, flashChoices } from "../shared/domain/s6-turn.js";

const energySkills = ["糖酵解", "合劲", "离魂术", "墓地鬼火", "未竟之念", "怨灵", "自体传播"];
const poisonSkills = ["投毒", "鸩毒", "疫病吐息", "破溃", "以毒攻毒"];
const shieldLabels = { current: "本回合", extend: "持续至下回合", next: "本回合防御冷却" };

function sideInfo(state, snapshot, side, direction, label) {
  const row = state.sides[side];
  const spirit = getSpirit(snapshot, row);
  const traits = getEffectiveTraits(snapshot, { ...row, spirit }).map(t => t.displayName ?? t.name);
  const skills = skillEntriesForMode(row, state.mode).map(entry => getSkill(snapshot, entry)?.name);
  const turn = row.s6Turn ?? {};
  const { context, overrides } = state.directions[direction];
  const memory = traits.includes("诞生时的记忆");
  const pending = memory && readS6Memory("attacker", context).gained;
  const whale = traits.includes("鲸涛") && context?.[whaleTurnControl];
  const timed = whale || pending || turn.future?.length || turn.ban || turn.flash || turn.grounded ||
    turn.anger || turn.interrupted || turn.fieldShield;
  return { side, spirit, label, turn, traits, skills, overrides, memory, pending, whale, timed };
}

// 只看当前模式的技能和生效特性。影响双方的开关在组装控件前统一判断。
export function turnPanel(snapshot, input) {
  const state = withS6BossSkills(snapshot, input);
  const rows = [sideInfo(state, snapshot, "attacker", "forward", "攻击方"),
    sideInfo(state, snapshot, "defender", "reverse", "防守方")];
  const memory = rows.some(row => row.memory);
  const energy = rows.some(({ traits, skills, turn }) =>
    traits.some(t => ["致：未来", "甜味信息素", "交叉步法"].includes(t)) ||
    skills.some(s => energySkills.includes(s)) || turn.future?.length || turn.deltaEnergy || Number.isInteger(turn.energy));
  const has = (trait, skill) => rows.some(row => row.traits.includes(trait) || (skill && row.skills.includes(skill)));
  for (const [i, row] of rows.entries()) {
    const { side, spirit, turn, traits, skills, pending, whale, overrides } = row;
    const enemy = rows[1 - i];
    const { positive, negative } = state.marks?.[side] ?? {};
    const status = state.negativeStatuses?.[side] ?? {};
    const venom = traits.includes("饮鸩止渴");
    const poison = enemy.traits.includes("花羽粉") || enemy.skills.some(name =>
      Object.hasOwn(s6PoisonEffects, name) || poisonSkills.includes(name));
    const yarn = traits.map(getYarnTransformation).find(Boolean);
    const floating = traits.includes("自由飘");
    const flashes = traits.includes("灵光一闪") ? flashChoices.filter(name => skills.includes(name)) : [];
    const controls = [];
    const add = (key, text, type = "button", value = turn[key], max = 99) =>
      controls.push({ key, text, type, value, max });
    if (energy) add("energy", "当前能量", "number", turn.energy, traits.includes("伏击") ? 5 : 10);
    if (skills.includes("糖酵解")) add("restore", "回复 1 能量");
    if (traits.includes("甜味信息素")) add("spent", "已耗 " + (turn.spent ?? 0) + "/10 · 补记 +1", "button", 1);
    if (traits.some(t => firstActionTraits.includes(t))) add("firstAction", "首次行动 · 多用一次", "toggle");
    if (turn.nextExtra > 0) add("clearExtra", "下次出招 +" + turn.nextExtra + " 次 · 清除");
    if (traits.includes("膨化")) add("burnTrigger", "膨化 · 敌方灼烧 +8");
    if (traits.includes("抓到你了")) add("iceTrigger", "抓到你了 · 敌方冻结 +1、能耗 +1");
    if (flashes.length) add("flash", "灵光一闪", "picker");
    if (traits.includes("反折鳍")) add("fin", "反折鳍 · 能耗 −3", "toggle");
    if (skills.includes("投毒")) add("poisonApplications", "已施毒次数", "number");
    if (poison) add("poison", "中毒层数", "number", status.poison ?? 0);
    if (traits.includes("花羽粉")) {
      add("flowerFirst", "花羽粉 · 本次先手", "toggle");
      add("flowerPoison", "附加中毒层数", "number");
    }
    const decay = traits.includes("血与火之诗") ? burnDecayLayers(overrides) : 0;
    if (traits.includes("血与火之诗")) add("burnDecay", "灼烧已衰减层数", "number", decay);
    if (venom) {
      add("poisonLoss", "敌方累计毒伤 %", "number", turn.poisonLoss, 9999);
      if (!turn.venomExhausted) add("venomExhausted", "力竭 · 己方毒印 +5");
    }
    if ((memory || traits.includes("弹溜溜") || yarn || floating || turn.moe > 0) && !turn.leave) {
      add("moe", "萌化层数", "number", turn.moe ?? (yarn ? "" : 0));
      if (memory || turn.egg) add("egg", "变蛋", "toggle");
      if (yarn && !turn.egg && (turn.moe >= 2 || (turn.moe == null && !memory))) {
        add("yarn", "已获 2 层萌化 · 变为" + yarn.target);
      }
    }

    const flags = [
      positive?.id === "grating" && "光栅 ×" + positive.stacks,
      turn.anger && "激怒 · 除" + getSkill(snapshot, turn.anger)?.name + "外能耗 +3 · " + turn.anger.turns + " 回合",
      turn.grounded && "禁足 " + turn.grounded + " 回合",
      status.parasitism && has(null, "自体传播") && "寄生 ×" + status.parasitism,
      turn.costUp && "全技能能耗 +" + turn.costUp,
      negative?.id === "starfall" && negative.stacks && has("乌龟塔理论") && "星陨印记 ×" + negative.stacks,
      status.freeze && has("抓到你了", "雪迷") && "冻结 ×" + status.freeze,
      status.electrified && has(null, "感应起电") && "引电 ×" + status.electrified,
      floating && turn.moe > 0 && "自由飘 · 连击 +" + 3 * turn.moe,
      pending && !turn.egg && "回合末萌化 +1",
      spirit.moePending ? spirit.moePending + "六维待确认" : turn.egg && "初阶 ×80% · 攻击破壳",
      whale && "鲸涛 · 全技能能耗 −6",
      status.burn && has("膨化", "热失控") && "灼烧 ×" + status.burn,
      decay && "吸血 +" + decay * 20 + "%",
      (venom || poison) && negative?.id === "poison" && negative.stacks && "中毒印记 ×" + negative.stacks,
      venom && turn.poisonLoss >= 100 && "敌方魔力 −" + Math.floor(turn.poisonLoss / 100),
      venom && turn.venomExhausted && "已力竭",
      turn.interrupted && "硬门 · 技能被打断",
      turn.fieldShield && "力场护盾 · 减伤 " + fieldShieldPercent + "% · " + shieldLabels[turn.fieldShield],
      turn.web && "结网 · 下次攻击无视抵抗",
      turn.quench && "淬火 · 下次攻击威力 +100%",
      turn.ban && "画地为牢 · 仅本系 " + turn.ban + " 回合",
      turn.barrel && "木桶状态 · 行动或受击后解除",
      turn.tailwind && "纸鸢乘风 · 下次行动速度 +80",
      turn.discount && "全技能能耗 −" + turn.discount,
      turn.leave && "弹溜溜 · 已离场，请更换精灵",
      turn.donations && "随机奉献 ×" + turn.donations,
      turn.future?.length && "致：未来 · " + turn.future.map(n => n + " 回合后 +3").join("、"),
      traits.includes("交叉步法") && turn.steps?.length === 1 && "交叉步法 1/2",
      turn.deltaEnergy && "能量变化 " + (turn.deltaEnergy > 0 ? "+" : "") + turn.deltaEnergy,
    ].filter(Boolean);
    Object.assign(row, { flags, flashes, controls });
  }
  return { rows: rows.filter(row => row.controls.length || row.flags.length), timed: rows.some(row => row.timed), energy };
}
