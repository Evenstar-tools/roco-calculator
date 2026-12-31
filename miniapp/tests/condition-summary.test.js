import { describe, expect, test } from "vitest";
import { createConditionSummary } from "../src/view-models/condition-summary.js";
import { calculateNegativeStatusSettlement } from "../src/shared/domain/negative-status.js";

describe("createConditionSummary", () => {
  test.each([["weatherThunder", "雷鸣"], ["weatherSandstorm", "沙暴"], ["weatherBlizzard", "暴风雪"], ["weatherDream", "霞光梦境"]])("显示%s的天气记录", (key, label) => {
    expect(createConditionSummary({ direction: "forward", state: { directions: { forward: { context: { [key]: true } } } } }).labels).toContain(label);
  });
  test("counts battle-wide values without mixing in current skill parameters", () => {
    const state = {
      directions: {
        forward: {
          context: {
            counterTriggered: true,
            "trait.a.battle": true,
            weatherRainTurns: 2,
          },
          currentHp: 300,
          finalDamageMultiplier: 1.2,
          hitCount: 1,
          overrides: {},
          reduction: 0.8,
        },
      },
      marks: {
        attacker: { negative: null, positive: null },
        defender: {
          negative: { id: "starfall", stacks: 2 },
          positive: null,
        },
      },
      sides: {
        attacker: { traitValues: { "trait.a.activation": true } },
        defender: { traitValues: {} },
      },
    };
    const skill = {
      inputs: [
        {
          contextKey: "counterTriggered",
          defaultValue: false,
          label: "触发应对",
          type: "boolean",
        },
      ],
    };

    const summary = createConditionSummary({
      direction: "forward",
      skill,
      state,
      traitViews: {
        attacker: {
          controls: [
            {
              canonicalKey: "trait.a.activation",
              defaultValue: false,
            },
            {
              canonicalKey: "trait.a.battle",
              defaultValue: false,
              id: "trait.a.battle",
              scope: "battle",
            },
          ],
          ownerSide: "attacker",
        },
        defender: null,
      },
    });

    expect(summary.count).toBe(6);
    expect(summary.labels).toEqual(expect.arrayContaining([
      "雨天 2 回合",
      "目标 HP 300",
      "减伤 20%",
      "终伤 ×1.2",
      "特性 2",
      "印记 1",
    ]));
    expect(summary.labels).not.toContain("触发应对");
  });

  test("直伤已击倒也保留目标手设状态，不把技能附加、天气或免疫算成实际扣血", () => {
    const state = {
      directions: { forward: {}, reverse: {} },
      calculationOptions: { includeNegativeStatusSettlement: true },
      negativeStatuses: { defender: { poison: 1 }, attacker: { burn: 2 } },
    };
    const summary = (damage, direction = "forward") => {
      const settlement = calculateNegativeStatusSettlement({
        directDamage: damage, enabled: true,
        defender: { currentHp: 80, maxHp: 428, types: ["火"] },
        statuses: state.negativeStatuses[direction === "forward" ? "defender" : "attacker"],
        applications: damage >= 80 ? { poison: 1, freeze: 2 } : {},
        thunderWeather: damage >= 80,
      });
      return createConditionSummary({ state, direction, view: { selectedResult: { negativeStatusSettlement: settlement } } });
    };
    expect(summary(69)).toEqual({ count: 1, labels: ["目标中毒 ×1"] });
    expect(summary(85)).toEqual({ count: 1, labels: ["目标中毒 ×1（未结算）"] });
    expect(summary(69, "reverse").labels).toEqual(["灼烧免疫"]);
    expect(summary(85, "reverse").labels).toEqual(["目标灼烧 ×2（未结算）"]);
    state.negativeStatuses.defender.poison = 0;
    expect(summary(85).count).toBe(0);
    state.calculationOptions.includeNegativeStatusSettlement = false;
    expect(summary(85, "reverse").count).toBe(0);
    expect(summary(69, "reverse").count).toBe(0);
  });

  test("reports the empty default state without a fake three-item count", () => {
    const summary = createConditionSummary({
      direction: "forward",
      skill: null,
      state: {
        directions: {
          forward: {
            context: {},
            currentHp: null,
            finalDamageMultiplier: 1,
            hitCount: 1,
            overrides: {},
            reduction: 1,
          },
        },
        marks: {
          attacker: { negative: null, positive: null },
          defender: { negative: null, positive: null },
        },
        sides: {
          attacker: { traitValues: {} },
          defender: { traitValues: {} },
        },
      },
      traitViews: { attacker: null, defender: null },
    });

    expect(summary).toMatchObject({ count: 0, labels: [] });
  });
});
