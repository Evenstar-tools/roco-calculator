import { expect, test } from "vitest";
import { getSkillSlotConditions } from "../../src/components/skill-condition-inputs.js";
import { getTraitView } from "../../src/domain/calculator-view-model.js";
import { getTraitEffectInputs } from "../../src/domain/trait-effects.js";
import { calculateSkillResult } from "../../src/domain/skill-result/calculate-skill-result.js";
import { applyBattleActivation, canApplyBattleActivation } from "../../src/state/battle-activation.js";
import { finishDragonTurn } from "../../src/state/s6-turn.js";
import { createInitialState } from "../../src/state/defaults.js";

const pencil = { name: "魔法彩铅" };
const eraser = { name: "修正擦除" };
const memory = { id: "memory", name: "诞生时的记忆" };
const normal = { id: "attack", name: "测试", type: "普通", category: "physical", basePower: 100, cost: 2 };
const childhood = { id: "child", name: "梦回童年", type: "萌", category: "status", cost: 6 };
const stats = { hp: 300, physicalAttack: 200, physicalDefense: 150, magicalAttack: 200, magicalDefense: 150, speed: 180 };
const actor = (trait, type) => ({ types: [type], traits: trait ? [trait] : [], panelStats: stats });
function calculate({ attack, defense, skill = normal, context = {}, mode = "four", own, other }) {
  return calculateSkillResult({
    snapshot: {}, mode, entry: mode === "four" ? { context } : {}, direction: mode === "single" ? { context } : {},
    level: 60, skillPosition: 1, attacker: { ...actor(attack, "普通"), s6Turn: own }, defender: { ...actor(defense, "草"), s6Turn: other }, skill,
  });
}

test("魔法彩铅只在普通攻击技能显示系别选择，未选、非法值均不代替玩家猜测", () => {
  const trait = getTraitView({ traits: [] }, { traitName: pencil.name });
  const choice = selected => getSkillSlotConditions({ selected, trait }).visibleDynamicInputs;
  expect(choice(normal)).toHaveLength(1);
  expect(choice({ ...normal, category: "status" })).toHaveLength(0);
  expect(choice({ ...normal, type: "火" })).toHaveLength(0);
  expect(getSkillSlotConditions({ selected: normal, trait, defenseTrait: eraser }).visibleDynamicInputs).toHaveLength(0);
  for (const context of [{}, { s6PencilDamageType: "未知" }]) {
    expect(calculate({ attack: pencil, context })).toMatchObject({ status: "needs_input", totalDamage: null });
  }
});

test.each(["single", "four"])("%s 彩铅保留原本系，仅替换伤害克制；修正擦除优先且不取消威力", mode => {
  const [choice] = getTraitEffectInputs(pencil);
  const context = { [choice.id]: "火" };
  expect(calculate({ mode, attack: pencil, context })).toMatchObject({
    status: "exact", typeLabel: "火", typeMultiplier: 2, skillPower: 120, effectivePower: 300,
  });
  const fire = { ...normal, type: "火", category: "magical" };
  expect(calculate({ mode, attack: pencil, context, skill: fire })).toMatchObject({ skillPower: 100, typeMultiplier: 2 });
  expect(calculate({ mode, defense: eraser, skill: fire })).toMatchObject({ typeLabel: "普通", typeMultiplier: 1, skillPower: 100 });
  expect(calculate({ mode, attack: pencil, defense: eraser })).toMatchObject({ typeLabel: "普通", typeMultiplier: 1, skillPower: 120 });
});

test.each(["single", "four"])("%s 梦回童年每次敌方 +5，同回合只结算一次自身 +1，双向关联萌化条件", mode => {
  const snapshot = { traits: [memory], skills: [childhood], spirits: [
    { id: "dragon", types: ["萌"], raceStats: stats, traitIds: [memory.id] },
    { id: "other", types: ["草"], raceStats: stats },
  ] };
  let state = createInitialState(snapshot);
  state.mode = mode;
  expect(canApplyBattleActivation(childhood)).toBe(true);
  const use = () => applyBattleActivation({ snapshot, state, side: "attacker", skillMode: mode, skillIndex: 0 }).state;
  const finish = () => finishDragonTurn(state, snapshot, "attacker");
  const read = (skill, reverse = false) => calculate({
    mode, ...(reverse ? { defense: memory } : { attack: memory }),
    own: state.sides[reverse ? "defender" : "attacker"].s6Turn, other: state.sides[reverse ? "attacker" : "defender"].s6Turn,
    context: state.directions[reverse ? "reverse" : "forward"].context,
    skill: { ...normal, type: "萌", name: skill },
  });
  expect(finish()).toBe(state);
  state = use();
  expect(read("月光合奏").hitCount).toBe(6);
  expect(read("拆礼物").skillPower).toBe(200);
  expect(read("超级糖果", true).skillPower).toBe(160);
  expect(read("超级糖果").skillPower).toBe(100);
  state = use();
  state = finish();
  expect(read("月光合奏").hitCount).toBe(12);
  expect(read("超级糖果").skillPower).toBe(160);
  expect(finish()).toBe(state);
});

test("旧分享仅存变蛋选项，缺形态数据时不报确定伤害，不污染普通对战", () => {
  for (const egg of ["own", "enemy", "both"]) {
    const context = { defenderTraitS6EggForm: egg };
    expect(calculate({ defense: memory, context })).toMatchObject({ status: "unsupported", totalDamage: null });
    expect(calculate({ context }).status).toBe("exact");
  }
});
