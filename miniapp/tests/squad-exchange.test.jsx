import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import Taro from "@tarojs/taro";
import game from "../../tests/fixtures/qiandao-lineup.json";
import official from "../../tests/fixtures/game-lineup-share.txt?raw";
import snapshot from "../src/data/bundled-runtime.js";
import Exchange from "../src/squad/exchange/index.jsx";
import SquadPage from "../src/squad/index.jsx";
import { openSquad } from "../src/services/squad-bridge.js";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import { decodeLineupCode, encodeLineupCode, lineupUrl, recommendLineupIvs } from "../src/squad/lineup.js";
import { pickMember, readCode, writeCode } from "../src/squad/model.js";

vi.mock("@tarojs/components", async importOriginal => ({
  ...await importOriginal(),
  Text: ({ selectable, userSelect, ...props }) => <span {...props} />,
  Textarea: ({ maxlength, ...props }) => <textarea maxLength={maxlength} {...props} />,
  Input: ({ maxlength, ...props }) => <input maxLength={maxlength} {...props} />,
}));

const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
const field = () => screen.getByLabelText("阵容码或分享链接");
const type = (element, value) => fireEvent.input(element, { target: { value } });
const original = readCode(game.code, snapshot);
const raw = decodeLineupCode(official);
const noIvs = member => ({ ...member, talents: [null, null, null] });
const mixed = encodeLineupCode({ ...raw, magicId: 104018, mode: 37, members: [
  noIvs(raw.members[1]), raw.members[0], decodeLineupCode(game.code).members[0], noIvs(raw.members[2]),
] });

function mount(team = original, value = "", save = true) {
  const addTeam = vi.fn();
  const update = vi.fn(() => save);
  function Page() {
    const [code, setCode] = useState(value);
    const [error, setError] = useState("");
    const [current, setTeam] = useState(team);
    const attempt = fn => { try { fn(); } catch (e) { setError(e.message); } };
    return <>{error && <div role="alert">{error}</div>}
      <Exchange {...{ code, setCode, setError, snapshot, attempt, addTeam }} team={current}
        onUpdateTeam={next => { if (!update(next)) return false; setTeam(next); return true; }} /></>;
  }
  const view = render(<Page />);
  return { ...view, addTeam, update };
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

test("真实队伍入口在确认前不写入，另存后修改魔法并重开，原队与未识别个体保持不变", async () => {
  const key = "rock-calculator.miniapp.squad.v1.cn.S6";
  const storage = () => JSON.parse(Taro.getStorageSync(key));
  const initial = { teams: [original], active: 0 };
  const ctx = { snapshot, store: createCalculatorStore(snapshot),
    teamAnalysisMembers: original.members.map(m => m?.spiritId), onTeamAnalysisMembersChange: vi.fn(ids => ids) };
  Taro.navigateTo = vi.fn().mockResolvedValue({});
  Taro.setClipboardData = vi.fn().mockResolvedValue({});
  Taro.setStorageSync(key, JSON.stringify(initial));
  try {
    await openSquad(ctx);
    const page = render(<SquadPage />);
    click("阵容码");
    type(field(), lineupUrl(mixed, "第二队"));
    click("预览阵容");
    expect(storage()).toEqual(initial);
    click("确认并新建队伍");
    expect(storage().active).toBe(1);
    expect(storage().teams[0]).toEqual(original);
    expect(storage().teams[1].name).toBe("第二队");
    click("阵容码");
    const magic = screen.getByLabelText("共鸣魔法");
    const spell = Array.from(magic.options).find(o => o.text === "闪焰爆发");
    fireEvent.change(magic, { target: { value: spell.value } });
    click("复制阵容码");
    expect(await screen.findByText("阵容码已复制")).toBeVisible();
    const saved = storage().teams[1];
    expect(saved.lineup).toMatchObject({ mode: 37, magicId: 104003, magicSelection: "manual" });
    expect(saved.members).toEqual(readCode(mixed, snapshot).members);
    expect(Taro.setClipboardData.mock.lastCall[0].data).toBe(writeCode(saved, snapshot));
    page.unmount();
    await openSquad({ ...ctx, teamAnalysisMembers: ctx.onTeamAnalysisMembersChange.mock.lastCall[0] });
    render(<SquadPage />);
    click("阵容码");
    expect(screen.getByLabelText("共鸣魔法").selectedOptions[0].text).toBe("闪焰爆发");
  } finally {
    delete Taro.navigateTo;
    delete Taro.setClipboardData;
    Taro.removeStorageSync(key);
  }
});

test("预览不落盘，改码重置选择，缺失项按位推荐，保留未知字段、配招和原始位置", () => {
  const code = lineupUrl(mixed, "同队测试");
  const { addTeam, update } = mount(original, code);
  click("预览阵容");
  expect(screen.getByText("4 只精灵 · 16 招")).toBeVisible();
  expect(screen.getByText(/个体待确认/)).toBeVisible();
  expect(screen.getByText(/原码个体/)).toBeVisible();
  expect(screen.getAllByRole("button", { name: "采用推荐" })).toHaveLength(2);
  click("缺失项全选");
  expect(addTeam).not.toHaveBeenCalled();
  click("修改阵容码");
  expect(field()).toHaveValue(code);
  click("预览阵容");
  fireEvent.click(screen.getAllByRole("button", { name: "采用推荐" })[0]);
  const name = screen.getByLabelText("新队伍名称");
  expect(name).toHaveValue("同队测试");
  type(name, " ");
  expect(button("确认并新建队伍")).toBeDisabled();
  type(name, "  训练队  ");
  click("确认并新建队伍");
  expect(update).not.toHaveBeenCalled();
  expect(addTeam).toHaveBeenCalledTimes(1);
  const saved = addTeam.mock.calls[0][0];
  const draft = readCode(code, snapshot);
  expect(saved.name).toBe("训练队");
  expect(saved.members[0].ivsPending).toBe(false);
  expect(saved.members[0].displayIvs).toEqual(recommendLineupIvs(draft.members[0], snapshot).values);
  expect(saved.members.slice(1)).toEqual(draft.members.slice(1));
  const result = decodeLineupCode(writeCode(saved, snapshot));
  expect(result.members[0].talents.filter(Boolean)).toHaveLength(3);
  expect(result.members.slice(1)).toEqual(decodeLineupCode(mixed).members.slice(1));
  expect(result).toMatchObject({ mode: 37, magicId: 104018 });
});

test("同精灵同性格才推荐预设，未知或已编辑个体不推荐", () => {
  const [a, b, c] = readCode(mixed, snapshot).members;
  const preset = snapshot.pvpPresets[a.spiritId];
  const match = { ...a, natureId: preset.natureId };
  expect(recommendLineupIvs(match, snapshot)).toEqual({ values: preset.displayIvs, reason: "同精灵同性格预设" });
  expect(recommendLineupIvs({ ...match, natureId: "neutral" }, snapshot).reason).toBe("性格与配招");
  expect(recommendLineupIvs({ ...match, displayIvs: preset.displayIvs }, snapshot)).toBeNull();
  expect(recommendLineupIvs(b, snapshot)).toBeNull();
  expect(recommendLineupIvs(c, snapshot)).toBeNull();
});

test("旧分享内容、仿冒链接、混码、无主技能或坏码均不进入保存", () => {
  const { addTeam, update } = mount();
  const url = lineupUrl(mixed, "队");
  const missing = encodeLineupCode({ ...raw, members: [{ ...raw.members[0], spriteId: null }, raw.members[1]] });
  for (const [value, error, wrongType] of [
    ['{"format":"rock-calculator.favorite-config-library"}', /配置库 → 导入/, true],
    ["https://rococalc.top/#v4.payload", /请粘贴游戏或千岛阵容码/, true],
    ["/pages/index/index?share=abc", /请粘贴游戏或千岛阵容码/, true],
    ["洛克对局码/S6/eyJ2IjoxfQ", /请粘贴游戏或千岛阵容码/, true],
    [url.replace(".com/", ".com.example/"), /官方阵容链接/],
    [url + "\n" + game.code, /多个阵容码/],
    [url + "&shareData=" + game.code, /多个阵容码/],
    [missing, /缺少精灵/],
    [game.code.slice(0, -1), /不完整/],
  ]) {
    type(field(), value);
    if (wrongType) {
      expect(button("预览阵容")).toBeDisabled();
      expect(() => decodeLineupCode(value)).toThrow(error);
    }
    else click("预览阵容");
    expect(screen.getByRole("alert")).toHaveTextContent(error);
    expect(field()).toHaveValue(value);
  }
  type(field(), official);
  click("预览阵容");
  expect(screen.getByText("6 只精灵 · 24 招")).toBeVisible();
  expect(addTeam).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

test("微信扫码支持相册，取消、其他二维码和过期返回不改草稿，成功仅预览", async () => {
  const wx = { scanCode: vi.fn(), getClipboardData: vi.fn().mockResolvedValue({ data: official }) };
  vi.stubGlobal("wx", wx);
  const { addTeam } = mount(original, "草稿");
  const scan = () => { click("扫码 / 相册"); return wx.scanCode.mock.lastCall[0]; };
  const first = scan();
  expect(first).toMatchObject({ onlyFromCamera: false, scanType: ["qrCode"] });
  await act(async () => first.fail({ errMsg: "scanCode:fail cancel" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(field()).toHaveValue("草稿");
  const second = scan();
  await act(async () => second.success({ result: "https://example.org/abc" }));
  expect(field()).toHaveValue("草稿");
  const third = scan();
  type(field(), "手改");
  await act(async () => third.success({ result: game.code }));
  expect(field()).toHaveValue("手改");
  const fourth = scan();
  await act(async () => fourth.success({ result: lineupUrl(mixed, "测试") }));
  expect(screen.getByLabelText("新队伍名称")).toHaveValue("测试");
  click("修改阵容码");
  click("粘贴");
  expect(await screen.findByText("6 只精灵 · 24 招")).toBeVisible();
  expect(addTeam).not.toHaveBeenCalled();
});

test("千岛只调用已支持的扫码能力，禁用时仍可手动贴码", async () => {
  vi.stubGlobal("TARO_APP_TARGET", "qdmp");
  const qd = { canIUse: vi.fn(() => false), scanCode: vi.fn().mockResolvedValue({ result: game.code }) };
  vi.stubGlobal("qd", qd);
  const page = mount();
  expect(screen.queryByText("扫码")).toBeNull();
  expect(field()).toBeVisible();
  page.unmount();
  qd.canIUse.mockReturnValue(true);
  const { addTeam } = mount();
  expect(qd.scanCode).not.toHaveBeenCalled();
  click("扫码");
  expect(await screen.findByText("6 只精灵 · 24 招")).toBeVisible();
  expect(qd.scanCode).toHaveBeenCalledWith({ scanType: ["qrCode"] });
  expect(addTeam).not.toHaveBeenCalled();
});

test("复制官方链接及阵容码，保留原模式与变体，主动调整后写回全队并可原码往返", async () => {
  const setClipboardData = vi.fn().mockResolvedValue({});
  vi.stubGlobal("wx", { setClipboardData });
  const team = readCode(lineupUrl(mixed, "队 & 名"), snapshot);
  team.lineup.future = "原有配置";
  const { update } = mount(team);
  click("复制官方链接");
  expect(await screen.findByText("官方链接已复制")).toBeVisible();
  expect(setClipboardData.mock.calls[0][0].data).toBe(lineupUrl(mixed, team.name));
  expect(update).not.toHaveBeenCalled();
  const choose = (label, text) => {
    const select = screen.getByLabelText(label);
    fireEvent.change(select, { target: { value: Array.from(select.options).find(o => o.text === text).value } });
  };
  choose("编队模式", "PVP");
  choose("共鸣魔法", "无共鸣魔法");
  expect(screen.queryByText("官方链接已复制")).toBeNull();
  click("复制阵容码");
  expect(await screen.findByText("阵容码已复制")).toBeVisible();
  const next = { ...team, lineup: { ...team.lineup, mode: 5, magicId: null, magicSelection: "manual" } };
  expect(update).toHaveBeenCalledWith(next);
  expect(setClipboardData.mock.lastCall[0].data).toBe(writeCode(next, snapshot));
  expect(decodeLineupCode(setClipboardData.mock.lastCall[0].data).members).toEqual(decodeLineupCode(mixed).members);
  choose("共鸣魔法", "自动 · 进化之力");
  click("复制官方链接");
  expect(await screen.findByText("官方链接已复制")).toBeVisible();
  expect(update.mock.lastCall[0].lineup).toMatchObject({ magicId: 104007, magicSelection: "auto" });
  expect(decodeLineupCode(setClipboardData.mock.lastCall[0].data).magicId).toBe(104007);
});

test("写设置失败、超四招和未映射技能均不复制，不改原队", () => {
  const setClipboardData = vi.fn();
  vi.stubGlobal("wx", { setClipboardData });
  const page = mount(original, "", false);
  fireEvent.change(screen.getByLabelText("共鸣魔法"), { target: { value: "1" } });
  click("复制官方链接");
  expect(screen.getByRole("alert")).toHaveTextContent("分享设置未保存");
  page.unmount();
  for (const name of ["圣光迪莫", "彩虹独角兽"]) {
    const pet = pickMember({ snapshot }, snapshot.spirits.find(s => s.fullName === name).id);
    const prior = structuredClone(pet);
    const next = mount({ ...original, members: [pet, ...original.members.slice(1)] });
    click("复制阵容码");
    expect(screen.getByRole("alert")).toHaveTextContent(/愿力冲击|超过四个技能/);
    expect(pet).toEqual(prior);
    next.unmount();
  }
  expect(setClipboardData).not.toHaveBeenCalled();
});

test("剪贴板拒绝或无回调均提供完整可选文字", async () => {
  const setClipboardData = vi.fn().mockRejectedValueOnce({ errMsg: "fail" });
  vi.stubGlobal("wx", { setClipboardData });
  mount();
  click("复制阵容码");
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("请长按"));
  expect(screen.getByText(game.code)).toBeVisible();
  vi.useFakeTimers();
  click("复制官方链接");
  await act(async () => vi.advanceTimersByTimeAsync(2500));
  expect(screen.getByRole("status")).toHaveTextContent("请长按");
  expect(screen.getByText(lineupUrl(game.code, original.name))).toBeVisible();
});
