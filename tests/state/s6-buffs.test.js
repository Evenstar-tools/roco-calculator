// @vitest-environment node
import { beforeAll, expect, it } from "vitest";
import { buildS6PreviewRuntime } from "../../scripts/s6-announcement.mjs";
import { withCalculatorExtras } from "../../src/data/snapshot-extras.js";
import { buildCalculatorViewModel, getTraitView } from "../../src/domain/calculator-view-model.js";
import { createInitialState } from "../../src/state/defaults.js";
import { applyBattleActivation } from "../../src/state/battle-activation.js";
import { updateMirroredTraitContext } from "../../src/state/calculator-session.js";

let snapshot;
beforeAll(async () => { snapshot = withCalculatorExtras(await buildS6PreviewRuntime()); }, 20000);
const owner = name => snapshot.spirits.find(row => row.fullName === name);
function battle(actor, moves, enemy = "立方人") {
  const state = createInitialState(snapshot);
  state.mode = "four";
  for (const [side, name, skills] of [["attacker", actor, moves], ["defender", enemy, ["顶端优势", "水弹枪"]]]) {
    state.sides[side].spiritId = owner(name).id;
    state.sides[side].skills.four = Array.from({ length: 4 }, (_, i) => skills[i] ? {
      skillId: snapshot.skills.find(s => s.name === skills[i]).id, context: {},
    } : null);
  }
  return state;
}
const calc = state => buildCalculatorViewModel({ state, snapshot, activeDirection: "forward" }).calculation;
const first = state => calc(state).forward.results[0];
function use(state, skillIndex) {
  const action = applyBattleActivation({ state, snapshot, side: "attacker", skillIndex, calculation: calc(state) });
  expect(action.applied, action.reason).toBe(true);
  return action.state;
}

it("飞身刺按实际层数覆盖手填，应对崩拳的物攻只留给下一招", () => {
  const start = battle("具足秘剑", ["崩拳", "敬礼", "崩拳", "力量增效"]);
  start.sides.attacker.skills.four[1].context.s6Responses = 2;
  start.sides.attacker.skills.four[2].context.counterTriggered = true;
  const input = getTraitView(snapshot, owner("具足秘剑")).inputs.find(c => c.contextKey === "s6StingStacks");
  const manual = updateMirroredTraitContext(start, { direction: "forward", key: input.id, value: 4 }).state;
  expect(first(manual).actualPower).toBe(117);
  const ready = use(manual, 1);
  expect(first(ready).actualPower).toBe(273);
  expect(first(ready).combatPanel.attacker.physicalAttack).toBe(first(start).combatPanel.attacker.physicalAttack);
  expect(ready.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(16);
  const hit = use(ready, 2);
  expect(hit.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(10);
  expect(first(hit).actualPower).toBe(195);
  expect(first(use(hit, 0)).actualPower).toBe(65);
});

it("飞身刺只清己方正向增益，速度镜像只计一次，禁用特性时不清除", () => {
  const state = battle("具足秘剑", ["崩拳", "力量增效"]);
  Object.assign(state.directions.forward.overrides, { attackLevelStage: -2, defenseLevelStage: 3, attackerSpeedFlat: 20 });
  Object.assign(state.directions.reverse.overrides, { attackLevelStage: 4, defenseLevelStage: 1, defenderSpeedFlat: 20 });
  expect(first(state).actualPower).toBe(104);
  const hit = use(state, 0);
  expect(hit.directions.forward.overrides).toMatchObject({ attackLevelStage: -2, defenseLevelStage: 3, attackerSpeedFlat: 0 });
  expect(hit.directions.reverse.overrides).toMatchObject({ attackLevelStage: 4, defenseLevelStage: 0, defenderSpeedFlat: 0 });
  state.sides.attacker.ignoreTraits = true;
  const ordinary = use(state, 1);
  expect(first(ordinary).actualPower).toBe(65);
  expect(ordinary.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(10);
});

it("下劈只加倍正向的固定、百分比威力增益，其他招式和减益照常", () => {
  const state = battle("飞天刀螂", ["下劈", "飞断"]);
  state.sides.attacker.skills.four[0].overrides = { powerOverride: { mode: "static", value: 50 } };
  const overrides = state.directions.forward.overrides;
  expect(first(state).actualPower).toBe(50);
  Object.assign(overrides, { physicalAttackLevelStageAdd: 8, fixedPowerAdd: 20, skillPowerPercentAddsBySlot: { 1: 0.2, 2: 0.2 } });
  expect(first(state)).toMatchObject({ staticPower: 126, actualPower: 126 });
  expect(calc(state).forward.results[1].actualPower).toBe(48);
  Object.assign(overrides, { fixedPowerAdd: -10, skillPowerPercentAddsBySlot: { 1: -0.2 } });
  expect(first(state).actualPower).toBe(32);
});

it("转守为攻只转换新增物防，应对泥浆铠甲时再翻倍，魔防原样保留", () => {
  const state = battle("霹雳旋风鼠", ["泥浆铠甲", "鼓劲", "石肤术"]);
  expect(use(state, 0).directions.forward.overrides.physicalAttackLevelStageAdd).toBe(12);
  state.sides.attacker.skills.four[0].context.defenseCounterSucceeded = true;
  const doubled = use(state, 0);
  expect(doubled.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(24);
  expect(doubled.directions.reverse.overrides.defenseLevelStage).toBe(0);
  const magic = use(state, 1);
  expect(magic.directions.reverse.overrides.magicalDefenseLevelStageAdd).toBe(14);
  expect(magic.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(0);
  state.sides.attacker.skills.four[2].context = { applyDefenseRise: true, applyDefenseDrop: true };
  const mixed = use(state, 2);
  expect(mixed.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(16);
  expect(mixed.directions.reverse.overrides.magicalDefenseLevelStageAdd).toBe(-6);
});

it("对手的物防也转给旋风鼠，双方都无该特性时仅提升使用者物防", () => {
  const start = battle("立方人", ["泥浆铠甲"], "霹雳旋风鼠");
  const enemy = use(start, 0);
  expect(enemy.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(6);
  expect(enemy.directions.reverse.overrides).toMatchObject({ physicalAttackLevelStageAdd: 6, defenseLevelStage: 0 });
  start.sides.defender.ignoreTraits = true;
  const normal = use(start, 0);
  const before = calc(start).reverse.results, after = calc(normal).reverse.results;
  expect(after[0].totalDamage).toBeLessThan(before[0].totalDamage);
  expect(after[1].totalDamage).toBe(before[1].totalDamage);
  expect(first(normal).usageSummary.appliedEffects).toEqual(["物攻+6层", "物防+6层"]);
});
