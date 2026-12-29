import { Buffer } from "node:buffer";
import { expect, test } from "vitest";
import { codeFromPath, parseCode } from "../qdmp/code.js";
import snapshot from "../src/data/bundled-runtime.js";
import { buildDamageComparisonReport } from "../src/library/report.js";
import { createShareMessage, decodeSharePayloadResult, encodeSharePayloadWithMeta } from "../src/share/payload.js";
import { createSkillDamageRanking, getDamageComparisonSelection, getDamageComparisonTemplate } from "../src/shared/domain/skill-damage-ranking.js";
import { updateGlobalWeather } from "../src/shared/state/calculator-session.js";
import { captureDamageComparison } from "../src/shared/state/damage-comparison.js";
import { createInitialState } from "../src/shared/state/defaults.js";
import { createPersistence } from "../src/state/persistence.js";

test("铃兰夫人携带筑梦，存档、微信分享和千岛反向对局码都能恢复全场梦境", () => {
  const initial = createInitialState(snapshot);
  const spirit = snapshot.spirits.find(item => item.fullName === "铃兰夫人");
  const skill = snapshot.skills.find(item => item.name === "筑梦");
  initial.sides.defender.spiritId = spirit.id;
  initial.sides.defender.skills = { single: skill.id, four: [skill.id, null, null, null] };
  const state = updateGlobalWeather(updateGlobalWeather(initial, "rain").state, "dream").state;
  const values = new Map();
  const memory = createPersistence({ storage: {
    get: key => values.get(key),
    set: (key, value) => values.set(key, value),
    remove: key => values.delete(key),
  } });
  memory.save(state);
  const stored = memory.load(snapshot);
  const message = createShareMessage({}, stored, "reverse");
  const encoded = message.path.split("?share=")[1];
  expect(encoded.length).toBeLessThanOrEqual(899);
  const wx = decodeSharePayloadResult(encoded, snapshot);
  const qd = parseCode(codeFromPath(message.path), snapshot, {
    toBase64Url: text => Buffer.from(text).toString("base64url"),
    fromBase64Url: text => Buffer.from(text, "base64url").toString(),
    decodeSharePayloadResult,
  });
  expect(wx).toMatchObject({ direction: "reverse", status: "valid" });
  expect(qd).toEqual(wx);
  for (const restored of [stored, wx.state]) {
    expect(restored.sides.defender.skills.single).toMatchObject({
      skillId: skill.id, context: { dreamWeather: true, rainWeather: false },
    });
    for (const { context } of Object.values(restored.directions)) {
      expect(context).toMatchObject({
        weatherDream: true, weatherTurns: 8, weatherRainTurns: 0,
        attackerTraitS5DreamActive: true, defenderTraitS5DreamActive: true,
      });
    }
  }
  const clear = updateGlobalWeather(stored, "none").state;
  memory.save(clear);
  expect(memory.load(snapshot).directions.reverse.context.weatherDream).toBe(false);
  expect(encodeSharePayloadWithMeta(clear).requiresLatestClient).toBe(false);
});

test("反向承伤报告使用本场天气", async () => {
  const state = updateGlobalWeather(createInitialState(snapshot), "dream").state;
  const source = captureDamageComparison(state, "reverse");
  const subset = { ...snapshot, spirits: snapshot.spirits.filter(spirit =>
    [state.sides.attacker.spiritId, state.sides.defender.spiritId].includes(spirit.id)) };
  const options = { ...source, selectedSkillIndex: 0, templateId: "standard-hp-v1", scope: "all" };
  const ranking = await createSkillDamageRanking({ ...options, snapshot: subset });
  const report = buildDamageComparisonReport(snapshot, source, {
    ...options, ranking, rows: ranking.rows, scopeDescription: "全部形态",
    selection: getDamageComparisonSelection(snapshot, state, "reverse", 0),
    template: getDamageComparisonTemplate(state, "reverse", options.templateId),
  });
  expect(Object.fromEntries(report.metadata)["天气"]).toBe("霞光梦境");
});
