import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createHash } from "node:crypto";
import { StrictMode } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  __getShareMessage,
  __setRouterParams,
  __showPage,
} from "@tarojs/taro";
import Taro from "@tarojs/taro";
import IndexPage, {
  COMMON_SPIRIT_CONFIG_BUNDLE_ID,
  createDefaultServices,
} from "../src/pages/index/index.jsx";
import { encodeSharePayload } from "../src/share/payload.js";
import { createInitialState } from "../src/shared/state/defaults.js";
import { createRuntimeConfig } from "../src/config/runtime.js";
import { publicSpiritImageUrl } from "../src/data/public-asset-urls.js";
import { createCalculationView } from "../src/view-models/calculation.js";
import { damagePresentation } from "../src/view-models/result-presentation.js";
import { CLASSIC_CALCULATOR_COLORS_STORAGE_KEY, SEASON_THEME_LAST_RANDOM_STORAGE_KEY, SEASON_THEME_STORAGE_KEY } from "../src/state/season-theme.js";

function createSnapshot() {
  return {
    meta: {
      bwikiRevision: 41360,
      id: "data-v1",
      rulesVersion: "rules-v1",
      seasonId: "S3季中",
    },
    spirits: [
      {
        id: "spirit-a",
        fullName: "音速犬",
        raceStats: {
          hp: 120,
          magicalAttack: 95,
          magicalDefense: 100,
          physicalAttack: 125,
          physicalDefense: 105,
          speed: 110,
        },
        types: ["火"],
      },
      {
        id: "spirit-b",
        fullName: "水灵",
        raceStats: {
          hp: 130,
          magicalAttack: 120,
          magicalDefense: 110,
          physicalAttack: 90,
          physicalDefense: 115,
          speed: 95,
        },
        types: ["水"],
      },
    ],
    skills: [
      { id: "skill-a", name: "火焰冲锋" },
      { id: "skill-b", name: "气泡" },
      { id: "skill-c", name: "防御" },
      { id: "skill-d", name: "闪光" },
    ],
  };
}

function createServices(load) {
  return {
    dataService: {
      load,
    },
  };
}

function createUserSettingServices({
  load = async () => ({ snapshot: createSnapshot() }),
  persistedState,
  favoriteIds = [],
  memoryEnabled = true,
  negativeStatusEnabled = false,
} = {}) {
  const persistence = {
    clear: vi.fn(),
    getMemoryEnabled: vi.fn(() => memoryEnabled),
    getNegativeStatusEnabled: vi.fn(() => negativeStatusEnabled),
    setNegativeStatusEnabled: vi.fn((value) => { negativeStatusEnabled = value; return value; }),
    load: vi.fn(() => persistedState),
    save: vi.fn(),
    setMemoryEnabled: vi.fn((value) => {
      memoryEnabled = value;
      return value;
    }),
  };
  const favoritesRepository = {
    clear: vi.fn(() => []),
    load: vi.fn(() => favoriteIds),
    toggle: vi.fn((spiritId) =>
      favoriteIds.includes(spiritId)
        ? favoriteIds.filter((id) => id !== spiritId)
        : [...favoriteIds, spiritId],
    ),
  };
  const dataService = {
    clearCache: vi.fn(),
    load: vi.fn(load),
  };
  return {
    dataService,
    favoritesRepository,
    persistence,
  };
}

function createStorageTaro(overrides = {}) {
  const values = new Map();
  return {
    getStorageSync: vi.fn((key) => values.get(key)),
    setStorageSync: vi.fn((key, value) => values.set(key, value)),
    removeStorageSync: vi.fn((key) => values.delete(key)),
    ...overrides,
  };
}

describe("IndexPage", () => {
  test("底栏实际高度变化同步到页面占位，不回写底栏自身最小高度", async () => {
    let resultHeight = 216;
    const originalBounds = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function () {
      return this.classList.contains("result-bar") ? { height: resultHeight } : originalBounds.call(this);
    });
    const view = render(<IndexPage services={createUserSettingServices()} />);
    await screen.findByLabelText("攻击方配置");
    const page = view.container.querySelector(".page");
    await waitFor(() => expect(page.style.getPropertyValue("--result-bar-space")).toBe("216px"));
    expect(page.style.getPropertyValue("--result-bar-height")).toBe("");
    resultHeight = 260;
    fireEvent.click(screen.getByRole("button", { name: "四技能模式" }));
    await waitFor(() => expect(page.style.getPropertyValue("--result-bar-space")).toBe("260px"));
  });

  test("经典配色默认关闭且独立记忆，切换赛季不改变背景、页头和计算配置", async () => {
    const services = createUserSettingServices();
    const first = render(<IndexPage services={services} />);
    await screen.findByLabelText("攻击方配置");
    fireEvent.click(screen.getByRole("button", { name: "四技能模式" }));
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    const toggle = screen.getByRole("switch", { name: "计算界面保持经典配色" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    expect(first.container.querySelector(".page")).not.toHaveClass("page--classic-calculator-colors");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(first.container.querySelector(".page")).toHaveClass("page--classic-calculator-colors");
    fireEvent.change(screen.getByRole("combobox", { name: "赛季主题" }), { target: { value: "2" } });
    expect(first.container.querySelector(".page")).toHaveClass("page--season-s3", "page--classic-calculator-colors");
    expect(first.container.querySelector(".season-sky")).toHaveClass("season-sky--s3");
    expect(first.container.querySelector(".app-header__title")).toHaveTextContent("S6");
    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));
    expect(screen.getByRole("button", { name: "四技能模式" })).toHaveAttribute("aria-pressed", "true");
    first.unmount();
    const second = render(<IndexPage services={services} />);
    await screen.findByLabelText("攻击方配置");
    expect(second.container.querySelector(".page")).toHaveClass("page--season-s3", "page--classic-calculator-colors");
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    const restored = screen.getByRole("switch", { name: "计算界面保持经典配色" });
    expect(restored).toHaveAttribute("aria-checked", "true");
    fireEvent.click(restored);
    expect(second.container.querySelector(".page")).toHaveClass("page--season-s3");
    expect(second.container.querySelector(".page")).not.toHaveClass("page--classic-calculator-colors");
  });

  test("random switch fixes the current season when disabled and never repeats the previous entry", async () => {
    Taro.setStorageSync(SEASON_THEME_STORAGE_KEY, "random");
    const random = vi.spyOn(Math, "random").mockReturnValue(0.4);
    const services = createUserSettingServices();
    const first = render(<IndexPage services={services} />);
    await screen.findByLabelText("攻击方配置");
    expect(first.container.querySelector(".page")).toHaveClass("page--season-s3");
    random.mockReturnValue(0);
    first.rerender(<IndexPage services={services} />);
    expect(first.container.querySelector(".page")).toHaveClass("page--season-s3");
    fireEvent.click(screen.getByRole("button", { name: "四技能模式" }));
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    expect(first.container.querySelector(".page")).toHaveClass("page--season-s3");
    fireEvent.click(screen.getByRole("button", { name: "每次进入随机主题" }));
    expect(first.container.querySelector(".page")).toHaveClass("page--season-s3");
    expect(Taro.getStorageSync(SEASON_THEME_STORAGE_KEY)).toBe("s3");
    expect(screen.getByRole("button", { name: "每次进入随机主题" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "每次进入随机主题" }));
    expect(first.container.querySelector(".page")).toHaveClass("page--season-s1");
    expect(Taro.getStorageSync(SEASON_THEME_STORAGE_KEY)).toBe("random");
    fireEvent.change(screen.getByRole("combobox", { name: "赛季主题" }), { target: { value: "1" } });
    expect(Taro.getStorageSync(SEASON_THEME_STORAGE_KEY)).toBe("s1");
    expect(first.container.querySelector(".page")).toHaveClass("page--season-s1");
    expect(screen.getByRole("button", { name: "每次进入随机主题" })).toHaveAttribute("aria-pressed", "false");
    random.mockReturnValue(0.1);
    fireEvent.click(screen.getByRole("button", { name: "每次进入随机主题" }));
    expect(first.container.querySelector(".page")).toHaveClass("page--season-s2");
    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));
    expect(screen.getByRole("button", { name: "四技能模式" })).toHaveAttribute("aria-pressed", "true");
    expect(first.container.querySelector(".app-header__title")).toHaveTextContent("S6");
    first.unmount();
    random.mockReturnValue(0);
    const second = render(<IndexPage services={services} />);
    await screen.findByLabelText("攻击方配置");
    expect(second.container.querySelector(".page")).toHaveClass("page--season-s1");
    expect(Taro.getStorageSync(SEASON_THEME_STORAGE_KEY)).toBe("random");
    second.unmount();
    const third = render(<IndexPage services={services} />);
    await screen.findByLabelText("攻击方配置");
    expect(third.container.querySelector(".page")).toHaveClass("page--season-s2");
  });

  test("StrictMode commits the actual random theme after initialization without advancing history early", async () => {
    Taro.setStorageSync(SEASON_THEME_STORAGE_KEY, "random");
    Taro.setStorageSync(SEASON_THEME_LAST_RANDOM_STORAGE_KEY, "s1");
    const observedHistory = [];
    vi.spyOn(Math, "random").mockImplementation(() => {
      observedHistory.push(Taro.getStorageSync(SEASON_THEME_LAST_RANDOM_STORAGE_KEY));
      return 0;
    });
    const writes = vi.spyOn(Taro, "setStorageSync");
    const view = render(<StrictMode><IndexPage services={createUserSettingServices()} /></StrictMode>);
    await screen.findByLabelText("攻击方配置");
    expect(observedHistory.length).toBeGreaterThan(0);
    expect(observedHistory.slice(0, 2).every((id) => id === "s1")).toBe(true);
    expect(view.container.querySelector(".page")).toHaveClass("page--season-s2");
    expect(Taro.getStorageSync(SEASON_THEME_LAST_RANDOM_STORAGE_KEY)).toBe("s2");
    expect(writes.mock.calls.filter(([key]) => key === SEASON_THEME_LAST_RANDOM_STORAGE_KEY)
      .every(([, id]) => id === "s2")).toBe(true);
  });

  test("first native page show does not draw twice, foreground visits avoid repeats and a fixed theme stays fixed", async () => {
    Taro.setStorageSync(SEASON_THEME_STORAGE_KEY, "random");
    const random = vi.spyOn(Math, "random").mockReturnValue(0.4);
    const view = render(<IndexPage services={createUserSettingServices()} />);
    await screen.findByLabelText("攻击方配置");
    expect(view.container.querySelector(".page")).toHaveClass("page--season-s3");
    random.mockReturnValue(0);
    act(() => __showPage());
    expect(view.container.querySelector(".page")).toHaveClass("page--season-s3");
    act(() => __showPage());
    expect(view.container.querySelector(".page")).toHaveClass("page--season-s1");
    expect(Taro.getStorageSync(SEASON_THEME_LAST_RANDOM_STORAGE_KEY)).toBe("s1");
    act(() => __showPage());
    expect(view.container.querySelector(".page")).toHaveClass("page--season-s2");
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    fireEvent.click(screen.getByRole("button", { name: "每次进入随机主题" }));
    act(() => __showPage());
    expect(view.container.querySelector(".page")).toHaveClass("page--season-s2");
    expect(Taro.getStorageSync(SEASON_THEME_STORAGE_KEY)).toBe("s2");
    expect(screen.getByRole("button", { name: "每次进入随机主题" })).toHaveAttribute("aria-pressed", "false");
  });

  test("本场试算和撤回不改个人配置，显式保存后重开仍可使用", async () => {
    const snapshot = createSnapshot();
    const services = createDefaultServices({ bundledData: snapshot, taro: createStorageTaro() });
    services.persistence.setQuickUndoEnabled(true);
    services.persistence.setDamageComparisonEnabled(true);
    services.configLibraryRepository.saveAllocation(createInitialState(snapshot).sides.attacker, snapshot);
    services.favoritesRepository.replace(["spirit-a"]);
    const first = render(<IndexPage services={services} />);
    fireEvent.click(await screen.findByRole("button", { name: "打开攻击方详细参数" }));
    expect(services.configLibraryRepository.load(snapshot).entries[0]).toMatchObject({ spiritId: "spirit-a", natureId: "neutral" });
    fireEvent.click(screen.getByRole("button", { name: "快捷调整" }));
    fireEvent.click(screen.getByRole("button", { name: "攻击方速度正面性格" }));
    fireEvent.click(screen.getByRole("button", { name: "攻击方生命个体加点" }));
    fireEvent.click(screen.getByRole("button", { name: "完成攻击方参数设置" }));
    expect(services.configLibraryRepository.load(snapshot).entries[0]).toMatchObject({
      natureId: "neutral", displayIvs: { hp: 60 },
    });
    fireEvent.click(screen.getByRole("button", { name: "打开攻击方详细参数" }));
    fireEvent.click(screen.getByRole("button", { name: "保存个人配点" }));
    await screen.findByText("已保存个人配点");
    const updated = services.configLibraryRepository.load(snapshot).entries[0];
    expect(updated.natureId).not.toBe("neutral");
    expect(updated.displayIvs.hp).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "完成攻击方参数设置" }));
    fireEvent.click(screen.getByRole("button", { name: /撤回/ }));
    expect(services.configLibraryRepository.load(snapshot).entries[0]).toEqual(updated);
    first.unmount();
    render(<IndexPage services={services} />);
    await screen.findByRole("button", { name: "承伤对比" });
    expect(services.configLibraryRepository.load(snapshot).entries[0]).toMatchObject({ natureId: updated.natureId, displayIvs: { hp: 0 } });
    fireEvent.click(screen.getByRole("button", { name: "承伤对比" }));
    const dialog = within(screen.getByRole("dialog", { name: "承伤对比" }));
    fireEvent.click(dialog.getByRole("button", { name: "筛选" }));
    expect(dialog.getByRole("option", { name: "用户预设" })).toBeInTheDocument();
  });
  test("承伤对比默认关闭，可在设置启用且重新打开页面仍保留", async () => {
    const services = createDefaultServices({ bundledData: createSnapshot(), taro: createStorageTaro() });
    const first = render(<IndexPage services={services} />);
    await screen.findByRole("button", { name: "打开设置" });
    expect(screen.queryByRole("button", { name: "承伤对比" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    const toggle = screen.getByRole("switch", { name: "承伤对比" });
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));
    expect(screen.getByRole("button", { name: "承伤对比" })).toBeInTheDocument();
    first.unmount();
    render(<IndexPage services={services} />);
    expect(await screen.findByRole("button", { name: "承伤对比" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    fireEvent.click(screen.getByRole("switch", { name: "承伤对比" }));
    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));
    expect(screen.queryByRole("button", { name: "承伤对比" })).not.toBeInTheDocument();
  });
  afterEach(() => {
    Taro.removeStorageSync(SEASON_THEME_STORAGE_KEY);
    Taro.removeStorageSync(SEASON_THEME_LAST_RANDOM_STORAGE_KEY);
    Taro.removeStorageSync(CLASSIC_CALCULATOR_COLORS_STORAGE_KEY);
    __setRouterParams();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test("labels the bundled dataset with the current season display name", async () => {
    const snapshot = createSnapshot();

    render(
      <IndexPage
        services={createServices(async () => ({ snapshot }))}
      />,
    );

    await screen.findByLabelText("攻击方配置");
    expect(screen.queryByText(/数据 S3季中/u)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    expect(
      screen.getByText("数据快照：S3季中 · 41360"),
    ).toBeInTheDocument();
  });

  test("uses the compact workspace by default and keeps a legacy rollback route", async () => {
    const snapshot = createSnapshot();

    const { container } = render(
      <IndexPage
        services={createServices(async () => ({ snapshot }))}
      />,
    );

    await screen.findByLabelText("攻击方配置");
    expect(container.querySelector(".page--compact-demo")).not.toBeNull();
    expect(container.querySelector(".battle-workspace--compact-demo"))
      .not.toBeNull();
    expect(screen.getByLabelText("当前计算能力等级"))
      .toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "查看攻击方攻击结果" }))
      .not.toBeInTheDocument();
  });

  test("keeps the former layout available as an immediate rollback", async () => {
    const snapshot = createSnapshot();
    __setRouterParams({ legacyLayout: "1" });

    const { container } = render(
      <IndexPage
        services={createServices(async () => ({ snapshot }))}
      />,
    );

    await screen.findByLabelText("攻击方配置");
    expect(container.querySelector(".page--compact-demo")).toBeNull();
    expect(screen.queryByLabelText("当前计算能力等级"))
      .not.toBeInTheDocument();
  });

  test.each(["forward", "reverse"])("分享方向 %s 在预览、载入和恢复原样时保持一致", async (direction) => {
    const snapshot = createSnapshot();
    const state = createInitialState(snapshot);
    state.mode = "four";
    state.sides.attacker.nature = "adamant";
    const encoded = encodeSharePayload(state, {direction});
    __setRouterParams({ share: encoded });

    render(
      <IndexPage
        services={createServices(async () => ({ snapshot }))}
      />,
    );

    expect(await screen.findByText("对局预览"))
      .toBeInTheDocument();
    expect(screen.getByText("本次预览不会覆盖你的本机配置"))
      .toBeInTheDocument();
    const matchup = direction === "reverse" ? "水灵 → 音速犬" : "音速犬 → 水灵";
    expect(__getShareMessage().title).toContain(matchup);
    fireEvent.click(screen.getByRole("button", {
      name: "用此配置继续计算",
    }));
    expect(screen.getByRole("button", { name: "四技能模式" }))
      .toHaveAttribute("aria-pressed", "true");
    expect(__getShareMessage().title).toContain(matchup);
    fireEvent.click(screen.getByRole("button", {name:"切换计算方向"}));
    expect(__getShareMessage().title).not.toContain(matchup);
    fireEvent.click(screen.getByRole("button", {name:"恢复分享原样"}));
    expect(__getShareMessage().title).toContain(matchup);
    const message = __getShareMessage();
    expect(message.path).toMatch(
      /^\/pages\/index\/index\?share=[A-Za-z0-9_-]+$/u,
    );
    expect(message.path.length).toBeLessThan(940);
  });

  test.each([true, false])("分享异常开关 %s 在好友只读、载入和返回本机时保持各自配置", async (sharedEnabled) => {
    const snapshot = createSnapshot();
    snapshot.skills[0] = { ...snapshot.skills[0], type: "火", category: "physical", basePower: 40, cost: 2 };
    const sharedState = createInitialState(snapshot);
    sharedState.calculationOptions.includeNegativeStatusSettlement = sharedEnabled;
    sharedState.negativeStatuses.defender.poison = 2;
    const localEnabled = !sharedEnabled;
    const services = createUserSettingServices({
      load: async () => ({ snapshot }),
      persistedState: createInitialState(snapshot),
      negativeStatusEnabled: localEnabled,
    });
    const expected = damagePresentation(createCalculationView(snapshot, sharedState, "forward").selectedResult);
    expect(expected.damage).toBeGreaterThan(0);
    __setRouterParams({ share: encodeSharePayload(sharedState) });
    const { container } = render(<IndexPage services={services} />);
    await screen.findByText("对局预览");
    expect(container.querySelector(".shared-result__damage")).toHaveTextContent(String(expected.damage));
    expect(services.persistence.setNegativeStatusEnabled).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "用此配置继续计算" }));
    expect(container.querySelector(".result-bar__damage")).toHaveTextContent(String(expected.damage));
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    expect(screen.getByRole("switch", { name: "负面状态结算" })).toHaveAttribute("aria-checked", String(sharedEnabled));
    fireEvent.click(screen.getByRole("switch", { name: "负面状态结算" }));
    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));
    fireEvent.click(screen.getByRole("button", { name: "恢复分享原样" }));
    expect(container.querySelector(".result-bar__damage")).toHaveTextContent(String(expected.damage));
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    expect(screen.getByRole("switch", { name: "负面状态结算" })).toHaveAttribute("aria-checked", String(sharedEnabled));
    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));
    expect(services.persistence.getNegativeStatusEnabled()).toBe(sharedEnabled);
    fireEvent.click(screen.getByRole("button", { name: "返回我的配置" }));
    expect(services.persistence.getNegativeStatusEnabled()).toBe(localEnabled);
  });

  test("keeps a shared snapshot isolated until the receiver continues", async () => {
    vi.useFakeTimers();
    const snapshot = createSnapshot();
    const localState = createInitialState(snapshot);
    localState.mode = "single";
    const sharedState = createInitialState(snapshot);
    sharedState.mode = "four";
    __setRouterParams({ share: encodeSharePayload(sharedState) });
    const services = createUserSettingServices({ persistedState: localState });

    render(<IndexPage services={services} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText("对局预览"))
      .toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "四技能模式" }))
      .not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(services.persistence.save).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", {
      name: "返回我的配置",
    }));
    expect(screen.getByRole("button", { name: "单技能模式" }))
      .toHaveAttribute("aria-pressed", "true");
    expect(services.persistence.save).not.toHaveBeenCalled();
  });

  test("enables normal configuration memory after accepting a shared snapshot", async () => {
    vi.useFakeTimers();
    const snapshot = createSnapshot();
    const sharedState = createInitialState(snapshot);
    sharedState.mode = "four";
    __setRouterParams({ share: encodeSharePayload(sharedState) });
    const services = createUserSettingServices({
      persistedState: createInitialState(snapshot),
    });

    render(<IndexPage services={services} />);
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole("button", {
      name: "用此配置继续计算",
    }));
    expect(screen.getByText("正在基于好友分享调整"))
      .toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "单技能模式" }));
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(services.persistence.save).toHaveBeenCalledTimes(1);
    expect(services.persistence.save.mock.calls[0][0].mode).toBe("single");
  });

  test.each([true, false])("返回本机再重启时恢复原配置，遵循配置记忆开关 %s", async (enabled) => {
    const snapshot = createSnapshot();
    const taro = createStorageTaro();
    const services = createDefaultServices({bundledData:snapshot, taro});
    const local = createInitialState(snapshot);
    local.mode = "single";
    services.persistence.setMemoryEnabled(enabled);
    if (enabled) services.persistence.save(local);
    const save = vi.spyOn(services.persistence, "save");
    __setRouterParams({share:encodeSharePayload(local)});
    const page = render(<IndexPage services={services} />);
    fireEvent.click(await screen.findByRole("button", {name:"用此配置继续计算"}));
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole("button", {name:"四技能模式"}));
    act(() => { vi.advanceTimersByTime(500); });
    if (enabled) expect(services.persistence.load(snapshot).mode).toBe("four");
    fireEvent.click(screen.getByRole("button", {name:"返回我的配置"}));
    act(() => { vi.advanceTimersByTime(500); });
    if (!enabled) expect(save).not.toHaveBeenCalled();
    vi.useRealTimers();
    page.unmount();
    __setRouterParams();
    render(<IndexPage services={createDefaultServices({bundledData:snapshot, taro})} />);
    expect(await screen.findByRole("button", {name:"单技能模式"})).toHaveAttribute("aria-pressed", "true");
  });

  test("shows an explicit invalid-share state without replacing local memory", async () => {
    __setRouterParams({ share: "not_valid!" });
    const services = createUserSettingServices({
      persistedState: createInitialState(createSnapshot()),
    });

    render(<IndexPage services={services} />);

    expect(await screen.findByText("分享内容无法读取"))
      .toBeInTheDocument();
    expect(screen.getByRole("button", { name: "打开我的计算器" }))
      .toBeInTheDocument();
    expect(services.persistence.save).not.toHaveBeenCalled();
  });

  test("default H5 preview services reach fixture data loading", async () => {
    const snapshot = createSnapshot();
    const services = createDefaultServices({
      taro: createStorageTaro(),
      config: createRuntimeConfig({
        previewFixture: "1",
        target: "h5",
      }),
      previewData: snapshot,
    });

    await expect(services.dataService.load()).resolves.toEqual({
      petImages: {
        spirit_db5a2cb398dc0385: publicSpiritImageUrl(
          "spirit_db5a2cb398dc0385",
        ),
        spirit_f60e2755ae42cf41: publicSpiritImageUrl(
          "spirit_f60e2755ae42cf41",
        ),
      },
      snapshot,
      source: "preview",
      stale: false,
    });
  });

  test("compiled H5 default Taro path exposes storage APIs", async () => {
    const snapshot = createSnapshot();
    const services = createDefaultServices({
      config: createRuntimeConfig({
        previewFixture: "1",
        target: "h5",
      }),
      previewData: snapshot,
    });

    await expect(services.dataService.load()).resolves.toMatchObject({
      snapshot,
      source: "preview",
    });
  });

  test("default WeApp services load bundled data without cloud configuration", async () => {
    const snapshot = createSnapshot();
    snapshot.spirits[0].imageUrl =
      "https://images.example/spirit-a.png";
    const taro = createStorageTaro({
      cloud: {
        init: vi.fn(),
      },
    });
    const services = createDefaultServices({
      bundledData: snapshot,
      taro,
    });

    await expect(services.dataService.load()).resolves.toEqual({
      petImages: {
        "spirit-a": "https://images.example/spirit-a.png",
      },
      snapshot,
      source: "bundled",
      stale: false,
    });
    expect(taro.cloud.init).not.toHaveBeenCalled();
  });

  test("海枝枝四种配色使用按精灵 ID 固定的公共站点头像", async () => {
    const snapshot = createSnapshot();
    snapshot.spirits = [
      ["spirit_9d8badfc01f62f16", "海枝枝（碧蓝珊瑚）"],
      ["spirit_e6f44a2b7c94c74f", "海枝枝（翠绿纶布）"],
      ["spirit_1ae8bf8691ced64f", "海枝枝（杏黄百合）"],
      ["spirit_dcad4af678b05dcc", "海枝枝（洋红沙丁）"],
    ].map(([id, fullName]) => ({
      fullName,
      id,
      imageUrl: "https://images.example/filter-row.png",
    }));
    const services = createDefaultServices({
      bundledData: snapshot,
      taro: createStorageTaro(),
    });

    await expect(services.dataService.load()).resolves.toMatchObject({
      petImages: {
        spirit_9d8badfc01f62f16: publicSpiritImageUrl(
          "spirit_9d8badfc01f62f16",
        ),
        spirit_e6f44a2b7c94c74f: publicSpiritImageUrl(
          "spirit_e6f44a2b7c94c74f",
        ),
        spirit_1ae8bf8691ced64f: publicSpiritImageUrl(
          "spirit_1ae8bf8691ced64f",
        ),
        spirit_dcad4af678b05dcc: publicSpiritImageUrl(
          "spirit_dcad4af678b05dcc",
        ),
      },
    });
  });

  test("default WeApp services reach valid cloud data loading", async () => {
    const snapshot = createSnapshot();
    const runtimeText = JSON.stringify(snapshot);
    const runtimeSha256 = createHash("sha256")
      .update(runtimeText, "utf8")
      .digest("hex");
    const manifest = {
      runtimeFileId: "cloud://env-test/runtime.json",
      runtimeSha256,
      petImages: {
        "spirit-a": "cloud://env-test/spirits/spirit-a.webp",
      },
    };
    const files = {
      "cloud://env-test/manifest.json": JSON.stringify(manifest),
      "cloud://env-test/runtime.json": runtimeText,
    };
    const taro = createStorageTaro({
      cloud: {
        init: vi.fn(),
        downloadFile: vi.fn(async ({ fileID }) => ({
          tempFilePath: fileID,
        })),
      },
      getFileSystemManager: vi.fn(() => ({
        readFile({ filePath, success }) {
          success({ data: files[filePath] });
        },
      })),
    });
    const services = createDefaultServices({
      taro,
      config: createRuntimeConfig({
        cloudEnv: "env-test",
        manifestFileId: "cloud://env-test/manifest.json",
        target: "weapp",
        trustedRuntimeSha256: runtimeSha256,
      }),
      previewData: snapshot,
    });

    await expect(services.dataService.load()).resolves.toEqual({
      petImages: {
        "spirit-a": "cloud://env-test/spirits/spirit-a.webp",
      },
      snapshot,
      source: "cloud",
      stale: false,
    });
    expect(taro.cloud.init).toHaveBeenCalledWith({ env: "env-test" });
  });

  test("renders a verified cloud manifest image through the real data service", async () => {
    const snapshot = createSnapshot();
    const runtimeText = JSON.stringify(snapshot);
    const runtimeSha256 = createHash("sha256")
      .update(runtimeText, "utf8")
      .digest("hex");
    const attackerImage =
      "cloud://env-test/spirits/spirit-a.webp";
    const manifest = {
      runtimeFileId: "cloud://env-test/runtime.json",
      runtimeSha256,
      petImages: {
        "spirit-a": attackerImage,
      },
    };
    const files = {
      "cloud://env-test/manifest.json": JSON.stringify(manifest),
      "cloud://env-test/runtime.json": runtimeText,
    };
    const taro = createStorageTaro({
      cloud: {
        init: vi.fn(),
        downloadFile: vi.fn(async ({ fileID }) => ({
          tempFilePath: fileID,
        })),
      },
      getFileSystemManager: vi.fn(() => ({
        readFile({ filePath, success }) {
          success({ data: files[filePath] });
        },
      })),
    });
    const services = createDefaultServices({
      taro,
      config: createRuntimeConfig({
        cloudEnv: "env-test",
        manifestFileId: "cloud://env-test/manifest.json",
        target: "weapp",
        trustedRuntimeSha256: runtimeSha256,
      }),
      previewData: snapshot,
    });

    render(<IndexPage services={services} />);

    expect(
      await screen.findByRole("img", { name: "音速犬头像" }),
    ).toHaveAttribute("src", attackerImage);
    expect(
      screen
        .getByLabelText("防守方配置")
        .querySelector(".combatant-card__image"),
    ).toBeNull();
  });

  test("shows an explicit loading state while calculator data is pending", () => {
    render(
      <IndexPage
        services={createServices(() => new Promise(() => {}))}
      />,
    );

    expect(screen.getByText("正在加载计算数据…")).toBeInTheDocument();
    expect(document.querySelector(".state-card__progress-fill"))
      .toBeInTheDocument();
    expect(screen.queryByLabelText("攻击方配置")).not.toBeInTheDocument();
  });

  test("shows a recoverable error and retries the data load", async () => {
    const snapshot = createSnapshot();
    const load = vi
      .fn()
      .mockRejectedValueOnce(
        new Error("计算数据加载失败，请检查网络后重试"),
      )
      .mockResolvedValueOnce({ snapshot });

    render(<IndexPage services={createServices(load)} />);

    expect(
      await screen.findByText("计算数据加载失败，请检查网络后重试"),
    ).toBeInTheDocument();
    const retryButton = screen.getByRole("button", {
      name: "重新加载",
    });
    expect(retryButton.tagName).toBe("BUTTON");
    fireEvent.click(retryButton);

    expect(await screen.findByLabelText("攻击方配置")).toBeInTheDocument();
    expect(load).toHaveBeenCalledTimes(2);
  });

  test("creates the ready workspace from snapshot defaults", async () => {
    const snapshot = createSnapshot();
    render(
      <IndexPage
        services={createServices(async () => ({ snapshot }))}
      />,
    );

    expect(await screen.findByLabelText("攻击方配置")).toHaveTextContent(
      "音速犬",
    );
    expect(screen.getByLabelText("防守方配置")).toHaveTextContent("水灵");
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    expect(screen.getByText("数据快照：S3季中 · 41360")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "重置本页" }).tagName,
    ).toBe("BUTTON");
    expect(screen.getByText("常用精灵配置")).toBeInTheDocument();
    expect(screen.queryByText(/配置库 JSON/u)).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /头像/u }))
      .not.toBeInTheDocument();
  });

  test("restores settings and saves the latest store state once after 250ms", async () => {
    vi.useFakeTimers();
    const snapshot = createSnapshot();
    const persistedState = createInitialState(snapshot);
    persistedState.mode = "four";
    const services = createUserSettingServices({ persistedState });

    render(<IndexPage services={services} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(
      screen.getByRole("button", { name: "四技能模式" }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(
      screen.getByRole("button", { name: "单技能模式" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "四技能模式" }),
    );

    act(() => {
      vi.advanceTimersByTime(249);
    });
    expect(services.persistence.save).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(services.persistence.save).toHaveBeenCalledTimes(1);
    expect(services.persistence.save.mock.calls[0][0].mode).toBe("four");
  });

  test("skips restore and autosave while configuration memory is disabled", async () => {
    vi.useFakeTimers();
    const snapshot = createSnapshot();
    const persistedState = createInitialState(snapshot);
    persistedState.mode = "four";
    const services = createUserSettingServices({
      memoryEnabled: false,
      persistedState,
    });

    render(<IndexPage services={services} />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(services.persistence.load).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "单技能模式" }))
      .toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "四技能模式" }));
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(services.persistence.save).not.toHaveBeenCalled();
  });

  test("turns configuration memory off and back on with immediate current-page persistence", async () => {
    const services = createUserSettingServices();
    render(<IndexPage services={services} />);
    expect(await screen.findByLabelText("攻击方配置")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "四技能模式" }));
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    const memorySwitch = screen.getByRole("switch", { name: "配置记忆" });
    expect(memorySwitch).toHaveAttribute("aria-checked", "true");

    fireEvent.click(memorySwitch);
    expect(services.persistence.setMemoryEnabled).toHaveBeenCalledWith(false);
    expect(memorySwitch).toHaveAttribute("aria-checked", "false");
    expect(services.persistence.save).not.toHaveBeenCalled();

    fireEvent.click(memorySwitch);
    expect(services.persistence.setMemoryEnabled).toHaveBeenCalledWith(true);
    expect(memorySwitch).toHaveAttribute("aria-checked", "true");
    expect(services.persistence.save).toHaveBeenCalledTimes(1);
    expect(services.persistence.save.mock.calls[0][0].mode).toBe("four");
  });

  test("imports bundled PVP presets only after tapping and applies one on selection", async () => {
    const entry = {
      displayIvs: {
        hp: 60,
        magicalAttack: 60,
        magicalDefense: 60,
        physicalAttack: 0,
        physicalDefense: 60,
        speed: 60,
      },
      natureId: "timid",
      skills: ["skill-b", null, null, null],
      spiritId: "spirit-b",
      traitValues: {},
    };
    const services = createUserSettingServices();
    services.configLibraryRepository = {
      commit: vi.fn(() => ({
        commonConfig: {
          bundleId: COMMON_SPIRIT_CONFIG_BUNDLE_ID,
          entrySignatures: {},
        },
        entries: [entry],
        favorites: ["spirit-b"],
        preview: { added: 1, overwritten: 0 },
        schemaVersion: 1,
      })),
      load: vi.fn(() => ({
        commonConfig: { bundleId: null, entrySignatures: {} },
        entries: [],
        schemaVersion: 1,
      })),
      preview: vi.fn(() => ({
        bundleId: COMMON_SPIRIT_CONFIG_BUNDLE_ID,
        entries: [entry],
        favoriteSpiritIds: ["spirit-b"],
        preview: { added: 1, overwritten: 0 },
      })),
    };
    vi.spyOn(Taro, "showToast").mockResolvedValue();

    render(<IndexPage services={services} />);
    expect(await screen.findByLabelText("攻击方配置")).toBeInTheDocument();
    expect(services.configLibraryRepository.commit).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    fireEvent.click(screen.getByRole("button", {
      name: "导入PVP热门配置",
    }));

    await waitFor(() => {
      expect(services.configLibraryRepository.commit).toHaveBeenCalledTimes(1);
      expect(services.configLibraryRepository.commit.mock.calls[0][2].alsoFavorite).toBe(false);
    });
    expect(screen.getByText(/当前 1 只，已是最新/u)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "PVP热门配置已更新" }))
      .toBeDisabled();
    expect(Taro.showToast).toHaveBeenCalledWith(expect.objectContaining({
      title: "已导入 1 只精灵",
    }));

    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));
    const attacker = screen.getByLabelText("攻击方配置");
    fireEvent.click(within(attacker).getByLabelText("攻击方宠物摘要"));
    fireEvent.input(within(attacker).getByLabelText("搜索攻击方宠物"), {
      target: { value: "水灵" },
    });
    fireEvent.click(within(attacker).getByRole("button", {
      name: "选择水灵",
    }));

    expect(screen.getByLabelText("攻击方配置")).toHaveTextContent("水灵");
    expect(screen.getByRole("button", { name: "打开攻击方详细参数" }))
      .toHaveTextContent("胆小");
  });

  test("立即退出时写入最后一次更改，停止延时重复写入", async () => {
    vi.useFakeTimers();
    const services = createUserSettingServices();
    const { unmount } = render(<IndexPage services={services} />);
    await act(async () => {
      await Promise.resolve();
    });

    fireEvent.click(
      screen.getByRole("button", { name: "四技能模式" }),
    );
    unmount();
    expect(services.persistence.save).toHaveBeenCalledWith(expect.objectContaining({ mode: "four" }));
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(services.persistence.save).toHaveBeenCalledTimes(1);
  });

  test("does not reset the page when reset confirmation is cancelled", async () => {
    const services = createUserSettingServices({
      favoriteIds: ["spirit-a"],
    });
    vi.spyOn(Taro, "showModal").mockResolvedValue({
      cancel: true,
      confirm: false,
    });

    render(<IndexPage services={services} />);
    expect(
      await screen.findByLabelText("攻击方配置"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "四技能模式" }));
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    fireEvent.click(
      screen.getByRole("button", { name: "重置本页" }),
    );
    await act(async () => {
      await Promise.resolve();
    });

    expect(Taro.showModal).toHaveBeenCalledWith(
      expect.objectContaining({
        content: expect.stringMatching(/收藏/u),
        title: "重置本页",
      }),
    );
    expect(services.persistence.clear).not.toHaveBeenCalled();
    expect(services.favoritesRepository.clear).not.toHaveBeenCalled();
    expect(services.dataService.clearCache).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "四技能模式" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  test("resets only the current page after confirmation and preserves favorites", async () => {
    vi.useFakeTimers();
    const snapshot = createSnapshot();
    const persistedState = createInitialState(snapshot);
    persistedState.mode = "four";
    const services = createUserSettingServices({
      favoriteIds: ["spirit-a"],
      persistedState,
    });
    vi.spyOn(Taro, "showModal").mockResolvedValue({
      cancel: false,
      confirm: true,
    });

    render(<IndexPage services={services} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      screen.getByRole("button", { name: "四技能模式" }),
    ).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    fireEvent.click(
      screen.getByRole("button", { name: "重置本页" }),
    );
    await act(async () => {
      await Promise.resolve();
    });
    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(services.favoritesRepository.clear).not.toHaveBeenCalled();
    expect(services.dataService.clearCache).not.toHaveBeenCalled();
    expect(services.persistence.save).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole("button", { name: "单技能模式" }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});
