import { getPanelView, getSpirit } from "../../src/domain/calculator-view-model.js";
import { applyYarnTransformation } from "../../src/state/battle-activation.js";
import { decodeShareState, encodeShareState } from "../../src/state/share.js";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, test } from "vitest";
import { execFileSync } from "node:child_process";
import { App } from "../../src/App.jsx";
import { createInitialState } from "../../src/state/defaults.js";
import { FIRST_RUN_GUIDE_STORAGE_KEY } from "../../src/state/first-run-guide.js";

// 在 Node 内构建正式预览数据，避免 jsdom 将构建脚本的本地文件路径改为 HTTP 地址。
let snapshot;
beforeAll(() => {
  snapshot = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e",
    "import {buildS6PreviewRuntime} from './scripts/s6-announcement.mjs'; process.stdout.write(JSON.stringify(await buildS6PreviewRuntime()))"],
    { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }));
});
afterEach(cleanup);

function openBattle(mode, attacker, skill, defender, viewMode = "detailed") {
  localStorage.clear();
  localStorage.setItem(FIRST_RUN_GUIDE_STORAGE_KEY, "1");
  const state = createInitialState(snapshot);
  state.mode = mode;
  for (const [side, name] of [["attacker", attacker], ["defender", defender]]) {
    const spirit = snapshot.spirits.find(row => row.fullName === name);
    const id = side === "attacker" ? snapshot.skills.find(row => row.name === skill).id : null;
    Object.assign(state.sides[side], { spiritId: spirit.id, skills: { single: id, four: [id, null, null, null] } });
  }
  render(<App initialSnapshot={snapshot} initialWorkspace={{ state, activeDirection: "forward", viewMode }} />);
}

test.each(["single", "four"])("%s 梦回童年使用按钮更新萌化，结算后不重复", mode => {
  openBattle(mode, "幻晶龙炎", "梦回童年", "彩尖猬");
  fireEvent.click(screen.getByRole("button", { name: mode === "single" ? "使用技能" : "攻击方技能1使用技能" }));
  expect(screen.getByRole("spinbutton", { name: "敌方萌化层数" })).toHaveValue(5);
  const end = { name: /回合结束 · 自身萌化/ };
  fireEvent.click(screen.getByRole("button", end));
  expect(screen.getByRole("spinbutton", { name: "自身萌化层数" })).toHaveValue(1);
  expect(screen.queryByRole("button", end)).toBeNull();
});

test.each([["single", "detailed"], ["four", "detailed"], ["single", "compact"], ["four", "compact"]])(
  "%s %s 彩尖猬选择随机系别后才产生伤害", (mode, viewMode) => {
    openBattle(mode, "彩尖猬", "先发制人", "幻晶龙炎", viewMode);
    if (viewMode === "compact") {
      fireEvent.click(screen.getByRole("button", { name: mode === "single" ? "攻击方特性条件" : "攻击方技能1条件" }));
    }
    const select = screen.getByRole("combobox", { name: /魔法彩铅伤害系别/ });
    const damage = () => screen.queryByTestId("primary-damage")?.textContent;
    expect(damage() ?? "").not.toMatch(/^\d+$/u);
    fireEvent.change(select, { target: { value: "火" } });
    expect(damage()).toMatch(/^\d+$/u);
  });

test("毛线团四技能应对攻击后触发对面龙炎的回合结束条件", () => {
  openBattle("four", "梭织团团", "毛线团", "幻晶龙炎");
  fireEvent.click(screen.getByRole("checkbox", { name: /攻击方技能1应对攻击成功/ }));
  fireEvent.click(screen.getByRole("button", { name: "攻击方技能1使用技能" }));
  expect(screen.getByRole("spinbutton", { name: "敌方萌化层数" })).toHaveValue(1);
  fireEvent.click(screen.getByRole("button", { name: /回合结束 · 自身萌化/ }));
  expect(screen.getByRole("spinbutton", { name: "自身萌化层数" })).toHaveValue(1);
});

test("龙炎对面的毛线虫分支要满两层才能换形，解除层数仍可结算龙炎的当回合萌化", () => {
  openBattle("four", "幻晶龙炎", "梦回童年", "针织哼哼");
  const weave = () => screen.getByRole("button", { name: "已获2层萌化 · 变为梭织团团" });
  fireEvent.click(weave());
  expect(weave()).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "攻击方技能1使用技能" }));
  fireEvent.click(weave());
  expect(screen.getByRole("spinbutton", { name: "敌方萌化层数" })).toHaveValue(0);
  const knit = screen.getByRole("button", { name: "已获2层萌化 · 变为针织哼哼" });
  fireEvent.click(knit);
  expect(knit).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /回合结束 · 自身萌化/ }));
  expect(screen.getByRole("spinbutton", { name: "自身萌化层数" })).toHaveValue(1);
});

test("毛线虫分支互换按当前形态更新特性、系别与种族值，保留配置与单项物攻，回满不溢出", async () => {
  const side = "attacker";
  const initial = createInitialState(snapshot);
  const spirit = name => snapshot.spirits.find(row => row.fullName === name);
  const knit = spirit("针织哼哼");
  const weave = spirit("梭织团团");
  const skillId = snapshot.skills.find(row => row.name === "超级糖果").id;
  Object.assign(initial.sides[side], {
    spiritId: knit.id, nature: "adamant", displayIvs: { ...initial.sides[side].displayIvs, speed: 8 },
    skills: { single: skillId, four: [{ skillId, context: { attackerMoeActive: true } }, null, null, null] },
  });
  initial.directions.reverse.currentHp = 60;
  initial.directions.forward.context.attackerMoeActive = true;
  const transform = state => applyYarnTransformation(state, { side, snapshot }).state;
  const first = transform(initial);
  const current = getSpirit(snapshot, first.sides[side]);
  expect(current).toMatchObject({ fullName: weave.fullName, raceStats: weave.raceStats, traitName: "团毛球", types: ["萌"] });
  expect(current.traitIds).toEqual(weave.traitIds);
  expect(first.directions.forward.overrides).toMatchObject({ physicalAttackLevelStageAdd: 5, magicalAttackLevelStageAdd: 0 });
  expect(first.directions.reverse.currentHp).toBe(60);
  expect(first.directions.forward.context.attackerMoeActive).toBe(false);
  expect(first.sides[side].skills.four[0].context.attackerMoeActive).toBe(false);
  expect(initial.sides[side].skills.four[0].context.attackerMoeActive).toBe(true);
  expect(initial.sides[side].battleForm).toBeUndefined();
  expect(first.sides[side]).toMatchObject({
    spiritId: knit.id, nature: "adamant", displayIvs: initial.sides[side].displayIvs,
    skills: { single: skillId, four: [{ skillId }, null, null, null] },
  });
  const restored = await decodeShareState(await encodeShareState(first));
  expect(getSpirit(snapshot, restored.sides[side]).id).toBe(weave.id);
  const second = transform(first);
  expect(getSpirit(snapshot, second.sides[side])).toMatchObject({ traitName: "理毛线", types: ["萌", "武"] });
  expect(second.directions.forward.overrides.physicalAttackLevelStageAdd).toBe(5);
  const hp = getPanelView(knit, initial.sides[side]).find(row => row.key === "hp").panel;
  expect(second.directions.reverse.currentHp).toBe(Math.round(60 + hp / 2));
  expect(transform(transform(second)).directions.reverse.currentHp).toBe(hp);
});
