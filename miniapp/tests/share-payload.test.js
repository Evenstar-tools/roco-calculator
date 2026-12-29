import { Buffer } from "node:buffer";
import { describe, expect, test } from "vitest";
import runtime from "../src/data/bundled-runtime.js";
import { createCalculationView } from "../src/view-models/calculation.js";
import { createInitialState } from "../src/shared/state/defaults.js";
import { selectSpirit } from "../src/shared/state/calculator-session.js";
import {
  createShareMessage,
  decodeSharePayload,
  decodeSharePayloadResult,
  encodeSharePayload,
  encodeSharePayloadWithMeta,
} from "../src/share/payload.js";

const statValues = [60, 59, 58, 57, 56, 55];
const COMPLETE_RACE_STATS = {
  hp: 100,
  speed: 100,
  physicalAttack: 100,
  magicalAttack: 100,
  physicalDefense: 100,
  magicalDefense: 100,
};

function createSnapshot() {
  return {
    meta: { id: "data-v2", rulesVersion: "rules-v3" },
    spirits: [
      {
        id: "spirit-a",
        fullName: "烈焰兽",
        raceStats: COMPLETE_RACE_STATS,
        traitIds: ["trait-ignite"],
      },
      {
        id: "spirit-b",
        fullName: "潮汐兽",
        raceStats: COMPLETE_RACE_STATS,
        traitIds: ["trait-ignite"],
      },
    ],
    skills: [
      { id: "skill-a", name: "烈焰冲击" },
      { id: "skill-b", name: "连环火花" },
      { id: "skill-c", name: "潮汐冲击" },
      { id: "skill-d", name: "水盾" },
    ],
    learnsets: [
      {
        spiritId: "spirit-a",
        skillIds: ["skill-a", "skill-b"],
      },
      {
        spiritId: "spirit-b",
        skillIds: ["skill-c", "skill-d"],
      },
    ],
    traits: [
      {
        description: "每层增加双攻双防。",
        id: "trait-ignite",
        name: "点燃",
      },
      {
        description: "被铭记后生效。",
        id: "trait-old-toy",
        name: "旧日玩具",
      },
      {
        description: "被铭记后生效。",
        id: "trait-cold-light",
        name: "冷光",
      },
    ],
  };
}

function createState(snapshot) {
  const state = createInitialState(snapshot);
  state.mode = "four";
  state.sides.attacker = {
    ...state.sides.attacker,
    nature: "adamant",
    displayIvs: Object.fromEntries(
      [
        "hp",
        "speed",
        "physicalAttack",
        "magicalAttack",
        "physicalDefense",
        "magicalDefense",
      ].map((key, index) => [key, statValues[index]]),
    ),
    skills: {
      single: "skill-a",
      four: [
        "skill-a",
        {
          context: {
            authCode: "abc123",
            counterTriggered: true,
            password: "hunter2",
            secret: "shh",
          },
          hitCount: 3,
          overrides: {
            basePower: 95,
            costOverride: 4,
            powerOverride: { mode: "panel", value: 175 },
          },
          skillId: "skill-b",
        },
        null,
        null,
      ],
    },
    traitValues: {
      "trait.traitStacks.53103d7d": 3,
      "trait.unknown.deadbeef": true,
      openid: "secret-openid",
      password: "hunter2",
    },
  };
  state.sides.attacker.password = "hunter2";
  state.sides.defender = {
    ...state.sides.defender,
    openid: "secret-openid",
    skills: {
      single: "skill-c",
      four: ["skill-c", "skill-d", null, null],
    },
    traitValues: {
      "trait.traitEffect.ddee82fa": 120,
    },
  };
  state.marks.attacker.positive = { id: "sprout", stacks: 3 };
  state.directions.forward = {
    ...state.directions.forward,
    context: {
      authCode: "abc123",
      betMode: "fixed",
      currentHpPercent: 80,
      password: "hunter2",
      secret: "shh",
    },
    currentHp: 110,
    hitCount: 2,
    overrides: {
      attackLevelStage: 2,
      basePower: 90,
      costOverride: 3,
      defenseLevelStage: -1,
      powerOverride: { mode: "static", value: 110 },
    },
    reduction: 0.75,
    selectedSkillIndex: 1,
  };
  state.identity = {
    avatarUrl: "https://private.invalid/avatar.png",
    openid: "secret-openid",
  };
  state.result = { totalDamage: 999999 };
  return state;
}

function encodeFixture(value) {
  return Buffer.from(JSON.stringify(value), "utf8")
    .toString("base64url");
}

describe("mini program share payload", () => {
  test.each(["forward", "reverse"])("四技能分享按原来源复算刺肤和戏耍 · %s", (direction) => {
    const side = direction === "forward" ? "attacker" : "defender";
    const other = direction === "forward" ? "reverse" : "forward";
    for (const [name, source, move, damage] of [
      ["石肤蜥", "trait", "刺肤", 102],
      ["小丑豆豆", "bloodline", "戏耍·光合治愈", 42],
    ]) {
      const state = selectSpirit(createInitialState(runtime), {
        snapshot: runtime, initialState: createInitialState(runtime), side,
        spiritId: runtime.spirits.find(spirit => spirit.fullName === name).id,
      }).state;
      state.mode = "four";
      const input = state.directions[direction];
      input.selectedDamageSource = source;
      if (source === "trait") input.traitDamageHitCount = 3;
      else {
        input.context = {bloodlineMagicId:"photosynthetic-healing", bloodlineMagicTriggered:true};
        state.directions[other].currentHp = 100;
      }
      const before = createCalculationView(runtime, state, direction);
      const message = createShareMessage(before, state, direction);
      const share = encodeSharePayloadWithMeta(state, {direction});
      expect(share).toMatchObject({completeness:"full", requiresLatestClient:true});
      expect(message.path).toBe("/pages/index/index?share=" + share.encoded);
      expect(message.title).toContain(move + " " + damage + "伤害");
      const decoded = decodeSharePayloadResult(share.encoded, runtime);
      expect(decoded).toMatchObject({status:"valid", completeness:"full", direction});
      const after = createCalculationView(runtime, decoded.state, direction);
      expect(after).toMatchObject({
        selectedDamageSource: source,
        selectedResult: {skillName:move, totalDamage:damage, hpPercent:before.selectedResult.hpPercent},
      });
    }
  });

  test("普通技能保留旧格式，旧链接不会误读特性连击或伤害来源", () => {
    const state = createInitialState(runtime);
    const normal = encodeSharePayloadWithMeta(state);
    expect(normal.requiresLatestClient).toBe(false);
    const legacy = JSON.parse(Buffer.from(normal.encoded, "base64url").toString());
    expect(legacy.v).toBe(2);
    expect(legacy.f).not.toHaveProperty("d");
    expect(legacy.f).not.toHaveProperty("i");
    for (const v of [1, 2, 3, 4, 5]) {
      const link = encodeFixture({...legacy, v, f:{d:1, i:8}});
      expect(decodeSharePayload(link, runtime).directions.forward)
        .toMatchObject({selectedDamageSource:"skill", traitDamageHitCount:1});
    }
    const invalid = encodeFixture({...legacy, v:6, f:{d:3, i:100}});
    expect(decodeSharePayload(invalid, runtime).directions.forward)
      .toMatchObject({selectedDamageSource:"skill", traitDamageHitCount:1});
  });

  test("双侧龙噬在 v5 往返，真实招式的正反向伤害不变", () => {
    const state = createInitialState(runtime);
    for (const [side, name, move, triggerCount] of [
      ["attacker", "火神", "火焰切割", 3],
      ["defender", "水灵", "气泡", 5],
    ]) {
      const skillId = runtime.skills.find(skill => skill.name === move).id;
      state.sides[side].spiritId = runtime.spirits.find(spirit => spirit.fullName === name).id;
      state.sides[side].skills = { single: skillId, four: [skillId, null, null, null] };
      state.marks[side].positive = { id: "dragon-bite", stacks: 2, triggerCount };
    }
    const share = encodeSharePayloadWithMeta(state, { direction: "reverse" });
    expect(share).toMatchObject({ completeness: "full", requiresLatestClient: true });
    const raw = JSON.parse(Buffer.from(share.encoded, "base64url").toString());
    expect(raw.v).toBe(5);
    const decoded = decodeSharePayloadResult(share.encoded, runtime);
    expect(decoded).toMatchObject({ direction: "reverse", status: "valid", state: { marks: state.marks } });
    state.sides.attacker.skills.four = Array(7).fill({
      skillId: state.sides.attacker.skills.single, hitCount: 99,
      context: { enemyEnergy: 10, skillUseCount: 5 },
    });
    const reduced = encodeSharePayloadWithMeta(state);
    expect(reduced).toMatchObject({ completeness: "reduced", requiresLatestClient: true });
    const reducedState = decodeSharePayload(reduced.encoded, runtime);
    expect(reducedState.marks).toEqual(state.marks);
    for (const direction of ["forward", "reverse"]) {
      const damage = input => createCalculationView(runtime, input, direction).selectedResult?.totalDamage;
      const expected = damage(state);
      expect(expected).toBeGreaterThan(0);
      expect(damage(decoded.state)).toBe(expected);
      expect(damage(reducedState)).toBe(expected);
      const legacy = decodeSharePayload(encodeFixture({ ...raw, v: 4 }), runtime);
      expect(damage(legacy)).toBeLessThan(expected);
    }
  });

  test("仅非零龙噬次数升级版本，旧版不读取额外槽，次数按模型约束", () => {
    const snapshot = createSnapshot();
    const state = createInitialState(snapshot);
    state.marks.attacker.positive = { id: "dragon-bite", stacks: 2, triggerCount: -1 };
    state.marks.defender.positive = { id: "sprout", stacks: 3, triggerCount: 7 };
    const legacy = encodeSharePayloadWithMeta(state);
    expect(legacy.requiresLatestClient).toBe(false);
    const raw = JSON.parse(Buffer.from(legacy.encoded, "base64url").toString());
    expect(raw.v).toBe(2);
    expect(raw.z).toEqual([["dragon-bite", 2, null, 0], ["sprout", 3, null, 0]]);
    state.marks.defender.positive = { id: "dragon-bite", stacks: 1, triggerCount: 123 };
    const onlyDefender = encodeSharePayloadWithMeta(state);
    expect(onlyDefender.requiresLatestClient).toBe(true);
    const data = JSON.parse(Buffer.from(onlyDefender.encoded, "base64url").toString());
    expect(data.z).toEqual([["dragon-bite", 2, null, 0], ["dragon-bite", 1, null, 0, 99]]);
    data.z[0][4] = 5;
    for (const v of [2, 3, 4]) {
      const marks = decodeSharePayload(encodeFixture({ ...data, v }), snapshot).marks;
      expect(marks.attacker.positive.triggerCount).toBe(0);
      expect(marks.defender.positive.triggerCount).toBe(0);
    }
    data.z[0][4] = -7;
    data.z[1][4] = 200;
    const received = decodeSharePayload(encodeFixture(data), snapshot);
    expect(received.marks.attacker.positive.triggerCount).toBe(0);
    expect(received.marks.defender.positive.triggerCount).toBe(99);
  });

  test("只允许当前冷启动精灵原槽位的内置招式超出可学表", () => {
    const initial = createInitialState(runtime);
    const back = decodeSharePayload(encodeSharePayload(initial), runtime);
    for (const side of ["attacker", "defender"]) {
      expect(back.sides[side].skills).toEqual(initial.sides[side].skills);
    }
    const damage = input => createCalculationView(runtime, input, "forward").selectedResult?.totalDamage;
    expect(damage(initial)).toBeGreaterThan(0);
    expect(damage(back)).toBe(damage(initial));
    const snapshot = createSnapshot();
    const received = decodeSharePayload(encodeFixture({
      v: 2,
      a: { s: "spirit-b", k: ["skill-a", "skill-b", "skill-c"] },
      d: { s: "spirit-b", u: "skill-b", k: ["skill-a", "skill-a", "unknown-skill"] },
    }), snapshot);
    expect(received.sides.attacker.skills.four.slice(0, 3)).toEqual([null, null, "skill-c"]);
    expect(received.sides.defender.skills.single).toBeNull();
    expect(received.sides.defender.skills.four.slice(0, 3)).toEqual(["skill-a", null, null]);
  });

  test("超长异常来源降至最小分享仍保留双侧龙噬、当前 HP 与方向", () => {
    const snapshot = createSnapshot();
    const state = createInitialState(snapshot);
    const long = "x".repeat(64);
    state.calculationOptions.includeNegativeStatusSettlement = true;
    for (const side of ["attacker", "defender"]) {
      state.marks[side].positive = { id: "dragon-bite", stacks: 10, triggerCount: 99 };
      state.sides[side].spiritId = long;
    }
    for (const direction of Object.values(state.directions)) {
      direction.currentHp = 101;
      direction.traitDamageHitCount = 99;
      direction.selectedDamageSource = "trait";
      direction.context = {
        negativeStatusRepeatSkillsBySlot: Object.fromEntries(
          ["single", 1, 2, 3, 4, 5, 6, 7].map(slot => [slot, long]),
        ),
        negativeStatusUseCountsBySlot: { single: 2, 1: 2 },
        weatherRainTurns: 3,
      };
    }
    const share = encodeSharePayloadWithMeta(state, { direction: "reverse" });
    expect(share).toMatchObject({ completeness: "minimal", requiresLatestClient: true });
    expect(share.encoded.length).toBeLessThanOrEqual(899);
    expect(decodeSharePayloadResult(share.encoded, snapshot)).toMatchObject({
      direction: "reverse", completeness: "minimal", status: "valid",
      state: { marks: state.marks, directions: {
        forward: { currentHp: 101, selectedDamageSource:"trait", traitDamageHitCount:99, context: { weatherRainTurns: 3 } },
        reverse: { currentHp: 101, selectedDamageSource:"trait", traitDamageHitCount:99, context: { weatherRainTurns: 3 } },
      } },
    });
  });

  test("显式手动连击在方向与技能分享中保留", () => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    state.directions.forward.overrides.hitCount = 6;
    state.sides.attacker.skills.four[1].overrides.hitCount = 2;
    const decoded = decodeSharePayload(encodeSharePayload(state), snapshot);
    expect(decoded.directions.forward.overrides.hitCount).toBe(6);
    expect(decoded.sides.attacker.skills.four[1].overrides.hitCount).toBe(2);
  });
  test.each([1, 3, 5])("round-trips status trigger count separately from skill hit count %i", (hitCount) => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    state.sides.attacker.skills.four[0] = { skillId: "skill-a", hitCount };
    state.sides.attacker.skills.four[1] = {
      hitCount,
      skillId: "skill-b",
      statusTriggerCount: 2,
    };
    state.directions.forward.statusTriggerCount = 4;

    const decoded = decodeSharePayload(encodeSharePayload(state), snapshot);
    expect(decoded.directions.forward.statusTriggerCount).toBe(4);
    expect(decoded.sides.attacker.skills.four[0]).toEqual({ skillId: "skill-a", hitCount });
    expect(decoded.sides.attacker.skills.four[1]).toEqual({
      hitCount,
      skillId: "skill-b",
      statusTriggerCount: 2,
    });
  });

  test("round-trips optional negative status settlement inputs", () => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    state.calculationOptions = { includeNegativeStatusSettlement: true };
    state.negativeStatuses = {
      attacker: { burn: 3, electrified: 2, freeze: 1, parasitism: 0, poison: 4 },
      defender: { burn: 2, electrified: 0, freeze: 0, parasitism: 3, poison: 1 },
    };

    expect(decodeSharePayload(encodeSharePayload(state), snapshot)).toMatchObject({
      calculationOptions: { includeNegativeStatusSettlement: true },
      negativeStatuses: state.negativeStatuses,
    });
  });

  test("round-trips multiple acquired traits and only their scalar control values", () => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    state.sides.attacker.acquiredTraitIds = [
      "trait-old-toy",
      "trait-cold-light",
      "trait-old-toy",
      "../bad",
      "trait-unknown",
    ];
    state.sides.attacker.acquiredTraitValues = {
      "trait-old-toy": {
        "trait.traitStacks.12345678": 2,
        "trait.invalid.deadbeef": { nested: "private" },
        openid: "secret-openid",
      },
      "trait-cold-light": {
        "trait.previousTurnWingSkillUsed.87654321": true,
        "trait.contractBallType.cafebabe": "prism",
        "trait.invalid.facefeed": Number.POSITIVE_INFINITY,
      },
      "trait-unknown": {
        "trait.traitActivated.aaaaaaaa": true,
      },
      "trait-not-selected": {
        "trait.traitActivated.bbbbbbbb": true,
      },
    };

    const encoded = encodeSharePayload(state);
    const decoded = decodeSharePayload(encoded, snapshot);

    expect(encoded.length).toBeLessThan(900);
    expect(encoded).not.toMatch(/private|secret-openid/u);
    expect(decoded.sides.attacker.acquiredTraitIds).toEqual([
      "trait-old-toy",
      "trait-cold-light",
    ]);
    expect(decoded.sides.attacker.acquiredTraitValues).toEqual({
      "trait-old-toy": {
        "trait.traitStacks.12345678": 2,
      },
      "trait-cold-light": {
        "trait.previousTurnWingSkillUsed.87654321": true,
        "trait.contractBallType.cafebabe": "prism",
      },
    });
  });

  test("round-trips public calculator inputs in bounded Base64URL form", () => {
    const snapshot = createSnapshot();
    const encoded = encodeSharePayload(createState(snapshot));
    const decoded = decodeSharePayload(encoded, snapshot);

    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(encoded).not.toContain("=");
    expect(encoded.length).toBeLessThan(900);
    expect(
      JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")).v,
    ).toBe(2);
    expect(decoded).toMatchObject({
      mode: "four",
      marks: {
        attacker: {
          positive: { id: "sprout", stacks: 3 },
        },
      },
      sides: {
        attacker: {
          displayIvs: {
            hp: 60,
            speed: 59,
            physicalAttack: 58,
            magicalAttack: 57,
            physicalDefense: 56,
            magicalDefense: 55,
          },
          nature: "adamant",
          spiritId: "spirit-a",
          skills: {
            four: [
              "skill-a",
              {
                context: { counterTriggered: true },
                hitCount: 3,
                overrides: {
                  basePower: 95,
                  powerOverride: { mode: "panel", value: 175 },
                },
                skillId: "skill-b",
              },
              null,
              null,
            ],
            single: "skill-a",
          },
          traitValues: {
            "trait.traitStacks.53103d7d": 3,
          },
        },
        defender: {
          spiritId: "spirit-b",
          traitValues: {
            "trait.traitEffect.ddee82fa": 120,
          },
        },
      },
      directions: {
        forward: {
          context: { currentHpPercent: 80 },
          currentHp: 110,
          hitCount: 2,
          overrides: {
            attackLevelStage: 2,
            basePower: 90,
            defenseLevelStage: -1,
            powerOverride: { mode: "static", value: 110 },
          },
          reduction: 0.75,
          selectedSkillIndex: 1,
        },
      },
    });
    expect(decoded).not.toHaveProperty("identity");
    expect(decoded).not.toHaveProperty("result");
    expect(decoded.sides.attacker).not.toHaveProperty("password");
    expect(decoded.sides.defender).not.toHaveProperty("openid");
    expect(decoded.sides.attacker.traitValues).not.toHaveProperty(
      "trait.unknown.deadbeef",
    );
    expect(decoded.directions.forward.context).not.toHaveProperty(
      "password",
    );
    expect(decoded.directions.forward.context).not.toHaveProperty(
      "authCode",
    );
    expect(
      decoded.sides.attacker.skills.four[1].context,
    ).not.toHaveProperty("secret");
  });

  test("rejects unknown versions without throwing", () => {
    expect(
      decodeSharePayload(
        encodeFixture({
          v: 99,
          a: { s: "spirit-a" },
        }),
        createSnapshot(),
      ),
    ).toEqual({});
  });

  test("migrates version 1 payloads with default marks and traits", () => {
    const snapshot = createSnapshot();
    const decoded = decodeSharePayload(
      encodeFixture({
        a: {
          s: "spirit-a",
          t: { "traitStacks.53103d7d": 3 },
        },
        d: { s: "spirit-b" },
        m: "single",
        v: 1,
      }),
      snapshot,
    );

    expect(decoded.marks).toEqual(createInitialState(snapshot).marks);
    expect(decoded.sides.attacker.traitValues).toEqual({});
    expect(decoded.sides.defender.traitValues).toEqual({});
    expect(decoded.sides.attacker.acquiredTraitIds).toEqual([]);
    expect(decoded.sides.attacker.acquiredTraitValues).toEqual({});
  });

  test("fills empty acquired trait state for older version 2 links", () => {
    const decoded = decodeSharePayload(
      encodeFixture({
        a: { s: "spirit-a" },
        d: { s: "spirit-b" },
        m: "single",
        v: 2,
      }),
      createSnapshot(),
    );

    expect(decoded.sides.attacker.acquiredTraitIds).toEqual([]);
    expect(decoded.sides.attacker.acquiredTraitValues).toEqual({});
    expect(decoded.sides.defender.acquiredTraitIds).toEqual([]);
    expect(decoded.sides.defender.acquiredTraitValues).toEqual({});
  });

  test("repairs invalid IDs and numeric boundaries while preserving valid fields", () => {
    const decoded = decodeSharePayload(
      encodeFixture({
        v: 1,
        m: "four",
        a: {
          s: "missing-spirit",
          n: "not-a-nature",
          i: [-1, 60, 61, "58", null, 30],
          k: [
            "missing-skill",
            "skill-b",
            { s: "skill-a", h: 0, o: { p: 1000000 } },
          ],
        },
        d: {
          s: "spirit-b",
          n: "neutral",
          i: [10, 20, 30, 40, 50, 60],
          k: ["skill-c", "skill-d"],
        },
        f: {
          x: 9,
          h: 0,
          q: -1,
          p: -20,
          c: {
            authCode: "abc123",
            betMode: "invalid-choice",
            counterTriggered: true,
            openid: "secret-openid",
            password: "hunter2",
            safeFlag: true,
            secret: "shh",
          },
        },
      }),
      createSnapshot(),
    );

    expect(decoded.mode).toBe("four");
    expect(decoded.sides.attacker).toMatchObject({
      nature: "neutral",
      spiritId: "spirit-a",
    });
    expect(decoded.sides.attacker.displayIvs).toEqual({
      hp: 60,
      speed: 60,
      physicalAttack: 60,
      magicalAttack: 58,
      physicalDefense: 60,
      magicalDefense: 30,
    });
    expect(decoded.sides.attacker.skills.four).toEqual([
      null,
      "skill-b",
      {
        hitCount: 1,
        skillId: "skill-a",
      },
      null,
    ]);
    expect(decoded.sides.defender).toMatchObject({
      nature: "neutral",
      spiritId: "spirit-b",
    });
    expect(decoded.directions.forward).toMatchObject({
      currentHp: null,
      hitCount: 1,
      reduction: 1,
      selectedSkillIndex: 0,
    });
    expect(decoded.directions.forward.context).toEqual({
      counterTriggered: true,
    });
  });

  test("allows only typed public calculator context fields on encode and decode", () => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    state.directions.forward.context = {
      attackerHpPercent: 75.5,
      betMode: "lowHp",
      counterTriggered: true,
      enemyEnergy: 7,
      password: "hunter2",
      secret: "shh",
      unknownFlag: true,
    };
    state.sides.attacker.skills.four[1].context = {
      authCode: "abc123",
      counterTriggered: true,
      donationPoisonCount: 3,
      donationPowerCount: 2,
      flightMode: "hits",
      secret: "shh",
      skillUseCount: 4,
    };

    const decoded = decodeSharePayload(
      encodeSharePayload(state),
      snapshot,
    );

    expect(decoded.directions.forward.context).toEqual({
      attackerHpPercent: 75.5,
      betMode: "lowHp",
      counterTriggered: true,
      enemyEnergy: 7,
    });
    expect(
      decoded.sides.attacker.skills.four[1].context,
    ).toEqual({
      counterTriggered: true,
      donationPoisonCount: 3,
      donationPowerCount: 2,
      flightMode: "hits",
      skillUseCount: 4,
    });
  });

  test("round-trips weight tiers, pressure valve uses, donation counts, and unbounded bug chirps", () => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    state.directions.forward.context = {
      pressureValveUseCount: 3,
      targetWeightTier: "120+",
      teamBugChantCount: 21,
      teamDonationCount: 4,
      weightDifferenceTier: "61~100",
    };
    state.sides.attacker.skills.four[1].context = {
      pressureValveUseCount: 2,
      targetWeightTier: "4~13",
      teamBugChantCount: 34,
      teamDonationCount: 5,
      weightDifferenceTier: "101+",
    };

    const decoded = decodeSharePayload(
      encodeSharePayload(state),
      snapshot,
    );

    expect(decoded.directions.forward.context).toEqual({
      pressureValveUseCount: 3,
      targetWeightTier: "120+",
      teamBugChantCount: 21,
      teamDonationCount: 4,
      weightDifferenceTier: "61~100",
    });
    expect(decoded.sides.attacker.skills.four[1].context).toEqual({
      pressureValveUseCount: 2,
      targetWeightTier: "4~13",
      teamBugChantCount: 34,
      teamDonationCount: 5,
      weightDifferenceTier: "101+",
    });
  });

  test("keeps an oversized untrusted state below the route budget", () => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    const hugeContext = Object.fromEntries(
      Array.from({ length: 100 }, (_, index) => [
        `contextKey${index}`,
        "x".repeat(200),
      ]),
    );
    state.directions.forward.context = hugeContext;
    state.sides.attacker.skills.four = state.sides.attacker.skills.four
      .map((entry) => ({
        context: hugeContext,
        skillId:
          typeof entry === "string" ? entry : entry?.skillId ?? "skill-a",
      }));

    expect(encodeSharePayload(state).length).toBeLessThan(900);
  });

  test("最小分享仍受路由预算约束，并保留关键新参数", () => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    const context = {
      negativeStatusUseCountsBySlot: { 1: 2, 2: 2, 3: 2, 4: 2 },
      weatherRainTurns: 8, weatherTurns: 8, weatherThunder: true,
      weatherSandstorm: true, weatherBlizzard: true,
      bloodlineMagicId: "photosynthetic-healing", bloodlineMagicTriggered: true,
    };
    for (const direction of Object.values(state.directions)) {
      Object.assign(direction, {
        context, selectedSkillIndex: 6, reduction: 0.12345678901234566,
        hitCount: 100, statusTriggerCount: 99, starfallStacks: 100,
        finalDamageMultiplier: 99.99999999999999, currentHp: 99999,
      });
    }
    for (const [index, side] of Object.values(state.sides).entries()) {
      side.spiritId = (index ? "d" : "a").repeat(64);
      side.nature = "enthusiastic";
      side.skills.four = Array(7).fill("skill-a");
      delete side.traitValues;
      snapshot.spirits[index].id = side.spiritId;
      snapshot.learnsets[index].spiritId = side.spiritId;
      snapshot.learnsets[index].skillIds = ["skill-a"];
    }
    state.calculationOptions = { includeNegativeStatusSettlement: true };
    const shared = encodeSharePayloadWithMeta(state);
    expect(shared.completeness).toBe("minimal");
    expect(shared.encoded.length).toBeLessThan(900);
    const decoded = decodeSharePayload(shared.encoded, snapshot);
    expect(decoded.directions.forward.context).toEqual(context);
    expect(decoded.directions.reverse.context).toEqual(context);
    expect(decoded.directions.forward.currentHp).toBe(99999);
  });

  test("技能槽单独带新天气参数也使用 v3 防止旧客户端静默丢失", () => {
    const snapshot = createSnapshot();
    const state = createInitialState(snapshot);
    const context = { weatherRainTurns: 4, weatherTurns: 4 };
    state.sides.attacker.skills.four[0] = { skillId: "skill-a", context };
    const shared = encodeSharePayloadWithMeta(state);
    expect(shared.requiresLatestClient).toBe(true);
    expect(JSON.parse(Buffer.from(shared.encoded, "base64url").toString()).v).toBe(3);
    expect(decodeSharePayload(shared.encoded, snapshot).sides.attacker.skills.four[0].context)
      .toEqual(context);
  });

  test("天气去重不删除与对应方向全局值不同的槽条件", () => {
    const snapshot = createSnapshot();
    const state = createInitialState(snapshot);
    state.directions.forward.context = {
      weatherRainTurns: 0, weatherTurns: 0, weatherThunder: false,
      weatherSandstorm: false, weatherBlizzard: false, blizzardWeather: false,
    };
    state.directions.reverse.context = { weatherRainTurns: 3, weatherTurns: 3 };
    const context = { weatherRainTurns: 4, weatherTurns: 4, blizzardWeather: true };
    state.sides.attacker.skills.four[0] = { skillId: "skill-a", context };
    state.sides.defender.skills.four[0] = { skillId: "skill-c", context };
    const decoded = decodeSharePayload(encodeSharePayload(state), snapshot);
    expect(decoded.sides.attacker.skills.four[0].context).toEqual(context);
    expect(decoded.sides.defender.skills.four[0].context).toEqual(context);
  });

  test("相同天气字段去重后不留下空槽 context 增大链接", () => {
    const state = createInitialState(createSnapshot());
    state.directions.forward.context = { weatherRainTurns: 4, weatherTurns: 4, blizzardWeather: false };
    state.sides.attacker.skills.four[0] = { skillId: "skill-a", context: { blizzardWeather: false } };
    const shared = encodeSharePayloadWithMeta(state);
    expect(JSON.parse(Buffer.from(shared.encoded, "base64url").toString()).a.k[0])
      .toBe("skill-a");
  });

  test("keeps at most five acquired traits even when the complete payload fits", () => {
    const snapshot = createSnapshot();
    const traitIds = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefg".split("");
    snapshot.traits.push(...traitIds.map((id) => ({ id, name: id })));
    const state = createInitialState(snapshot);
    state.sides.attacker.acquiredTraitIds = traitIds;

    const shared = encodeSharePayloadWithMeta(state);
    const decoded = decodeSharePayloadResult(shared.encoded, snapshot);

    expect(shared.encoded.length).toBeLessThan(900);
    expect(decoded.state.sides.attacker.acquiredTraitIds).toEqual(
      traitIds.slice(0, 5),
    );
  });

  test("marks acquired-trait truncation as incomplete when enforcing the route budget", () => {
    const snapshot = createSnapshot();
    const traitIds = Array.from(
      { length: 80 },
      (_, index) => `trait-${String(index).padStart(2, "0")}-${"x".repeat(80)}`,
    );
    snapshot.traits.push(...traitIds.map((id) => ({ id, name: id })));
    const state = createInitialState(snapshot);
    state.sides.attacker.acquiredTraitIds = traitIds;
    state.sides.attacker.acquiredTraitValues = Object.fromEntries(
      traitIds.map((traitId, index) => [
        traitId,
        {
          [`trait.traitStacks.${index.toString(16).padStart(8, "0")}`]: index,
        },
      ]),
    );

    const shared = encodeSharePayloadWithMeta(state);
    const decoded = decodeSharePayloadResult(shared.encoded, snapshot);
    const acquiredIds = decoded.state.sides.attacker.acquiredTraitIds;
    const acquiredValues = decoded.state.sides.attacker.acquiredTraitValues;

    expect(shared.encoded.length).toBeLessThan(900);
    expect(shared.completeness).not.toBe("full");
    expect(decoded.completeness).toBe(shared.completeness);
    expect(acquiredIds.length).toBeLessThan(traitIds.length);
    expect(Object.keys(acquiredValues).every((id) =>
      acquiredIds.includes(id)
    )).toBe(true);
  });

  test("reports full and reduced share completeness", () => {
    const snapshot = createSnapshot();
    const full = encodeSharePayloadWithMeta(createState(snapshot));

    expect(full.encoded).toBe(encodeSharePayload(createState(snapshot)));
    expect(full.completeness).toBe("full");

    const oversized = createState(snapshot);
    const criticalContext = {
      negativeStatusUseCountsBySlot: { 3: 1 },
      weatherRainTurns: 4,
      weatherTurns: 4,
      bloodlineMagicId: "photosynthetic-healing",
      bloodlineMagicTriggered: true,
    };
    oversized.directions.forward.context = criticalContext;
    oversized.directions.forward.selectedSkillIndex = 2;
    oversized.sides.attacker.skills.four = Array.from(
      { length: 7 },
      (_, index) => ({
        context: {
          attackerHpPercent: 10 + index,
          counterTriggered: true,
          enemyEnergy: 20 + index,
          flightMode: "hits",
          skillUseCount: 10 + index,
        },
        hitCount: 90 + index,
        overrides: { basePower: 4000 + index },
        skillId: index % 2 ? "skill-b" : "skill-a",
      }),
    );
    const reduced = encodeSharePayloadWithMeta(oversized);

    expect(reduced.encoded.length).toBeLessThan(900);
    expect(["reduced", "minimal"]).toContain(reduced.completeness);
    expect(
      decodeSharePayloadResult(reduced.encoded, snapshot).completeness,
    ).toBe(reduced.completeness);
    expect(decodeSharePayload(reduced.encoded, snapshot).directions.forward)
      .toMatchObject({ context: criticalContext, selectedSkillIndex: 2 });
    expect(JSON.parse(Buffer.from(reduced.encoded, "base64url").toString()).v).toBe(3);
  });

  test.each([
    { negativeStatusUseCountsBySlot: { 3: 1 } },
    { weatherRainTurns: 4, weatherTurns: 4 },
    { weatherThunder: true },
    { weatherSandstorm: true },
    { weatherBlizzard: true },
    { weatherDream: true, weatherTurns: 3 },
    { bloodlineMagicId: "photosynthetic-healing", bloodlineMagicTriggered: true },
  ])("关键新参数采用 v3，当前接收端保持完整参数 (%j)", (context) => {
    const snapshot = createSnapshot();
    const state = createInitialState(snapshot);
    state.directions.forward.context = context;
    const shared = encodeSharePayloadWithMeta(state);
    expect(shared.requiresLatestClient).toBe(true);
    expect(JSON.parse(Buffer.from(shared.encoded, "base64url").toString()).v).toBe(3);
    expect(decodeSharePayloadResult(shared.encoded, snapshot)).toMatchObject({
      status: "valid", state: { directions: { forward: { context } } },
    });
  });

  test("默认空参数继续使用 v2，不要求好友升级", () => {
    const state = createInitialState(createSnapshot());
    state.directions.forward.context = {
      negativeStatusUseCountsBySlot: { 3: 0 }, weatherRainTurns: 0, weatherTurns: 0,
      weatherThunder: false, weatherSandstorm: false, weatherBlizzard: false, weatherDream: false,
      bloodlineMagicId: "none", bloodlineMagicTriggered: false,
    };
    const shared = encodeSharePayloadWithMeta(state);
    expect(shared.requiresLatestClient).toBe(false);
    expect(JSON.parse(Buffer.from(shared.encoded, "base64url").toString()).v).toBe(2);
  });

  test.each([undefined, { 1: 0 }])("开启异常结算的攻击零次使用分享也采用 v4，旧端不能静默按未使用少算 (%j)", (useCounts) => {
    const snapshot = createSnapshot();
    snapshot.skills.push({ id: "coldwave", name: "寒潮", category: "magical", type: "冰", basePower: 95 });
    snapshot.learnsets[0].skillIds.push("coldwave");
    const state = createInitialState(snapshot);
    state.calculationOptions = { includeNegativeStatusSettlement: true };
    state.sides.attacker.skills.single = "coldwave";
    if (useCounts) state.directions.forward.context = { negativeStatusUseCountsBySlot: useCounts };
    const shared = encodeSharePayloadWithMeta(state);
    expect(shared.requiresLatestClient).toBe(true);
    expect(JSON.parse(Buffer.from(shared.encoded, "base64url").toString()).v).toBe(4);
    expect(decodeSharePayload(shared.encoded, snapshot)).toMatchObject({
      calculationOptions: { includeNegativeStatusSettlement: true },
      sides: { attacker: { skills: { single: "coldwave" } } },
    });
  });

  test.each([{ 1: "skill-a", single: "skill-b", 7: "skill-c" }, {}])("灼烧续用身份和显式取消采用 v4，完整往返 (%j)", (repeatSkills) => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    state.directions.forward.context = {
      negativeStatusUseCountsBySlot: { 1: 2 },
      negativeStatusRepeatSkillsBySlot: repeatSkills,
    };
    const shared = encodeSharePayloadWithMeta(state);
    expect(shared.requiresLatestClient).toBe(true);
    expect(JSON.parse(Buffer.from(shared.encoded, "base64url").toString()).v).toBe(4);
    expect(decodeSharePayload(shared.encoded, snapshot).directions.forward.context)
      .toEqual(state.directions.forward.context);
  });

  test.each([
    { negativeStatusUseCountsBySlot: { single: 1, 7: 2 } },
    { negativeStatusUseCountsBySlot: { 7: 1 } },
    { negativeStatusCounterState: true, negativeStatusCounterAttack: true, negativeStatusCounterDefense: true },
    { previousTurnBothUsedLightSkill: true, convertedBuffStacks: 3 },
  ])("单技能负面使用与新异常条件用 v4 防止旧端丢失 (%j)", (context) => {
    const snapshot = createSnapshot();
    const state = createInitialState(snapshot);
    state.directions.forward.context = context;
    const shared = encodeSharePayloadWithMeta(state);
    expect(shared.requiresLatestClient).toBe(true);
    expect(JSON.parse(Buffer.from(shared.encoded, "base64url").toString()).v).toBe(4);
    expect(decodeSharePayload(shared.encoded, snapshot).directions.forward.context).toEqual(context);
  });

  test("缩减分享也保留续用取消，避免旧2次复活", () => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    state.directions.forward.context = {
      negativeStatusUseCountsBySlot: { 1: 2 },
      negativeStatusRepeatSkillsBySlot: {},
    };
    state.sides.attacker.skills.four = Array.from({ length: 7 }, (_, index) => ({
      skillId: index % 2 ? "skill-b" : "skill-a", hitCount: 99,
      context: { attackerHpPercent: index, flightMode: "hits", energy: 99 },
      overrides: { basePower: 9999 },
    }));
    const shared = encodeSharePayloadWithMeta(state);
    expect(shared.encoded.length).toBeLessThan(900);
    expect(decodeSharePayload(shared.encoded, snapshot).directions.forward.context)
      .toEqual(state.directions.forward.context);
  });

  test("returns structured valid, repaired, and invalid decode results", () => {
    const snapshot = createSnapshot();
    const valid = decodeSharePayloadResult(
      encodeSharePayload(createState(snapshot)),
      snapshot,
    );
    const repaired = decodeSharePayloadResult(
      encodeFixture({
        a: { s: "spirit-a" },
        d: { s: "spirit-b" },
        m: "single",
        v: 1,
      }),
      snapshot,
    );
    const invalid = decodeSharePayloadResult("not_valid!", snapshot);

    expect(valid).toMatchObject({
      completeness: "full",
      status: "valid",
    });
    expect(valid.state.sides.attacker.spiritId).toBe("spirit-a");
    expect(repaired).toMatchObject({
      completeness: "full",
      status: "repaired",
    });
    expect(invalid).toEqual({
      completeness: "minimal",
      state: null,
      status: "invalid",
    });
  });

  test("creates a safe bounded page route and public result title", () => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    const message = createShareMessage(
      {
        attackerName: "烈焰兽",
        defenderName: "潮汐兽",
        selectedResult: {
          hpPercent: 44.7,
          skillName: "连环火花",
          totalDamage: 188,
        },
        status: "exact",
      },
      state,
    );

    expect(message.title).toBe(
      "烈焰兽 → 潮汐兽｜连环火花 188伤害 · 满血 44.7%",
    );
    expect(message.path).toMatch(
      /^\/pages\/index\/index\?share=[A-Za-z0-9_-]+$/u,
    );
    expect(message.path.length).toBeLessThan(940);
    expect(message.title + message.path).not.toContain("secret-openid");
    expect(
      decodeSharePayload(
        message.path.split("?share=")[1],
        snapshot,
      ),
    ).toMatchObject({ mode: "four" });
  });

  test("shares settled damage without counting freeze or healing as damage", () => {
    const snapshot = createSnapshot();
    const state = createState(snapshot);
    state.directions.forward.context.negativeStatusUseCountsBySlot = { 3: 1 };
    const message = createShareMessage({
      attackerName: "烈焰兽", defenderName: "潮汐兽", status: "exact",
      selectedResult: { totalDamage: 200, hpPercent: 20, skillName: "连环火花",
        negativeStatusSettlement: { maxHp: 1000, actualStatusDamage: 40, totalHealing: 10, freeze: { thresholdPercent: 5 } },
      },
    }, state);
    expect(message.title).toBe("烈焰兽 → 潮汐兽｜连环火花 240伤害 · 直伤 200 + 异常 40 · 冻结斩杀线 5% · 满血 24.0%");
    expect(decodeSharePayload(message.path.split("?share=")[1], snapshot).directions.forward.context.negativeStatusUseCountsBySlot).toEqual({ 3: 1 });
  });

  test.each([true, false])("纯冻结分享标题表达击倒或斩杀线，而非零伤害 (%s)", (lethal) => {
    const state = createInitialState(createSnapshot());
    const message = createShareMessage({ status: "exact", selectedResult: {
      skillName: "打喷嚏", statusOnly: true, totalDamage: 0, hpPercent: 0,
      negativeStatusSettlement: { maxHp: 1000, actualStatusDamage: 0, remainingHp: lethal ? 20 : 500, lethal, freeze: { thresholdPercent: 25, lethal } },
    } }, state);
    expect(message.title).toContain(lethal ? "冻结击倒" : "冻结斩杀线");
    expect(message.title).not.toContain("0伤害");
    expect(message.title).not.toContain("覆盖");
  });

  test("keeps the actively shared calculation direction", () => {
    const snapshot = createSnapshot();
    const message = createShareMessage(
      {
        attackerName: "潮汐兽",
        defenderName: "烈焰兽",
        selectedResult: {
          hpPercent: 20,
          skillName: "潮汐冲击",
          totalDamage: 80,
        },
        status: "exact",
      },
      createState(snapshot),
      "reverse",
    );
    const decoded = decodeSharePayloadResult(
      message.path.split("?share=")[1],
      snapshot,
    );

    expect(decoded.direction).toBe("reverse");
  });
});
