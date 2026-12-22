// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeAll, expect, it } from "vitest";
import { buildS6PreviewRuntime } from "../../scripts/s6-announcement.mjs";
import { packS5RuntimeRelations, restoreS5RuntimeRelations } from "../../src/data/s5-runtime-relations.js";
import { withCalculatorExtras } from "../../src/data/snapshot-extras.js";
import { getDefenseSkillReductionPercent, getSkillStatusEffect } from "../../src/domain/skill-status-effects.js";
import { getSkillEffectRule } from "../../src/domain/skill-effects.js";
import { getTraitEffectRule } from "../../src/domain/trait-effects.js";
import { getSkillChoices } from "../../src/domain/skill-loadout.js";
import { buildCalculatorViewModel } from "../../src/domain/calculator-view-model.js";
import { createInitialState } from "../../src/state/defaults.js";
import { canRecommendSpirit } from "../../src/domain/spirit-discovery.js";
import { unpackCatalog, skillLearners } from "../../src/features/skill-query/catalog.js";
import { withS5AnnouncementCatalog } from "../../src/features/skill-query/s5-announcement-catalog.js";

const read = file => JSON.parse(readFileSync(file, "utf8"));
const changes = read("data/candidates/s6-announcement-20261222.json");
let runtime, previous, current;
const owner = (name, data = runtime) => data.spirits.find(row => row.fullName === name);
const skill = (name, data = runtime) => data.skills.find(row => row.name === name);
const pool = (name, data) => data.learnsets.find(row => row.spiritId === owner(name, data).id);
beforeAll(async () => {
  const wire = JSON.stringify(packS5RuntimeRelations(await buildS6PreviewRuntime()));
  runtime = restoreS5RuntimeRelations(JSON.parse(wire));
  const catalog = withS5AnnouncementCatalog(unpackCatalog(read("public/data/skill-query/catalog.json")), runtime);
  [previous, current] = catalog.seasons.slice(-2);
}, 20000);

it("publishes only confirmed S6 stats and preserves S5 across the wire", () => {
  expect([previous.id, current.id]).toEqual(["S5", "S6"]);
  expect(changes.stats).toHaveLength(26);
  let fields = 0;
  for (const { name, before, after } of changes.stats) {
    fields += Object.keys(after).length;
    expect(owner(name, previous).raceStats).toMatchObject(before);
    const { raceStats, changeInfo } = owner(name, current);
    expect(raceStats).toMatchObject(after);
    expect(changeInfo.patch.seasonId).toBe("S6");
    expect(raceStats.total).toBe(["hp", "physicalAttack", "magicalAttack", "physicalDefense", "magicalDefense", "speed"]
      .reduce((sum, key) => sum + raceStats[key], 0));
  }
  expect(fields).toBe(93);
  for (const { name } of changes.spiritCandidates) {
    const row = owner(name);
    expect(canRecommendSpirit(row)).toBe(false);
    expect(row.calculationStatus).toBe("pending-race-stats");
  }
  for (const { name, after, before } of changes.skills) {
    expect(skill(name, previous)).toMatchObject(before);
    expect(skill(name, current)).toMatchObject(after);
  }
  for (const { name, after, before } of changes.traits) {
    expect(owner(name, previous).traitDescription).toBe(before);
    expect(owner(name, current).traitDescription).toBe(after);
  }
  expect(owner("立方人").changeInfo.currentSpiritUpdate).toBe(true);
  expect(owner("圣火迪莫").changeInfo.currentSpiritUpdate).toBeUndefined();
  expect(owner("圣火迪莫").changeInfo.patch.seasonId).toBe("S4");
  expect(owner("呼呼猪").traitDescription).toContain("10%");
  expect(owner("玳龟").traitDescription).toEqual(owner("玳龟", previous).traitDescription);
});

it("separates new learners, bloodline replacements and species-specific ranked bans", () => {
  for (const { targets, skillId } of changes.learn) for (const [name] of targets) {
    expect(pool(name, current).skillIds).toContain(skillId);
    expect(pool(name, previous).skillIds).not.toContain(skillId);
  }
  for (const { target: [name], from, to } of changes.blood) {
    const old = skill(from).id, next = skill(to).id;
    expect(pool(name, previous).skillIds).toContain(old);
    expect(pool(name, previous).skillIds).not.toContain(next);
    expect(pool(name, current).acquisitions[next]).toEqual(pool(name, previous).acquisitions[old]);
    expect(pool(name, runtime).skillIds).not.toContain(old);
    expect(pool(name, runtime).bloodlineSkillIds).toContain(next);
  }
  for (const { targets, skill: name } of changes.bans) for (const [member] of targets) {
    const entry = getSkillChoices(runtime, owner(member).id).find(row => row.name === name);
    expect(entry).toMatchObject({ learnable: true, rankedBanned: true });
    expect(owner(member, previous).rankedBannedSkillIds ?? []).not.toContain(entry.id);
  }
  expect(skillLearners(current, skill("全力撞击").id)).toHaveLength(11);
  for (const { name, owner: member } of changes.newSkills) {
    expect(skill(name, previous)).toBeUndefined();
    expect(readFileSync("public" + skill(name).iconUrl).toString("ascii", 1, 4)).toBe("PNG");
    expect(skill(name, current).introducedSeason).toBe("S6");
    if (member) expect(pool(member, current).skillIds).toContain(skill(name).id);
  }
});

it("uses the changed effects for S6 only, including choices and counters", () => {
  const effect = name => getSkillStatusEffect(skill(name));
  expect(effect("快速移动").resolve({}).ownSpeedFlat).toBe(70);
  expect(effect("快速移动").resolve({ counterDefenseSucceeded: true }).ownSpeedFlat).toBe(140);
  expect(getSkillStatusEffect(skill("快速移动", previous)).resolve({}).ownSpeedFlat).toBe(80);
  expect(effect("示弱").ownSpeedFlat).toBe(80);
  expect(effect("加固").ownDefense).toBe(12);
  expect(effect("鼓劲").ownDefense).toBe(14);
  expect(effect("蒸汽进行曲").resolve({ applySpeedBoost: true, choiceTrait: "一意孤行" }).ownSpeedFlat).toBe(180);
  expect(effect("焚尽").resolve({ dispelledMarkStacks: 3 }).ownAttack).toBe(9);
  expect(getDefenseSkillReductionPercent(skill("刺盾"))).toBe(80);
  expect(getSkillEffectRule(skill("垂死反击")).ruleParams.changePerInterval).toBe(10);
  expect(getSkillEffectRule(skill("回旋踢")).ruleParams.add).toBe(80);
  for (const [name, value] of [["冻土", 15], ["指挥家", 40]]) {
    expect(getTraitEffectRule(runtime.traits.find(row => row.name === name && row.s6Adjusted)).effect).toBe(value);
  }
});

it("uses the normal-type skill card and increments its cost only for prior uses", () => {
  const snapshot = withCalculatorExtras(runtime);
  const state = createInitialState(snapshot);
  state.mode = "single";
  state.sides.attacker.spiritId = owner("恶魔狼").id;
  state.sides.defender.spiritId = owner("立方人").id;
  state.sides.attacker.skills.single = skill("全力撞击").id;
  const calc = () => buildCalculatorViewModel({ snapshot, state, activeDirection: "forward" }).result.selectedResult;
  expect(calc()).toMatchObject({ status: "exact", skillCost: 2, actualPower: 65 });
  state.directions.forward.context = { s6ImpactUses: 2 };
  expect(calc()).toMatchObject({ status: "exact", skillCost: 6, actualPower: 65 });
  expect(skill("全力撞击").type).toBe("普通");
  state.sides.attacker.skills.single = skill("万毒鸩羽").id;
  expect(calc().status).toBe("unsupported");
});
