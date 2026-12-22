import { describe, expect, test } from "vitest";
import {
  TEAM_STORAGE_KEY,
  createTeamMember,
  createTeamMemberFromSpiritConfig,
  createTeamMemberFromSide,
  teamPresetsRepository,
} from "../../src/state/team-presets.js";

function memoryStorage(seed = {}) {
  const values = new Map(Object.entries(seed));
  return {
    getItem(key) {
      return values.has(key) ? values.get(key) : null;
    },
    keys() {
      return [...values.keys()];
    },
    removeItem(key) {
      values.delete(key);
    },
    setItem(key, value) {
      values.set(key, String(value));
    },
  };
}

function snapshot() {
  return {
    learnsets: [
      {
        skillIds: ["skill-a", "skill-b", "skill-c", "skill-d"],
        spiritId: "spirit-a",
      },
      {
        skillIds: ["skill-e"],
        spiritId: "spirit-b",
      },
    ],
    skills: [
      {
        basePower: 80,
        category: "physical",
        id: "skill-a",
        name: "风力冲击",
      },
      { basePower: 60, category: "magical", id: "skill-b", name: "水波" },
      { basePower: null, category: "status", id: "skill-c", name: "状态" },
      { basePower: null, category: "defense", id: "skill-d", name: "防御" },
      { basePower: 70, category: "physical", id: "skill-e", name: "新技能" },
    ],
    spirits: [
      { fullName: "音速犬", id: "spirit-a" },
      { fullName: "水灵", id: "spirit-b" },
    ],
  };
}

function repository(storage = memoryStorage()) {
  let id = 0;
  return teamPresetsRepository({
    idFactory: () => `id-${(id += 1)}`,
    now: () => "2026-07-24T00:00:00.000Z",
    storage,
  });
}

describe("teamPresetsRepository", () => {
  test("migrates the previous app namespace without losing team data", () => {
    const legacyKey = "lovepvp.teams.v1";
    const legacyState = {
      activeTeamId: null,
      schemaVersion: 1,
      teams: [],
    };
    const storage = memoryStorage({
      [legacyKey]: JSON.stringify(legacyState),
    });

    expect(repository(storage).load(snapshot())).toEqual(legacyState);
    expect(JSON.parse(storage.getItem(TEAM_STORAGE_KEY))).toEqual(legacyState);
    expect(storage.getItem(legacyKey)).toBe(JSON.stringify(legacyState));
  });

  test("creates a persisted team with exactly six slots", () => {
    const storage = memoryStorage();
    const store = repository(storage);

    const next = store.create(store.load(snapshot()), "主队");

    expect(next.activeTeamId).toBe("id-1");
    expect(next.teams).toHaveLength(1);
    expect(next.teams[0]).toMatchObject({
      id: "id-1",
      name: "主队",
    });
    expect(next.teams[0].members).toEqual(Array(6).fill(null));
    expect(JSON.parse(storage.getItem(TEAM_STORAGE_KEY))).toEqual(next);
  });

  test("preserves a seven-slot dazzling member", () => {
    const side = {
      displayIvs: {},
      nature: "neutral",
      skills: {
        four: ["a", "b", "c", "d", "e", "f", "g"],
        single: "a",
      },
      spiritId: "rainbow-unicorn",
    };

    expect(createTeamMemberFromSide(side).skills.four).toEqual(
      side.skills.four,
    );
  });

  test("国服 S6 公告新建成员按官图顺序带出四招、性格和三维，不修改原始配置", () => {
    const data = snapshot();
    data.meta = { seasonId: "S6" };
    const preset = {
      natureId: "adamant",
      displayIvs: { hp: 60, physicalAttack: 60, speed: 60, magicalAttack: 0, physicalDefense: 0, magicalDefense: 0 },
    };
    data.spirits[0].previewIdentity = { catalogId: "s6-announcement" };
    data.spirits[0].previewDefaults = preset;
    const four = [...data.learnsets[0].skillIds].reverse();
    data.learnsets[0].defaultSkillIds = four;
    const member = createTeamMember(data, "spirit-a");
    expect(member).toMatchObject({ ...preset, skills: { four, single: four[0] } });
    member.displayIvs.hp = 0;
    expect(preset.displayIvs.hp).toBe(60);
    data.meta.seasonId = "S5";
    expect(createTeamMember(data, "spirit-a")).toMatchObject({ natureId: "neutral", displayIvs: { hp: 0 } });
  });

  test("renames duplicates and deletes without sharing member references", () => {
    const store = repository();
    let state = store.create(store.load(snapshot()), "主队");
    const member = createTeamMember(snapshot(), "spirit-a");
    state = store.updateMember(state, state.activeTeamId, 0, member);
    state = store.rename(state, state.activeTeamId, "雨队");
    const sourceId = state.activeTeamId;
    state = store.duplicate(state, sourceId);
    const copiedId = state.activeTeamId;

    expect(state.teams.map((team) => team.name)).toEqual([
      "雨队",
      "雨队 副本",
    ]);
    expect(state.teams[1].members[0]).toEqual(state.teams[0].members[0]);
    expect(state.teams[1].members[0]).not.toBe(state.teams[0].members[0]);

    state.teams[1].members[0].displayIvs.hp = 42;
    expect(state.teams[0].members[0].displayIvs.hp).toBe(0);

    state = store.remove(state, copiedId);
    expect(state.activeTeamId).toBe(sourceId);
    expect(state.teams).toHaveLength(1);
  });

  test("persists a complete member and restores it after refresh", () => {
    const storage = memoryStorage();
    const store = repository(storage);
    let state = store.create(store.load(snapshot()), "主队");
    const member = createTeamMember(snapshot(), "spirit-a");
    member.natureId = "adamant";
    member.displayIvs.physicalAttack = 60;
    member.skills.four[0] = {
      context: { energy: 3 },
      hitCount: 2,
      skillId: "skill-a",
    };
    store.updateMember(state, state.activeTeamId, 0, member);

    const restored = repository(storage).load(snapshot());

    expect(restored.teams[0].members[0]).toEqual(member);
    expect(restored.teams[0].members[0].skills.four).toHaveLength(4);
  });

  test("persists the selected team bloodline after refresh", () => {
    const storage = memoryStorage();
    const store = repository(storage);
    let state = store.create(store.load(snapshot()), "主队");
    const member = {
      ...createTeamMember(snapshot(), "spirit-a"),
      bloodlineType: "fire",
    };

    store.updateMember(state, state.activeTeamId, 0, member);

    expect(repository(storage).load(snapshot()).teams[0].members[0]).toMatchObject({
      bloodlineType: "fire",
      spiritId: "spirit-a",
    });
  });

  test("moves complete members by insertion across empty slots and restores their configuration", () => {
    const storage = memoryStorage();
    let timestamp = 0;
    const store = teamPresetsRepository({
      idFactory: () => "main-team",
      now: () => `2026-10-22T00:00:0${timestamp++}.000Z`,
      storage,
    });
    let state = store.create(store.load(snapshot()), "主队");
    const teamId = state.activeTeamId;
    const configured = {
      ...createTeamMember(snapshot(), "spirit-a"),
      bloodlineType: "fire",
      natureId: "adamant",
      displayIvs: { hp: 60, speed: 12, physicalAttack: 60, magicalAttack: 24, physicalDefense: 36, magicalDefense: 48 },
      lineupSource: { source: "saved-preset", slot: 2, metadata: { note: "保留来源" } },
      skills: {
        four: [
          {
            skillId: "skill-a",
            hitCount: 3,
            context: { nested: { stacks: 2 } },
            overrides: { basePower: 120 },
            memoryBySkill: { "skill-b": { context: { energy: 4 }, overrides: { basePower: 90 } } },
          },
          "skill-b", "skill-c", "skill-d", "skill-e", null, "skill-a",
        ],
        single: { skillId: "skill-b", hitCount: 2, context: { targetSwitched: true } },
      },
    };
    const second = createTeamMember(snapshot(), "spirit-b");
    state = store.updateMember(state, teamId, 0, configured);
    state = store.updateMember(state, teamId, 1, second);
    const previous = state;
    const originalMembers = [...state.teams[0].members];
    let writes = 0;
    const setItem = storage.setItem;
    storage.setItem = (...args) => { writes += 1; setItem(...args); };

    state = store.moveMember(state, teamId, 0, 3);

    expect(writes).toBe(1);
    expect(state.activeTeamId).toBe(teamId);
    expect(state.teams[0].members).toEqual([second, null, null, configured, null, null]);
    expect(previous.teams[0].members).toEqual(originalMembers);
    expect(state.teams[0].updatedAt).not.toBe(previous.teams[0].updatedAt);
    expect(repository(storage).load(snapshot())).toEqual(state);
    expect(state.teams[0].members[3].skills.four).toHaveLength(7);

    state = store.moveMember(state, teamId, 3, 1);

    expect(state.teams[0].members).toEqual([second, configured, null, null, null, null]);
    expect(repository(storage).load(snapshot())).toEqual(state);
  });

  test("does not write or change timestamps for same-slot and empty-source moves", () => {
    const storage = memoryStorage();
    let timestampCalls = 0;
    const store = teamPresetsRepository({
      idFactory: () => "main-team",
      now: () => `timestamp-${timestampCalls++}`,
      storage,
    });
    let state = store.create(store.load(snapshot()), "主队");
    state = store.updateMember(state, state.activeTeamId, 0, createTeamMember(snapshot(), "spirit-a"));
    const originalRaw = storage.getItem(TEAM_STORAGE_KEY);
    const originalCalls = timestampCalls;
    let writes = 0;
    const setItem = storage.setItem;
    storage.setItem = (...args) => { writes += 1; setItem(...args); };

    expect(store.moveMember(state, state.activeTeamId, 0, 0)).toBe(state);
    expect(store.moveMember(state, state.activeTeamId, 5, 0)).toBe(state);
    expect(writes).toBe(0);
    expect(timestampCalls).toBe(originalCalls);
    expect(storage.getItem(TEAM_STORAGE_KEY)).toBe(originalRaw);
  });

  test("rejects missing teams and invalid member move positions without writing", () => {
    const storage = memoryStorage();
    const store = repository(storage);
    const state = store.create(store.load(snapshot()), "主队");
    const originalRaw = storage.getItem(TEAM_STORAGE_KEY);

    expect(() => store.moveMember(state, "missing", 0, 1)).toThrow(TypeError);
    for (const [from, to] of [[-1, 0], [0, 6], [1.5, 0], [0, NaN], ["0", 1]]) {
      expect(() => store.moveMember(state, state.activeTeamId, from, to)).toThrow(RangeError);
    }
    expect(storage.getItem(TEAM_STORAGE_KEY)).toBe(originalRaw);
  });

  test("captures a calculator side without sharing nested references", () => {
    const side = {
      displayIvs: {
        hp: 0,
        speed: 60,
        physicalAttack: 60,
        magicalAttack: 60,
        physicalDefense: 0,
        magicalDefense: 0,
      },
      nature: "adamant",
      skills: {
        four: [
          {
            context: { energy: 3, targetSwitched: true },
            hitCount: 2,
            skillId: "skill-a",
          },
          null,
          null,
          null,
        ],
        single: {
          context: { energy: 3 },
          hitCount: 2,
          skillId: "skill-a",
        },
      },
      spiritId: "spirit-a",
    };

    const member = createTeamMemberFromSide(side);

    expect(member).toEqual({
      displayIvs: side.displayIvs,
      natureId: "adamant",
      skills: side.skills,
      spiritId: "spirit-a",
    });
    expect(member.displayIvs).not.toBe(side.displayIvs);
    expect(member.skills).not.toBe(side.skills);
    side.skills.four[0].context.energy = 1;
    expect(member.skills.four[0].context.energy).toBe(3);
  });

  test("creates a team member from a personal configuration as an independent deep copy", () => {
    const config = {
      displayIvs: {
        hp: 11,
        speed: 22,
        physicalAttack: 33,
        magicalAttack: 44,
        physicalDefense: 55,
        magicalDefense: 60,
      },
      natureId: "adamant",
      skills: {
        four: [
          {
            context: { nested: { stacks: 3 } },
            hitCount: 2,
            memoryBySkill: {
              "skill-b": {
                context: { energy: 4 },
                hitCount: 3,
                overrides: { basePower: 120 },
              },
            },
            overrides: { basePower: 100 },
            skillId: "skill-a",
          },
          "skill-b",
          null,
          null,
        ],
        single: {
          context: { currentHpPercent: 75 },
          hitCount: 2,
          memoryBySkill: {
            "skill-b": {
              context: { energy: 2 },
              overrides: { basePower: 90 },
            },
          },
          overrides: { basePower: 110 },
          skillId: "skill-a",
        },
      },
      spiritId: "spirit-a",
      updatedAt: "2026-07-29T12:00:00.000Z",
    };

    const member = createTeamMemberFromSpiritConfig(config);

    expect(member).toEqual({
      displayIvs: config.displayIvs,
      natureId: "adamant",
      skills: config.skills,
      spiritId: "spirit-a",
    });
    expect(member.skills).not.toBe(config.skills);
    member.skills.four[0].context.nested.stacks = 9;
    member.skills.four[0].memoryBySkill["skill-b"].overrides.basePower = 1;
    member.skills.single.memoryBySkill["skill-b"].context.energy = 8;
    expect(config.skills.four[0].context.nested.stacks).toBe(3);
    expect(
      config.skills.four[0].memoryBySkill["skill-b"].overrides.basePower,
    ).toBe(120);
    expect(
      config.skills.single.memoryBySkill["skill-b"].context.energy,
    ).toBe(2);
  });

  test("keeps context overrides and remembered skills isolated across save reload and duplicate", () => {
    const storage = memoryStorage();
    const store = repository(storage);
    let state = store.create(store.load(snapshot()), "主队");
    const source = createTeamMemberFromSpiritConfig({
      displayIvs: { physicalAttack: 60 },
      natureId: "adamant",
      skills: {
        four: [
          {
            context: { nested: { stacks: 2 } },
            memoryBySkill: {
              "skill-b": {
                context: { energy: 3 },
                overrides: { basePower: 120 },
              },
            },
            overrides: { basePower: 100 },
            skillId: "skill-a",
          },
        ],
        single: null,
      },
      spiritId: "spirit-a",
    });
    state = store.updateMember(state, state.activeTeamId, 0, source);
    const sourceTeamId = state.activeTeamId;
    state = store.duplicate(state, sourceTeamId);
    const reloaded = repository(storage).load(snapshot());
    const original = reloaded.teams[0].members[0];
    const copy = reloaded.teams[1].members[0];

    copy.skills.four[0].context.nested.stacks = 8;
    copy.skills.four[0].overrides.basePower = 1;
    copy.skills.four[0].memoryBySkill["skill-b"].context.energy = 9;

    expect(original.skills.four[0].context.nested.stacks).toBe(2);
    expect(original.skills.four[0].overrides.basePower).toBe(100);
    expect(
      original.skills.four[0].memoryBySkill["skill-b"].context.energy,
    ).toBe(3);
    expect(source.skills.four[0].context.nested.stacks).toBe(2);
  });

  test("uses a clean spirit default after replacing a configured member with an unremembered spirit", () => {
    const configuredA = createTeamMemberFromSpiritConfig({
      displayIvs: {
        hp: 12,
        speed: 60,
        physicalAttack: 60,
        magicalAttack: 48,
        physicalDefense: 36,
        magicalDefense: 24,
      },
      natureId: "adamant",
      skills: {
        four: [
          {
            context: { energy: 3 },
            hitCount: 4,
            overrides: { basePower: 140 },
            skillId: "skill-a",
          },
          null,
          null,
          null,
        ],
        single: {
          context: { targetSwitched: true },
          hitCount: 2,
          overrides: { basePower: 180 },
          skillId: "skill-a",
        },
      },
      spiritId: "spirit-a",
    });

    const cleanB = createTeamMember(snapshot(), "spirit-b");

    expect(configuredA.skills.four[0]).toMatchObject({
      context: { energy: 3 },
      hitCount: 4,
      overrides: { basePower: 140 },
    });
    expect(cleanB).toEqual({
      displayIvs: {
        hp: 0,
        speed: 0,
        physicalAttack: 0,
        magicalAttack: 0,
        physicalDefense: 0,
        magicalDefense: 0,
      },
      natureId: "neutral",
      skills: {
        four: ["skill-e", null, null, null],
        single: "skill-e",
      },
      spiritId: "spirit-b",
    });
    expect(JSON.stringify(cleanB)).not.toMatch(
      /context|hitCount|overrides|skill-a|adamant/,
    );
  });

  test("does not throw when team writes hit storage quota", () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      const error = new DOMException(
        "The quota has been exceeded.",
        "QuotaExceededError",
      );
      throw error;
    };
    const store = repository(storage);
    const empty = store.load(snapshot());

    expect(() => store.create(empty, "主队")).not.toThrow();
    expect(store.create(empty, "主队")).toMatchObject({
      writeFailed: true,
      warning: "队伍保存失败：存储空间不足",
    });
  });

  test("backs up corrupt JSON and returns an empty warning state", () => {
    const storage = memoryStorage({ [TEAM_STORAGE_KEY]: "{not-json" });
    const store = repository(storage);

    const state = store.load(snapshot());

    expect(state).toMatchObject({
      activeTeamId: null,
      schemaVersion: 1,
      teams: [],
      warning: "队伍数据损坏，已保留备份",
    });
    const backupKey = storage
      .keys()
      .find((key) => key.startsWith(`${TEAM_STORAGE_KEY}.corrupt.`));
    expect(backupKey).toBeTruthy();
    expect(storage.getItem(backupKey)).toBe("{not-json");
    expect(storage.getItem(TEAM_STORAGE_KEY)).toBe("{not-json");
  });

  test("marks missing snapshot references without dropping valid team data", () => {
    const storage = memoryStorage();
    const store = repository(storage);
    let state = store.create(store.load(snapshot()), "旧队");
    store.updateMember(state, state.activeTeamId, 0, {
      ...createTeamMember(snapshot(), "spirit-a"),
      skills: {
        four: ["missing-skill", null, null, null],
        single: "missing-skill",
      },
      spiritId: "missing-spirit",
    });

    const restored = repository(storage).load(snapshot());

    expect(restored.teams).toHaveLength(1);
    expect(restored.teams[0].members[0]).toMatchObject({
      needsRepair: true,
      spiritId: "missing-spirit",
    });
    expect(restored.teams[0].members[0].repairReason).toMatch(
      /精灵数据不存在/,
    );
  });
});
