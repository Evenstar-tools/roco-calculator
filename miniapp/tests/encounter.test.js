import { expect, test, vi } from "vitest";
import { evaluateReadings, exchangeOn, getPreview, initialSession, loadEncounterData, makeProfile, panelFor, resetRound, wildForm } from "../src/encounter/model.js";
import { evilExchangeHealing } from "../src/encounter/generated/rules.js";

const data = loadEncounterData();
const byName = name => data.catalog.spirits.find(s => s.name === name);
function whale() {
  const p = makeProfile("first", byName("罗隐").id, data);
  const state = { ...initialSession(data), targetId: byName("深蓝鲸").id, profiles: [p] };
  const index = p.skills.findIndex(id => data.skills.get(id).name === "地刺");
  return { state, p, index };
}
test("separates HP inference from tolerant move damage in the recorded whale encounter", () => {
  const { state, p, index } = whale();
  const preview = getPreview(state, p, data);
  expect(panelFor(p, data).panel.physicalAttack).toBe(312);
  expect(preview.targetHpByLevel[0]).toMatchObject({ down: 462, neutral: 508, up: 554 });
  p.log.outgoing[index] = { damage: "249", percent: "51" };
  let verdict = evaluateReadings(state, p, preview, data);
  expect(verdict.matches.map(n => n.name).sort()).toEqual(["稳重","天真","懒散","悠闲"].sort());
  expect(verdict.axes.find(a => a.key === "hp").value).toBe("不变");
  expect(verdict.axes.find(a => a.key === "physicalDefense").value).toBe("加");
  p.log.outgoing[index].percent = "80";
  verdict = evaluateReadings(state, p, preview, data);
  expect(verdict.title).toBe("读数待复核");
  expect(verdict.axes.find(a => a.key === "physicalDefense").value).toBe("加");
  p.log.outgoing[index].percent = "0";
  expect(evaluateReadings(state, p, preview, data).title).toBe("待实测");
});
test("both forms use the post-shield body at the actual level; fallback agrees without BigInt", () => {
  const { state, p, index } = whale();
  p.exchangeSetting = { enabled: true, ownSpiritId: p.spiritId };
  p.log.exchange.healing = "257";
  for (const shiny of [false, true]) {
    const round = { ...state, shiny, level: 43 };
    const preview = getPreview(round, p, data);
    expect(["down","neutral","up"].map(k => evilExchangeHealing(preview.targetBodyHpByLevel[0][k]))).toEqual([214,235,257]);
    expect(evaluateReadings(round, p, preview, data).axes.find(a => a.key === "hp").value).toBe("加");
  }
  p.log.exchange.healing = ""; p.log.outgoing[index] = { damage: "249", percent: "51" };
  const preview = getPreview(state, p, data);
  const expected = evaluateReadings(state, p, preview, data);
  vi.stubGlobal("BigInt", undefined);
  try {
    const actual = evaluateReadings(state, p, preview, data);
    expect(actual.hp.ranges).toEqual(expected.hp.ranges);
    expect(actual.matches).toEqual(expected.matches);
    expect(evilExchangeHealing(285, 10)).toBe(257);
  } finally { vi.unstubAllGlobals(); }
});
test("checks HP before choosing a partner and keeps levels distinct across observations", () => {
  const state = initialSession(data), own = state.profiles[0];
  state.targetId = byName("深蓝鲸").id; state.level = "all"; state.hp = "462";
  const preview = getPreview(state, own, data);
  expect(preview.targetLevels).toEqual([41,42,43]);
  expect(evaluateReadings(state, own, preview, data).levels).toEqual([41]);
  expect(wildForm(byName("铃兰夫人").id, data).name).toBe("呆呆铃");
  expect(exchangeOn(makeProfile("pal", byName("龙息帕尔").id, data))).toBe(true);
});
test("keeps the selected loadout but clears every partner's measurements on a new target", () => {
  const { state, p, index } = whale();
  state.hp = "508"; state.shiny = true; p.dice = { id: "game-dice-effect-17", values: {} };
  p.log.outgoing[index] = { damage: "249" }; state.targetDice = { id: "game-dice-effect-1", values: {} };
  const next = resetRound(state, byName("呆呆铃").id);
  expect(next).toMatchObject({ hp: "", shiny: false, targetDice: { id: "none" } });
  expect(next.profiles[0].log.outgoing[index]).toEqual({});
  expect(next.profiles[0].dice.id).toBe("game-dice-effect-17");
  expect(next.profiles[0].skills).toEqual(p.skills);
});
test("uses the actual hit count for incoming single-hit readings and both dice sides independently", () => {
  const { state, p } = whale();
  const move = data.catalog.skills.find(s => s.name === "升龙咆哮");
  p.log.incoming[0] = { skillId: move.id, conditions: { hitCount: 3 }, unit: "perHit" };
  const normal = getPreview(state, p, data);
  expect(normal.incomingList[0].hitCount).toBe(3);
  const sample = normal.incomingList[0].predictions.find(row => row.damage % 3 === 0);
  p.log.incoming[0].damage = String(sample.damage / 3);
  const single = evaluateReadings(state, p, normal, data).matches;
  p.log.incoming[0] = { ...p.log.incoming[0], unit: "total", damage: String(sample.damage) };
  expect(evaluateReadings(state, p, normal, data).matches).toEqual(single);
  state.targetDice = { id: "game-dice-effect-17", values: {} };
  expect(getPreview(state, p, data).incomingList[0].predictions[0].damage).toBeGreaterThan(normal.incomingList[0].predictions[0].damage);
});
