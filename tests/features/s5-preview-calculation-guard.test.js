import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createSkillDamageRanking, damageComparisonIssue } from "../../src/domain/skill-damage-ranking.js";
import { buildCalculatorViewModel } from "../../src/domain/calculator-view-model.js";
import { applyConfiguration, replaceConfiguration, selectSingleSkill, selectSpirit, switchBattleForm } from "../../src/state/calculator-session.js";
import { applyStarfallThreshold } from "../../src/state/starfall-thresholds.js";
import { createTeamMemberFromSide } from "../../src/state/team-presets.js";
import { importDamageComparisonCandidate } from "../../src/state/damage-comparison.js";
import { createInitialState } from "../../src/state/defaults.js";
import { damagePresentation } from "../../src/domain/result-presentation.js";
import { buildBalanceComparison } from "../../src/features/balance-comparison/model.js";
import { withS5PreviewCalculationGuard } from "../../src/features/s5-preview/calculation-guard.js";
import { applyS5SeasonAnnouncement } from "../../src/features/s5-preview/season-announcement.js";
import { withWebPreview } from "../../src/features/s5-preview/with-web-preview.js";

const current = JSON.parse(readFileSync("public/data/runtime.json", "utf8"));
const raceStats = { hp: 100, physicalAttack: 100, magicalAttack: 100, physicalDefense: 100, magicalDefense: 100, speed: 100, total: 600 };
const fire = current.spirits.find(({ fullName }) => fullName === "烈火守护");
const bite = current.skills.find(({ name }) => name === "撕咬");
const pendingId = "test_s5_placeholder";
function fixture({ side = "attacker", mode = "four", direction = "forward" } = {}) {
  const snapshot = {
    ...current,
    spirits: [...current.spirits, { id: pendingId, fullName: "S5测试精灵", types: [], raceStats: { ...raceStats },
      calculationStatus: "pending-s5-mechanics", traitIds: ["test_s5_trait"],
      previewIdentity: { raceStatsPlaceholder: true, formalIdPending: true } }],
    traits: [...current.traits, { id: "test_s5_trait", name: "前瞻特性", description: "特性规则待接入" }],
    learnsets: [...current.learnsets, { spiritId: pendingId, skillIds: [bite.id], defaultSkillIds: [bite.id] }],
  };
  const state = createInitialState(snapshot);
  state.mode = mode;
  state.calculationOptions = { ...state.calculationOptions, includeNegativeStatusSettlement: true };
  state.negativeStatuses = { attacker: { burn: 2 }, defender: { poison: 3 } };
  for (const [key, value] of Object.entries(state.sides)) {
    value.spiritId = key === side ? pendingId : fire.id;
    value.skills = { single: bite.id, four: [bite.id, null, null, null] };
  }
  return { snapshot, state, activeDirection: direction };
}

function expectBlocked(result) {
  expect(result).toMatchObject({ status: "unsupported", totalDamage: null, damage: null,
    hpPercent: null, remainingHp: null, lethal: false });
  expect(result.reason).toContain("S5测试精灵的 S5 特性尚未接入");
  expect(damagePresentation(result)).toMatchObject({ damage: null, percent: null, remainingHp: null, hasStatusImpact: false });
  expect(result.formulaSteps).toEqual([]);
  expect(result.hitDamages).toEqual([]);
  expect(result.gainSources).toEqual({});
  expect(result.traitContributions).toEqual([]);
  expect(result.negativeStatusApplications).toBeNull();
  expect(result.negativeStatusSettlement).toBeNull();
  expect(result.markSettlements).toEqual([]);
  expect(result.traitSettlements).toEqual([]);
  for (const field of ["mainDamage", "additionalDamage", "traitDamage", "actualPower", "combatPanel", "postAttackEffects"]) {
    expect(result).not.toHaveProperty(field);
  }
}

describe("S5 placeholder calculation guard", () => {
  test.each(["attacker", "defender"].flatMap(side => ["four", "single"].flatMap(mode =>
    ["forward", "reverse"].map(direction => ({ side, mode, direction })))))
  ("$side placeholder blocks both directions in $mode/$direction while keeping panels and editing", (options) => {
    const args = fixture(options);
    const raw = buildCalculatorViewModel(args);
    expect(raw.configurationReady).toBe(true);
    expect(raw.result.selectedResult.status).toBe("exact");
    expect(raw.result.selectedResult.totalDamage).toBeGreaterThan(0);
    const original = structuredClone(raw.result.selectedResult);
    const guarded = withS5PreviewCalculationGuard(raw);
    expect(guarded.configurationReady).toBe(raw.configurationReady);
    expect(guarded.configurationEditable).toBe(raw.configurationEditable);
    expect(guarded.sides).toBe(raw.sides);
    expect(guarded.skills).toBe(raw.skills);
    expect(guarded.sides[options.side].panelStats).not.toBeNull();
    expect(guarded.result.defenderHp).toBe(raw.result.defenderHp);
    for (const direction of ["forward", "reverse"]) {
      expectBlocked(guarded.calculation[direction].selectedResult);
      for (const result of guarded.calculation[direction].results.filter(Boolean)) expectBlocked(result);
      for (const result of guarded.skillResultsByDirection[direction].filter(Boolean)) expectBlocked(result);
    }
    expectBlocked(guarded.result.selectedResult);
    for (const result of guarded.result.results.filter(Boolean)) expectBlocked(result);
    for (const result of guarded.result.skillResults) expectBlocked(result);
    expect(raw.result.selectedResult).toEqual(original);
  });

  test("bloodline, trait and nested result aliases never retain calculated damage or settlements", () => {
    const raw = buildCalculatorViewModel(fixture());
    const result = raw.result.selectedResult;
    expect(result.negativeStatusSettlement).not.toBeNull();
    const alias = { ...result, remainingHp: 77, postAttackEffects: { damage: 99 }, gainSummary: "must be removed" };
    raw.calculation.forward.bloodlineResult = alias;
    raw.calculation.reverse.traitResult = alias;
    raw.result.traitDamageResult = alias;
    raw.result.bloodlineResult = { id: "bloodline", name: "血脉", damage: 99, hpPercent: 12, selected: true };
    raw.result.traitResult = { id: "trait", name: "特性", damage: 99, hpPercent: 12, selected: false };
    raw.traitResultsByDirection = { forward: alias, reverse: alias };
    const guarded = withS5PreviewCalculationGuard(raw);
    for (const result of [guarded.calculation.forward.bloodlineResult, guarded.calculation.reverse.traitResult,
      guarded.result.traitDamageResult, guarded.result.bloodlineResult, guarded.result.traitResult,
      ...Object.values(guarded.traitResultsByDirection)]) expectBlocked(result);
    expect(guarded.result.bloodlineResult).toMatchObject({ id: "bloodline", name: "血脉", selected: true });
    expect(alias.remainingHp).toBe(77);
    expect(alias.gainSummary).toBe("must be removed");
  });

  test("custom race stats keep their edited panel but cannot bypass the pending-mechanics guard", () => {
    const args = fixture();
    const trial = buildBalanceComparison({ ...args,
      customEnabled: { attacker: { [pendingId]: true } },
      customStats: { attacker: { [pendingId]: { physicalAttack: 250 } } },
    });
    const guarded = trial.afterView;
    expect(trial.hasCustom).toBe(true);
    expect(guarded.configurationReady).toBe(true);
    expect(guarded.sides.attacker.spirit.raceStats.physicalAttack).toBe(250);
    expect(guarded.sides.attacker.spirit.calculationStatus).toBe("pending-s5-mechanics");
    expectBlocked(guarded.result.selectedResult);
    expect(args.snapshot.spirits.find(({ id }) => id === pendingId).raceStats.physicalAttack).toBe(100);
  });

  test("ordinary views and absent views preserve their exact reference", () => {
    const args = fixture();
    args.state.sides.attacker.spiritId = fire.id;
    const raw = buildCalculatorViewModel(args);
    expect(withS5PreviewCalculationGuard(raw)).toBe(raw);
    expect(withS5PreviewCalculationGuard(null)).toBeNull();
    expect(withS5PreviewCalculationGuard(undefined)).toBeUndefined();
  });

  test("S5未接入状态只保护相应技能，旁边已支持技能继续可算", () => {
    const snapshot = applyS5SeasonAnnouncement(current);
    const state = createInitialState(snapshot);
    state.mode = "four";
    const pending = snapshot.skills.find(({ name }) => name === "破防");
    state.sides.attacker.spiritId = fire.id;
    state.sides.defender.spiritId = fire.id;
    state.sides.attacker.skills.four = [pending.id, bite.id, null, null];
    const raw = buildCalculatorViewModel({ snapshot, state, activeDirection: "forward" });
    const guarded = withS5PreviewCalculationGuard(raw, snapshot, state);
    expect(guarded.skillResultsByDirection.forward[0]).toMatchObject({ status: "unsupported", totalDamage: null, reason: pending.s5StatusEffectPending });
    expect(guarded.skillResultsByDirection.forward[1]).toBe(raw.skillResultsByDirection.forward[1]);
    expect(guarded.skillResultsByDirection.forward[1].totalDamage).toBeGreaterThan(0);
    expect(raw.skillResultsByDirection.forward[0]).toMatchObject({ status: "unsupported", reason: pending.s5StatusEffectPending });
  });

  test("广播仅在有效换碟一侧增加 20，承伤排行与普通计算均可用", async () => {
    const snapshot = applyS5SeasonAnnouncement(current);
    const state = createInitialState(snapshot);
    state.mode = "four";
    const owner = snapshot.spirits.find(({ fullName }) => fullName === "音碟吼");
    const broadcast = snapshot.skills.find(({ name }) => name === "广播");
    state.sides.attacker.spiritId = owner.id;
    state.sides.defender.spiritId = fire.id;
    for (const side of Object.values(state.sides)) side.skills.four = [broadcast.id, bite.id, null, null];
    const raw = buildCalculatorViewModel({ snapshot, state, activeDirection: "forward" });
    const guarded = withS5PreviewCalculationGuard(raw, snapshot, state);
    const automatic = guarded.skillResultsByDirection.forward[0];
    expect(automatic).toMatchObject({ status: "exact", staticPower: 140, actualPower: 160, powerSource: "automatic" });
    expect(guarded.result.skillResults[0].damage).toBe(automatic.totalDamage);
    expect(guarded.skillResultsByDirection.reverse[0].actualPower).toBe(140);
    expect(damageComparisonIssue(snapshot, state)).toBeNull();
    const ranking = await createSkillDamageRanking({
      snapshot: { ...snapshot, spirits: [owner, fire] }, state, selectedSkillIndex: 0, scope: "all",
    });
    expect(ranking.rows.some(row => row.spirit.id === fire.id && row.damage > 0)).toBe(true);
    expect(damageComparisonIssue(snapshot, state, "reverse")).toBeNull();
    expect(guarded.skillResultsByDirection.forward[1]).toBe(raw.skillResultsByDirection.forward[1]);
    expect(guarded.skillResultsByDirection.reverse[0]).toBe(raw.skillResultsByDirection.reverse[0]);
    state.sides.attacker.ignoreTraits = true;
    expect(damageComparisonIssue(snapshot, state)).toBeNull();
    const ignored = buildCalculatorViewModel({ snapshot, state, activeDirection: "forward" });
    expect(withS5PreviewCalculationGuard(ignored, snapshot, state).skillResultsByDirection.forward[0])
      .toMatchObject({ status: "exact", actualPower: 140 });
  });

  test.each(["forward", "reverse"])("换碟广播 %s 同名槽与双向独立计算，旧显示威力只锁当前一格", (activeDirection) => {
    const snapshot = applyS5SeasonAnnouncement(current);
    const state = createInitialState(snapshot);
    state.mode = "four";
    const owner = snapshot.spirits.find(({ fullName }) => fullName === "音碟吼");
    const skillId = snapshot.skills.find(({ name }) => name === "广播").id;
    const otherDirection = activeDirection === "forward" ? "reverse" : "forward";
    const side = state.sides[activeDirection === "forward" ? "attacker" : "defender"];
    for (const value of Object.values(state.sides)) {
      value.spiritId = owner.id;
      value.skills.four = [skillId, skillId, bite.id, null];
    }
    state.directions[activeDirection].selectedSkillIndex = 1;
    side.skills.four[1] = { skillId, overrides: { powerOverride: { mode: "panel", value: 149 } } };
    const view = () => buildBalanceComparison({ snapshot, state, activeDirection }).afterView;
    const result = view();
    const automatic = { status: "exact", powerSource: "automatic", actualPower: 160 };
    const manual = { status: "exact", powerSource: "manual-panel", panelPower: 149 };
    expect(result.calculation[activeDirection].selectedResult).toMatchObject(manual);
    expect(result.result.selectedResult).toMatchObject(manual);
    expect(result.skillResultsByDirection[activeDirection][1]).toMatchObject(manual);
    expect(result.result.skillResults[1].damage).toBe(result.result.selectedResult.totalDamage);
    expect(result.result.skillResults[1].damage).toBeGreaterThan(0);
    expect(result.skillResultsByDirection[activeDirection][0]).toMatchObject(automatic);
    expect(result.result.skillResults[0].damage).toBeGreaterThan(0);
    expect(result.skillResultsByDirection[otherDirection][1]).toMatchObject(automatic);
    expect(result.skillResultsByDirection[activeDirection][2].status).toBe("exact");
    expect(damageComparisonIssue(snapshot, state, activeDirection, 1)).toContain("显示威力已手动锁定");
    side.skills.four[1] = skillId;
    expect(view().result.selectedResult).toMatchObject(automatic);
    expect(damageComparisonIssue(snapshot, state, activeDirection, 1)).toBeNull();
  });

  test.each(["forward", "reverse"])("换对手仅清除 %s 换碟广播的显示锁，原记录可撤回", (direction) => {
    const snapshot = applyS5SeasonAnnouncement(current);
    const initialState = createInitialState(snapshot);
    const state = createInitialState(snapshot);
    const source = direction === "forward" ? "attacker" : "defender";
    const side = direction === "forward" ? "defender" : "attacker";
    const id = name => snapshot.spirits.find(item => item.fullName === name).id;
    const skillId = snapshot.skills.find(({ name }) => name === "广播").id;
    const panel = { mode: "panel", value: 177 };
    const slot = { skillId, hitCount: 1, overrides: { powerOverride: panel } };
    state.sides[source].spiritId = id("音碟吼");
    state.sides[side].spiritId = id("水灵");
    state.sides[source].skills = {
      single: slot,
      four: [slot, { ...slot, skillId: bite.id }, { ...slot, overrides: { powerOverride: { ...panel, mode: "static" } } }, slot],
    };
    state.directions[direction].overrides.powerOverride = panel;
    const options = { side, snapshot, initialState, spiritId: id("火神") };
    const config = selectSpirit(state, options).state.sides[side];
    const saved = createTeamMemberFromSide(state.sides[source]);
    const switched = selectSpirit(state, options).state;
    const changed = [
      switched,
      selectSpirit(switched, { ...options, side: source, spiritId: id("音碟吼"), personalConfiguration: saved }).state,
      applyConfiguration(switched, saved, { ...options, side: source, source: "team", remember: false }).state,
      applyStarfallThreshold({ snapshot, state, direction, selectedSkillIndex: 1, spiritId: id("火神"), templateId: "hp" }).state,
      applyConfiguration(state, config, { ...options, source: "team", remember: false }).state,
      switchBattleForm(state, { side, snapshot, spiritId: id("水蓝蓝") }).state,
      importDamageComparisonCandidate({ snapshot, state, direction, selectedSkillIndex: 1,
        spirit: fire, templateId: "standard-hp-v1" }),
    ];
    for (const next of changed) {
      const { single, four } = next.sides[source].skills;
      expect(four.map(entry => entry.overrides?.powerOverride ?? null))
        .toEqual([null, panel, { ...panel, mode: "static" }, null]);
      expect(single.overrides?.powerOverride).toBeFalsy();
      expect(next.directions[direction].overrides?.powerOverride).toBeFalsy();
      for (const mode of ["single", "four"]) {
        const view = buildBalanceComparison({ snapshot, state: { ...next, mode }, activeDirection: direction }).afterView;
        expect(view.calculation[direction].results[0]).toMatchObject({ powerSource: "automatic", actualPower: 160 });
      }
    }
    expect(state.sides[source].skills.four[0].overrides.powerOverride).toEqual(panel);
    expect(state.sides[source].skills.single.overrides.powerOverride).toEqual(panel);
    expect(state.directions[direction].overrides.powerOverride).toEqual(panel);
    const same = selectSpirit(state, { ...options, spiritId: id("水灵") }).state;
    expect(same.sides[source].skills.four[0].overrides.powerOverride).toEqual(panel);
    expect(saved.skills.four[0].overrides.powerOverride).toEqual(panel);
    expect(saved.skills.single.overrides.powerOverride).toEqual(panel);
    const restored = replaceConfiguration(switched, state, { source: "share", remember: false }).state;
    expect(restored.sides[source].skills.four[0].overrides.powerOverride).toEqual(panel);

    const mirror = structuredClone(state);
    const spirit = snapshot.spirits.find(item => item.fullName === "音碟吼");
    mirror.sides[side].spiritId = spirit.id;
    const loaded = importDamageComparisonCandidate({ snapshot, state: mirror, direction, selectedSkillIndex: 1,
      spirit, templateId: "user-presets",
      presetsBySpirit: { [spirit.id]: { natureId: "neutral", displayIvs: { hp: 60 }, skills: saved.skills } },
    });
    expect(loaded.sides[source].skills.four[0].overrides.powerOverride).toEqual(panel);
    expect(loaded.sides[side].skills.four[0].overrides.powerOverride).toBeFalsy();

    const legacy = { powerMode: "displayed", displayedPower: 149 };
    const lockedStatic = { mode: "static", value: 130 };
    const old = structuredClone(state);
    old.directions[direction].overrides = { ...legacy, powerOverride: panel };
    old.sides[source].skills = {
      single: skillId,
      four: [
        { skillId, ...legacy },
        { skillId, overrides: legacy },
        { skillId, overrides: { ...legacy, powerOverride: lockedStatic } },
        { skillId: bite.id, overrides: legacy },
      ],
    };
    const read = (value, mode) => buildBalanceComparison({
      snapshot, state: { ...value, mode }, activeDirection: direction,
    }).afterView.calculation[direction].results;
    expect(read(old, "four").slice(0, 2).map(row => row.panelPower)).toEqual([149, 149]);
    expect(read(old, "single")[0].panelPower).toBe(177);
    expect(damageComparisonIssue(snapshot, { ...old, mode: "four" }, direction, 0)).toContain("显示威力已手动锁定");
    const reset = selectSpirit(old, options).state;
    expect(read(reset, "single")[0]).toMatchObject({ powerSource: "automatic", actualPower: 160 });
    expect(read(reset, "four").map(row => row.powerSource))
      .toEqual(["automatic", "automatic", "manual-static", "legacy-displayed"]);
    expect(read(reset, "four")[2].actualPower).toBe(150);
    expect(old.sides[source].skills.four[1].overrides).toEqual(legacy);

    // 正在用别的技能时换目标，切回广播也不能带回原对手的面板。
    const memoryBySkill = { [skillId]: { overrides: legacy }, [bite.id]: { overrides: legacy } };
    old.sides[source].skills = { single: { skillId: bite.id, memoryBySkill }, four: [null, null, null, null] };
    old.directions[direction].overrides = {};
    const memory = selectSpirit(old, options).state.sides[source].skills.single.memoryBySkill;
    expect(memory[skillId].overrides).toMatchObject({ powerMode: "base", displayedPower: null });
    expect(memory[bite.id].overrides).toEqual(legacy);
    expect(memoryBySkill[skillId].overrides).toEqual(legacy);

    state.sides[source].ignoreTraits = true;
    const ignored = selectSpirit(state, options).state;
    expect(ignored.sides[source].skills.four[0].overrides.powerOverride).toBeFalsy();
    expect(ignored.sides[source].skills.four[1].overrides.powerOverride).toEqual(panel);
    ignored.sides[source].ignoreTraits = false;
    const resumed = buildBalanceComparison({ snapshot, state: ignored, activeDirection: direction }).afterView;
    expect(resumed.calculation[direction].results[0]).toMatchObject({ powerSource: "automatic", actualPower: 160 });
  });

  test("午夜噪音与广播分开记忆连击，首次按本招默认值", () => {
    const snapshot = applyS5SeasonAnnouncement(current);
    const initialState = createInitialState(snapshot);
    const spiritId = snapshot.spirits.find(row => row.fullName === "音碟吼").id;
    const side = "attacker";
    const direction = "forward";
    let state = selectSpirit(initialState, { initialState, side, spiritId, snapshot }).state;
    state.mode = "single";
    const select = name => {
      const skillId = snapshot.skills.find(row => row.name === name).id;
      state = selectSingleSkill(state, { side, direction, snapshot, skillId }).state;
      return state.directions[direction].hitCount;
    };
    expect(select("午夜噪音")).toBe(5);
    expect(select("广播")).toBe(1);
    state.directions.forward.hitCount = 3;
    expect(select("午夜噪音")).toBe(5);
    state.directions.forward.hitCount = 1;
    expect(select("广播")).toBe(3);
    expect(select("午夜噪音")).toBe(1);
  });

  test("单招换碟广播自动算一次，手动静态与显示威力分开，空值不锁零", () => {
    const snapshot = applyS5SeasonAnnouncement(current);
    const state = createInitialState(snapshot);
    state.mode = "single";
    state.sides.attacker.spiritId = snapshot.spirits.find(({ fullName }) => fullName === "音碟吼").id;
    state.sides.defender.spiritId = fire.id;
    state.sides.attacker.skills.single = snapshot.skills.find(({ name }) => name === "广播").id;
    const resolve = (value, mode = "panel") => {
      state.directions.forward.overrides.powerOverride = { mode, value };
      return buildBalanceComparison({ snapshot, state }).afterView.result.selectedResult;
    };
    for (const value of [null, "", " ", false, -1, 1.2, 10000, Infinity, NaN]) {
      expect(resolve(value)).toMatchObject({ powerSource: "automatic", actualPower: 160 });
    }
    for (const value of [null, "", " ", false, true, []]) {
      state.directions.forward.overrides = { powerMode: "displayed", displayedPower: value };
      const result = buildBalanceComparison({ snapshot, state }).afterView.result.selectedResult;
      expect(result).toMatchObject({ powerSource: "automatic", actualPower: 160 });
      expect(damageComparisonIssue(snapshot, state)).toBeNull();
    }
    state.directions.forward.overrides = {};
    expect(resolve("149")).toMatchObject({ powerSource: "manual-panel", panelPower: 149 });
    for (const mode of ["static", "actual"]) {
      expect(resolve(130, mode)).toMatchObject({ status: "exact", staticPower: 130, actualPower: 150 });
    }
    for (const value of [0, 160, 9999]) {
      expect(resolve(value)).toMatchObject({ status: "exact", powerSource: "manual-panel", panelPower: value });
    }
    const pending = { ...snapshot, skills: snapshot.skills.map(skill => skill.name === "广播"
      ? { ...skill, s5StatusEffectPending: "优先保护" } : skill) };
    const result = buildBalanceComparison({ snapshot: pending, state }).afterView.result.selectedResult;
    expect(result).toMatchObject({ status: "unsupported", reason: "优先保护" });
    expect(result.needsDisplayedPower).toBeUndefined();
  });

  test.each(["attacker", "defender"])("烈冰钻在%s侧自动读取已知携带能耗，未知能耗仍拦截", (ownerSide) => {
    const snapshot = withWebPreview(current);
    const state = createInitialState(snapshot);
    state.mode = "four";
    const boss = snapshot.spirits.find(spirit => spirit.fullName === "圣冠布鲁斯");
    const targetSide = ownerSide === "attacker" ? "defender" : "attacker";
    state.sides[ownerSide].spiritId = boss.id;
    state.sides[targetSide].spiritId = fire.id;
    for (const side of Object.values(state.sides)) side.skills = { single: bite.id, four: [bite.id, null, null, null] };
    const args = { snapshot, state, activeDirection: ownerSide === "attacker" ? "forward" : "reverse" };
    const raw = buildCalculatorViewModel(args);
    expect(raw.result.selectedResult.status).toBe("exact");
    expect(withS5PreviewCalculationGuard(raw, snapshot, state).result.selectedResult).toBe(raw.result.selectedResult);
    const unknown = snapshot.skills.find(skill => skill.name === "蓝移");
    state.sides[targetSide].skills.four[1] = unknown.id;
    const unknownSnapshot = { ...snapshot, skills: snapshot.skills.map(skill => skill.id === unknown.id ? { ...skill, cost: null } : skill) };
    const pending = buildCalculatorViewModel({ ...args, snapshot: unknownSnapshot });
    expect(withS5PreviewCalculationGuard(pending, unknownSnapshot, state).result.selectedResult)
      .toMatchObject({ status: "unsupported", totalDamage: null, reason: expect.stringContaining("能耗待确认") });
  });
});
