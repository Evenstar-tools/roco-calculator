import { describe, expect, test } from "vitest";
import { describeSkillResolution } from "../../src/domain/skill-presentation.js";

describe("skill presentation", () => {
  test("describes reviewed speed-difference power", () => {
    expect(describeSkillResolution({
      formulaSteps: [{
        after: 90,
        before: 30,
        input: { attacker: 140, defender: 110 },
        label: "\u901f\u5ea6\u5dee",
        source: "reviewed-rule:speed-defense-difference",
      }],
    })).toBe("\u901f\u5ea6 140 \u2212 110 = 30 \u2192 \u5a01\u529b 90");
  });

  test.each([0, 37])("手动显示威力后的星陨追加伤害 %i 不作为技能威力变化", (additional) => {
    expect(describeSkillResolution({
      formulaSteps: [
        { label: "手动显示威力", source: "battle-input", before: 149, after: 149 },
        { label: "等级系数与攻防比", source: "damage-formula-v1", before: 40473, after: 193 },
        { label: "星陨追加伤害", source: "reviewed-rule:starfall-v1", before: 193, after: additional },
      ],
    })).toBeNull();
  });

  test("describes adjacent displayed power", () => {
    expect(describeSkillResolution({
      formulaSteps: [{
        after: 80,
        before: 30,
        input: {
          left: { name: "A", power: 60 },
          right: { name: "B", power: 100 },
        },
        label: "\u76f8\u90bb\u5a01\u529b",
        source: "reviewed-rule:adjacent-displayed-power",
      }],
    })).toBe("\u5de6 A 60\uff5c\u53f3 B 100 \u2192 \u5a01\u529b 80");
  });
});
