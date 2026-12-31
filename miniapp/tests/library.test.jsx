import { createRequire } from "node:module";
import path from "node:path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import Taro from "@tarojs/taro";
import snapshot from "../src/data/bundled-runtime.js";
import { MINIAPP_VERSION } from "../src/version.js";
import { createCalculatorStore } from "../src/state/calculator-store.js";
import { createUndoHistory } from "../src/state/undo-history.js";
import { createConfigLibraryRepository, configPresetsBySpirit, MINIAPP_CONFIG_LIBRARY_KEY } from "../src/state/config-library.js";
import { createFavoritesRepository, MINIAPP_FAVORITES_KEY } from "../src/state/favorites.js";
import { createStorageAdapter } from "../src/services/storage-adapter.js";
import { openLibrary, openDamageExport, libraryConnection, closeLibrary } from "../src/services/library-bridge.js";
import { createInitialState } from "../src/shared/state/defaults.js";
import { getTraitView } from "../src/shared/domain/calculator-view-model.js";
import { canonicalTraitControlKey } from "../src/shared/state/trait-values.js";
import { captureDamageComparison } from "../src/shared/state/damage-comparison.js";
import { createSkillDamageRanking, filterSkillDamageRanking, getDamageComparisonSelection, getDamageComparisonTemplate,
  DAMAGE_COMPARISON_SCOPE } from "../src/shared/domain/skill-damage-ranking.js";
import LibraryPage from "../src/library/index.jsx";
import { activateEntry, bundled, exportLibrary, mergePreview, persistLibrary, previewLibrary, saveEntry, updateEntries } from "../src/library/model.js";
import { chooseJson, copyText, exportFile, fileSupport } from "../src/library/files.js";
import { buildDamageComparisonReport, damageComparisonMarkdown } from "../src/library/report.js";
import { damageComparisonXlsx } from "../src/library/xlsx.js";

vi.mock("@tarojs/components", async importOriginal => ({
  ...await importOriginal(),
  Text: ({ selectable, userSelect, ...props }) => <span {...props} />,
  Textarea: ({ maxlength, ...props }) => <textarea maxLength={maxlength} {...props} />,
}));
const native = createRequire(import.meta.url);
// 仅互读用例准备固定 Web 源码。独立的小程序 UI 检查不解出整份归档。
async function pinnedLibrary() {
  const { releaseSource } = await import("./release-source.js");
  return native(path.join(releaseSource.source, "src/state/favorite-config-library.js"));
}
const { unzipSync, strFromU8 } = native("fflate");
const spirit = name => snapshot.spirits.find(item => item.fullName === name);
const button = name => screen.getByRole("button", { name });
const click = name => fireEvent.click(button(name));
const type = (label, value) => fireEvent.input(screen.getByLabelText(label), { target: { value } });

function side(name, nature = "timid") {
  const spiritId = spirit(name).id;
  const skills = snapshot.learnsets.find(item => item.spiritId === spiritId).skillIds.slice(0, name === "彩虹独角兽" ? 7 : 4);
  return { ...createInitialState(snapshot).sides.attacker, spiritId, nature, skills: { single: skills[0], four: skills } };
}
function fixture() {
  const state = createInitialState(snapshot);
  state.sides.attacker = side("幻晶龙炎");
  state.sides.defender = side("寄远舟");
  const storage = createStorageAdapter(Taro);
  const favoritesRepository = createFavoritesRepository({ storage });
  const configLibraryRepository = createConfigLibraryRepository({ storage, favoritesRepository });
  const context = { snapshot, store: createCalculatorStore(snapshot, state), services: { favoritesRepository, configLibraryRepository },
    onLibraryChange: vi.fn(), favoriteIds: favoritesRepository.load(snapshot), configLibrary: configLibraryRepository.load(snapshot) };
  return { context, state, storage, configLibraryRepository, favoritesRepository,
    current: () => ({ configLibrary: configLibraryRepository.load(snapshot), favoriteIds: favoritesRepository.list() }) };
}

beforeEach(() => {
  Taro.removeStorageSync(MINIAPP_CONFIG_LIBRARY_KEY);
  Taro.removeStorageSync(MINIAPP_FAVORITES_KEY);
  Taro.navigateTo = vi.fn(async () => ({}));
  Taro.navigateBack = vi.fn(async () => ({}));
  Taro.setClipboardData = vi.fn(async () => ({}));
});
afterEach(() => {
  closeLibrary(libraryConnection());
  vi.restoreAllMocks();
  delete Taro.navigateTo;
  delete Taro.navigateBack;
  delete Taro.setClipboardData;
  delete Taro.confirmStorageSave;
});

test("固定 Web 配置库双向互读，四槽、七槽、特性和仅收藏保持独立", async () => {
  const web = await pinnedLibrary();
  const { current } = fixture();
  const actor = side("幻晶龙炎");
  const control = getTraitView(snapshot, spirit("幻晶龙炎"), "attacker").inputs[0];
  actor.traitValues[canonicalTraitControlKey(control)] = true;
  const entries = [actor, side("彩虹独角兽")].map(row => saveEntry(snapshot, row));
  const favoriteIds = [spirit("寄远舟").id];
  const source = updateEntries(current(), { upsert: entries, favoriteIds });
  const text = exportLibrary(snapshot, source);
  const parsed = web.parseFavoriteConfigLibrary(text, { snapshot });
  expect(parsed.entries).toEqual(entries);
  expect(parsed.entries[0].traitValues[canonicalTraitControlKey(control)]).toBe(true);
  expect(parsed.entries[1].skills).toHaveLength(7);
  expect(parsed.favoriteSpiritIds).toEqual(favoriteIds);
  const output = web.buildFavoriteConfigLibrary({ snapshot,
    favorites: favoriteIds.map(spiritId => ({ kind: "spirit", spiritId })),
    spiritConfigs: { configs: configPresetsBySpirit(entries) }, versions: createInitialState(snapshot).versions,
  });
  const preview = previewLibrary(snapshot, current(), JSON.stringify(output.library));
  expect(preview.added).toEqual(entries);
  expect(preview.favoritesAdded).toEqual(favoriteIds);
  expect(preview.issues).toEqual([]);
  expect(previewLibrary(snapshot, current(), exportLibrary(snapshot, { ...source, favoriteIds: [] })).favoritesAdded).toEqual([]);
  const legacy = JSON.stringify([{ kind: "spirit", spiritId: favoriteIds[0] },
    { state: { sides: { attacker: actor, defender: side("火羽", "unknown") } } }]);
  const oldWeb = web.parseFavoriteConfigLibrary(legacy, { snapshot });
  const oldMini = previewLibrary(snapshot, current(), legacy);
  expect(oldMini.added).toEqual(oldWeb.entries);
  expect(oldMini.favoritesAdded).toEqual(oldWeb.favoriteSpiritIds);
});

test("导入跳过异常、取最后有效配置、丢失技能清空对应槽，拒绝跨服", () => {
  const { current } = fixture();
  const entry = saveEntry(snapshot, side("彩虹独角兽"));
  const data = JSON.parse(exportLibrary(snapshot, updateEntries(current(), { upsert: [entry] })));
  const incoming = { ...entry, natureId: "bold", skills: [...entry.skills.slice(0, 3), "removed"], traitValues: { stale: true } };
  data.entries.push(incoming, { ...entry, natureId: "unknown" }, { ...entry, spiritId: "removed" });
  delete data.favoriteSpiritIds;
  const preview = previewLibrary(snapshot, current(), JSON.stringify(data));
  expect(preview.added).toEqual([{ ...entry, natureId: "bold", skills: [...entry.skills.slice(0, 3), null, null, null, null] }]);
  expect(preview.favoritesAdded).toEqual([entry.spiritId]);
  for (const hint of ["重复", "已跳过", "已清空", "特性", "7 个技能槽"]) expect(preview.issues.join(" ")).toContain(hint);
  expect(() => previewLibrary(snapshot, current(), JSON.stringify({ ...data, serverId: "global" }))).toThrow("国服");
  expect(() => previewLibrary(snapshot, current(), JSON.stringify({ ...data, favoriteSpiritIds: "all" }))).toThrow("收藏");
  expect(() => previewLibrary(snapshot, current(), JSON.stringify({ ...data, entries: Array(2001).fill(entry) }))).toThrow("2000");
  expect(current().configLibrary.entries).toEqual([]);
});

test("常用包签名只保留未手改的条目，覆盖前再次检查，收藏写入失败回滚", () => {
  const { context, current, configLibraryRepository: repo, favoritesRepository } = fixture();
  const entries = ["寄远舟", "幻晶龙炎"].map(name => saveEntry(snapshot, side(name)));
  const bundle = exportLibrary(snapshot, updateEntries(current(), { upsert: entries }));
  repo.commit(repo.preview(bundle, snapshot), snapshot);
  const manual = saveEntry(snapshot, side("寄远舟", "bold"));
  const saved = persistLibrary(context, current(), updateEntries(current(), { upsert: [manual] }));
  expect(bundled(saved.configLibrary, manual)).toBe(false);
  const imported = entries.map(entry => ({ ...entry, natureId: "calm" }));
  const incoming = exportLibrary(snapshot, updateEntries(current(), { upsert: imported, favoriteIds: [spirit("火羽").id] }));
  const preview = previewLibrary(snapshot, saved, incoming);
  expect(preview.conflicts.map(item => item.common)).toEqual([false, true]);
  const plan = mergePreview(saved, preview, [entries[1].spiritId]);
  expect(plan.configLibrary.entries.map(item => item.natureId)).toEqual(["bold", "calm"]);
  vi.spyOn(favoritesRepository, "replace").mockImplementationOnce(() => { throw new Error("存储已满"); });
  expect(() => persistLibrary(context, saved, plan)).toThrow("保留原配置");
  expect(current()).toEqual(saved);
  repo.saveAllocation(side("寄远舟", "shy"), snapshot);
  expect(() => persistLibrary(context, saved, plan)).toThrow("已变化");
  expect(current().configLibrary.entries.find(entry => entry.spiritId === manual.spiritId).natureId).toBe("shy");
});

test("预览后外部更改收藏或存档版本时不覆盖", () => {
  const { context, current, storage } = fixture();
  const base = current();
  const next = updateEntries(base, { upsert: [saveEntry(snapshot, side("寄远舟"))] });
  const other = [spirit("火羽").id];
  storage.set(MINIAPP_FAVORITES_KEY, other);
  expect(() => persistLibrary(context, base, next)).toThrow("已变化");
  expect(storage.get(MINIAPP_FAVORITES_KEY)).toEqual(other);
  storage.set(MINIAPP_FAVORITES_KEY, []);
  storage.set(MINIAPP_CONFIG_LIBRARY_KEY, { schemaVersion: 2, entries: [] });
  expect(() => persistLibrary(context, base, next)).toThrow("版本");
  expect(storage.get(MINIAPP_CONFIG_LIBRARY_KEY).schemaVersion).toBe(2);
});

test("旧收藏不再作为可代入的精灵，原 ID 仍随全部配置完整导出", async () => {
  const id = "spirit_preview_s5_boss-abu";
  Taro.setStorageSync(MINIAPP_FAVORITES_KEY, [id]);
  const { context, current } = fixture();
  await openLibrary(context);
  render(<LibraryPage />);
  expect(screen.queryByText("圣龙阿布")).toBeNull();
  expect(screen.getByText("仅有旧档，可导出")).toBeInTheDocument();
  click("保存左侧 · 出招幻晶龙炎");
  expect(button("全部 1 只")).toBeEnabled();
  expect(screen.queryByText("圣龙阿布")).toBeNull();
  click("导出");
  click("复制 JSON");
  await screen.findByText("已复制 JSON");
  expect(JSON.parse(Taro.setClipboardData.mock.calls[0][0].data).favoriteSpiritIds).toEqual([id]);
  expect(current().favoriteIds).toEqual([id]);
});

test("配置库只将精确本名置顶，保留同族匹配和筛选导出顺序", async () => {
  const ids = ["迪莫", "圣光迪莫", "火花"].map(name => spirit(name).id);
  Taro.setStorageSync(MINIAPP_FAVORITES_KEY, ids);
  const { context } = fixture();
  await openLibrary(context);
  render(<LibraryPage />);
  const visible = () => screen.getAllByRole("button", { name: /^查看.+配置$/ });
  type("筛选配置", "圣光");
  expect(visible()).toEqual([button("查看迪莫配置"), button("查看圣光迪莫配置")]);
  type("筛选配置", "圣光迪莫");
  expect(visible()).toEqual([button("查看圣光迪莫配置"), button("查看迪莫配置")]);
  click("导出");
  click("复制 JSON");
  await screen.findByText("已复制 JSON");
  expect(JSON.parse(Taro.setClipboardData.mock.calls[0][0].data).favoriteSpiritIds).toEqual(ids.slice(0, 2));
});

test("保存双方、收藏、筛选、导出返回保留选中、删除需确认且保留收藏", async () => {
  const { context, current } = fixture();
  await openLibrary(context);
  expect(Taro.navigateTo).toHaveBeenCalledWith({ url: "/library/index" });
  const page = render(<LibraryPage />);
  expect(screen.queryByLabelText("筛选配置")).toBeNull();
  expect(button("导入")).toBeEnabled();
  click("保存左侧 · 出招幻晶龙炎");
  click("常用");
  expect(screen.getByText("暂无常用配置")).toBeInTheDocument();
  expect(button("常用")).toHaveAttribute("aria-pressed", "true");
  expect(screen.queryByText("0 只")).toBeNull();
  click("查看全部");
  expect(button("查看幻晶龙炎配置")).toBeEnabled();
  click("保存右侧 · 目标寄远舟");
  const before = page.container.querySelector(".lib-message")?.textContent;
  const oldStar = button("收藏寄远舟");
  fireEvent.click(oldStar);
  expect(button("取消收藏寄远舟")).toBe(oldStar);
  expect(page.container.querySelector(".lib-message")?.textContent).toBe(before);
  expect(screen.queryByText("删除配置")).toBeNull();
  expect(context.onLibraryChange).toHaveBeenLastCalledWith(current());
  click("个人");
  expect(button("个人 2 只")).toHaveAttribute("aria-pressed", "true");
  type("筛选配置", "jyz");
  expect(button("个人 1 只")).toHaveAttribute("aria-pressed", "true");
  expect(button("个人 1 只")).toHaveTextContent("个人 1");
  click("查看寄远舟配置");
  click("导出");
  expect(screen.getByText("1 条配置 · 1 个收藏")).toBeInTheDocument();
  click("复制 JSON");
  await screen.findByText("已复制 JSON");
  const text = Taro.setClipboardData.mock.calls[0][0].data;
  const web = await pinnedLibrary();
  expect(web.parseFavoriteConfigLibrary(text, { snapshot }).entries).toEqual([saveEntry(snapshot, side("寄远舟"))]);
  Taro.setClipboardData.mockResolvedValueOnce({ errMsg: "setClipboardData:fail unsupported" });
  click("复制 JSON");
  await screen.findByText("复制失败，请长按下方文本");
  expect(screen.getByText(text)).toBeInTheDocument();
  expect(screen.queryByText("已复制 JSON")).toBeNull();
  click("返回配置库");
  expect(screen.getByLabelText("筛选配置")).toHaveValue("jyz");
  const modal = vi.spyOn(Taro, "showModal").mockResolvedValueOnce({ confirm: false });
  click("寄远舟配置操作");
  click("删除配置");
  await waitFor(() => expect(modal).toHaveBeenCalled());
  expect(current().configLibrary.entries).toHaveLength(2);
  click("删除配置");
  await screen.findByText("寄远舟配置已删除");
  expect(current().configLibrary.entries).toHaveLength(1);
  expect(current().favoriteIds).toEqual([spirit("寄远舟").id]);
  page.unmount();
  expect(libraryConnection()).toBeUndefined();
});

test("双方保存和收藏原位反馈自动收起，个人档写入失败可原卡重试", async () => {
  const { context } = fixture();
  await openLibrary(context);
  vi.useFakeTimers();
  try {
    const page = render(<LibraryPage />);
    Taro.confirmStorageSave = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(true);
    await act(async () => { click("保存左侧 · 出招幻晶龙炎"); });
    act(() => vi.advanceTimersByTime(2000));
    expect(button("重试保存左侧 · 出招幻晶龙炎")).toHaveTextContent("保存失败 · 重试");
    await act(async () => { click("重试保存左侧 · 出招幻晶龙炎"); });
    expect(Taro.confirmStorageSave).toHaveBeenLastCalledWith([MINIAPP_CONFIG_LIBRARY_KEY], true);
    expect(button("保存左侧 · 出招幻晶龙炎")).toHaveTextContent("已保存");
    await act(async () => { click("保存右侧 · 目标寄远舟"); });
    expect(button("保存右侧 · 目标寄远舟")).toHaveTextContent("已保存");
    await act(async () => { click("收藏幻晶龙炎"); });
    click("个人");
    expect(screen.getByText("已收藏")).toBeTruthy();
    expect(page.container.querySelector(".lib-message")).toBeNull();
    act(() => vi.advanceTimersByTime(2000));
    expect(page.container.querySelector('[role="status"]')).toBeNull();
    expect(button("取消收藏幻晶龙炎")).toBeEnabled();
    click("保存右侧 · 目标寄远舟");
    expect(button("保存右侧 · 目标寄远舟")).toHaveTextContent("已是最新");
  } finally { vi.useRealTimers(); }
});

test("星标不挤动列表，宿主写入失败在原行重试，删除另经对象菜单和确认", async () => {
  const { context, current } = fixture();
  await openLibrary(context);
  const page = render(<LibraryPage />);
  click("保存左侧 · 出招幻晶龙炎");
  expect(page.container.querySelector(".lib-message")).toBeNull();
  const star = button("收藏幻晶龙炎");
  click("展开幻晶龙炎详情");
  expect(page.container.querySelectorAll(".lib-stat-value")).toHaveLength(6);
  expect(button("查看幻晶龙炎配置")).toHaveAttribute("aria-expanded", "true");
  click("收起幻晶龙炎详情");
  expect(screen.queryByText("删除配置")).toBeNull();
  Taro.confirmStorageSave = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  fireEvent.click(star);
  await screen.findByText("保存失败");
  expect(button("取消收藏幻晶龙炎")).toBe(star);
  expect(page.container.querySelector(".lib-message")).toBeNull();
  click("重试");
  await screen.findByText("已收藏");
  expect(Taro.confirmStorageSave).toHaveBeenLastCalledWith([MINIAPP_FAVORITES_KEY], true);
  expect(screen.queryByText("删除配置")).toBeNull();
  click("幻晶龙炎配置操作");
  click("删除配置");
  await screen.findByText("幻晶龙炎配置已删除");
  expect(current().favoriteIds).toEqual([spirit("幻晶龙炎").id]);
});

test("粘贴预览不写库，单独选择冲突后导入并代入攻守两侧", async () => {
  const { context, current } = fixture();
  const changed = saveEntry(snapshot, side("幻晶龙炎", "bold"));
  const text = exportLibrary(snapshot, updateEntries(current(), { upsert: [changed] }));
  const history = createUndoHistory();
  const stop = context.store.subscribeApplication(history.syncApplication);
  history.record(context.store.getState(), { label: "换向" });
  context.store.dispatch({ type: "direction/activate", value: "reverse" });
  const before = context.store.getState();
  await openLibrary(context);
  render(<LibraryPage />);
  expect(button("保存右侧 · 出招寄远舟")).toBeEnabled();
  expect(screen.getAllByRole("button", { name: /^保存(左侧|右侧)/ })).toEqual([
    button("保存左侧 · 目标幻晶龙炎"), button("保存右侧 · 出招寄远舟"),
  ]);
  click("保存左侧 · 目标幻晶龙炎");
  click("导入");
  expect(button("预览导入")).toBeDisabled();
  type("配置库 JSON", "洛克对局码/S6/abc");
  expect(button("预览导入")).toBeDisabled();
  expect(screen.getByText("请粘贴配置库 JSON")).toBeInTheDocument();
  type("配置库 JSON", text);
  click("预览导入");
  expect(button("幻晶龙炎改用导入")).toHaveAttribute("aria-pressed", "false");
  expect(screen.queryByText("确认导入")).toBeNull();
  click("幻晶龙炎改用导入");
  expect(current().configLibrary.entries[0].natureId).toBe("timid");
  click("确认导入");
  expect(current().configLibrary.entries[0]).toEqual(changed);
  click("查看幻晶龙炎配置");
  click("代入右侧 · 出招");
  expect(context.store.getState().activeDirection).toBe("reverse");
  expect(context.store.getState().sides.defender).toMatchObject({ spiritId: changed.spiritId, nature: "bold" });
  expect(Taro.navigateBack).toHaveBeenCalledWith({ delta: 1 });
  expect(history.peekLabel()).toBe("代入");
  expect(history.undo().state).toBe(before);
  expect(history.peekLabel()).toBe("换向");
  stop();
  activateEntry(context, changed.spiritId, changed, "attacker");
  expect(context.store.getState().sides.attacker.nature).toBe("bold");
});

test("千岛没有原生文件目录时不探测文件接口，剪贴板仍可用，微信保留聊天文件选择", async () => {
  const canIUse = vi.fn(() => { throw new Error("EMP 未实现 canIUse"); });
  const getFileSystemManager = vi.fn(() => ({ readFile() {} }));
  const host = {
    canIUse, getFileSystemManager, chooseMessageFile() {},
    getClipboardData: async () => ({ data: "{}" }), setClipboardData: vi.fn(async () => ({})),
  };
  vi.stubGlobal("TARO_APP_TARGET", "qdmp");
  vi.stubGlobal("qd", undefined);
  try {
    const emp = await import("../src/library/files.js?emp");
    expect(emp.qdmp).toBe(true);
    expect(emp.fileSupport()).toEqual({});
    expect(emp.fileSupport({ ...host, env: { USER_DATA_PATH: "/fallback" } })).toEqual({});
    vi.stubGlobal("qd", host);
    expect(emp.fileSupport()).toEqual({});
    await expect(emp.exportFile(host, "save", "配置.json", "{}")).rejects.toThrow("请复制文本");
    expect(getFileSystemManager).not.toHaveBeenCalled();
    expect(canIUse).not.toHaveBeenCalled();
    expect(await emp.readClipboard()).toBe("{}");
    await emp.copyText("{}");
    expect(host.setClipboardData).toHaveBeenCalledOnce();
    vi.stubGlobal("qd", { ...host, env: { USER_DATA_PATH: "/local" } });
    expect(emp.fileSupport()).toEqual({ pick: true });
    expect(canIUse).not.toHaveBeenCalled();
  } finally { vi.unstubAllGlobals(); }
  expect(fileSupport({ ...host, canIUse: () => true })).toEqual({ pick: true });
});

test("宿主能力、读取 JSON、导出读回、用户取消和静默写错", async () => {
  const files = new Map([["selected", "{}"]]);
  const fs = {
    readFile: vi.fn(({ filePath, success }) => success({ data: files.get(filePath) })),
    writeFile: ({ filePath, data, success }) => { files.set(filePath, data); success({}); },
    unlink: ({ filePath, success }) => { files.delete(filePath); success({}); },
  };
  const host = {
    getFileSystemManager: () => fs, env: { USER_DATA_PATH: "/local" },
    chooseMessageFile: async () => ({ tempFiles: [{ path: "selected" }] }),
    saveFileToDisk: vi.fn(async () => ({})),
    shareFileMessage: vi.fn(async () => { throw { errMsg: "shareFileMessage:fail cancel" }; }),
    openDocument: vi.fn(async () => ({})),
  };
  expect(fileSupport({})).toEqual({});
  vi.useFakeTimers();
  try {
    const copy = expect(copyText("{}", { setClipboardData() {} })).rejects.toMatchObject({ errMsg: "timeout" });
    await vi.advanceTimersByTimeAsync(2400);
    await copy;
  } finally { vi.useRealTimers(); }
  expect(await chooseJson(host)).toBe("{}");
  expect((await exportFile(host, "save", "配置.json", "{}")).message).toBe("文件已保存");
  await expect(exportFile(host, "share", "配置.json", "{}")).rejects.toMatchObject({ errMsg: expect.stringContaining("cancel") });
  expect(files.size).toBe(1);
  fs.readFile.mockImplementationOnce(({ success }) => success({ data: "bad" }));
  await expect(exportFile(host, "save", "配置.json", "{}")).rejects.toThrow("读回不一致");
  expect(host.saveFileToDisk).toHaveBeenCalledTimes(1);
  const opened = await exportFile(host, "open", "承伤.xlsx", new Uint8Array([1, 2]).buffer);
  expect(host.openDocument).toHaveBeenCalledTimes(1);
  await opened.remove();
  expect(files.size).toBe(1);
});

test("反向承伤按完整筛选名单输出，保留名次、冻结和数字格式，未算完时禁导出", async () => {
  const state = createInitialState(snapshot);
  const actor = state.sides.defender;
  actor.spiritId = spirit("玳塔").id;
  const pool = snapshot.learnsets.find(item => item.spiritId === actor.spiritId).skillIds;
  const skill = snapshot.skills.find(item => item.name === "多维击打" && pool.includes(item.id));
  actor.skills = { single: skill.id, four: [skill.id, null, null, null] };
  state.calculationOptions.includeNegativeStatusSettlement = true;
  state.marks.attacker.negative = { id: "starfall", stacks: 19 };
  state.negativeStatuses.attacker.freeze = 3;
  const source = captureDamageComparison(state, "reverse");
  const args = { snapshot, ...source, selectedSkillIndex: 0, templateId: "standard-hp-v1", inheritTargetStatuses: true, scope: "all" };
  // 独立组件测试只计算真实形态子集，混入未命中的目标以检查筛选前的名次。
  const spirits = snapshot.spirits.filter((item, index) => index < 24 || item.fullName.includes("龙") ||
    [actor.spiritId, state.sides.attacker.spiritId].includes(item.id));
  const subset = { ...snapshot, spirits };
  const ranking = await createSkillDamageRanking({ ...args, snapshot: subset });
  const filter = { query: "龙", filter: [0, null], descending: true };
  const rows = filterSkillDamageRanking(ranking.rows, filter);
  const model = { ...args, ...filter, ranking, rows, selection: getDamageComparisonSelection(snapshot, state, "reverse", 0),
    template: getDamageComparisonTemplate(state, "reverse", args.templateId),
    scopeDescription: DAMAGE_COMPARISON_SCOPE + " · 星陨 19 层 · 冻结 3 层", limit: 5 };
  expect(rows.length).toBeGreaterThan(model.limit);
  expect(rows.length).toBeLessThan(ranking.rows.length);
  expect(model.selection.selected.skill.name).toBe("多维击打");
  expect(rows.some(row => row.freezeLethal)).toBe(true);
  const report = buildDamageComparisonReport(snapshot, source, model);
  const summary = Object.fromEntries(report.metadata);
  expect(summary["版本／时间"]).toContain(
    `小程序 ${MINIAPP_VERSION} · ${snapshot.meta.seasonId} 图鉴 ${snapshot.meta.catalogVersion} · 基础规则 ${snapshot.meta.rulesVersion}`,
  );
  expect(summary["特性／条件"]).toContain("敌方星陨印记 19");
  expect(summary["技能"]).toContain("连击 20");
  expect(summary["计算口径"]).toContain("已有冻结 3 层");
  expect(report.rows.map(row => row[0])).toEqual(rows.map(row => row.rank));
  expect(report.rows.map(row => row[1])).toEqual(rows.map(row => row.spirit.fullName));
  expect(report.rows.map(row => row[5])).toEqual(rows.map(row => row.percent / 100));
  expect(report.rows.map(row => row[10])).toEqual(rows.map(row => row.freezePercent / 100));
  const noMarks = await createSkillDamageRanking({ ...args, snapshot: subset, inheritTargetStatuses: false });
  const plain = buildDamageComparisonReport(snapshot, source, {
    ...model, inheritTargetStatuses: false, scopeDescription: DAMAGE_COMPARISON_SCOPE,
    ranking: noMarks, rows: filterSkillDamageRanking(noMarks.rows, filter),
  });
  expect(Object.fromEntries(plain.metadata)["特性／条件"]).toContain("敌方星陨印记 0");
  expect(Object.fromEntries(plain.metadata)["技能"]).toMatch(/连击 1$/);
  expect(plain.rows.every(row => row[10] === 0)).toBe(true);
  const text = damageComparisonMarkdown(report);
  expect(text).toContain(rows.at(-1).spirit.fullName);
  const xlsx = unzipSync(new Uint8Array(damageComparisonXlsx(report)));
  const sheet = strFromU8(xlsx["xl/worksheets/sheet1.xml"]);
  expect(sheet).toContain(rows.at(-1).spirit.fullName);
  expect(sheet).toContain('r="K15" s="3"');
  expect(sheet).not.toContain("<f>");
  for (const invalid of [{ loading: true }, { rows: [] }, { error: "失败" }, { ranking: { issue: "无直接伤害" } }]) {
    expect(await openDamageExport({ snapshot, source, model: { ...model, ...invalid } })).toBe(false);
  }
  expect(Taro.navigateTo).not.toHaveBeenCalled();
  await openDamageExport({ snapshot, source, model });
  render(<LibraryPage />);
  expect(screen.getByText("当前筛选共 " + rows.length + " 个形态")).toBeInTheDocument();
  click("复制 Markdown");
  await screen.findByText("已复制 Markdown");
  expect(Taro.setClipboardData.mock.calls[0][0].data).toContain(rows.at(-1).spirit.fullName);
  expect(screen.queryByText("打开 Excel")).toBeNull();
});
