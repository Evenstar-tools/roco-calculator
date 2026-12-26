import { expect, test } from "vitest";
import { resolveTraitEffectRule } from "../../src/domain/trait-effects.js";

test("未生效的特性结果可单独修改，不影响其他结算", () => {
  const trait = { name: "稀兽花宝" };
  const first = resolveTraitEffectRule(trait, "attacker", {});
  const second = resolveTraitEffectRule(trait, "attacker", {});
  first.attackMultiplier = 2;
  first.step = { label: "本次结算" };
  expect(second).toMatchObject({ attackMultiplier: 1, step: null });
  expect(resolveTraitEffectRule(trait, "defender", {})).toEqual(second);
});
