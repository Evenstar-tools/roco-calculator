import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { TeamHealth } from "../../src/components/TeamHealth.jsx";
import { TeamSpeedOrder } from "../../src/components/TeamSpeedOrder.jsx";
import { analyzeTeamHealth, compareTeamHealth } from "../../src/features/team-ability/domain/team-health.js";
import { LocaleProvider } from "../../src/i18n/LocaleContext.jsx";

const snapshot = {
  spirits: [
    { id: "leaf", fullName: "叶", types: ["草", "冰"] },
    { id: "common", fullName: "石", types: ["普通"] },
    { id: "water", fullName: "浪", types: ["水"] },
    { id: "extra", fullName: "虹", types: ["普通"], traitName: "夺目" },
  ],
  skills: [
    { id: "hit", name: "重击", category: "physical", type: "普通", cost: 3 },
    { id: "fire", name: "小火", category: "magical", type: "火", cost: 0 },
    { id: "random", name: "随机", category: "magical", type: "普通", cost: null },
    { id: "guard", category: "defense", type: "火", cost: 0 },
    { id: "heal", category: "status", type: "草", cost: 1 },
    { id: "buff", category: "status", type: "武", cost: 1 },
    { id: "move", category: "status", type: "水", cost: 2 },
  ],
};

const member = (spiritId, first = "hit") => ({
  spiritId, skills: { four: [first, { skillId: "guard" }, { id: "heal" }, "buff"], single: "fire" },
});
const team = () => ["leaf", "common", "leaf", "common", "leaf", "water"].map(id => member(id));

test("主攻位互斥，纯肉、辅助和手动定位优先，不按种族值猜输出", async () => {
  const stats = {hp:100,physicalAttack:80,magicalAttack:150,physicalDefense:110,magicalDefense:90,speed:100};
  const input = {...snapshot,spirits:snapshot.spirits.map(spirit=>({...spirit,raceStats:stats}))};
  const ivs = (...keys) => Object.fromEntries(Object.keys(stats).map(key => [key,keys.includes(key) ? 60 : 0]));
  const members = team().map(m=>({...m,natureId:"rash",displayIvs:ivs("physicalAttack","magicalAttack","speed"),
    skills:{four:["fire","hit","heal","buff"]}}));
  Object.assign(members[0], {natureId:"silent",displayIvs:ivs("hp","physicalDefense","magicalAttack")});
  Object.assign(members[1], {natureId:"timid",displayIvs:ivs("hp","physicalDefense","speed")});
  members[2].battleRole = "tank";
  members[3].battleRole = "physical";
  members[4].battleRole = "magical";
  const {offense,slots,speeds} = analyzeTeamHealth(input,members);
  expect(slots.map(s=>s.role)).toEqual(["tank","support","tank","physical","magical","dual"]);
  expect(Object.values(offense.cores).map(group=>group.length)).toEqual([1,1,1]);
  expect(speeds.at(-1).index).toBe(0);
  const update = vi.fn();
  const { unmount } = render(<TeamHealth members={members} snapshot={input} onEditMember={vi.fn()} onUpdateMember={update} />);
  expect(screen.queryByLabelText(/的定位/)).toBeNull();
  expect(screen.queryByLabelText("对手速度")).toBeNull();
  unmount();
  render(<TeamSpeedOrder members={members} snapshot={input} currentIndex={0} opponentSpeed={speeds[0].speed} onSelect={update} />);
  await userEvent.click(screen.getByText("队内速度"));
  expect(screen.getByText("0 快 · 5 同速 · 1 慢")).toBeVisible();
  const inputSpeed = screen.getByRole("spinbutton", { name:"对手速度" });
  await userEvent.clear(inputSpeed);
  await userEvent.type(inputSpeed, "1");
  expect(screen.getByText("6 快 · 0 同速 · 0 慢")).toBeVisible();
  await userEvent.click(screen.getByRole("button", {name:"跟随目标"}));
  expect(inputSpeed).toHaveValue(speeds[0].speed);
  await userEvent.click(screen.getByRole("button", {name:/浪/}));
  expect(update).toHaveBeenCalledWith(5);
});

test("对比只读，排除已入队成员，全队撤下最后一个攻击技不算消除盲区", () => {
  const members = team();
  members[5] = member("common");
  const before = structuredClone(members);
  const change = compareTeamHealth(snapshot,members,5,member("water","fire"));
  expect(change.improved).toContain("火");
  expect(change.changes).toContainEqual({
    type:"火", before:{weak:3, resist:0}, after:{weak:3, resist:1}, worsened:false,
  });
  const neutral = {...snapshot, spirits:[...snapshot.spirits,{id:"neutral",fullName:"平",types:["普通"]}]};
  expect(compareTeamHealth(neutral,members,0,member("neutral")).changes).toContainEqual({
    type:"火", before:{weak:3, resist:0}, after:{weak:2, resist:0}, worsened:false,
  });
  expect(change.gained).toContain("机械");
  expect(compareTeamHealth(snapshot,members,5,member("leaf"))).toBeNull();
  expect(members).toEqual(before);
  for (const m of members.slice(0,5)) m.skills.four[0] = "move";
  expect(compareTeamHealth(snapshot,members,5,member("water","move")).gained).toBeNull();
});

test("星标候选并排比较，改位、改选或取消都不会提交旧换人", async () => {
  const user = userEvent.setup();
  const input = {...snapshot, spirits:[...snapshot.spirits,
    {id:"sun", fullName:"日", types:["火"]}, {id:"moon", fullName:"月", types:["幽"]}]};
  const members = team();
  members[5] = member("common");
  const update = vi.fn();
  const candidates = {preferences:{moon:"exclude", leaf:"include", water:"priority", sun:"include"}};
  const panel = roster => <TeamHealth snapshot={input} members={roster} candidates={candidates} onEditMember={vi.fn()}
    initialIndex={5} getConfiguration={id => member(id, "fire")} onUpdateMember={update} />;
  const { rerender } = render(panel(members));
  const button = name => screen.getByRole("button", {name});
  expect(screen.getAllByRole("button", {name:/^对比/})).toHaveLength(2);
  expect(button("对比日")).toHaveAttribute("aria-pressed","true");
  expect(button("对比浪")).toHaveTextContent("机械");
  await user.click(button("替换6号位"));
  await user.click(button("对比浪"));
  expect(screen.queryByText("确认替换")).toBeNull();
  await user.click(button("替换6号位"));
  await user.click(button("换出1号位 · 叶"));
  expect(screen.queryByText("确认替换")).toBeNull();
  expect(screen.getByRole("group", {name:"火"})).toHaveTextContent("3 弱 0 抗2 弱 1 抗");
  await user.click(button("替换1号位"));
  await user.click(button("取消"));
  expect(update).not.toHaveBeenCalled();
  await user.click(button("替换1号位"));
  expect(screen.getByText("确认用浪换下叶？")).toBeVisible();
  await user.click(button("确认替换"));
  expect(update).toHaveBeenCalledExactlyOnceWith(0,expect.objectContaining({spiritId:"water"}));
  rerender(panel([update.mock.calls[0][1], ...members.slice(1)]));
  await user.click(button("撤销换人"));
  expect(update).toHaveBeenLastCalledWith(0, members[0]);
});

test("counts Wish Power when equipped, without adding a second one from the bloodline", () => {
  const wish = { id: "calculator_wish_power_fire", name: "愿力冲击", type: "火", category: "dual", cost: 2 };
  const members = team();
  members[0] = { ...member("leaf", wish.id), bloodlineType: "fire" };
  const result = analyzeTeamHealth({ ...snapshot, skills: [...snapshot.skills, wish] }, members);
  expect(result.slots[0]).toMatchObject({ equipped: 4, attacks: [wish], problem: null });
  expect(result.offense.dual).toHaveLength(1);
});

test("reports a conflicting boss move before giving attack advice", () => {
  const members = team();
  members[0].bloodlineType = "boss";
  const input = { ...snapshot, learnsets: [{ spiritId: "leaf", bloodlineSkillIds: ["hit"] }] };
  const result = analyzeTeamHealth(input, members);
  expect(result.slots[0]).toMatchObject({ problem: "bloodline", conflict: { name: "重击" } });
  expect(result.offense).toBeUndefined();
});

test("reports a sole switch-in only for a shared weakness, with the correct dual-class multiplier", () => {
  const members = team();
  const { risks, offense } = analyzeTeamHealth(snapshot, members);
  const fire = risks.find(row => row.type === "火");
  expect(fire.answer).toMatchObject({ multiplier: 0.5, slotIndex: 5 });
  expect(fire.weak.map(row => [row.slotIndex, row.multiplier])).toEqual([[0, 3], [2, 3], [4, 3]]);
  expect(offense.blindSpots.map(row => row.type)).toEqual(["地", "幽", "机械"]);
  expect(offense.magical).toHaveLength(0);
  expect(offense.highCost).toHaveLength(6);
  members[1] = member("water");
  expect(analyzeTeamHealth(snapshot, members).risks.some(row => row.type === "火")).toBe(false);
  members[1] = members[5] = member("common");
  const uncovered = analyzeTeamHealth(snapshot, members).risks.find(row => row.type === "火");
  expect(uncovered.answer).toBeUndefined();
  expect(uncovered.resistTypes).toEqual(["水", "地", "龙"]);
});

test("counts seven equipped slots, zero cost, and unknown costs without treating a variable cost as free or expensive", () => {
  const members = team();
  members[0] = member("extra");
  members[0].skills.four.push("move", "random", "fire");
  members[1] = member("common", "random");
  members[2] = member("leaf", "fire");
  const { offense, slots } = analyzeTeamHealth(snapshot, members);
  expect(offense.magical.map(slot => slot.index)).toEqual([0, 1, 2]);
  expect(offense.highCost.map(slot => slot.index)).toEqual([3, 4, 5]);
  expect(slots[0].cheapest.cost).toBe(0);
  expect(slots[1].cheapest).toBeNull();
  expect(slots[2].cheapest.cost).toBe(0);
  expect(offense.blindSpots.map(row => row.type)).not.toContain("机械");
});

test("an incomplete team links to its original slot, then missing skills hold back only the attack conclusions", async () => {
  const members = team();
  const onEditMember = vi.fn();
  members[4] = null;
  members[1].needsRepair = true;
  const { rerender } = render(<TeamHealth members={members} snapshot={snapshot} onEditMember={onEditMember} />);
  expect(screen.getByText("已就位 4/6")).toBeVisible();
  expect(screen.queryByText("联防缺口")).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "编辑5号位" }));
  expect(onEditMember).toHaveBeenCalledWith(4);

  const full = team();
  full[1].skills.four[0] = null;
  rerender(<TeamHealth members={full} snapshot={snapshot} onEditMember={onEditMember} />);
  expect(screen.getByText("技能 3/4")).toBeVisible();
  expect(screen.getByRole("group", {name:"火系攻击 · 3 位被克制"})).toHaveTextContent("仅浪 ×0.5");
  expect(screen.queryByText(/物理 5 位/)).not.toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "编辑2号位 · 石" }));
  expect(onEditMember).toHaveBeenLastCalledWith(1);
});

test.each([["en", "Team check", "Switch-in risks"], ["ja", "チーム診断", "交代先の不足"]])(
  "renders localized checks in %s", (locale, name, heading) => {
    render(<LocaleProvider locale={locale}><TeamHealth members={team()} snapshot={snapshot} onEditMember={vi.fn()} /></LocaleProvider>);
    const panel = screen.getByRole("region", { name });
    expect(panel).toHaveTextContent(heading);
    expect(panel).not.toHaveTextContent(/换入|攻击技|成员|被克制|\{\w+\}/);
  },
);
