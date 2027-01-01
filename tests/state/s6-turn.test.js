// @vitest-environment node
import { beforeAll, it, expect } from "vitest";
import { buildS6PreviewRuntime } from "../../scripts/s6-announcement.mjs";
import { withCalculatorExtras } from "../../src/data/snapshot-extras.js";
import { buildCalculatorViewModel, getPanelView, getSpirit, getTraitView } from "../../src/domain/calculator-view-model.js";
import { createInitialState } from "../../src/state/defaults.js";
import { selectSpirit, switchBattleForm } from "../../src/state/calculator-session.js";
import { applyBattleActivation, applyYarnTransformation } from "../../src/state/battle-activation.js";
import { s6TurnAction } from "../../src/state/s6-turn.js";
import { isValidS6Turn } from "../../src/state/s6-turn-storage.js";
import { getSkillChoices } from "../../src/domain/skill-loadout.js";
import { carriedSkillTotalCost } from "../../src/domain/skill-result/loadout.js";

let snapshot;
beforeAll(async () => { snapshot = withCalculatorExtras(await buildS6PreviewRuntime()); }, 20000);
const spirit = name => snapshot.spirits.find(row => row.fullName === name).id;
function entry(name, context = {}, power) {
  return { skillId: snapshot.skills.find(row => row.name === name).id, context,
    ...(power ? { overrides: { powerOverride: { mode: "static", value: power } } } : {}) };
}
function battle(attacker, defender, a, b = []) {
  const state = createInitialState(snapshot);
  state.mode = "four";
  for (const [side, name, skills] of [["attacker", attacker, a], ["defender", defender, b]]) {
    state.sides[side].spiritId = spirit(name);
    state.sides[side].skills.four = Array.from({ length: 4 }, (_, i) => skills[i] ?? null);
  }
  return state;
}
const view = state => buildCalculatorViewModel({ state, snapshot, activeDirection: "forward" });
const results = state => view(state).result.results;
const turn = (state, action, amount, side = "attacker") => s6TurnAction(state, snapshot, side, action, amount);
const replace = (state, name, side = "attacker") => selectSpirit(state, { side, snapshot, spiritId: spirit(name),
  initialState: createInitialState(snapshot) }).state;
function use(state, skillIndex = 0, side = "attacker") {
  const result = applyBattleActivation({ state, side, skillIndex, snapshot, calculation: view(state).calculation });
  expect(result.applied, result.reason).toBe(true);
  return result.state;
}

it("罗卡德留场时特性减伤跟随自身，换对手保留，防御技能单独乘算", () => {
  // 首次登场和换回均走实战预设，避免把罗隐满魔攻和固执零魔攻的伤害拿来比较。
  const start = replace(replace(battle("迪莫", "魔力猫", []), "罗隐"), "罗卡德", "defender");
  start.sides.attacker.skills.four[0] = entry("水炮");
  start.sides.defender.skills.four[0] = entry("力场护盾");
  const before = results(start)[0].mainDamage;
  const state = use(use(start));
  const protectedDamage = results(state)[0].mainDamage;
  expect(protectedDamage).toBeLessThan(before);
  const back = replace(replace(state, "魔力猫"), "罗隐");
  back.sides.attacker.skills.four[0] = entry("水炮");
  expect(results(back)[0].mainDamage).toBe(protectedDamage);
  const shield = use(state, 0, "defender");
  expect(results(shield)[0].damageReductionMultiplier).toBeCloseTo(0.24);
  start.directions.forward.reduction = 0.24;
  expect(results(shield)[0].mainDamage).toBe(results(start)[0].mainDamage);
  const fresh = replace(replace(state, "魔力猫", "defender"), "罗卡德", "defender");
  expect(results(fresh)[0].mainDamage).toBe(before);
});

it("火火水水火按受击结束重置，不同槽预览互不改写；追加施放逐次叠加", () => {
  let state = battle("罗隐", "罗卡德", [entry("火焰切割"), entry("水炮"),
    entry("双联脉冲", { burstTriggered: true }), entry("龙之利爪")]);
  const multipliers = [];
  for (const slot of [0, 0, 1, 1, 0]) {
    multipliers.push(results(state)[slot].damageReductionMultiplier);
    state = use(state, slot);
  }
  expect(multipliers).toEqual([1, 0.8, 1, 0.8, 1]);
  expect(results(state)[2].casts.map(x => x.damageReductionMultiplier)).toEqual([1, 0.8]);
  expect(results(state)[0].damageReductionMultiplier).toBe(0.8);
  expect(results(use(state, 2))[2].casts[0].damageReductionMultiplier).toBe(0.6);
  const back = replace(state, "迪莫");
  back.sides.attacker.skills.four = [entry("火焰切割"), entry("水炮"), null, null];
  expect(results(back).slice(0, 2).map(x => x.damageReductionMultiplier)).toEqual([0.8, 1]);
});

it("流火逐击叠保护，护盾单独乘算，零伤害不叠层", () => {
  const state = battle("长尾火鸟", "罗卡德", [entry("流火")], [entry("力场护盾")]);
  const seq = s => results(s)[0];
  expect(seq(state).hitDamages).toEqual([26, 21, 15]);
  expect(seq(use(state)).hitDamages).toEqual([10, 5, 5]);
  const shielded = use(state, 0, "defender");
  expect(seq(shielded).hitDamages).toEqual([10, 8, 6]);
  expect(seq(use(shielded)).damageReductionMultiplier).toBeCloseTo(0.16);
  state.directions.forward.reduction = 0;
  const immune = use(state);
  immune.directions.forward.reduction = 1;
  expect(seq(immune).hitDamages).toEqual([26, 21, 15]);
  state.directions.forward.reduction = 0.04;
  expect(seq(state).hitDamages).toEqual([1, 0, 0]);
  const partial = use(state);
  partial.directions.forward.reduction = 1;
  expect(seq(partial).hitDamages).toEqual([21, 15, 10]);
});

it("反向以实际伤害系别记录魔法彩铅，免伤和忽略特性不叠层", () => {
  const state = battle("罗卡德", "彩尖猬", [], [
    ...["火", "水"].map(type => entry("先发制人", { s6PencilDamageType: type })),
    entry("乘胜追击", { s6PencilDamageType: "火", skillUseCount: 2 }),
  ]);
  const check = s => view(s).calculation.reverse.results.slice(0, 2).map(x => x.damageReductionMultiplier);
  const combo = s => view(s).calculation.reverse.results[2];
  expect(check(use(state, 0, "defender"))).toEqual([0.8, 1]);
  expect(combo(state).hitDamages).toEqual([98, 79, 59]);
  expect(check(use(state, 2, "defender"))).toEqual([0.4, 1]);
  state.directions.reverse.reduction = 0;
  const zero = use(state, 0, "defender");
  zero.directions.reverse.reduction = 1;
  expect(check(zero)).toEqual([1, 1]);
  zero.sides.attacker.ignoreTraits = true;
  expect(combo(zero).hitDamages).toEqual([98, 98, 98]);
  const ignored = use(zero, 2, "defender");
  ignored.sides.attacker.ignoreTraits = false;
  expect(check(ignored)).toEqual([1, 1]);
});

it.each([false, true])("力场护盾应对成功=%s，自动到期，手动减伤独立，额外冷却只限下回合防御招", ok => {
  const state = battle("迪莫", "罗卡德", [entry("水炮")],
    [entry("力场护盾", { defenseCounterSucceeded: ok }), entry("电磁偏转"), entry("追踪弹")]);
  state.directions.forward.reduction = 0.75;
  const active = use(state, 0, "defender");
  const reduction = s => results(s)[0].damageReductionMultiplier;
  expect(reduction(active)).toBeCloseTo(0.3);
  expect(isValidS6Turn(active.sides.defender.s6Turn)).toBe(true);
  const released = turn(use(active, 0, "defender"), "end");
  expect(reduction(released)).toBe(0.75);
  const next = turn(active, "end");
  expect(reduction(next)).toBeCloseTo(ok ? 0.3 : 0.75);
  expect(next.directions.reverse.overrides.activeDefenseStatus).toBeNull();
  const calculation = view(next).calculation;
  for (const skillIndex of [0, 1]) {
    const attempt = applyBattleActivation({ state: next, side: "defender", snapshot, calculation, skillIndex });
    expect(attempt.applied).toBe(!ok);
    if (ok) {
      expect(attempt.state).toBe(next);
      expect(calculation.reverse.results[skillIndex].reason).toContain("防御技能冷却");
    }
  }
  const end = turn(ok ? use(next, 2, "defender") : next, "end", null, "defender");
  expect(reduction(end)).toBe(0.75);
  expect(reduction(turn(end, "end"))).toBe(0.75);
  expect(view(end).calculation.reverse.results[0].usageSummary.appliedEffects).toEqual([]);
  expect(reduction(use(end, 0, "defender"))).toBeCloseTo(0.3);
});

it("单技能力场护盾跟随留场者，换自己清除，能量不足不启动", () => {
  const state = battle("罗卡德", "迪莫", []);
  state.mode = "single";
  state.sides.attacker.skills.single = entry("力场护盾");
  state.sides.defender.skills.single = entry("火焰切割");
  state.directions.forward.context = { defenseCounterSucceeded: true };
  const cast = s => applyBattleActivation({ state: s, side: "attacker", skillMode: "single",
    skillIndex: 0, snapshot, calculation: view(s).calculation });
  const failed = cast(turn(state, "energy", 0));
  expect(failed.applied).toBe(false);
  expect(failed.state.sides.attacker.s6Turn.fieldShield).toBeUndefined();
  const active = cast(state).state;
  const changed = replace(active, "罗隐", "defender");
  changed.sides.defender.skills.single = entry("水炮");
  expect(view(turn(changed, "end")).calculation.reverse.results[0].damageReductionMultiplier).toBe(0.4);
  expect(replace(active, "罗隐").sides.attacker.s6Turn?.fieldShield).toBeFalsy();
});

it("野性感官只让下一次行动先手 +1，技能同优先级仍比速度，手动先后手优先", () => {
  const start = battle("针叶巡林（永生的样子）", "立方人", [
    entry("虫击", { counterTriggered: true }), entry("疾风刺"), entry("打湿"), entry("疾风刺", { actedBeforeEnemy: false }),
  ], [entry("顶端优势")]);
  expect(results(start)[1].hitCount).toBe(1);
  const primed = turn(use(start), "end");
  expect(results(primed)[1].hitCount).toBe(3);
  expect(results(primed)[3].hitCount).toBe(1);
  expect(results(use(primed, 2))[1].hitCount).toBe(1);
  primed.sides.defender.skills.four[0] = entry("全力撞击");
  expect(results(primed)[1].hitCount).toBe(1);
});

it("思维之盾需招式确实应对成功，减耗不透支，失败不消耗，换对手保留，换自己清除", () => {
  const start = battle("游蛇魔使（永生的样子）", "立方人", [
    entry("剧毒", { counterDefenseSucceeded: true }), entry("吞噬"), entry("打湿"), entry("泡沫幻影"),
  ]);
  expect(results(use(start, 3))[1].skillCost).toBe(6);
  const primed = replace(use(turn(start, "energy", 2)), "纸鸢儿", "defender");
  expect(primed.sides.attacker.s6Turn.energy).toBe(0);
  expect(results(primed)[1].skillCost).toBe(1);
  expect(results(primed)[2].skillCost).toBe(0);
  const blocked = applyBattleActivation({ state: primed, snapshot, side: "attacker", skillIndex: 1, calculation: view(primed).calculation });
  expect(blocked.applied).toBe(false);
  expect(results(blocked.state)[1].skillCost).toBe(1);
  expect(results(use(primed, 2))[1].skillCost).toBe(6);
  const changed = replace(primed, "炽心勇狮（永生的样子）");
  changed.sides.attacker.skills.four[0] = entry("燃尽");
  expect(results(changed)[0].actualPower).toBe(155);
});

it("圣火骑士与淬火各计一次，解除撤销，应对后跨状态技、回合与对手保留到首攻", () => {
  const start = battle("炽心勇狮（永生的样子）", "立方人", [
    entry("淬火", { defenseCounterSucceeded: true }), entry("打湿"), entry("燃尽"), entry("虫击", { counterTriggered: true }),
  ]);
  const lion = getSpirit(snapshot, start.sides.attacker);
  expect(getTraitView(snapshot, lion, "attacker").inputs.map(c => c.contextKey)).toEqual(["s6CounterReady"]);
  expect(getTraitView(snapshot, lion, "defender").inputs).toEqual([]);
  expect(getTraitView(snapshot, getSpirit(snapshot, { spiritId: spirit("炽心勇狮") })).inputs[0].contextKey).toBe("counterTriggered");
  const power = state => results(state)[2].actualPower;
  expect(power(start)).toBe(155);
  expect(power(use(start, 3))).toBe(310);
  const primed = use(start);
  expect(power(primed)).toBe(465);
  expect(power(use(primed))).toBe(155);
  const held = replace(turn(use(primed, 1), "end"), "轮滑豆", "defender");
  expect(power(held)).toBe(465);
  expect(power(use(held, 2))).toBe(155);
});

it("纸鸢乘风须换人才能加速，状态技能也消耗下一次行动", () => {
  const start = battle("纸鸢儿", "立方人", [entry("飞羽")]);
  const switched = replace(start, "不倒奇驹");
  switched.sides.attacker.skills.four = [entry("摇晃"), entry("全力撞击"), null, null];
  const speed = state => results(state)[1].combatPanel.attacker.speed;
  const after = use(switched);
  expect(speed(switched) - speed(after)).toBe(80);
  expect(speed(use(after, 1))).toBe(speed(after));
});
it("致：未来连续两次分开结算，回能跟随换入者，按上限计算糖酵解", () => {
  let state = battle("寄远舟", "恶魔狼", [entry("未竟之念")]);
  expect(results(state)[0]).toMatchObject({ status: "needs_input", skillCost: 3, totalDamage: null });
  state = turn(state, "energy", 5, "defender");
  expect(results(state)[0].actualPower).toBe(80);
  state.sides.attacker.skills.four[1] = entry("墓地鬼火");
  state.sides.attacker.skills.four[2] = entry("未竟之念");
  for (const result of results(state).slice(0, 3)) expect(result.linkedMoeConditions.enemyEnergy).toBe(5);
  state = use(state);
  expect(results(state)[0].actualPower).toBe(130);
  expect(state.sides.defender.s6Turn.energy).toBe(4);
  state = use(turn(state, "end"));
  expect(state.sides.attacker.s6Turn.future).toEqual([1, 2]);
  state = replace(state, "轮滑豆");
  state.sides.attacker.skills.four = [entry("糖酵解"), null, null, null];
  state = turn(turn(state, "energy", 6), "end");
  expect(state.sides.attacker.s6Turn.energy).toBe(9);
  expect(results(state)[0].actualPower).toBe(45);
  state = turn(turn(state, "end"), "end");
  expect(state.sides.attacker.s6Turn.energy).toBe(10);
  expect(results(state)[0].actualPower).toBe(60);
});
it("画地为牢只禁非本系，计算与使用都限制，三回合后恢复", () => {
  let state = battle("恶魔狼", "彩尖猬", [entry("全力撞击")], [entry("画地为牢")]);
  state = use(state, 0, "defender");
  expect(results(state)[0].reason).toMatch(/画地为牢/);
  expect(applyBattleActivation({ state, snapshot, side: "attacker", skillIndex: 0 }).applied).toBe(false);
  state = turn(turn(state, "end"), "end");
  expect(results(state)[0].reason).toContain("1回合");
  expect(results(turn(state, "end"))[0].actualPower).toBe(65);
});
it("占星术可按本次显示威力直接计算，清空后仍需输入，静态威力另算加成", () => {
  const slot = entry("占星术", { s6BaseCost: 3 });
  const state = battle("绿草精灵", "迪莫", [slot]);
  expect(results(state)[0]).toMatchObject({ status: "needs_input", reason: expect.stringContaining("显示威力") });
  slot.overrides = { powerOverride: { mode: "panel", value: 80 } };
  const hit = results(state)[0];
  expect(hit).toMatchObject({ status: "exact", panelPower: 80, skillCost: 3, powerSource: "manual-panel" });
  expect(hit.totalDamage).toBeGreaterThan(0);
  expect(hit.staticPower).toBeUndefined();
  state.marks.attacker.positive = { id: "reassembly", stacks: 1 };
  expect(results(state)[0]).toMatchObject({ status: "needs_input", reason: expect.stringContaining("重组") });
  slot.overrides.powerOverride.mode = "static";
  const rolled = results(state)[0];
  expect(rolled).toMatchObject({ status: "exact", staticPower: 80, panelPower: 50, powerSource: "manual-static" });
  expect(rolled.formulaSteps.some(step => step.label === "手动静态威力")).toBe(true);
  expect(rolled.reassemblyDamage).toBeGreaterThan(0);
  delete slot.overrides;
  expect(results(state)[0].status).toBe("needs_input");
});

it("降灵按自学与技能石编号区分能耗，选招、实战和携带总费一致", () => {
  const skills = Object.fromEntries(snapshot.skills.map(skill => [skill.id, skill]));
  for (const [name, cost] of [["小红侍", 4], ["绯纱魅影", 4], ["迪莫", 2]]) {
    const state = battle(name, "立方人", [entry("降灵")]);
    const user = state.sides.attacker;
    expect(getSkillChoices(snapshot, user.spiritId).find(row => row.name === "降灵").cost).toBe(cost);
    expect(carriedSkillTotalCost(user, "four", skills)).toBe(cost);
    expect(results(state)[0].skillCost).toBe(cost);
  }
});

it("甜味信息素按实际能耗跨档结余，未知费用不会使嗅迹加威力", () => {
  let state = battle("蜜糖砂翁", "立方人", [entry("嗅迹"), entry("占星术", {}, 40), entry("虫茧"), entry("信息素")]);
  state = use(state, 1);
  expect(results(state)[0].actualPower).toBe(50);
  state = use(turn(state, "spent", 9), 2);
  expect(state.sides.attacker.s6Turn).toMatchObject({ spent: 0, donations: 5 });
  expect(results(state)[0].actualPower).toBe(80);
  state = use(state, 3);
  expect(state.sides.attacker.s6Turn).toMatchObject({ spent: 4, donations: 6 });
});
it("膨化改为在栗鼠一侧手动触发，敌方出招不会重复烧伤", () => {
  const state = battle("轮滑豆", "爆米栗鼠", [entry("午夜噪音")]);
  const hit = use(state);
  expect(hit.negativeStatuses?.attacker?.burn ?? 0).toBe(0);
  const once = turn(hit, "burnTrigger", null, "defender");
  expect(once.negativeStatuses.attacker.burn).toBe(8);
  expect(turn(once, "burnTrigger", null, "defender").negativeStatuses.attacker.burn).toBe(16);
  expect(once.negativeStatuses.defender.burn).toBe(0);
});

it("交叉步法累计两个不同本系技能，重复不加速", () => {
  let state = battle("轮滑豆", "恶魔狼", [entry("能量轮", {}, 30), entry("刺藤")]);
  const speed = state => results(state)[1].combatPanel.attacker.speed;
  const base = speed(state);
  state = use(use(state));
  expect(speed(state)).toBe(base);
  state = use(state, 1);
  expect(speed(state)).toBe(base + 50);
  expect(speed(use(state, 1))).toBe(base + 50);
  const switched = replace(state, "立方人", "defender");
  expect(speed(switched)).toBe(base + 50);
  expect(view(switched).calculation.reverse.results[0].combatPanel.defender.speed).toBe(base + 50);
  expect(speed(use(switched, 1))).toBe(base + 50);
  expect(replace(switched, "恶魔狼").sides.attacker.s6Turn?.steps).toBeUndefined();
});
it("巴掌按本次获得萌化减耗，弹溜溜只在受击后清除并离场", () => {
  let state = battle("七珠猪", "不倒奇驹", [entry("巴掌", { attackerMoeActive: true })],
    [entry("摇晃"), entry("全力撞击")]);
  expect(results(state)[0].skillCost).toBe(2);
  state = use(use(state), 0, "defender");
  expect(state.sides.attacker.s6Turn.moe).toBe(1);
  state = use(state, 1, "defender");
  expect(state.sides.attacker.s6Turn).toMatchObject({ moe: 0, leave: true });
  expect(results(state)[0].reason).toMatch(/离场/);
  expect(view(state).calculation.reverse.results[1].reason).toContain("对方已离场");
  expect(replace(state, "轮滑豆").sides.attacker.s6Turn?.leave).toBeFalsy();
});
it("合劲按上回合应对恢复，测不准原理实际减耗不能减为负数", () => {
  let state = battle("针织哼哼", "抹抹擦", [entry("合劲", { s6GatherResponded: true }),
    entry("测不准原理", { s6CostLayers: 3 }), entry("全力撞击")]);
  state = use(turn(state, "energy", 3));
  expect(state.sides.attacker.s6Turn.energy).toBe(8);
  state = use(state, 1);
  expect(results(state)[2].skillCost).toBe(0);
});

it.each([true, false])("热失控只记一次 20 层并使火龙卷 5 连击，异常结算开关 %s", enabled => {
  const state = battle("爆米栗鼠", "恶魔狼", [entry("热失控"), entry("火龙卷", {}, 40)]);
  state.calculationOptions.includeNegativeStatusSettlement = enabled;
  expect(results(state)[1].hitCount).toBe(2);
  const next = use(state);
  expect(next.negativeStatuses.defender.burn).toBe(20);
  expect(results(next)[1].hitCount).toBe(5);
  const swapped = selectSpirit(next, { side: "defender", snapshot, spiritId: spirit("轮滑豆"),
    initialState: createInitialState(snapshot) }).state;
  expect(swapped.negativeStatuses.defender.burn).toBe(0);
  expect(results(swapped)[1].hitCount).toBe(2);
});

it("只换另一方保留在场者的换形、已结算的物攻和来源，换下本人重置", () => {
  const start = battle("恶魔狼", "针织哼哼", [entry("摇晃")], [entry("合劲")]);
  const after = applyYarnTransformation(use(start), { snapshot, side: "defender" }).state;
  const kept = replace(after, "立方人");
  expect(kept.sides.defender.battleForm.spiritId).toBe(spirit("梭织团团"));
  expect(kept.directions.reverse.overrides.physicalAttackLevelStageAdd).toBe(5);
  expect(kept.directions.reverse.overrides.gainSources.physicalAttackLevelStageAdd.sources[0].name).toBe("理毛线");
  expect(kept.directions.forward.overrides.fixedPowerAdd).toBeUndefined();
  expect(replace(kept, "纸鸢儿", "defender").directions.reverse.overrides.physicalAttackLevelStageAdd).toBeUndefined();
});

it("换对手后单技能全力撞击沿用次数与摇晃威力，不带入临时减伤或目标血量", () => {
  const start = use(battle("不倒奇驹", "恶魔狼", [entry("摇晃")]));
  start.mode = "single";
  start.sides.attacker.skills.single = entry("全力撞击").skillId;
  const hit = state => applyBattleActivation({ state, snapshot, side: "attacker", skillMode: "single",
    skillIndex: 0, calculation: view(state).calculation }).state;
  const used = hit(start);
  Object.assign(used.directions.forward, { reduction: 0.5, currentHp: 27 });
  const kept = replace(used, "立方人", "defender");
  expect(kept.directions.forward).toMatchObject({ reduction: 1, currentHp: null });
  expect(results(kept)[0]).toMatchObject({ skillCost: 4, actualPower: 95 });
  expect(results(hit(kept))[0]).toMatchObject({ skillCost: 6, actualPower: 95 });
});

it("萌化沿本分支逐阶后退，变蛋只缩放一次，攻击按初阶预览并在确认后破壳", () => {
  const start = battle("罗隐", "幻晶龙炎", [entry("水弹枪"), entry("合劲")], [entry("梦回童年")]);
  const active = state => getSpirit(snapshot, state.sides.attacker);
  const panel = state => getPanelView(active(state), state.sides.attacker).map(row => row.panel);
  const one = turn(start, "moe", 1);
  const two = turn(one, "moe", 2);
  expect(active(one).fullName).toBe("阿米樱");
  expect(active(two).fullName).toBe("阿米亚特");
  const egg = use(start, 0, "defender");
  expect(egg.sides.attacker.s6Turn).toMatchObject({ moe: 3, egg: true });
  expect(panel(egg)).toEqual(panel(two).map(n => Math.round(n * 0.8)));
  const { panelStats, finalPanelStats } = view(egg).sides.attacker;
  expect(finalPanelStats.physicalAttack).toBe(panelStats.physicalAttack);
  expect(finalPanelStats.magicalAttack).toBe(panelStats.magicalAttack);
  expect(panel(turn(egg, "moe", 99))).toEqual(panel(egg));
  expect(results(egg)[0].totalDamage).toBeGreaterThan(0);
  expect(results(egg)[0].totalDamage).toBe(results(two)[0].totalDamage);
  expect(use(egg, 1).sides.attacker.s6Turn.egg).toBe(true);
  const broken = use(egg);
  expect(active(broken).fullName).toBe("阿米亚特");
  expect(panel(broken)).toEqual(panel(two));
  expect(broken.sides.attacker.skills.four[0].skillId).toBe(start.sides.attacker.skills.four[0].skillId);
  expect(active(turn(egg, "egg", false)).fullName).toBe("罗隐");
});

it("残血退阶、成蛋与破壳保留生命点数，并按新上限同步百分比", () => {
  const start = battle("幻晶龙炎", "罗隐", [entry("梦回童年")], [entry("水弹枪")]);
  const hp = Math.round(view(start).result.defenderMaxHp * 0.49);
  Object.assign(start.directions.forward, { currentHp: hp, context: { currentHpPercent: 49 } });
  const one = turn(start, "moe", 1, "defender");
  const egg = turn(one, "egg", true, "defender");
  const broken = use(egg, 0, "defender");
  for (const state of [one, egg, broken]) {
    const result = view(state).result;
    expect(result.defenderHp).toBe(hp);
    expect(result.defenderHpPercent).toBeCloseTo(hp * 100 / result.defenderMaxHp, 1);
  }
  expect(turn(start, "moe", 0, "defender").directions.forward.context.currentHpPercent).toBe(49);
});

it("只换对手不丢龙炎本回合已触发的记忆，新对手不继承萌化，结束时只结算一次", () => {
  const start = battle("罗隐", "幻晶龙炎", [entry("水弹枪")], [entry("梦回童年")]);
  const hit = use(start, 0, "defender");
  const switched = replace(hit, "立方人");
  expect(switched.sides.attacker.s6Turn?.moe).toBeFalsy();
  const ended = turn(switched, "end");
  expect(ended.sides.defender.s6Turn.moe).toBe(1);
  expect(turn(ended, "end").sides.defender.s6Turn.moe).toBe(1);
  expect(turn(replace(hit, "恶魔狼", "defender"), "end").sides.defender.s6Turn?.moe).toBeFalsy();
});

it("龙炎换下不影响还在场的七珠猪。退阶后按弹珠猪的六维计算", () => {
  const start = battle("七珠猪", "幻晶龙炎", [entry("色散")]);
  const one = turn(start, "moe", 1);
  const stayed = replace(one, "罗隐", "defender");
  expect(stayed.sides.attacker.s6Turn.moe).toBe(1);
  expect(getSpirit(snapshot, stayed.sides.attacker).fullName).toBe("弹珠猪");
  expect(results(stayed)[0].totalDamage).toBeGreaterThan(0);
  expect(turn(stayed, "moe", 0).sides.attacker.s6Turn.moe).toBe(0);
});

it("手动退阶与萌化技能共用一份记录，反弹转给对方，换对手不带走己方层数", () => {
  const start = battle("罗隐", "魔力猫", [entry("示弱"), entry("反弹")], [entry("退化")]);
  const one = switchBattleForm(start, { snapshot, side: "attacker", spiritId: spirit("阿米樱") }).state;
  expect(one.sides.attacker.s6Turn.moe).toBe(1);
  const two = use(one, 0, "defender");
  expect(getSpirit(snapshot, two.sides.attacker).fullName).toBe("阿米亚特");
  const shifted = use(two, 1);
  expect(getSpirit(snapshot, shifted.sides.attacker).fullName).toBe("罗隐");
  expect(getSpirit(snapshot, shifted.sides.defender).fullName).toBe("喵喵");
  expect(getSpirit(snapshot, use(shifted).sides.attacker).fullName).toBe("阿米樱");
  expect(replace(shifted, "锤头鹳").sides.defender.s6Turn.moe).toBe(2);
});

it("转圈圈只在明确勾选换人后退阶，双方共同萌化分别处理", () => {
  const start = battle("罗隐", "魔力猫", [
    entry("转圈圈"), entry("转圈圈", { enemySwitchedThisTurn: true }), entry("甜心续航"),
  ]);
  expect(use(start).sides.defender.s6Turn?.moe).toBeFalsy();
  const hit = use(start, 1);
  expect(hit.sides.defender.s6Turn.moe).toBe(1);
  const both = use(hit, 2);
  expect(both.sides.attacker.s6Turn.moe).toBe(1);
  expect(both.sides.defender.s6Turn.moe).toBe(2);
});

it("被遗忘的记忆石自动识别纯伤害四招，附带中毒不加威力", () => {
  const state = battle("记忆石（被遗忘的样子）", "恶魔狼",
    ["毒沼", "陨石", "地震", "瘴气喷射"].map(name => entry(name)));
  const base = state.sides.attacker.skills.four.map(slot => snapshot.skills.find(skill => skill.id === slot.skillId).basePower);
  expect(results(state).map(row => row.actualPower)).toEqual(base.map(value => value * 1.3));
  state.sides.attacker.skills.four[0] = entry("毒针");
  expect(results(state)[0].actualPower).toBe(snapshot.skills.find(skill => skill.name === "毒针").basePower);
});

it("自由飘只给连击技能加次数，单次伤害不加，差异形态退阶不借普通形态的六维", () => {
  let state = battle("魔眷鸟", "恶魔狼", [entry("月光合奏"), entry("困兽")]);
  state = turn(state, "moe", 2);
  expect(results(state)[0].hitCount).toBe(1 + 2 + 6);
  expect(results(state)[1].hitCount).toBe(1);
  state = replace(state, "魔眷鸟（反叛的样子）");
  state = turn(state, "moe", 1);
  expect(getSpirit(snapshot, state.sides.attacker).fullName).toBe("魔翼鸟（反叛的样子）");
  expect(results(state)[2].status).toBe("exact");
});

it("木桶戏法在换入后标记，敌方状态招不解除，己方行动或受击后解除", () => {
  const first = battle("魔草巫灵（幻鸩园丁的样子）", "恶魔狼", [], [entry("力量增效"), entry("毒沼")]);
  const state = replace(first, "针叶巡林（永生的样子）");
  expect(state.sides.attacker.s6Turn.barrel).toBe(true);
  expect(use(state, 0, "defender").sides.attacker.s6Turn.barrel).toBe(true);
  expect(use(state, 1, "defender").sides.attacker.s6Turn.barrel).toBe(false);
  expect(use(state).sides.attacker.s6Turn.barrel).toBe(false);
});

it("振奋虫心只在使用攻击主动击败时加五次奉献，队伍只保留计数", () => {
  const state = battle("恶魔红钻（毒花的样子）", "恶魔狼", [entry("毒沼"), entry("力量增效")]);
  expect(use(state, 1).sides.attacker.s6Turn?.donations).toBeFalsy();
  state.sides.defender.currentHp = 1;
  expect(results(state)[0].lethal).toBe(true);
  expect(state.sides.attacker.s6Turn?.donations).toBeFalsy();
  const next = use(state);
  expect(next.sides.attacker.s6Turn.donations).toBe(5);
  expect(replace(next, "恶魔狼王").sides.attacker.s6Turn.donations).toBe(5);
});

it("共用初阶的菌宝按本支退阶，两条路线不混用二阶", () => {
  for (const [last, middle] of [["鬼笔伯爵", "竹笙仔"], ["绯纱魅影", "小红侍"]]) {
    const start = battle(last, "罗隐", []);
    expect(getSpirit(snapshot, turn(start, "moe", 1).sides.attacker).fullName).toBe(middle);
    expect(getSpirit(snapshot, turn(start, "moe", 2).sides.attacker).fullName).toBe("菌宝");
  }
});

it("共鸣、散射、追债和复利按初始单段威力与当次条件试算", () => {
  const state = battle("光怪鹭", "罗隐", [entry("高能脉冲", { s6Resonance: true }),
    entry("扫描", { s6Resonance: true }), entry("投石", { s6Scatter: true }), entry("魂飞魄散", { s6Scatter: true })]);
  expect(results(state)[0].hitCount).toBe(4);
  expect(results(state).map(row => row.actualPower)).toEqual([40, 125, 105, 75]);
  const other = battle("猩红榴火", "罗隐", [entry("复利", { enemyDebuffed: true }),
    entry("追债", { enemyHealed: true }), entry("空气弹"), entry("玫瑰斩", { counterStateSucceeded: true })]);
  expect(results(other).map(row => row.actualPower)).toEqual([130, 285, 25, 65]);
  expect(results(other).map(row => row.hitCount)).toEqual([1, 1, 4, 2]);
});

it("伏击按最终能耗自动使用两次，保留每次威力和连击，双向和斩杀一起更新", () => {
  const state = battle("飞天刀螂", "水灵", [entry("球状闪电"), entry("缠丝劲"), entry("下劈")]);
  const [ball, combo, chop] = results(state);
  expect(ball).toMatchObject({ skillCost: 1, staticPower: 60, hitCount: 1, mainDamage: 248, totalDamage: 248 });
  expect(ball.hitDamages).toEqual([124, 124]);
  expect(combo.hitCount).toBe(2);
  expect(combo.hitDamages).toEqual([32, 32, 32, 32]);
  expect(combo.totalDamage).toBe(128);
  expect(chop.casts).toBeUndefined();
  expect(ball.hpPercent).toBeCloseTo(248 / view(state).result.defenderHp * 100);
  state.directions.forward.currentHp = 200;
  expect(view(state).calculation.forward.selectedResult.lethal).toBe(true);
  const reverse = battle("水灵", "飞天刀螂", [], [entry("球状闪电")]);
  expect(view(reverse).calculation.reverse.results[0].totalDamage).toBe(248);
  const guard = battle("飞天刀螂", "罗卡德", [entry("球状闪电"), entry("缠丝劲")]);
  expect(results(guard)[0].hitDamages).toEqual([49, 39]);
  const repeated = results(guard)[1];
  expect(repeated.casts.map(cast => cast.hitReductionMultipliers)).toEqual([[1, 0.8], [0.6, 0.4]]);
  expect(repeated.hitReductionMultipliers).toEqual([1, 0.8, 0.6, 0.4]);
  expect(repeated.hitDamages).toEqual(repeated.casts.flatMap(cast => cast.hitDamages));
  expect(results(use(guard, 1))[1].damageReductionMultiplier).toBeCloseTo(0.2);
  const ice = battle("飞天刀螂", "雪灵", [entry("球状闪电"), entry("捕捉足")]);
  expect(results(ice)[0].skillCost).toBe(2);
  expect(results(ice)[0].casts).toBeUndefined();
  expect(results(ice)[1].hitDamages).toHaveLength(2);
  state.sides.attacker.s6Turn = { discount: 1 };
  expect(results(state)[0].skillCost).toBe(0);
  expect(results(state)[0].totalDamage).toBe(124);
});

it("伏击第二次继承前一次的成长，试算不改存档，单次操作只扣一费", () => {
  const state = battle("飞天刀螂", "水灵", [entry("乘胜追击")]);
  state.sides.attacker.s6Turn = { discount: 1, energy: 1 };
  const before = structuredClone(state);
  const first = results(state)[0];
  expect(first).toMatchObject({ skillCost: 1, hitCount: 1, hitDamages: [41, 41, 41], totalDamage: 123 });
  expect(state).toEqual(before);
  const after = use(state);
  expect(after.sides.attacker.s6Turn.energy).toBe(0);
  expect(after.directions.forward.overrides.skillActivations[first.skillId].count).toBe(2);
  expect(results(after)[0].hitCount).toBe(3);
  expect(results(after)[0].totalDamage).toBe(41 * (3 + 4));
  expect(applyBattleActivation({ state: after, side: "attacker", skillIndex: 0, snapshot,
    calculation: view(after).calculation })).toMatchObject({ applied: false, state: after });
});

it("伏击使预备势叠两次，防御不被第二次自动施放取消，手动仍可解除", () => {
  const state = battle("飞天刀螂", "水灵", [entry("预备势"), entry("防御")]);
  const boosted = use(state);
  expect(boosted.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(16);
  const defended = use(state, 1);
  expect(defended.directions.reverse.reduction).toBeCloseTo(0.3);
  expect(defended.directions.forward.overrides.skillActivations[entry("防御").skillId].count).toBe(2);
  expect(use(defended, 1).directions.reverse.reduction).toBe(1);
});

it("重组只在本方成功出招时消耗，预览、对方出招和能量不足都保留", () => {
  const start = battle("抹抹擦", "迪莫", [entry("重组"), entry("先发制人")],
    [entry("重组", { counterDefenseSucceeded: true }), entry("挠场")]);
  const ready = use(use(start), 0, "defender");
  const extra = results(ready)[1].reassemblyDamage;
  expect(extra).toBeGreaterThan(0);
  const blocked = turn(ready, "energy", 0);
  const failed = applyBattleActivation({ state: blocked, side: "attacker", skillIndex: 1, snapshot,
    calculation: view(blocked).calculation });
  expect(failed.applied).toBe(false);
  expect(results(failed.state)[1].reassemblyDamage).toBe(extra);
  const after = use(ready, 1);
  expect(results(after)[1].reassemblyDamage).toBe(0);
  expect(results(ready)[1].reassemblyDamage).toBe(extra);
  const hit = view(after).calculation.reverse.results[1];
  expect(hit.hitCount).toBe(2);
  expect(hit.markSettlements.filter(m => m.markId === "reassembly")).toMatchObject([{ stacks: 3 }]);
  expect(use(after, 1, "defender").marks.defender.positive).toEqual({ id: null, stacks: 0 });
});

it("双联脉冲的迸发追加施放不重复结算重组", () => {
  const ready = use(battle("抹抹擦", "迪莫", [entry("重组"), entry("双联脉冲", { burstTriggered: true })]));
  const hit = results(ready)[1];
  expect(hit.casts[0].reassemblyDamage).toBeGreaterThan(0);
  expect(hit.casts[1].reassemblyDamage).toBe(0);
  expect(hit.reassemblyDamage).toBe(hit.casts[0].reassemblyDamage);
  expect(results(use(ready, 1))[1].reassemblyDamage).toBe(0);
});

it("首次行动对四格独立试算，迸发与首动相加，离场次数不改变连击", () => {
  const state = battle("风暴酷拉", "水灵", [
    entry("球状闪电"), entry("双联脉冲", { burstTriggered: true }), entry("预备势"), entry("感电", { s6Exits: 2 }),
  ]);
  const counts = s => results(s).map(row => row.casts?.length ?? 1);
  expect(counts(state)).toEqual([1, 2, 1, 3]);
  const start = turn(state, "firstAction", true);
  expect(counts(start)).toEqual([2, 3, 2, 4]);
  expect(results(start)[3].hitCount).toBe(1);
  const pulse = results(start)[1];
  expect(pulse.totalDamage).toBe(3 * pulse.casts[0].totalDamage);
  const used = use(turn(start, "energy", 4), 1);
  expect(used.directions.forward.overrides.skillActivations[pulse.skillId].count).toBe(3);
  expect(used.sides.attacker.s6Turn).toMatchObject({ firstAction: false, energy: 6 });
  expect(counts(used)).toEqual([1, 2, 1, 3]);
  expect(use(start, 2).directions.forward.overrides.physicalAttackLevelStageAdd).toBe(16);
  const reverse = turn(battle("水灵", "拉特", [], [entry("水炮")]), "firstAction", true, "defender");
  expect(view(reverse).calculation.reverse.results[0].casts).toHaveLength(2);
});

it("雷暴仅在触发迸发且明确选中双联脉冲时追加，手填种类数不推定来源", () => {
  const state = battle("水灵", "水灵", [
    entry("雷暴", { burstTriggered: true, burstSourceDoublePulse: true }),
    entry("雷暴", { burstTriggered: false, burstSourceDoublePulse: true }),
    entry("雷暴", { burstTriggered: true, activeBurstKinds: 1 }),
  ]);
  expect(results(state).slice(0, 3).map(r => r.casts?.length ?? 1)).toEqual([2, 1, 1]);
});

it("过载回路和应对成功的电磁偏转只给下次出招追加，失败或清除不追加", () => {
  const start = battle("酷拉", "水灵", [entry("过载回路"), entry("电磁偏转"),
    entry("电磁偏转", { defenseCounterSucceeded: true }), entry("球状闪电")]);
  expect(results(use(start, 1))[3].casts).toBeUndefined();
  for (const slot of [0, 2]) {
    const ready = turn(use(start, slot), "end");
    expect(results(ready)[3].casts).toHaveLength(2);
    expect(results(use(ready, 3))[3].casts).toBeUndefined();
    expect(results(turn(ready, "clearExtra"))[3].casts).toBeUndefined();
  }
});

it("玳塔受四连击只反加两层星陨，独立使用两次则加四层", () => {
  const state = battle("酷拉", "玳塔", [entry("空气弹"), entry("预备势")]);
  expect(results(state)[0].hitCount).toBe(4);
  expect(use(state).marks.attacker.negative).toEqual({ id: "starfall", stacks: 2 });
  expect(use(turn(state, "firstAction", true)).marks.attacker.negative.stacks).toBe(4);
  expect(use(state, 1).marks.attacker.negative.stacks).toBe(0);
});

it("首领化当回合鲸涛使天洪从7降到1，骑士誓言逐格读取减费与冰晶坠的加费", () => {
  const state = battle("领海至尊", "古齿帝牙", [entry("天洪"), null, entry("捕捉足")], [entry("全力撞击"), entry("冰晶坠")]);
  const whale = getSpirit(snapshot, state.sides.attacker);
  const input = getTraitView(snapshot, whale, "attacker").inputs.find(c => c.contextKey === "s6WhaleAscended");
  expect(results(state)[0].skillCost).toBe(7);
  state.directions.forward.context[input.id] = true;
  const match = view(state).calculation;
  expect(match.forward.results[0].skillCost).toBe(1);
  const [normal, ice] = match.reverse.results.map(row => row.traitSettlements?.[0]);
  expect(normal).toMatchObject({ name: "骑士誓言", cost: 2, power: 8 });
  expect(ice).toMatchObject({ name: "骑士誓言", cost: 4, power: 16 });
  expect(ice.hitDamages).toHaveLength(2);
  const lower = turn(state, "moe", 1);
  expect(getSpirit(snapshot, lower.sides.attacker)).toMatchObject({ fullName: "深蓝鲸", traitName: "鲸涛" });
  expect(results(lower)[0].skillCost).toBe(1);
  expect(results(turn(lower, "end"))[0].skillCost).toBe(7);
});

it("向心加速度按真实位置结算，空位不改变后两格减费或对方读取的总费", () => {
  const state = battle("超导缇塔", "冰晶古齿虎", [entry("全力撞击"), null, entry("全力撞击"), entry("防御")], [entry("抓挠")]);
  const { forward, reverse } = view(state).calculation;
  expect(forward.results[0]).toMatchObject({ actualPower: 95, skillCost: 2 });
  expect(forward.results[2]).toMatchObject({ actualPower: 65, skillCost: 1 });
  expect(forward.results[3].skillCost).toBe(0);
  expect(reverse.results[0].traitSettlements[0].cost).toBe(3);
  const lower = turn(state, "moe", 1);
  expect(getSpirit(snapshot, lower.sides.attacker)).toMatchObject({ fullName: "声波缇塔", traitName: "向心加速度" });
  expect(results(lower)[2].skillCost).toBe(1);
});

it("失光迷鹭萌化后沿用同调拟态，仍可勾选本回合减伤", () => {
  const lower = turn(battle("罗隐", "失光迷鹭", [entry("全力撞击")]), "moe", 1, "defender");
  const heron = getSpirit(snapshot, lower.sides.defender);
  expect(heron).toMatchObject({ fullName: "光怪鹭", traitName: "同调拟态" });
  const input = getTraitView(snapshot, heron, "defender").inputs.find(c => c.contextKey === "s6ResonantGuard");
  lower.directions.forward.context[input.id] = true;
  expect(results(lower)[0].damageReductionMultiplier).toBeCloseTo(0.2);
});

it("两种恶魔红钻只切换到各自的伊莎贝拉，虫群替换不覆盖原配招", () => {
  for (const suffix of ["", "（毒花的样子）"]) {
    const state = battle("恶魔红钻" + suffix, "立方人", [entry("水炮")]);
    const boss = switchBattleForm(state, { snapshot, side: "attacker", spiritId: spirit("伊莎贝拉" + suffix) }).state;
    expect(getSpirit(snapshot, boss.sides.attacker).traitName).toBe("网布窥天");
    expect(results(boss)[0]).toMatchObject({ skillCost: 7, staticPower: 20 });
    boss.directions.forward.currentHp = 1;
    const after = use(boss);
    expect(after.sides.attacker.s6Turn.donations).toBe(5);
    expect(after.sides.attacker.skills.four[0].skillId).toBe(entry("水炮").skillId);
    const lower = switchBattleForm(after, { snapshot, side: "attacker", spiritId: spirit("恶魔红钻" + suffix) }).state;
    expect(getSpirit(snapshot, lower.sides.attacker)).toMatchObject({
      fullName: "恶魔红钻" + suffix, traitName: "网布窥天", battleFormTraitRetained: true,
    });
    expect(results(lower)[0]).toMatchObject({ skillCost: 7, staticPower: 20 });
    const fresh = replace(lower, "恶魔红钻" + suffix);
    expect(getSpirit(snapshot, fresh.sides.attacker).traitName).toBe("振奋虫心");
    expect(fresh.sides.attacker.s6Turn?.moe ?? 0).toBe(0);
  }
});

it("古齿帝牙萌化只换六维，退回普通冰虎仍按骑士誓言追加两次", () => {
  const state = battle("古齿帝牙", "立方人", [entry("全力撞击")], [entry("水炮")]);
  const lower = turn(state, "moe", 1);
  expect(getSpirit(snapshot, lower.sides.attacker)).toMatchObject({
    fullName: "冰晶古齿虎", traitName: "骑士誓言", raceStats: { physicalAttack: 156, speed: 120 },
  });
  const strike = results(lower)[0].traitSettlements[0];
  expect(strike).toMatchObject({ name: "骑士誓言", factor: 4 });
  expect(strike.hitDamages).toHaveLength(2);
  const regular = replace(lower, "冰晶古齿虎");
  expect(results(regular)[1].traitSettlements[0].hitDamages).toHaveLength(1);
});

it("冰晶坠本次虎啸按加费后的技能计算，冻结按钮可叠加，捕捉足始终一费", () => {
  const state = battle("冰晶古齿虎", "飞天刀螂", [entry("全力撞击"), entry("冰晶坠")],
    [entry("捕捉足"), entry("水炮"), entry("防御"), entry("下劈")]);
  const powers = s => results(s).slice(0, 2).map(row => row.traitSettlements[0].power);
  expect(powers(state)).toEqual([60, 78]);
  const hit = use(state, 1);
  expect(powers(hit)).toEqual([78, 96]);
  const ice = turn(replace(hit, "雪影冰灵"), "iceTrigger");
  expect(ice.negativeStatuses.defender.freeze).toBe(1);
  expect(view(ice).calculation.reverse.results.map(row => row.skillCost)).toEqual([1, 7, 3, 5]);
  expect(turn(ice, "iceTrigger").negativeStatuses.defender.freeze).toBe(2);
});

it("灵光一闪只共享实际携带的一种迸发，换掉来源后不残留", () => {
  const state = battle("狐光大师", "水灵", [entry("引雷"), entry("双联脉冲"), entry("天光"), entry("光球")]);
  const plain = results(state);
  const thunder = turn(state, "flash", "引雷");
  expect(results(thunder).map(x => x.actualPower)).toEqual(plain.map((x, i) => x.actualPower + (i >= 2 ? 20 : 0)));
  const twin = turn(thunder, "flash", "双联脉冲");
  expect(results(twin).map(x => x.totalDamage)).toEqual(plain.map((x, i) => x.totalDamage * (i >= 2 ? 2 : 1)));
  twin.sides.attacker.skills.four[1] = entry("感应起电");
  expect(results(twin)[2].casts).toBeUndefined();
  const zap = turn(twin, "flash", "感应起电");
  zap.sides.attacker.skills.four[1] = null;
  expect(use(zap, 2).negativeStatuses.defender.electrified).toBe(0);
});

it("反折鳍按双方当次能耗比较，伏击能量上限 5，捕捉足固定 1 费", () => {
  const start = battle("曲率飞鱼", "飞天刀螂", [entry("水炮"), entry("大爆炸")], [entry("捕捉足")]);
  expect(turn(start, "energy", 9, "defender").sides.defender.s6Turn.energy).toBe(5);
  expect(view(start).calculation.reverse.results[0].skillCost).toBe(1);
  const pending = battle("飞天刀螂", "罗隐", [entry("捕捉足")]);
  pending.sides.attacker.s6Turn = { discount: 2, anger: { turns: 2, skillId: "other" } };
  expect(results(pending)[0].skillCost).toBe(1);
  const after = use(start);
  expect(after.sides.attacker.s6Turn.fin).toBe(true);
  expect(results(after)[1].skillCost).toBe(Math.max(0, results(start)[1].skillCost - 3));
});

it("能量差在消耗前取值，带入怨灵、孤岛放逐和拖龙骨", () => {
  const start = battle("朽木船", "藻目舟", [entry("怨灵")], [entry("自体传播"), entry("灵媒")]);
  const ready = turn(turn(start, "energy", 4), "energy", 7, "defender");
  expect(results(ready)[0]).toMatchObject({ skillCost: 4, actualPower: 156 });
  expect(view(ready).calculation.reverse.results[1].actualPower).toBeCloseTo(view(start).calculation.reverse.results[1].actualPower * 1.7);
  expect(use(ready, 0, "defender").negativeStatuses.attacker.parasitism).toBe(3);
});

it("应对复燃只强化自身下一次攻击，雪迷换人条件、风寒与感光落入双方对战记录", () => {
  const start = battle("猩红榴火", "罗隐", [entry("复燃", { counterStateSucceeded: true }),
    entry("雪迷", { enemySwitchedThisTurn: true }), entry("感光"), entry("风寒")]);
  expect(results(start)[0].actualPower).toBe(50);
  const after = use(start);
  expect(results(after)[0].actualPower).toBe(100);
  expect(use(start, 1).negativeStatuses.defender.freeze).toBe(8);
  expect(use(start, 2).marks.attacker.positive).toMatchObject({ id: "grating", stacks: 7 });
  expect(use(start, 3).directions.reverse.overrides.attackerSpeedFlat).toBe(-70);
});

it("霸王餐以对方已选招为例外，三回合后其余招式恢复能耗", () => {
  const state = battle("乌蝇飞贼", "罗隐", [entry("捕捉足")], [entry("水炮"), entry("大爆炸")]);
  const costs = s => view(s).calculation.reverse.results.slice(0, 2).map(row => row.skillCost);
  const [first, other] = costs(state);
  let next = use(state);
  expect(costs(next)).toEqual([first, other + 3]);
  for (let i = 0; i < 3; i++) next = turn(next, "end");
  expect(costs(next)).toEqual([first, other]);
});

it("感光抵消新增减益，灵光一闪按实际迸发结算并在回合结束时清除", () => {
  const start = battle("狐光大师", "除病鸟", [entry("感光"), entry("感应起电", {}, 30),
    entry("天光"), entry("超导")], [entry("风寒")]);
  const protectedState = use(use(start), 0, "defender");
  expect(protectedState.marks.attacker.positive.stacks).toBe(0);
  expect(protectedState.directions.forward.overrides.attackerSpeedFlat).toBe(0);
  const chosen = turn(start, "flash", "超导");
  expect(results(chosen)[2].skillCost).toBe(results(start)[2].skillCost - 2);
  expect(results(chosen)[3].skillCost).toBe(results(start)[3].skillCost);
  expect(results(turn(chosen, "end"))[2].skillCost).toBe(results(start)[2].skillCost);
  expect(use(turn(start, "flash", "感应起电"), 2).negativeStatuses.defender.electrified).toBe(1);
});

it("跳水只累计其他水系技能，减费在换对手后保留且最低为零", () => {
  let state = battle("涟漪白发路路", "罗隐", [entry("水炮"), entry("跳水"), entry("抓挠")]);
  expect(results(state)[1]).toMatchObject({ skillCost: 4, status: "exact" });
  state = use(use(state, 1), 2);
  expect(results(state)[1].skillCost).toBe(4);
  state = replace(use(state), "恶魔狼", "defender");
  expect(results(state)[1].skillCost).toBe(3);
  for (let i = 0; i < 4; i += 1) state = use(state);
  expect(results(state)[1].skillCost).toBe(0);
});
