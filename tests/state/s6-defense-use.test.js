// @vitest-environment jsdom
import { expect, test } from "vitest";
import cards from "../../data/candidates/s6-spirit-cards-20261222.json";
import { calculateSkillResult } from "../../src/domain/skill-result/calculate-skill-result.js";
import { calculateMatchup } from "../../src/domain/calculate.js";
import { s6TurnAction } from "../../src/state/s6-turn.js";
import { getSkillStatusEffectInputs } from "../../src/domain/skill-status-effects.js";
import { applyBattleActivation } from "../../src/state/battle-activation.js";
import { createInitialState } from "../../src/state/defaults.js";
import { calculatorReducer } from "../../src/state/reducer.js";
import { canUseS6DefenseFollowUp } from "../../src/state/s6-defense-use.js";
import { encodeShareState, decodeShareState } from "../../src/state/share.js";
import { spiritConfigsRepository } from "../../src/state/spirit-configs.js";
import { createTeamMemberFromSide } from "../../src/state/team-presets.js";
import { createCalculatorSessionStore } from "../../src/runtime/workspace-store.js";
import { assertSnapshotReferences } from "../../src/state/calculator-session.js";

const stats = cards.presets[1].raceStats;
const attack = { id: "hit", name: "攻击", type: "火", category: "physical", basePower: 80, cost: 3 };
const beam = { ...attack, id: "beam", type: "光", name: "透射", basePower: 60, cost: 1 };
const snapshot = {
  meta: { seasonId: "S6", id: "s6", rulesVersion: "s6" }, traits: [],
  spirits: ["a", "b"].map(id => ({ id, types: ["火"], raceStats: stats })),
  skills: [attack, beam, ...cards.skills.map(row => ({ ...row, id: row.key, cost: null, basePower: null, s6CardRule: true })),
    { id: "gate", name: "硬门", type: "武", category: "defense", cost: 2, basePower: 0, s6CardRule: true }],
};
const use = (state, side = "attacker", skillIndex = 0) => applyBattleActivation({
  snapshot, state, side, skillMode: state.mode, skillIndex,
});
function counter(name, mode = "four") {
  const state = createInitialState(snapshot);
  state.mode = mode;
  const skill = snapshot.skills.find(row => row.name === name);
  const context = { [getSkillStatusEffectInputs(skill)[0].id]: true };
  state.sides.attacker.skills.single = skill.id;
  state.sides.attacker.skills.four[0] = { skillId: skill.id, context };
  if (mode === "single") state.directions.forward.context = context;
  return state;
}

test("蜷缩减伤 70%，成功应对增加对方棘刺，再点取消防御不重复叠层", () => {
  const first = use(counter("蜷缩")).state;
  expect(first.directions.reverse.reduction).toBeCloseTo(0.3);
  expect(first.marks.defender.negative).toEqual({ id: "thorn", stacks: 1 });
  const cancelled = use(first).state;
  expect(cancelled.directions.reverse.reduction).toBe(1);
  expect(cancelled.marks.defender.negative.stacks).toBe(1);
});

test.each(["single", "four"])("%s 硬门仅应对攻击才打 90 威力，只打断本回合被应对的那一招", mode => {
  const state = createInitialState(snapshot);
  state.mode = mode;
  state.sides.attacker.skills = { single: "gate", four: ["gate", null, null, null] };
  state.sides.defender.skills = { single: "rock", four: ["rock", attack.id, null, null] };
  expect(calculateMatchup(snapshot, state).forward.results[0].totalDamage).toBeNull();
  expect(use(state)).toMatchObject({ applied: false, reason: expect.stringContaining("攻击技能") });
  state.sides.defender.skills.single = attack.id;
  state.sides.defender.skills.four[0] = attack.id;
  expect(calculateMatchup(snapshot, state).forward.results[0].skillPower).toBe(90);
  const blocked = use(state).state;
  const result = calculateMatchup(snapshot, blocked).reverse.results;
  expect(result[0]).toMatchObject({ totalDamage: null, reason: expect.stringContaining("被打断") });
  if (mode === "four") expect(result[1].totalDamage).toBeGreaterThan(0);
  expect(use(blocked, "defender")).toMatchObject({ applied: false, reason: expect.stringContaining("被打断") });
  const next = s6TurnAction(blocked, snapshot, "attacker", "end");
  expect(calculateMatchup(snapshot, next).reverse.results[0].totalDamage).toBeGreaterThan(0);
});

test("结网跟随使用方，穿透抵抗但保留克制，状态技能不消耗，下一次攻击即消耗", () => {
  const state = counter("结网");
  state.sides.attacker.skills.four[1] = "rock";
  state.sides.attacker.skills.four[2] = attack.id;
  const ready = use(use(state).state, "attacker", 1).state;
  const swapped = calculatorReducer(ready, { type: "sides/swap" });
  expect(canUseS6DefenseFollowUp(swapped, "attacker", attack, "four", 0)).toBe(false);
  expect(canUseS6DefenseFollowUp(swapped, "defender", attack, "four", 2)).toBe(true);
  const actor = type => ({ types: [type], traits: [], panelStats: stats });
  const multiplier = (battle, type) => calculateSkillResult({
    snapshot, mode: "four", skill: attack, direction: battle.directions.reverse, entry: {},
    attacker: { ...actor("火"), s6Turn: battle.sides.defender.s6Turn }, defender: actor(type), level: 60, skillPosition: 3,
  }).typeMultiplier;
  expect(multiplier(swapped, "水")).toBe(1);
  expect(multiplier(swapped, "草")).toBe(2);
  const used = use(swapped, "defender", 2);
  expect(used.skillUsed).toBe(true);
  expect(multiplier(used.state, "水")).toBe(0.5);
});

test.each(["single", "four"])("%s 玻璃珠只替换对方所选攻击，用透射后恢复原招与手填威力，不污染配置", async mode => {
  const state = counter("玻璃珠", mode);
  const select = battle => mode === "single" ? battle.sides.defender.skills.single : battle.sides.defender.skills.four[2];
  const original = { skillId: attack.id, hitCount: 2, overrides: { powerOverride: { mode: "static", value: 99 } } };
  state.directions.reverse.selectedSkillIndex = 2;
  if (mode === "single") {
    state.sides.defender.skills.single = original;
    state.directions.reverse.overrides = original.overrides;
    state.directions.reverse.hitCount = 2;
  } else state.sides.defender.skills.four[2] = original;
  const replaced = use(state).state;
  expect(select(replaced).skillId).toBe(beam.id);
  expect(select(state)).toEqual(original);
  expect(replaced.sides.defender.skills.four[0]).toBe(attack.id);
  expect(replaced.directions.reverse.reduction).toBeCloseTo(0.3);
  expect(canUseS6DefenseFollowUp(replaced, "defender", beam, mode, 2)).toBe(true);
  const stored = spiritConfigsRepository().save({}, replaced.sides.defender, snapshot);
  expect(stored.configs.b.skills).toEqual(state.sides.defender.skills);
  expect(createTeamMemberFromSide(replaced.sides.defender).skills).toEqual(state.sides.defender.skills);
  const restored = await decodeShareState(await encodeShareState(replaced));
  expect(() => assertSnapshotReferences(restored, snapshot)).not.toThrow();
  const used = use(restored, "defender", mode === "single" ? 0 : 2);
  expect(used.skillUsed).toBe(true);
  expect(select(used.state)).toEqual(original);
  if (mode === "single") {
    expect(used.state.directions.reverse.hitCount).toBe(2);
    expect(used.state.directions.reverse.overrides.powerOverride).toEqual(original.overrides.powerOverride);
  }
});

test("玻璃珠应对无效时不替换或错误应用减伤，未应对时仍可减伤", () => {
  const state = counter("玻璃珠");
  state.sides.defender.skills.four[0] = "rock";
  expect(use(state)).toMatchObject({ applied: false, reason: expect.stringContaining("攻击技能"), state });
  state.sides.attacker.skills.four[0].context = {};
  expect(use(state).state.directions.reverse.reduction).toBeCloseTo(0.3);
});

test("回合记录随会话及分享恢复，配置库与队伍只保留配招，跨季、异常层数和无效技能拒绝", async () => {
  const state = use(counter("结网")).state;
  const side = state.sides.attacker;
  Object.assign(side.s6Turn, { ban: 2, energy: 0, moe: 3, spent: 9, future: [1, 2], steps: [attack.id] });
  const store = createCalculatorSessionStore({ validateState: value => assertSnapshotReferences(value, snapshot) });
  store.saveSession({ present: state, past: [], future: [] });
  expect(store.loadSession().present.sides.attacker.s6Turn).toEqual(side.s6Turn);
  const restored = await decodeShareState(await encodeShareState(state));
  expect(restored.sides.attacker.s6Turn).toEqual(side.s6Turn);
  expect(createTeamMemberFromSide(side)).not.toHaveProperty("s6Turn");
  expect(spiritConfigsRepository().save({}, side, snapshot).configs.a).not.toHaveProperty("s6Turn");
  expect(() => assertSnapshotReferences(restored, { ...snapshot, meta: { seasonId: "S5" } })).toThrow(/S6/);
  restored.sides.attacker.s6Turn.steps = ["missing"];
  expect(() => assertSnapshotReferences(restored, snapshot)).toThrow(/S6/);
  side.s6Turn.ban = -1;
  await expect(encodeShareState(state)).rejects.toThrow(/s6Turn/);
});
