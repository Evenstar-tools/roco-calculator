import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import AppHeader from "../src/components/AppHeader.jsx";
import SeasonBackdrop from "../src/components/SeasonBackdrop.jsx";
import MarkEditor from "../src/components/MarkEditor.jsx";
import TraitConditionEditor from "../src/components/TraitConditionEditor.jsx";
import IndexPage from "../src/pages/index/index.jsx";
import LoadingState from "../src/components/LoadingState.jsx";
import ErrorState from "../src/components/ErrorState.jsx";
import {
  MINIAPP_RELEASE_LABEL,
  MINIAPP_UPDATE_DATE,
  MINIAPP_VERSION,
  WEB_CORE_VERSION,
} from "../src/version.js";
import miniappPackage from "../package.json";
import {
  CLASSIC_CALCULATOR_COLORS_STORAGE_KEY,
  readClassicCalculatorColors,
  readSeasonTheme,
  SEASON_THEME_LAST_RANDOM_STORAGE_KEY,
  SEASON_THEME_STORAGE_KEY,
  SEASON_THEMES,
  writeClassicCalculatorColors,
  writeLastRandomSeasonTheme,
  writeSeasonTheme,
} from "../src/state/season-theme.js";

describe("miniapp shell", () => {
  test("classic calculator colors default off and persist independently of the season preference", () => {
    const values = new Map([[SEASON_THEME_STORAGE_KEY, "s2"]]);
    const storage = { get: (key) => values.get(key), set: (key, value) => values.set(key, value) };
    expect(readClassicCalculatorColors(storage)).toBe(false);
    expect(writeClassicCalculatorColors(true, storage)).toBe(true);
    expect(values.get(CLASSIC_CALCULATOR_COLORS_STORAGE_KEY)).toBe(true);
    expect(readClassicCalculatorColors(storage)).toBe(true);
    expect(values.get(SEASON_THEME_STORAGE_KEY)).toBe("s2");
    expect(writeClassicCalculatorColors(false, storage)).toBe(false);
    expect(readClassicCalculatorColors(storage)).toBe(false);
    const blocked = { get() { throw new Error("blocked"); }, set() { throw new Error("blocked"); } };
    expect(readClassicCalculatorColors(blocked)).toBe(false);
    expect(writeClassicCalculatorColors(true, blocked)).toBe(true);
  });

  test.each([[0, "s1"], [0.2, "s2"], [0.4, "s3"], [0.6, "s4"], [0.8, "s5"], [0.99999, "s6"]])("random theme draw %s persists the mode, not %s", (random, id) => {
    const values = new Map();
    const storage = { get: (key) => values.get(key), set: (key, value) => values.set(key, value) };
    expect(readSeasonTheme(storage)).toEqual({ preference: "s6", id: "s6" });
    expect(writeSeasonTheme("random", storage, () => random)).toEqual({ preference: "random", id });
    expect(values.get(SEASON_THEME_STORAGE_KEY)).toBe("random");
    expect(readSeasonTheme(storage, () => random)).toEqual({ preference: "random", id });
    expect(writeSeasonTheme(id, storage)).toEqual({ preference: id, id });
    expect(readSeasonTheme(storage)).toEqual({ preference: id, id });
  });

  test("invalid or blocked theme storage restores S6 without blocking the current page", () => {
    expect(readSeasonTheme({ get: () => "s99" })).toEqual({ preference: "s6", id: "s6" });
    const blocked = { get: () => { throw new Error("blocked"); }, set: () => { throw new Error("blocked"); } };
    expect(readSeasonTheme(blocked)).toEqual({ preference: "s6", id: "s6" });
    expect(writeSeasonTheme("s2", blocked)).toEqual({ preference: "s2", id: "s2" });
    expect(writeSeasonTheme("random", blocked, () => 0)).toEqual({ preference: "random", id: "s1" });
    expect(writeSeasonTheme("random", blocked, () => 0, "s1")).toEqual({ preference: "random", id: "s2" });
  });

  test.each(["s1", "s2", "s3", "s4", "s5", "s6"])("random entry excludes previous %s without writing history during initialization", (previous) => {
    const values = new Map([[SEASON_THEME_STORAGE_KEY, "random"], [SEASON_THEME_LAST_RANDOM_STORAGE_KEY, previous]]);
    const storage = { get: (key) => values.get(key), set: vi.fn((key, value) => values.set(key, value)) };
    const alternatives = [0, 0.2, 0.4, 0.6, 0.999].map((random) => readSeasonTheme(storage, () => random).id);
    expect(alternatives).toEqual(SEASON_THEMES.filter(({ id }) => id !== previous).map(({ id }) => id));
    expect(storage.set).not.toHaveBeenCalled();
    const entered = readSeasonTheme(storage, () => 0);
    writeLastRandomSeasonTheme(entered.id, storage);
    expect(values.get(SEASON_THEME_LAST_RANDOM_STORAGE_KEY)).toBe(entered.id);
    expect(values.get(SEASON_THEME_STORAGE_KEY)).toBe("random");
    expect(readSeasonTheme(storage, () => 0).id).not.toBe(entered.id);
  });

  test.each(["s1", "s2", "s3"])("%s backdrop uses the deployed decorative scene and never changes the data title", (seasonId) => {
    const { container } = render(<><SeasonBackdrop seasonId={seasonId} /><AppHeader /></>);
    const background = container.querySelector(`.season-sky--${seasonId}`);
    expect(background).toHaveAttribute("aria-hidden", "true");
    expect(background.querySelectorAll("img")).toHaveLength(1);
    expect(background.querySelector("img").getAttribute("src")).toContain(`https://rococalc.top/assets/season/${seasonId}-`);
    expect(background.querySelector(".season-sky__wolf")).toBeNull();
    expect(container.querySelector(".app-header__title")).toHaveTextContent("S6 共绘祈愿");
  });

  test.each(["s1", "s2", "s3", "s4", "s5"])("the S6 default preserves saved %s preferences", (id) => {
    const storage = { get: (key) => key === SEASON_THEME_STORAGE_KEY ? id : undefined };
    expect(readSeasonTheme(storage)).toEqual({ preference: id, id });
  });

  test.each([
    ["s1", "s1-night-discovery.webp"],
    ["s2", "s2-carnival.webp"],
    ["s3", "s3-storybook.webp"],
    ["s5", "s5-dragon-treasure.webp"],
    ["s6", "s6-wishes-1200.webp"],
  ])("%s remote scene failure leaves the decorative fallback and settings usable", (seasonId, asset) => {
    const view = render(<><SeasonBackdrop seasonId={seasonId} /><AppHeader seasonTheme={{ preference: seasonId, id: seasonId }} /></>);
    const background = view.container.querySelector(`.season-sky--${seasonId}`);
    expect(background).toHaveAttribute("aria-hidden", "true");
    const scene = background.querySelector("img");
    expect(scene).toHaveAttribute("src", `https://rococalc.top/assets/season/${asset}`);
    expect(scene).toHaveAttribute("alt", "");
    fireEvent.error(scene);
    expect(background.querySelector("img")).toBeNull();
    expect(background.querySelector(".season-sky__quiet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    expect(screen.getByRole("combobox", { name: "赛季主题" })).toHaveValue(String(SEASON_THEMES.findIndex(theme => theme.id === seasonId)));
    view.rerender(<><SeasonBackdrop seasonId="s4" /><AppHeader /></>);
    expect(view.container.querySelector(".season-sky--s4 img")).toHaveAttribute("src", expect.stringContaining("s4-moon-night.webp"));
  });

  test("native theme picker can fix the same drawn season and the shuffle control remains a separate button", () => {
    const change = vi.fn();
    const ui = (preference = "s4", id = "s4") => <AppHeader seasonTheme={{ preference, id }} onSeasonThemeChange={change} />;
    const view = render(ui());
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    const picker = screen.getByRole("combobox", { name: "赛季主题" });
    expect(picker).toHaveValue("3");
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["S1 暗夜拾光", "S2 狂欢怪谈", "S3 铅字幻梦", "S4 月涌狂想", "S5 圣龙宝藏", "S6 共绘祈愿"]);
    fireEvent.change(picker, { target: { value: "4" } });
    expect(change).toHaveBeenLastCalledWith("s5");
    const shuffle = screen.getByRole("button", { name: "每次进入随机主题" });
    expect(shuffle).toHaveAttribute("aria-pressed", "false");
    expect(shuffle.querySelector("img")).toHaveAttribute("src", expect.stringContaining("shuffle.png"));
    fireEvent.click(shuffle);
    expect(change).toHaveBeenLastCalledWith("random");
    view.rerender(ui("random", "s3"));
    expect(picker).toHaveValue("0");
    expect(picker.options[0]).toHaveTextContent("随机 · S3");
    expect(shuffle).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(shuffle);
    expect(change).toHaveBeenLastCalledWith("s3");
    fireEvent.change(picker, { target: { value: "3" } });
    expect(change).toHaveBeenLastCalledWith("s3");
    view.rerender(ui("s3", "s3"));
    expect(picker).toHaveValue("2");
    expect(shuffle).toHaveAttribute("aria-pressed", "false");
  });

  test("registers native sharing with one native app title and one visible season", async () => {
    vi.stubGlobal("definePageConfig", (config) => config);
    vi.stubGlobal("defineAppConfig", (config) => config);
    try {
      const { default: config } = await import("../src/pages/index/index.config.js");
      const { default: appConfig } = await import("../src/app.config.js");
      expect(config.enableShareAppMessage).toBe(true);
      expect(config.navigationBarTitleText).toBe(appConfig.window.navigationBarTitleText);
      expect(config.navigationBarTitleText).toBe("洛克计算器");
      expect(readFileSync(resolve(process.cwd(), "src/index.html"), "utf8"))
        .toContain("<title>洛克计算器 · S6</title>");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("tools and rankings share the toolbox and return to the current calculation", () => {
    const onOpenRanking = vi.fn();
    const onOpenTool = vi.fn();
    render(<AppHeader onOpenRanking={onOpenRanking} onOpenTool={onOpenTool} />);
    for (const [kind, label, action] of [
      ["speed", "速度线排行", onOpenRanking], ["durability", "耐久排行", onOpenRanking],
      ["types", "属性查询", onOpenTool], ["deer", "电鹿斩杀线", onOpenTool],
      ["transmission", "传动计算器", onOpenTool], ["squad", "队伍", onOpenTool],
      ["trial", "种族值试算", onOpenTool], ["library", "配置库", onOpenTool],
      ["skills", "技能检索", onOpenTool], ["balance", "平衡调整回顾", onOpenTool],
    ]) {
      fireEvent.click(screen.getByRole("button", { name: "打开工具箱" }));
      const tools = screen.getByRole("dialog", { name: "工具箱" });
      fireEvent.click(within(tools).getByRole("button", { name: label }));
      expect(action).toHaveBeenLastCalledWith(kind);
      expect(screen.queryByRole("dialog", { name: "工具箱" })).not.toBeInTheDocument();
    }
  });

  test("keeps the seasonal background decorative and settings interactive", () => {
    const { container } = render(<><SeasonBackdrop seasonId="s4" /><AppHeader /></>);
    const background = container.querySelector(".season-sky");
    expect(background).toHaveAttribute("aria-hidden", "true");
    expect(background.querySelectorAll("img")).toHaveLength(2);
    for (const image of background.querySelectorAll("img")) {
      expect(image).toHaveAttribute("alt", "");
      expect(image.getAttribute("src")).toMatch(/assets\/season\/s4-.+\.webp/u);
    }
    expect(screen.queryAllByRole("img")).toHaveLength(0);
    expect(container.querySelector(".app-header__title")).toHaveTextContent("S6 共绘祈愿");
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    expect(screen.getByRole("dialog", { name: "设置" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "关闭设置" }));
    expect(screen.queryByRole("dialog", { name: "设置" })).not.toBeInTheDocument();
  });

  test("uses a static startup indicator that does not block WeChat rendering", () => {
    const { container } = render(<LoadingState />);

    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(container.querySelector(".state-card__progress-fill"))
      .toBeInTheDocument();
  });

  test("publishes the declared miniapp version against its web core", () => {
    expect(MINIAPP_VERSION).toBe(miniappPackage.version);
    expect(MINIAPP_UPDATE_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    expect(WEB_CORE_VERSION).toMatch(/^\d+\.\d+\.\d+$/u);
    expect(MINIAPP_RELEASE_LABEL).toBe(
      `小程序 v${MINIAPP_VERSION} · 网页核心 v${WEB_CORE_VERSION}`,
    );
    render(<AppHeader dataVersion="data-v1" />);
    expect(screen.queryByRole("button", { name: /^(奇遇|PVP)计算$/ })).not.toBeInTheDocument();
    expect(screen.queryByText(MINIAPP_RELEASE_LABEL)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    expect(screen.getByText(MINIAPP_RELEASE_LABEL)).toBeInTheDocument();
    expect(screen.getByText("数据快照：data-v1")).toBeInTheDocument();
  });

  test("renders the calculator title without requesting identity", () => {
    const view = render(<IndexPage />);
    expect(screen.getByText("洛克计算器 · S6")).toBeInTheDocument();
    expect(screen.queryByText("微信登录")).not.toBeInTheDocument();
    view.rerender(<ErrorState message="测试加载失败" />);
    expect(screen.getByText("洛克计算器 · S6")).toBeInTheDocument();
    expect(screen.getByText("测试加载失败")).toBeInTheDocument();
  });

  test("exposes compact settings actions, common configs and data attribution", () => {
    const onImportCommonConfig = vi.fn();
    const onNegativeStatusChange = vi.fn();
    const onQuickUndoChange = vi.fn();
    const onTypeAnalysisChange = vi.fn();
    const onTeamAnalysisChange = vi.fn();
    render(
      <AppHeader
        commonConfigCount={0}
        commonConfigStatus="available"
        dataVersion="data-v1"
        memoryEnabled
        onImportCommonConfig={onImportCommonConfig}
        onMemoryChange={vi.fn()}
        onNegativeStatusChange={onNegativeStatusChange}
        onQuickUndoChange={onQuickUndoChange}
        onReset={vi.fn()}
        onTypeAnalysisChange={onTypeAnalysisChange}
        onTeamAnalysisChange={onTeamAnalysisChange}
        teamAnalysisEnabled={false}
        typeAnalysisEnabled
      />,
    );

    expect(screen.queryByText(/配置\s*\d+/u)).not.toBeInTheDocument();
    const settings = screen.getByRole("button", { name: "打开设置" });
    fireEvent.click(settings);
    expect(settings).toHaveAttribute("aria-expanded", "true");
    const dialog = screen.getByRole("dialog", { name: "设置" });
    expect(dialog).toBeInTheDocument();
    expect(dialog.querySelector(".settings-sheet__body"))
      .toHaveAttribute("data-scroll-y", "true");
    expect(screen.getByRole("switch", { name: "配置记忆" }))
      .toHaveAttribute("aria-checked", "true");
    const typeAnalysisSwitch = screen.getByRole("switch", {
      name: "属性克制与打击面",
    });
    expect(typeAnalysisSwitch).toHaveAttribute("aria-checked", "true");
    fireEvent.click(typeAnalysisSwitch);
    expect(onTypeAnalysisChange).toHaveBeenCalledWith(false);
    const teamAnalysisSwitch = screen.getByRole("switch", {
      name: "队伍防守面分析",
    });
    expect(teamAnalysisSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.click(teamAnalysisSwitch);
    expect(onTeamAnalysisChange).toHaveBeenCalledWith(true);
    const negativeStatusSwitch = screen.getByRole("switch", {
      name: "负面状态结算",
    });
    expect(negativeStatusSwitch).toHaveAttribute("aria-checked", "false");
    fireEvent.click(negativeStatusSwitch);
    expect(onNegativeStatusChange).toHaveBeenCalledWith(true);
    const quickUndoSwitch = screen.getByRole("switch", { name: "快捷撤回" });
    expect(quickUndoSwitch).toHaveAttribute("aria-checked", "true");
    fireEvent.click(quickUndoSwitch);
    expect(onQuickUndoChange).toHaveBeenCalledWith(false);
    expect(screen.getByText("常用精灵配置")).toBeInTheDocument();
    const importButton = screen.getByRole("button", {
      name: "导入PVP热门配置",
    });
    expect(importButton).toHaveTextContent("保留个人修改与已有收藏");
    fireEvent.click(importButton);
    expect(onImportCommonConfig).toHaveBeenCalledExactlyOnceWith(false);
    fireEvent.click(screen.getByRole("checkbox", { name: "同时收藏常用精灵" }));
    fireEvent.click(importButton);
    expect(onImportCommonConfig).toHaveBeenLastCalledWith(true);
    expect(screen.getByRole("button", { name: "重置本页" }))
      .toBeInTheDocument();
    const settingsText = dialog.textContent;
    expect(settingsText.indexOf("重置本页"))
      .toBeLessThan(settingsText.indexOf("常用精灵配置"));
    expect(dialog.querySelector(".settings-sheet__body-content").firstElementChild)
      .toHaveTextContent("计算设置");
    expect(within(dialog).queryByRole("button", { name: "速度线排行" })).not.toBeInTheDocument();
    expect(settingsText.indexOf("重置本页"))
      .toBeLessThan(settingsText.indexOf("数据来源"));
    expect(screen.getByText("数据来源")).toBeInTheDocument();
    expect(screen.getByText(/BWIKI 洛克王国公开资料/u))
      .toBeInTheDocument();
    expect(screen.getByText(/1215583051/u)).toBeInTheDocument();
    expect(screen.getByText("当前版本")).toBeInTheDocument();
    expect(screen.getByText(MINIAPP_RELEASE_LABEL)).toBeInTheDocument();
    expect(
      screen.getByText(`更新于 ${MINIAPP_UPDATE_DATE}`),
    ).toBeInTheDocument();
  });

  test("disables the common configuration action after the bundled version is installed", () => {
    const onImportCommonConfig = vi.fn();
    render(
      <AppHeader
        commonConfigCount={213}
        commonPresetCount={213}
        commonConfigStatus="current"
        dataVersion="data-v1"
        onImportCommonConfig={onImportCommonConfig}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "打开设置" }));
    const updatedButton = screen.getByRole("button", {
      name: "PVP热门配置已更新",
    });
    expect(updatedButton).toBeDisabled();
    expect(updatedButton).toHaveTextContent("已更新");
    expect(updatedButton).toHaveTextContent("整包 213 只 · 本机常用 213 · 个人 0");
    fireEvent.click(updatedButton);
    expect(onImportCommonConfig).not.toHaveBeenCalled();
  });

  test("mounts portrait touch-target classes on real controls", () => {
    const { unmount } = render(
      <TraitConditionEditor
        onChange={vi.fn()}
        values={{ attacker: {} }}
        views={{
          attacker: {
            automaticStack: null,
            controls: [{
              canonicalKey: "trait.activation",
              defaultValue: false,
              id: "trait.activation",
              label: "满足触发条件",
              type: "boolean",
            }],
            description: "测试说明",
            name: "测试特性",
            ownerSide: "attacker",
          },
        }}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "展开特性与状态" }),
    );
    expect(
      screen.getByRole("button", { name: "满足触发条件" }),
    ).toHaveClass("trait-editor__control");
    unmount();

    const markRender = render(
      <MarkEditor
        marks={{
          negative: { id: null, stacks: 0 },
          positive: { id: null, stacks: 0 },
        }}
        onChange={vi.fn()}
        side="attacker"
      />,
    );
    expect(
      screen.getByRole("button", { name: "攻击方正面印记无" }),
    ).toHaveClass("mark-editor__control");
    markRender.unmount();

  });
});
