// @vitest-environment jsdom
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

function openBattle(mode, attacker, skill, defender, viewMode = "detailed", defenderSkill = null, data = snapshot) {
  localStorage.clear();
  localStorage.setItem(FIRST_RUN_GUIDE_STORAGE_KEY, "1");
  const state = createInitialState(data);
  state.mode = mode;
  for (const [side, name] of [["attacker", attacker], ["defender", defender]]) {
    const spirit = data.spirits.find(row => row.fullName === name);
    const equipped = side === "attacker" ? skill : defenderSkill;
    const id = equipped ? data.skills.find(row => row.name === equipped).id : null;
    Object.assign(state.sides[side], { spiritId: spirit.id, skills: { single: id, four: [id, null, null, null] } });
  }
  render(<App initialSnapshot={data} initialWorkspace={{ state, activeDirection: "forward", viewMode }} />);
}

test.each([
  ["冰晶古齿虎", "虎啸", 6],
  ["古齿帝牙", "骑士誓言", 4],
])("%s 高级选项按冰系物伤展开附伤，区分本招和蓄势试算", (member, trait, factor) => {
  openBattle("four", member, "冰之雾", "罗隐", "detailed", "蝙蝠");
  fireEvent.click(screen.getByRole("button", { name: "高级选项" }));
  fireEvent.change(screen.getByRole("combobox", { name: "进攻方正面印记" }), { target: { value: "momentum" } });
  const audit = document.querySelector(".formula-audit");
  expect(audit).not.toHaveTextContent("戏耍真伤");
  expect(audit).toHaveTextContent("− 30%（" + trait + "） + 30%（蓄势）");
  const extra = audit.querySelectorAll(".hit-table__row")[1];
  expect(extra).toHaveTextContent(trait);
  expect(extra).toHaveTextContent(new RegExp("敌方总能耗 [0-9]+ × " + factor));
  expect(extra).toHaveTextContent("物攻");
  expect(audit).toHaveTextContent("未计入蓄势");
  if (member === "古齿帝牙") {
    expect(extra).toHaveTextContent("追加 2 次");
    fireEvent.click(screen.getByRole("checkbox", { name: /附伤计入蓄势/ }));
    expect(audit).toHaveTextContent("蓄势试算 × (1 + 30%)");
    expect(audit).toHaveTextContent("印记增伤待实测");
  } else {
    expect(extra).toHaveTextContent("追加 1 次");
  }
});

test("星陨与重组各显示一次幻系结算，300% 只放大重组威力", () => {
  openBattle("four", "罗隐", "蝙蝠", "冰晶古齿虎");
  fireEvent.click(screen.getByRole("button", { name: "高级选项" }));
  const change = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });
  change("防御方负面印记", "starfall");
  change("防御方星陨层数", "3");
  change("进攻方正面印记", "reassembly");
  change("进攻方重组层数", "3");
  const audit = document.querySelector(".formula-audit");
  const parts = audit.querySelectorAll(".hit-table__row");
  expect(parts).toHaveLength(3);
  expect(parts[1]).toHaveTextContent("3² + 24 × 3 − 24 = 57");
  expect(parts[2]).toHaveTextContent("应对防御");
  expect(parts[2]).toHaveTextContent("75 × 300% = 225");
  for (const row of parts) expect(row).toHaveTextContent("物攻");
  const amounts = Array.from(parts, row => row.querySelector(".hit-table__amount strong").textContent);
  expect(audit.querySelector(".hit-table__total")).toHaveTextContent(amounts.join(" + ") + " =");
  change("防御方负面印记", "");
  expect(audit).not.toHaveTextContent("星陨");
  expect(audit).toHaveTextContent("重组");
});

test("引力偏转只有星陨魔伤，详情不凭空追加主招和重组", () => {
  openBattle("four", "抹抹擦", "引力偏转", "恶魔狼");
  fireEvent.click(screen.getByRole("button", { name: "高级选项" }));
  fireEvent.change(screen.getByLabelText("防御方负面印记"), { target: { value: "starfall" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /攻击方技能1应对攻击成功/ }));
  const audit = document.querySelector(".formula-audit");
  expect(audit.querySelectorAll(".hit-table__row")).toHaveLength(1);
  expect(audit).toHaveTextContent(/星陨.*魔攻/);
  expect(audit).toHaveTextContent("魔防");
  expect(audit).not.toHaveTextContent(/静态威力|重组|主招/);
});

test.each(["single", "four"])("%s 梦回童年使二阶精灵退至蛋，结算后不重复", mode => {
  openBattle(mode, "幻晶龙炎", "梦回童年", "彩尖猬");
  fireEvent.click(screen.getByRole("button", { name: mode === "single" ? "使用技能" : "攻击方技能1使用技能" }));
  expect(screen.getByRole("spinbutton", { name: "敌方萌化层数" })).toHaveValue(2);
  expect(screen.getByRole("checkbox", { name: "防御方变蛋" })).toBeChecked();
  const end = { name: "结束回合" };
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

test("玻璃珠应对成功后，对方四技能显示透射，点使用即恢复原技能", () => {
  openBattle("four", "七珠猪", "玻璃珠", "锤头鹳", "detailed", "水弹枪");
  const target = () => screen.getByRole("combobox", { name: "防御方技能1" });
  expect(target()).toHaveValue("水弹枪");
  fireEvent.click(screen.getByRole("checkbox", { name: /攻击方技能1应对攻击成功/ }));
  fireEvent.click(screen.getByRole("button", { name: "攻击方技能1使用技能" }));
  expect(target()).toHaveValue("透射");
  fireEvent.click(screen.getByRole("button", { name: /防御方技能1(使用技能|应用后续变化)/ }));
  expect(target()).toHaveValue("水弹枪");
});

test("测不准原理按玩家填写的 3 层分配落账，未填满不产生增益", () => {
  openBattle("four", "抹抹擦", "测不准原理", "恶魔狼");
  const use = () => fireEvent.click(screen.getByRole("button", { name: "攻击方技能1使用技能" }));
  const enter = (label, value) => {
    const input = screen.getByRole("spinbutton", { name: "攻击方技能1" + label });
    fireEvent.change(input, { target: { value: String(value) } });
    fireEvent.blur(input);
  };
  enter("威力层数", 1);
  use();
  expect(screen.queryByText(/累计状态：已使用×1/)).toBeNull();
  enter("连击层数", 2);
  use();
  expect(screen.getAllByText(/累计状态：已使用×1.*威力\+10.*连击\+2/).at(-1)).toBeVisible();
});

test("已有萌化不替代巴掌本次获得萌化，成功后只加一层", () => {
  openBattle("four", "七珠猪", "巴掌", "幻晶龙炎");
  const layers = () => screen.getByRole("spinbutton", { name: "敌方萌化层数" });
  const gain = () => screen.getByRole("checkbox", { name: /攻击方技能1本次成功获得萌化/ });
  const use = () => fireEvent.click(screen.getByRole("button", { name: /攻击方技能1(使用技能|应用后续变化)/ }));
  fireEvent.change(layers(), { target: { value: "1" } });
  fireEvent.blur(layers());
  expect(gain()).not.toBeChecked();
  use();
  expect(layers()).toHaveValue(1);
  fireEvent.click(gain());
  use();
  expect(layers()).toHaveValue(2);
});

test("毛线团四技能应对攻击后触发对面龙炎的回合结束条件", () => {
  openBattle("four", "梭织团团", "毛线团", "幻晶龙炎");
  fireEvent.click(screen.getByRole("checkbox", { name: /攻击方技能1应对攻击成功/ }));
  fireEvent.click(screen.getByRole("button", { name: "攻击方技能1使用技能" }));
  expect(screen.getByRole("spinbutton", { name: "敌方萌化层数" })).toHaveValue(1);
  fireEvent.click(screen.getByRole("button", { name: "结束回合" }));
  expect(screen.getByRole("spinbutton", { name: "自身萌化层数" })).toHaveValue(1);
});

test("龙炎对面的毛线虫分支要满两层才能换形，解除层数仍可结算龙炎的当回合萌化", () => {
  openBattle("four", "幻晶龙炎", "梦回童年", "针织哼哼");
  const weave = () => screen.getByRole("button", { name: "已获2层萌化 · 变为梭织团团" });
  fireEvent.click(weave());
  expect(weave()).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "攻击方技能1使用技能" }));
  expect(screen.getByRole("spinbutton", { name: "敌方萌化层数" })).toHaveValue(0);
  const knit = screen.getByRole("button", { name: "已获2层萌化 · 变为针织哼哼" });
  fireEvent.click(knit);
  expect(knit).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "结束回合" }));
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

test("全力撞击只在确认使用后累加能耗，乘胜追击独立累加连击数", () => {
  openBattle("four", "不倒奇驹", "全力撞击", "轮滑豆", "detailed", "乘胜追击");
  const cost = () => document.querySelector(".skill-slot__cost").textContent.trim();
  const hits = () => screen.getByRole("spinbutton", { name: "防御方技能1连击次数" });
  expect(cost()).toBe("2");
  fireEvent.click(screen.getByRole("button", { name: /攻击方技能1(使用技能|应用后续变化)/ }));
  expect(cost()).toBe("4");
  expect(hits()).toHaveValue(1);
  fireEvent.click(screen.getByRole("button", { name: /防御方技能1(使用技能|应用后续变化)/ }));
  expect(hits()).toHaveValue(2);
  expect(cost()).toBe("4");
});

test("双方共用一次回合结算，龙炎萌化与寄远舟回能同时推进", () => {
  openBattle("four", "幻晶龙炎", "梦回童年", "寄远舟", "detailed", "午夜噪音");
  const click = name => fireEvent.click(screen.getByRole("button", { name }));
  click("攻击方技能1使用技能");
  click("防御方技能1使用技能");
  expect(screen.getByText("回合末萌化 +1")).toBeVisible();
  expect(screen.getAllByRole("button", { name: /回合结束|结束回合/ })).toHaveLength(1);
  click("结束回合");
  expect(screen.getByRole("spinbutton", { name: "自身萌化层数" })).toHaveValue(1);
  expect(screen.getByText(/致：未来 · 1 回合后/)).toBeVisible();
  expect(screen.queryByText("回合末萌化 +1")).toBeNull();
  click("结束回合");
  expect(screen.getByRole("spinbutton", { name: "自身萌化层数" })).toHaveValue(1);
  expect(screen.queryByRole("button", { name: "结束回合" })).toBeNull();
});

test("首次行动与双联迸发分开勾选，实际使用后仅清首动", () => {
  openBattle("four", "酷拉", "双联脉冲", "水灵");
  const damage = () => Number(screen.getByTestId("primary-damage").textContent);
  const base = damage();
  const opening = screen.getByLabelText("攻击方首次行动");
  fireEvent.click(opening);
  fireEvent.click(screen.getByLabelText("攻击方技能1触发迸发"));
  expect(damage()).toBe(3 * base);
  fireEvent.click(screen.getByRole("button", { name: "攻击方技能1使用技能" }));
  expect(opening).not.toBeChecked();
  expect(damage()).toBe(2 * base);
});

test("精简版只在精灵卡片保留伏击说明，不重复显示空特性栏", () => {
  openBattle("four", "飞天刀螂", "球状闪电", "水灵", "compact");
  expect(screen.getAllByText("伏击")).toHaveLength(1);
  expect(screen.queryByRole("spinbutton", { name: "攻击方当前能量" })).toBeNull();
});

test("伏击自动结算两次，不为飞天刀螂单独显示能量操作栏", () => {
  openBattle("single", "飞天刀螂", "球状闪电", "水灵");
  expect(screen.getAllByText("伏击")).toHaveLength(1);
  expect(screen.queryByRole("spinbutton", { name: "攻击方当前能量" })).toBeNull();
  expect(screen.getByTestId("primary-damage")).toHaveTextContent("248");
  expect(screen.getByText("伏击 · 124 + 124")).toBeVisible();
  expect(screen.queryByText("124 − 124 = 0")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "高级选项" }));
  expect(screen.getByText("伏击合计").parentElement).toHaveTextContent(/第一次124.*第二次124.*结果248/);
  fireEvent.click(screen.getByRole("button", { name: "使用技能" }));
  expect(screen.getByText(/伏击.*使用两次/)).toBeVisible();
});

test("四技能耗列区分未知和免费，能量不足不扣费，补能后可以使用", () => {
  const skills = snapshot.skills.map(row => row.name === "未竟之念"
    ? { ...row, cost: null, calculationStatus: "pending-skill-data" } : row);
  openBattle("four", "寄远舟", "未竟之念", "恶魔狼", "detailed", null, { ...snapshot, skills });
  const cost = screen.getByRole("spinbutton", { name: "攻击方技能1基础能耗（选填）" });
  const energy = screen.getByRole("spinbutton", { name: "攻击方当前能量" });
  const fill = (input, value) => fireEvent.change(input, { target: { value } });
  expect(cost).toHaveValue(null);
  fill(cost, "0");
  expect(cost).toHaveValue(0);
  fill(cost, "");
  expect(cost).toHaveValue(null);
  fill(cost, "4");
  fill(energy, "3");
  fireEvent.click(screen.getByRole("button", { name: "攻击方技能1差 1 能量" }));
  expect(energy).toHaveValue(3);
  expect(screen.queryByRole("button", {name:"结束回合"})).toBeNull();
  fill(energy, "5");
  fireEvent.click(screen.getByRole("button", { name: "攻击方技能1使用技能" }));
  expect(energy).toHaveValue(1);
  expect(screen.getByRole("button", {name:"结束回合"})).toBeVisible();
});
