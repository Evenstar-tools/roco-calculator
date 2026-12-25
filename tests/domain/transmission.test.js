import { describe, expect, test } from "vitest";
import snapshot from "../../data/snapshots/current.json";
import { baseDrive, observedOrder, resolveAction, settleLayers, startRound, isSlotUsable, roundDriveTotal, slotDriveLayers, windStacksFromDrive } from "../../src/features/transmission/engine.js";

const named = (name) => snapshot.skills.find((skill) => skill.name === name);
const plain = "ABCD".split("").map((name) => ({ id: name, name, description: "" }));
const order = (result) => result.slots.map((skill) => skill.name).join("");

describe("传动公开示例逐项对照", () => {
  const cases = { "0000": "ABCD", "0001": "DBCA", "0010": "ABDC", "0100": "ACBD", "1000": "BACD", "0101": "DCBA", "1010": "BADC", "0011": "DBAC", "0110": "ADBC", "1100": "CABD", "1001": "DACB", "0111": "DABC", "1011": "DABC", "1101": "DABC", "1110": "DABC", "1111": "DABC" };
  for (const [mask, expected] of Object.entries(cases)) test(mask, () => expect(order(settleLayers(plain, [...mask].map(Number)))).toBe(expected));
  test("逐层携带剩余层数，不在新位置重复领取特性", () => {
    const slots = ["齿轮切开", "金属噪音", "啮合传递", "齿轮扭矩"].map(named);
    const result = startRound(slots, "向心力");
    expect(startRound(slots, "向心加速度")).toEqual(result);
    expect(result.sources.map((source) => source.total)).toEqual([2, 1, 1, 0]);
    expect(result.steps.map((step) => step.slots.map((skill) => skill.name))).toEqual([
      ["齿轮扭矩", "齿轮切开", "金属噪音", "啮合传递"],
      ["齿轮扭矩", "金属噪音", "齿轮切开", "啮合传递"],
    ]);
  });
});

test.each(snapshot.skills.filter((skill) => baseDrive(skill) > 0).map((skill) => [skill.name, skill]))("%s 的基础层数在回合开始触发", (_, skill) => {
  const result = startRound([skill, ...plain.slice(1)]);
  expect(result.steps).toHaveLength(baseDrive(skill));
  expect(result.slots[baseDrive(skill)]).toBe(skill);
});
test.each(["翼轴", "贪心算法"])("%s 只给初始1号位加层", (trait) => {
  expect(startRound(plain, trait).sources.map((source) => source.total)).toEqual([1, 0, 0, 0]);
});
test("连续回合重新计算特性与回环", () => {
  let slots = [named("械斗"), ...plain.slice(1)];
  for (let i = 0; i < 4; i += 1) slots = startRound(slots).slots;
  expect(slots[0].name).toBe("械斗");
});
test.each(["主轴", "锁芯"])("%s 固定，剩余槽位构成环", (name) => {
  const slots = [plain[0], named(name), plain[2], plain[3]];
  expect(settleLayers(slots, [1, 2, 0, 0]).slots).toEqual([plain[2], named(name), plain[0], plain[3]]);
  expect(() => observedOrder(slots, "2134")).toThrow("固定位置");
});
test("杠杆置换首尾相邻，并阻断固定槽冲突", () => {
  const slots = [named("杠杆置换"), ...plain.slice(1)];
  const result = resolveAction(slots, 0, "");
  expect(result.slots).toEqual([slots[0], slots[3], slots[2], slots[1]]);
  expect(result.steps).toEqual([{ slots: result.slots, keys: [0, 3, 2, 1], remaining: [0, 0, 0, 0] }]);
  slots[1] = named("主轴");
  const blocked = resolveAction(slots, 0, "");
  expect(blocked.issue).toContain("冲突");
  expect(blocked.slots).toBeUndefined();
  expect(blocked.steps).toBeUndefined();
});
test.each([
  ["", "power", ["power"], 0, [[1, 0, 2, 3]]],
  ["", "drive", ["drive"], 1, [[1, 0, 2, 3], [1, 2, 0, 3]]],
  ["有求必应", "power", ["power", "drive"], 1, [[1, 0, 2, 3], [1, 2, 0, 3]]],
  ["有求必应", "drive", ["drive", "power"], 1, [[1, 0, 2, 3], [1, 2, 0, 3]]],
  ["一意孤行", "power", ["power", "power"], 0, [[1, 0, 2, 3]]],
  ["一意孤行", "drive", ["drive", "drive"], 2, [[1, 0, 2, 3], [1, 2, 0, 3], [1, 2, 3, 0]]],
])("%s 轮班 %s 只追加层数，与基础传动合并一次结算", (trait, branch, branches, bonus, keys) => {
  const slots = Object.freeze([named("轮班"), ...plain.slice(1)]);
  const action = resolveAction(slots, 0, trait, branch);
  expect(action.executions.map((entry) => entry.branch)).toEqual(branches);
  expect(action.slots).toBe(slots);
  expect(action.steps).toEqual([]);
  expect(action.bonusLayers).toEqual([bonus, 0, 0, 0]);
  const result = startRound(action.slots, trait, action.bonusLayers);
  expect(result.steps.map((step) => step.keys)).toEqual(keys);
  expect(roundDriveTotal(result.sources)).toBe(1 + bonus);
  for (const step of result.steps) expect(step.slots).toEqual(step.keys.map((key) => slots[key]));
  expect(result.slots).toEqual(keys.at(-1).map((key) => slots[key]));
  // 额外层只用于此次结算，不改快照或延续到下一回合。
  expect(startRound(result.slots, trait).sources.map((source) => source.bonus)).toEqual([0, 0, 0, 0]);
  expect(baseDrive(slots[0])).toBe(1);
});

test("轮班与翼轴按同一轮初始位置加层，先移动再领特性会算错", () => {
  const slots = ["传感器", "加固", "轮班", "钢铁洪流"].map(named);
  const action = resolveAction(slots, 2, "翼轴", "drive");
  const result = startRound(action.slots, "翼轴", action.bonusLayers);
  expect(result.sources.map((source) => source.total)).toEqual([2, 0, 2, 2]);
  expect(result.steps.map((step) => step.keys)).toEqual([[3, 0, 1, 2], [2, 3, 0, 1]]);
  expect(result.slots.map((skill) => skill.name)).toEqual(["轮班", "钢铁洪流", "传感器", "加固"]);
});

test("相同技能 ID 的轮班只给选中实例加层，轨迹仍区分两张技能", () => {
  const shift = named("轮班");
  const slots = Object.freeze([shift, plain[1], plain[2], shift]);
  const action = resolveAction(slots, 3, "一意孤行", "drive");
  expect(action.bonusLayers).toEqual([0, 0, 0, 2]);
  const result = startRound(action.slots, "一意孤行", action.bonusLayers);
  expect(result.steps.map((step) => step.keys)).toEqual([[3, 0, 2, 1], [0, 3, 2, 1], [0, 2, 3, 1]]);
  expect(result.slots).toEqual([shift, plain[2], shift, plain[1]]);
});

test("轮班合并传动遵守固定槽，只有一个可动槽时没有位移", () => {
  const slots = [named("轮班"), named("主轴"), plain[2], named("锁芯")];
  const action = resolveAction(slots, 0, "一意孤行", "drive");
  const result = startRound(action.slots, "一意孤行", action.bonusLayers);
  expect(result.steps.map((step) => step.keys)).toEqual([[2, 1, 0, 3], [0, 1, 2, 3], [2, 1, 0, 3]]);
  const single = [named("轮班"), named("主轴"), named("锁芯"), named("主轴")];
  const singleAction = resolveAction(single, 0, "", "drive");
  const unchanged = startRound(singleAction.slots, "", singleAction.bonusLayers);
  expect(unchanged.steps.map((step) => step.keys)).toEqual([[0, 1, 2, 3], [0, 1, 2, 3]]);
  expect(unchanged.slots).toEqual(single);
});

test("待机和无位置行动返回空轨迹，不补做回合开始传动", () => {
  const slots = [named("械斗"), ...plain.slice(1)];
  for (const index of [-1, 0]) {
    const result = resolveAction(slots, index, "");
    expect(result.slots).toBe(slots);
    expect(result.steps).toEqual([]);
  }
});
test("未确认机制不返回伪造顺序", () => {
  expect(startRound(plain, "盲拧").slots).toBeUndefined();
  expect(startRound(plain, "翻垃圾桶").slots).toBeUndefined();
  expect(resolveAction([named("过山车"), ...plain.slice(1)], 0, "").slots).toBeUndefined();
  expect(observedOrder(plain, "2,4,1,3")).toEqual([plain[1], plain[3], plain[0], plain[2]]);
  for (const text of ["1111", "123", "1235", "abcd"]) expect(() => observedOrder(plain, text)).toThrow();
});

test.each(["借用", "取念", "复写"])("%s 身份未确定时不伪造回合结果", (name) => {
  expect(startRound([named(name), ...plain.slice(1)]).slots).toBeUndefined();
});
test.each(["镜像反射", "隐藏条款", "过山车"])("%s 不能以原技能排列冒充身份变化", (name) => {
  const result = resolveAction([named(name), ...plain.slice(1)], 0, "");
  expect(result.slots).toBeUndefined();
  expect(result.steps).toBeUndefined();
  expect(result.allowObserved).not.toBe(true);
});
test.each(["裁决", "滋养", "点燃", "净化", "夺目"])("%s 保留明确能力边界", (trait) => {
  expect(startRound(plain, trait).issue).toContain("替换或新增");
});

test.each([["正位宝剑", [0]], ["宝剑王牌", [0, 2]]])("%s引擎结算同样阻断非法槽位", (trait, allowed) => {
  plain.forEach((_, index) => expect(Boolean(resolveAction(plain, index, trait).issue)).toBe(!allowed.includes(index)));
  expect(resolveAction(plain, -1, trait).issue).toBeUndefined();
});


test("风速仪累计传动按 8 层换 1 层风起", () => {
  expect(windStacksFromDrive(0)).toBe(0);
  expect(windStacksFromDrive(7)).toBe(0);
  expect(windStacksFromDrive(8)).toBe(1);
  expect(windStacksFromDrive(17)).toBe(2);
});

test("号位传动层含特性追加", () => {
  const slots = [
    { id: "a", name: "A", description: "传动2" },
    { id: "b", name: "B", description: "传动1" },
    { id: "c", name: "C", description: "传动0" },
    { id: "d", name: "D", description: "传动3" },
  ];
  expect(slotDriveLayers(slots, "")).toEqual([2, 1, 0, 3]);
  expect(slotDriveLayers(slots, "向心力")).toEqual([3, 2, 0, 3]);
  expect(slotDriveLayers(slots, "翼轴")).toEqual([3, 1, 0, 3]);
  expect(roundDriveTotal([
    { own: 2, extra: 1 },
    { own: 1, extra: 0 },
    { own: 0, extra: 0 },
    { own: 3, extra: 0 },
  ])).toBe(7);
});

test("正位宝剑与宝剑王牌可用槽位", () => {
  expect([0, 1, 2, 3].map((i) => isSlotUsable("正位宝剑", i))).toEqual([true, false, false, false]);
  expect([0, 1, 2, 3].map((i) => isSlotUsable("宝剑王牌", i))).toEqual([true, false, true, false]);
  expect([0, 1, 2, 3].map((i) => isSlotUsable("风速仪", i))).toEqual([true, true, true, true]);
});
