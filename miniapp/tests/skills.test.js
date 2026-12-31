import { describe, expect, test } from "vitest";
import {
  getSkillChoices,
  getVisibleSkillInputs,
} from "../src/view-models/skills.js";

describe("mini program skill choices", () => {
  const snapshot = {
    spirits: [
      { id: "spirit-a" },
      {
        calculationStatus: "pending-race-stats",
        id: "spirit-preview",
        raceStats: null,
      },
    ],
    skills: [
      { id: "skill-a", name: "技能 A" },
      { id: "skill-b", name: "技能 B" },
      { id: "skill-c", name: "技能 C" },
      { id: "skill-d", name: "技能 D" },
      { id: "skill-illegal", name: "不可学习" },
      {
        id: "calculator_wish_power_light",
        name: "愿力冲击",
        pickerVisibility: "search-only",
        provenance: {
          ruleId: "rock-calculator:reviewed-special-skill-2026-07-24",
        },
        type: "光",
      },
    ],
    learnsets: [
      {
        spiritId: "spirit-a",
        skillIds: [
          "skill-a",
          "missing-skill",
          "skill-b",
          "skill-c",
          "skill-d",
          "skill-a",
        ],
      },
      { spiritId: "spirit-preview", skillIds: [] },
    ],
  };

  test("returns learnable skills first and keeps other skills search-only", () => {
    const choices = getSkillChoices(snapshot, "spirit-a");
    expect(choices.map((skill) => skill.id)).toEqual([
      "skill-a",
      "skill-b",
      "skill-c",
      "skill-d",
      "skill-illegal",
      "calculator_wish_power_light",
    ]);
    expect(choices.slice(0, 4).every((skill) => skill.learnable)).toBe(true);
    expect(choices.slice(4).every((skill) =>
      skill.learnable === false && skill.pickerVisibility === "search-only"
    )).toBe(true);
  });

  test("returns no global fallback skills when the spirit has no learnset", () => {
    expect(getSkillChoices(snapshot, "spirit-missing")).toEqual([]);
  });

  test("returns no skills for a pending preview placeholder", () => {
    expect(getSkillChoices(snapshot, "spirit-preview")).toEqual([]);
  });
});

describe("dynamic skill inputs", () => {
  test.each([
    ["放晴", "counterDefenseSucceeded"],
    ["点亮", "defenseCounterSucceeded"],
    ["暖气", "defenseCounterSucceeded"],
    ["嗜痛", "incomingHitCount"],
  ])("exposes %s status input %s", (name, contextKey) => {
    const inputs = getVisibleSkillInputs({ name }, {});

    expect(
      inputs.some(
        (input) => (input.contextKey ?? input.key) === contextKey,
      ),
    ).toBe(true);
  });

  const skill = {
    inputs: [
      {
        defaultValue: "power",
        key: "mode",
        label: "选择效果",
        options: [
          { label: "威力", value: "power" },
          { label: "连击", value: "hits" },
        ],
        type: "choice",
      },
      {
        key: "count",
        label: "累计次数",
        type: "number",
        when: { defaultValue: "power", equals: "hits", key: "mode" },
      },
    ],
  };

  test("keeps choice inputs and hides conditional inputs until selected", () => {
    expect(
      getVisibleSkillInputs(skill, {}).map((input) => input.key),
    ).toEqual(["mode"]);
    expect(
      getVisibleSkillInputs(skill, { mode: "hits" }).map(
        (input) => input.key,
      ),
    ).toEqual(["mode", "count"]);
  });
});

test("未解析行补充的敌方能量不重复渲染，不合并带有不同作用域的控件", () => {
  const skill = { name: "未竟之念", inputs: [] };
  const fallback = { key: "enemyEnergy", label: "敌方能量", type: "number" };
  const independent = { ...fallback, id: "trait.energy", scope: "trait" };
  const controls = getVisibleSkillInputs(skill, {}, [fallback, independent]);
  expect(controls).toHaveLength(2);
  expect(controls[0]).toMatchObject({ contextKey: "enemyEnergy", min: 0, max: 10 });
  expect(controls[1]).toBe(independent);
});
