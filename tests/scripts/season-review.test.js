import { expect, test } from "vitest";
import { compareFields, projectEvidence, projectSnapshot } from "../../scripts/season-review.mjs";
import { compareBundle } from "../../scripts/season-parity.mjs";

function evidence() {
  const sources = Object.fromEntries(["Roster", "Arts", "Gifts", "Aux", "Links"].map(key => [key, { revision: 9 }]));
  return { schemaVersion: 1, current: { season: "S6" }, seasons: [{ code: "S6", sources }], modules: {
    Catalog: { boss: { title: "首领", game_id: 3, stage: 4, types: ["冰系"], feature_skill_id: "gift",
      stats: { hp: 90, atk: 90, spa: 80, def: 90, spd: 85, spe: 90 }, learnset_id: "pool" } },
    Evolutions: { family: [{ lord_branches: [{ id: "boss" }] }] },
    Skills: { gift: { name: "特性", category: "特性", desc: "说明" },
      skill_99: { name: "招式", game_id: 7, damage_class: "魔攻", element: "水系", desc: "说明", energy: 0, power: 80 } },
    Learnsets: { pool: { blood_skills: [{ skill: "skill_99", level: 15, blood: "水" }] } },
  } };
}

test("source renumbering does not change identity, bloodline or acquisition level", () => {
  const input = evidence();
  const first = projectEvidence(input, "S6");
  input.modules.Skills.skill_01 = input.modules.Skills.skill_99;
  delete input.modules.Skills.skill_99;
  input.modules.Learnsets.pool.blood_skills[0].skill = "skill_01";
  expect(compareFields(first, {}, projectEvidence(input, "S6"))).toEqual([]);
  expect(first["spirit:3"].methods).toEqual({ 7: ["水系血脉 Lv.15"] });
  expect(first["skill:7"].cost).toBe(0);
  input.modules.Learnsets.pool.blood_skills = [];
  const removed = compareFields(first, {}, projectEvidence(input, "S6"));
  expect(removed).toMatchObject([{ field: "methods", removed: ["7"] }]);
});

test("preserves the applied December stat, flags contradictory preview and missing entities", () => {
  const before = { "spirit:3": { speed: 90, hp: 115, magicalAttack: 60 }, "skill:7": { name: "招式" } };
  const preview = { "spirit:3": { speed: 90, hp: 123, magicalAttack: 80 } };
  const rows = compareFields(before, preview, { "spirit:3": { speed: 90, hp: 129, magicalAttack: 80 } });
  expect(rows.map(row => row.status)).toEqual(["missing", "conflict", "confirmed", "absorbed"]);
  expect(before["spirit:3"].hp).toBe(115);
});

test("rejects an incomplete or wrong-season input before any publication", () => {
  const input = evidence();
  expect(() => projectSnapshot({ meta: { serverId: "global" } })).toThrow();
  expect(() => projectEvidence(input, "S5")).toThrow(/来源赛季/);
  input.modules.Skills.bad = { ...input.modules.Skills.skill_99 };
  expect(() => projectEvidence(input, "S6")).toThrow(/重复/);
  delete input.modules.Skills.bad;
  input.modules.Learnsets.pool.blood_skills[0].skill = "missing";
  expect(() => projectEvidence(input, "S6")).toThrow(/未知技能/);
  delete input.seasons[0].sources.Links;
  expect(() => projectEvidence(input, "S6")).toThrow(/缺少分片/);
});

test("miniapp can reorder skill indexes but must keep learned and ranked-banned skills distinct", () => {
  const shared = { meta: { seasonId: "S6", catalogVersion: "test" }, traits: [],
    spirits: [{ id: "s", fullName: "测试", rankedBannedSkillIds: ["a"] }], skills: [{ id: "a" }, { id: "b" }] };
  const web = { ...shared, learnsets: [{ spiritId: "s", skillIds: ["a", "b"], defaultSkillIds: ["b"] }] };
  const mini = { ...structuredClone(shared), skills: [...shared.skills].reverse(), learnsetSkillIndexes: [[0, 1]],
    defaultSkillIndexes: { 0: [0] } };
  compareBundle(web, mini);
  mini.learnsetSkillIndexes = [[0]];
  expect(() => compareBundle(web, mini)).toThrow(/学习面/);
  mini.learnsetSkillIndexes = [[0, 1]];
  delete mini.spirits[0].rankedBannedSkillIds;
  expect(() => compareBundle(web, mini)).toThrow(/rankedBannedSkillIds/);
});
