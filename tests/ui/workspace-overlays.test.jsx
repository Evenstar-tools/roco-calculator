import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { WorkspaceOverlays } from "../../src/components/WorkspaceOverlays.jsx";
import { DisplaySettingsDialog } from "../../src/components/DisplaySettingsDialog.jsx";
import { useWorkspaceOverlays } from "../../src/hooks/useWorkspaceOverlays.js";
import { FORM_CONFIG_MEMORY_STORAGE_KEY, readFormConfigMemoryEnabled } from "../../src/state/form-config-preferences.js";
import { COMPACT_OPTION_LABELS_STORAGE_KEY, readCompactOptionLabelsSetting } from "../../src/state/display-settings.js";
import { USER_MANUAL_URL } from "../../src/data/product-links.js";
import { POPULAR_CONFIG_COUNT } from "../../src/data/preset-metadata.js";
import { RuntimeProvider } from "../../src/runtime/RuntimeContext.jsx";
import {
  FEATURED_USER_RELEASE,
  USER_RELEASE_NOTES,
} from "../../src/data/user-release-notes.js";

// 弹层/底栏回归不执行图片解码，避免 jsdom 解析工作区联接外的 WASM 资源。
vi.mock("../../src/state/lineup-image.js", () => ({ decodeLineupImage: vi.fn() }));

function renderOverlays(overrides = {}) {
  const onMenuClose = vi.fn();
  const menuButtonRef = { current: document.createElement("button") };
  document.body.append(menuButtonRef.current);
  const result = render(
    <WorkspaceOverlays
      menu={{
        actions: {
          onClose: onMenuClose,
          onImport: vi.fn(),
          onInstall: vi.fn(),
          onReset: vi.fn(),
          onShare: vi.fn(),
          onShowData: vi.fn(),
          onShowSeason: vi.fn(),
        },
        buttonRef: menuButtonRef,
        open: true,
        ref: { current: null },
      }}
      dataSource={{
        onClose: vi.fn(),
        onCopyFeedback: vi.fn(),
        open: false,
      }}
      productAccess={{ onClose: vi.fn(), open: false }}
      mobileResult={{ open: false }}
      share={{ importOpen: false, pendingState: null, shareLink: "" }}
      team={{ open: false }}
      toast={{ message: "" }}
      {...overrides}
    >
      <main>工作区</main>
    </WorkspaceOverlays>,
  );
  return { ...result, menuButtonRef, onMenuClose };
}

test("显示设置记忆萌化状态勾选即时保存，关闭弹窗后重挂载仍恢复", () => {
  localStorage.removeItem(FORM_CONFIG_MEMORY_STORAGE_KEY);
  function Settings() {
    const overlays = useWorkspaceOverlays({});
    return <DisplaySettingsDialog {...overlays.displaySettingsProps} open />;
  }
  const first = render(<Settings />);
  try {
    const toggle = screen.getByRole("checkbox", { name: "记忆萌化状态" });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText("跨页面记住双方萌化开关，可能影响低阶精灵预设的加载。")).toBeVisible();
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(readFormConfigMemoryEnabled()).toBe(true);
    first.unmount();
    render(<Settings />);
    expect(screen.getByRole("checkbox", { name: "记忆萌化状态" })).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "记忆萌化状态" }));
    expect(readFormConfigMemoryEnabled()).toBe(false);
  } finally { localStorage.removeItem(FORM_CONFIG_MEMORY_STORAGE_KEY); }
});

test("显示设置默认收起完整口径，简述随模式切换且不丢失原文", () => {
  const onPowerDisplayModeChange = vi.fn();
  const { rerender } = render(<DisplaySettingsDialog open onPowerDisplayModeChange={onPowerDisplayModeChange} />);
  const details = screen.getByText("口径说明").closest("details");
  expect(details).not.toHaveAttribute("open");
  expect(screen.getByText("技能自身规则调整后的威力，额外增益另算。")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "显示威力" }));
  expect(onPowerDisplayModeChange).toHaveBeenCalledWith("panel");
  rerender(<DisplaySettingsDialog open powerDisplayMode="panel" />);
  expect(screen.getByText("结算本次增益并取整；手填值直接参与伤害计算。")).toBeVisible();
  expect(details).toHaveTextContent("非负威力向下取整");
  expect(details).toHaveTextContent("继承迸发");
  fireEvent.click(screen.getByText("口径说明"));
  expect(details).toHaveAttribute("open");
});

test.each([true, false])("底栏共用容器且两个入口独立，承伤对比开启=%s", (comparisonEnabled) => {
  const onOpen = vi.fn();
  const onOpenComparison = vi.fn();
  renderOverlays({
    menu: { open: false },
    mobileResult: {
      configurationReady: true,
      open: false,
      viewMode: "compact",
      actions: { onOpen, onOpenComparison: comparisonEnabled ? onOpenComparison : undefined },
      result: {
        attackerName: "武斗酷猫",
        defenderName: "迪莫",
        selectedSkillName: "破魔圣光",
        selectedResult: { totalDamage: 47, hpPercent: 11.1 },
      },
    },
  });
  const result = screen.getByRole("button", { name: "展开伤害结果" });
  expect(result.parentElement).toHaveClass("mobile-result-dock");
  expect(result).toHaveTextContent("武斗酷猫 → 迪莫");
  expect(result.querySelector(".mobile-result-bar__skill")).toHaveTextContent("破魔圣光");
  expect(result).toHaveTextContent("47");
  expect(result).toHaveTextContent("11.1%");
  fireEvent.click(result);
  expect(onOpen).toHaveBeenCalledOnce();
  if (comparisonEnabled) {
    const comparison = screen.getByRole("button", { name: "承伤对比" });
    expect(comparison.parentElement).toBe(result.parentElement);
    fireEvent.click(comparison);
    expect(onOpenComparison).toHaveBeenCalledOnce();
    expect(onOpen).toHaveBeenCalledOnce();
  } else {
    expect(screen.queryByRole("button", { name: "承伤对比" })).toBeNull();
  }
});

test("精简底栏随当前生命翻转战果，结算优先，未确定的读数不沿用击倒", () => {
  const props = (defenderHp, changes = {}, viewMode = "compact") => ({
    menu: { open: false }, share: {}, team: {}, toast: {},
    mobileResult: { configurationReady: true, open: false, viewMode,
      result: { attackerName: "火神", defenderName: "水灵", selectedSkillName: "火焰切割", defenderHp,
        selectedResult: { status: "exact", totalDamage: 70, hpPercent: 70 / 434 * 100,
          lethal: defenderHp <= 70, ...changes } } },
  });
  const { rerender } = renderOverlays(props(71));
  const bar = screen.getByRole("button", { name: "展开伤害结果" });
  expect(bar).toHaveAccessibleDescription(/70.*伤害.*占最大生命值.*16\.1%.*余 1 HP/u);
  expect(bar.querySelector(".mobile-result-bar__percent .sr-only")).toHaveTextContent("占最大生命值");
  rerender(<WorkspaceOverlays {...props(70)} />);
  expect(bar).toHaveAccessibleDescription(/70.*伤害.*占最大生命值.*16\.1%.*可击倒/u);
  rerender(<WorkspaceOverlays {...props(95, {
    negativeStatusSettlement: { remainingHp: 18, actualStatusDamage: 7, maxHp: 434 },
  })} />);
  expect(bar).toHaveAccessibleDescription(/77.*17\.7%.*余 18 HP/u);
  rerender(<WorkspaceOverlays {...props(70, { status: "unsupported" })} />);
  expect(bar).toHaveTextContent("待输入");
  expect(bar).not.toHaveTextContent(/击倒|余|16\.1%/u);
  rerender(<WorkspaceOverlays {...props(70, {}, "detailed")} />);
  expect(bar).not.toHaveTextContent("可击倒");
});

test("S6 四招从具体版切回精简，保留虎啸分解并恢复余血", () => {
  const portrait = vi.spyOn(window, "matchMedia").mockReturnValue({
    matches: true, addEventListener() {}, removeEventListener() {},
  });
  try {
    const props = viewMode => ({
      menu: { open: false }, share: {}, team: {}, toast: {},
      mobileResult: { configurationReady: true, open: false, viewMode, bySource: true,
        result: { mode: "four", attackerName: "冰晶古齿虎", defenderName: "水灵", selectedSkillName: "抓挠",
          defenderHp: 221, selectedResult: { status: "exact", totalDamage: 220, hpPercent: 50.7,
            mainDamage: 30, traitDamage: 190, traitSettlements: [{ name: "虎啸", hitDamages: [190] }] } } },
    });
    const { rerender } = renderOverlays(props("detailed"));
    const bar = screen.getByRole("button", { name: "展开伤害结果" });
    expect(bar).toHaveAttribute("data-sources", "true");
    expect(bar).toHaveAccessibleDescription(/主招 30.*虎啸 190/u);
    rerender(<WorkspaceOverlays {...props("compact")} />);
    expect(bar).not.toHaveAttribute("data-sources");
    expect(bar).toHaveAccessibleDescription(/30 .*虎啸 190.*220.*50\.7%.*余 1 HP/u);
  } finally { portrait.mockRestore(); }
});

test.each(["compact", "detailed"])("手机底栏技能名随当前结果更新，模式=%s", (viewMode) => {
  const cases = [
    { attackerName: "圣代甜甜", defenderName: "寂灭骨龙", selectedSkillName: "风吹雪", selectedResult: { totalDamage: 83, hpPercent: 19.5 } },
    { attackerName: "圣代甜甜", defenderName: "寂灭骨龙", selectedSkillName: "冰晶坠", selectedResult: { totalDamage: 211, hpPercent: 49.6 } },
    { attackerName: "寂灭骨龙", defenderName: "圣代甜甜", selectedSkillName: "诡刺", selectedResult: { totalDamage: 64, hpPercent: 15.1 } },
    { attackerName: "寂灭骨龙", defenderName: "圣代甜甜", selectedSkillName: "力量增效", selectedResult: { totalDamage: null, hpPercent: null, reason: "非伤害技能不计算伤害" } },
  ];
  const props = (result) => ({
    menu: { open: false },
    mobileResult: { configurationReady: true, open: false, viewMode, result },
    share: {}, team: {}, toast: {},
  });
  const { rerender } = renderOverlays(props(cases[0]));
  for (const result of cases) {
    rerender(<WorkspaceOverlays {...props(result)} />);
    const bar = screen.getByRole("button", { name: "展开伤害结果" });
    const skill = bar.querySelector(".mobile-result-bar__skill");
    expect(skill).toHaveTextContent(result.selectedSkillName);
    expect(bar.querySelector(".mobile-result-bar__matchup")).toHaveTextContent(`${result.attackerName} → ${result.defenderName}`);
    expect(bar.querySelector(".mobile-result-bar__matchup").nextElementSibling).toBe(skill);
    expect(skill.nextElementSibling).toHaveClass("mobile-result-bar__damage");
    expect(skill.nextElementSibling).toHaveTextContent(String(result.selectedResult.totalDamage ?? "—"));
    expect(bar.querySelector(".mobile-result-bar__percent")).toHaveTextContent(result.selectedResult.hpPercent === null ? "非伤害" : `${result.selectedResult.hpPercent.toFixed(1)}%`);
  }
});

test.each([
  [372, false, "372", "102.5%"],
  [0, true, "—", "15.0%"],
])("手机底栏冻结覆盖与实际伤害分开：%d伤害，纯状态=%s", (damage, statusOnly, damageText, percentText) => {
  renderOverlays({ menu: { open: false }, mobileResult: {
    configurationReady: true, open: false, viewMode: "compact",
    result: { attackerName: "圣代甜甜", defenderName: "寂灭骨龙", selectedSkillName: statusOnly ? "霜降" : "寒潮", selectedResult: {
      status: "exact", totalDamage: damage, hpPercent: damage / 425 * 100, statusOnly,
      negativeStatusSettlement: {
        actualStatusDamage: 0, maxHp: 425, remainingHp: 425 - damage, lethal: !statusOnly,
        freeze: { stacks: 3, thresholdPercent: 15, immune: false, lethal: !statusOnly },
      },
    } },
  } });
  const bar = screen.getByRole("button", { name: "展开伤害结果" });
  expect(bar.querySelector(".mobile-result-bar__skill")).toHaveTextContent(statusOnly ? "霜降" : "寒潮");
  expect(bar.querySelector(".mobile-result-bar__damage")).toHaveTextContent(damageText);
  expect(bar.querySelector(".mobile-result-bar__percent")).toHaveTextContent(percentText);
  if (statusOnly) expect(bar).not.toHaveTextContent(/击倒|余|占最大生命值/u);
  else expect(bar).toHaveTextContent(/含冻结斩杀线.*102\.5%.*可击倒 · 冻结斩杀/u);
});

test.each([
  ["非伤害技能不计算伤害", "非伤害"],
  ["需要更多输入", "待输入"],
  ["该规则暂未验证", "待输入"],
])("底栏区分非伤害与待输入：%s", (reason, text) => {
  renderOverlays({ menu: { open: false }, mobileResult: {
    configurationReady: true, open: false, viewMode: "compact",
    result: { attackerName: "银月狼王", defenderName: "布灵布灵", selectedSkillName: "力量增效",
      selectedResult: { totalDamage: null, hpPercent: null, reason } },
  } });
  const bar = screen.getByRole("button", { name: "展开伤害结果" });
  expect(bar.querySelector(".mobile-result-bar__skill")).toHaveTextContent("力量增效");
  expect(bar.querySelector(".mobile-result-bar__percent")).toHaveTextContent(text);
  expect(bar.querySelector(".mobile-result-bar__percent")).toHaveAttribute("data-muted", "true");
  expect(bar.querySelector(".mobile-result-bar__damage")).toHaveTextContent("—");
  expect(bar).not.toHaveTextContent(/击倒|余|占最大生命值/u);
});

test.each(["close", "done", "escape", "backdrop"])("显示设置限制焦点并恢复滚动与菜单焦点：%s", (method) => {
  const trigger = document.createElement("button");
  trigger.setAttribute("aria-label", "打开菜单");
  document.body.append(trigger);
  trigger.focus();
  const previousOverflow = document.body.style.overflow;
  const priorLock = method === "backdrop" ? "hidden" : "clip";
  document.body.style.overflow = priorLock;
  const onClose = vi.fn();
  const onTypeCoverageChange = vi.fn();
  const { unmount } = renderOverlays({
    menu: { open: false },
    displaySettings: { open: true, onClose, onTypeCoverageChange },
  });
  const dialog = screen.getByRole("dialog", { name: "显示设置" });
  const close = within(dialog).getByRole("button", { name: "关闭显示设置" });
  const done = within(dialog).getByRole("button", { name: "完成" });
  expect(close).toHaveFocus();
  expect(document.body.style.overflow).toBe("hidden");
  fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
  expect(done).toHaveFocus();
  fireEvent.keyDown(done, { key: "Tab" });
  expect(close).toHaveFocus();
  fireEvent.click(within(dialog).getByRole("checkbox", { name: "属性克制与打击面" }));
  expect(onTypeCoverageChange).toHaveBeenCalledWith(true);
  expect(onClose).not.toHaveBeenCalled();
  if (method === "escape") fireEvent.keyDown(document, { key: "Escape" });
  else if (method === "backdrop") fireEvent.mouseDown(dialog.parentElement);
  else fireEvent.click(method === "close" ? close : done);
  expect(onClose).toHaveBeenCalledOnce();
  unmount();
  expect(trigger).toHaveFocus();
  expect(document.body.style.overflow).toBe(priorLock);
  trigger.remove();
  document.body.style.overflow = previousOverflow;
});

test("keeps menu before workspace and closes it with Escape", () => {
  const { menuButtonRef, onMenuClose } = renderOverlays();

  expect(screen.getByRole("navigation", { name: "应用菜单" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "常用精灵配置" }))
    .toHaveTextContent(String(POPULAR_CONFIG_COUNT));
  expect(screen.getByText("工作区").previousElementSibling).toHaveAttribute(
    "aria-label",
    "应用菜单",
  );
  fireEvent.keyDown(document, { key: "Escape" });
  expect(onMenuClose).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(menuButtonRef.current);
});

test("工具移至工具箱，菜单不保留重复传动入口", () => {
  const onShowTransmission = vi.fn();
  const onClose = vi.fn();
  renderOverlays({
    menu: {
      actions: { onShowTransmission, onClose },
      buttonRef: { current: document.createElement("button") },
      open: true,
      ref: { current: null },
    },
  });
  const menu = screen.getByRole("navigation", { name: "应用菜单" });
  expect(within(menu).queryByRole("button", { name: "传动计算器" })).toBeNull();
});

test("exposes a replayable first-run guide from the app menu", () => {
  const onFirstRunGuide = vi.fn();
  renderOverlays({
    menu: {
      actions: { onFirstRunGuide },
      buttonRef: { current: document.createElement("button") },
      open: true,
      ref: { current: null },
    },
  });

  fireEvent.click(screen.getByRole("button", { name: "新手引导" }));
  expect(onFirstRunGuide).toHaveBeenCalledOnce();
});

test("exposes a replayable whats-new dialog from the app menu", () => {
  const onShowWhatsNew = vi.fn();
  renderOverlays({
    menu: {
      actions: { onShowWhatsNew },
      buttonRef: { current: document.createElement("button") },
      open: true,
      ref: { current: null },
    },
    whatsNew: { open: false, version: FEATURED_USER_RELEASE.version },
  });

  fireEvent.click(
    screen.getByRole("button", { name: `新功能 ${FEATURED_USER_RELEASE.version}` }),
  );
  expect(onShowWhatsNew).toHaveBeenCalledOnce();
});

test("introduces the current release and opens the team workspace", () => {
  const onClose = vi.fn();
  const onOpenTeam = vi.fn();
  renderOverlays({
    menu: { actions: {}, open: false },
    whatsNew: {
      onClose,
      onOpenTeam,
      open: true,
      release: FEATURED_USER_RELEASE,
      version: FEATURED_USER_RELEASE.version,
    },
  });

  const dialog = screen.getByRole("dialog", { name: "新功能介绍" });
  expect(
    within(dialog).getByText(FEATURED_USER_RELEASE.whatsNew.title),
  ).toBeVisible();
  for (const item of FEATURED_USER_RELEASE.whatsNew.items) {
    expect(within(dialog).getByText(item.title)).toBeVisible();
    expect(within(dialog).getByText(item.description)).toBeVisible();
  }
  fireEvent.click(within(dialog).getByRole("button", { name: "打开队伍" }));
  expect(onOpenTeam).toHaveBeenCalledOnce();
});

test.each([true, false])("国服菜单不显示切服和语言控件，即使存在切服回调：%s", (hasServerChange) => {
  const onOpenGlobal = vi.fn();
  const onShowDisplaySettings = vi.fn();
  render(
    <RuntimeProvider serverId="cn" onServerChange={hasServerChange ? vi.fn() : undefined} onLocaleChange={vi.fn()}>
      <WorkspaceOverlays
        menu={{ open: true, actions: { onOpenGlobal, onShowDisplaySettings } }}
        mobileResult={{}} share={{}} team={{}} toast={{}}
      />
    </RuntimeProvider>,
  );
  const menu = screen.getByRole("navigation", { name: "应用菜单" });
  expect(within(menu).queryByText(/服务器|国际服|语言/)).not.toBeInTheDocument();
  expect(within(menu).queryByRole("combobox")).not.toBeInTheDocument();
  fireEvent.click(within(menu).getByRole("button", { name: "显示设置", exact: true }));
  expect(onShowDisplaySettings).toHaveBeenCalledOnce();
  expect(onOpenGlobal).not.toHaveBeenCalled();
});

test("puts clear first and hides cleanup and sharing from the web menu", () => {
  renderOverlays();
  const menu = screen.getByRole("navigation", { name: "应用菜单" });
  const buttons = within(menu)
    .getAllByRole("button")
    .map((button) => button.textContent.trim());

  expect(buttons[0]).toBe("清除当前页配置");
  expect(buttons).not.toContain("清理未完成配置");
  expect(buttons).not.toContain("分享当前配置");
  expect(buttons.indexOf("新手引导")).toBeLessThan(buttons.indexOf("显示设置"));
});

test("属性查询不再重复出现在设置菜单", () => {
  const onShowTypeQuery = vi.fn(), onClose = vi.fn();
  renderOverlays({ menu: { open: true, actions: { onShowTypeQuery, onClose }, ref: { current: null } } });
  expect(screen.queryByRole("button", { name: "属性查询", exact: true })).toBeNull();
});

test("manual is first under About and opens externally without changing the workspace", () => {
  const { onMenuClose } = renderOverlays();
  const link = screen.getByRole("link", { name: /使用说明书/ });
  expect(link.previousElementSibling).toHaveTextContent("关于");
  expect(link.nextElementSibling).toHaveTextContent("获取应用");
  expect(link).toHaveAttribute("href", USER_MANUAL_URL);
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  fireEvent.click(link);
  expect(onMenuClose).toHaveBeenCalledOnce();
  expect(screen.getByText("工作区")).toBeVisible();
});

test("opens application access and about from the lower utility menu", () => {
  const onShowProductAccess = vi.fn();
  const onShowDataSource = vi.fn();
  renderOverlays({
    menu: {
      actions: { onShowDataSource, onShowProductAccess },
      buttonRef: { current: document.createElement("button") },
      open: true,
      ref: { current: null },
    },
  });

  fireEvent.click(screen.getByRole("button", { name: "获取应用" }));
  expect(onShowProductAccess).toHaveBeenCalledOnce();

  fireEvent.click(screen.getByRole("button", { name: "关于与来源" }));
  expect(onShowDataSource).toHaveBeenCalledOnce();
});

test("shows desktop downloads and the mini program code", () => {
  renderOverlays({
    menu: { actions: {}, open: false },
    productAccess: { onClose: vi.fn(), open: true },
  });

  expect(screen.getByRole("dialog", { name: "获取应用" })).toBeVisible();
  expect(screen.queryByRole("link", { name: "GitHub 项目主页" })).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "获取 Windows 电脑版" }))
    .toHaveAttribute(
      "href",
      "https://github.com/Evenstar-tools/roco-calculator/releases/latest",
    );
  expect(screen.getByRole("img", { name: "洛克计算器微信小程序码" }))
    .toHaveAttribute("src", "/assets/downloads/wechat-miniapp-code.jpg");
  expect(screen.queryByText(/安装包.*未签名/)).not.toBeInTheDocument();
});

test("hides permission errors from the configuration export dialog", () => {
  renderOverlays({
    configLibrary: {
      error: "Permission denied",
      exportSummary: { exportedCount: 213, library: { entries: [] } },
      mode: "export",
      onClose: vi.fn(),
      snapshot: { skills: [], spirits: [] },
    },
  });

  expect(screen.getByRole("dialog", { name: "配置库导入导出" })).toBeVisible();
  expect(screen.queryByText(/permission denied/i)).not.toBeInTheDocument();
});

test("hides permission errors from global web notices", () => {
  renderOverlays({ toast: { message: "Permission denied" } });

  expect(screen.queryByText(/permission denied/i)).not.toBeInTheDocument();
});

test("keeps QQ on the first level and moves other feedback contacts deeper", () => {
  const onClose = vi.fn();
  const onCopyFeedback = vi.fn();
  renderOverlays({
    dataSource: { onClose, onCopyFeedback, open: true },
    menu: { actions: {}, open: false },
  });

  expect(screen.getByRole("dialog", { name: "关于与来源" })).toBeVisible();
  expect(screen.getByRole("link", { name: /洛克王国：世界 BWIKI/ })).toHaveAttribute(
    "href",
    "https://wiki.biligame.com/nrc/",
  );
  expect(screen.getByRole("region", { name: "BWIKI 署名与许可" }))
    .toHaveTextContent("资料授权");
  expect(screen.getByRole("link", { name: "CC BY-NC-SA 4.0" }))
    .toHaveAttribute(
      "href",
      "https://creativecommons.org/licenses/by-nc-sa/4.0/deed.zh-hans",
    );
  expect(screen.queryByText(/不代表相关方背书/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "查看完整许可" }));
  expect(screen.getByRole("dialog", { name: "署名与许可" })).toBeVisible();
  expect(screen.getByText(/来源数据经结构化、校验及补充/)).toBeVisible();
  expect(screen.getByText(/不代表相关方背书/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "返回关于与来源" }));
  expect(screen.getByText("QQ 1215583051")).toBeVisible();
  expect(screen.queryByRole("link", { name: "诛仙剑下伤心花" }))
    .not.toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "1215583051@qq.com" }))
    .not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "复制反馈 QQ" }));
  expect(onCopyFeedback).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: "查看问题反馈" }));
  expect(screen.getByRole("dialog", { name: "问题反馈" })).toBeVisible();
  expect(screen.getByRole("link", { name: "诛仙剑下伤心花" })).toHaveAttribute(
    "href",
    "https://space.bilibili.com/9281359?spm_id_from=333.1007.0.0",
  );
  expect(screen.getByRole("link", { name: "1215583051@qq.com" }))
    .toHaveAttribute("href", "mailto:1215583051@qq.com");
  fireEvent.click(screen.getByRole("button", { name: "返回关于与来源" }));
  fireEvent.click(screen.getByRole("button", { name: "查看免责声明" }));
  expect(screen.getByRole("dialog", { name: "免责声明" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "返回关于与来源" }));
  fireEvent.click(screen.getByRole("button", { name: "关闭关于与来源" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("opens acknowledgements and reference links in a second-level dialog", () => {
  renderOverlays({
    dataSource: {
      onClose: vi.fn(),
      onCopyFeedback: vi.fn(),
      open: true,
    },
    menu: { actions: {}, open: false },
  });

  fireEvent.click(screen.getByRole("button", { name: "查看鸣谢" }));
  expect(screen.getByRole("dialog", { name: "鸣谢" })).toBeVisible();
  expect(screen.getByText(/在本站开发期间给予的支持与友情推荐/)).toBeVisible();

  const links = [
    ["夜降__", "https://space.bilibili.com/80872"],
    ["Dr_卡特拉", "https://space.bilibili.com/24389699"],
    ["筠与玲珑", "https://space.bilibili.com/3494365733325294"],
    ["魔侠陈浪", "https://space.bilibili.com/3546852433594934"],
    ["Roco Showdown", "https://rocopvp.tzrain.wiki/"],
    ["洛克王国 PVP 伤害计算器", "https://lovepvp.top/"],
  ];
  for (const [name, href] of links) {
    expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
  }

  fireEvent.click(screen.getByRole("button", { name: "返回关于与来源" }));
  expect(screen.getByRole("dialog", { name: "关于与来源" })).toBeVisible();
  expect(screen.getByRole("button", { name: "查看鸣谢" })).toBeVisible();
});

test("puts the current release first and removes the rule validation card", () => {
  renderOverlays({
    dataSource: { onClose: vi.fn(), onCopyFeedback: vi.fn(), open: true },
    menu: { actions: {}, open: false },
  });

  const history = screen.getByRole("region", { name: "版本记录" });
  const source = screen.getByRole("link", { name: /洛克王国：世界 BWIKI/ });
  expect(
    history.compareDocumentPosition(source) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(screen.queryByText("规则校验")).not.toBeInTheDocument();
});

test("opens the complete release notes in a second-level dialog", async () => {
  const historyFetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({ ok: true, json: async () => USER_RELEASE_NOTES });
  renderOverlays({
    dataSource: {
      onClose: vi.fn(),
      onCopyFeedback: vi.fn(),
      open: true,
    },
    menu: { actions: {}, open: false },
  });

  const [latestRelease, ...previousReleases] = USER_RELEASE_NOTES;
  const oldestRelease = previousReleases.at(-1);

  expect(screen.getByText("版本记录")).toBeVisible();
  expect(screen.getByText(latestRelease.title)).toBeVisible();
  expect(screen.getByText(latestRelease.version)).toBeVisible();
  for (const highlight of latestRelease.summaryHighlights ?? latestRelease.highlights.slice(0, 3)) {
    expect(screen.getByText(highlight)).toBeVisible();
  }
  for (const release of previousReleases) {
    expect(screen.queryByText(release.version)).not.toBeInTheDocument();
  }
  expect(screen.queryByText(oldestRelease.highlights[0])).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "查看完整版本记录" }));
  expect(screen.getByRole("dialog", { name: "完整版本记录" })).toBeVisible();
  expect(await screen.findByText(oldestRelease.version)).toBeVisible();
  historyFetch.mockRestore();
  expect(screen.getAllByText("新增功能").length).toBeGreaterThan(0);
  expect(screen.getAllByText("修复与优化").length).toBeGreaterThan(0);
  expect(screen.queryByText("前瞻内容")).not.toBeInTheDocument();
  expect(screen.queryByText("规则适配")).not.toBeInTheDocument();
  for (const release of USER_RELEASE_NOTES) {
    expect(screen.getByText(release.version)).toBeVisible();
  }
  expect(screen.getByText(oldestRelease.highlights[0])).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "返回关于与来源" }));
  expect(screen.getByRole("dialog", { name: "关于与来源" })).toBeVisible();
  expect(screen.queryByText(oldestRelease.version)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "查看完整版本记录" })).toBeVisible();
});

test("opens display settings from the menu and exposes the type analysis switch", () => {
  const onShowDisplaySettings = vi.fn();
  const onPowerDisplayModeChange = vi.fn();
  const onDurabilityOverviewChange = vi.fn();
  const onNegativeStatusSettlementChange = vi.fn();
  const onTypeCoverageChange = vi.fn();
  const { rerender } = renderOverlays({
    menu: {
      actions: { onShowDisplaySettings },
      buttonRef: { current: document.createElement("button") },
      open: true,
      ref: { current: null },
    },
  });

  fireEvent.click(screen.getByRole("button", { name: "显示设置" }));
  expect(onShowDisplaySettings).toHaveBeenCalledOnce();

  rerender(
    <WorkspaceOverlays
      displaySettings={{
        durabilityOverviewEnabled: false,
        onClose: vi.fn(),
        negativeStatusSettlementEnabled: false,
        onNegativeStatusSettlementChange,
        onDurabilityOverviewChange,
        onPowerDisplayModeChange,
        onTypeCoverageChange,
        open: true,
        powerDisplayMode: "static",
        typeCoverageEnabled: false,
      }}
      menu={{ actions: {}, open: false }}
      mobileResult={{ open: false }}
      share={{ pendingState: null }}
      team={{ open: false }}
      toast={{ message: "" }}
    >
      <main>工作区</main>
    </WorkspaceOverlays>,
  );

  const switchControl = screen.getByRole("checkbox", {
    name: "属性克制与打击面",
  });
  expect(switchControl).not.toBeChecked();
  fireEvent.click(switchControl);
  expect(onTypeCoverageChange).toHaveBeenCalledWith(true);

  const statusSwitch = screen.getByRole("checkbox", {
    name: "负面状态结算",
  });
  expect(statusSwitch).not.toBeChecked();
  fireEvent.click(statusSwitch);
  expect(onNegativeStatusSettlementChange).toHaveBeenCalledWith(true);

  const durabilitySwitch = screen.getByRole("checkbox", {
    name: "显示面板耐久",
  });
  expect(durabilitySwitch).not.toBeChecked();
  fireEvent.click(durabilitySwitch);
  expect(onDurabilityOverviewChange).toHaveBeenCalledWith(true);

  expect(screen.getByRole("button", { name: "静态威力" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  fireEvent.click(screen.getByRole("button", { name: "显示威力" }));
  expect(onPowerDisplayModeChange).toHaveBeenCalledWith("panel");
});

test("显示选项名称默认关闭，勾选即时保存且重新打开仍恢复，不提交计算变更", () => {
  localStorage.removeItem(COMPACT_OPTION_LABELS_STORAGE_KEY);
  const dispatch = vi.fn();
  function Settings() {
    const overlays = useWorkspaceOverlays({ dispatch });
    return <DisplaySettingsDialog {...overlays.displaySettingsProps} open />;
  }
  const first = render(<Settings />);
  try {
    const toggle = screen.getByRole("checkbox", { name: "显示选项名称" });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText("在精简版显示属性和技能模式名称")).toBeVisible();
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(readCompactOptionLabelsSetting()).toBe(true);
    first.unmount();
    render(<Settings />);
    const restored = screen.getByRole("checkbox", { name: "显示选项名称" });
    expect(restored).toBeChecked();
    fireEvent.click(restored);
    expect(restored).not.toBeChecked();
    expect(readCompactOptionLabelsSetting()).toBe(false);
    expect(dispatch).not.toHaveBeenCalled();
  } finally {
    localStorage.removeItem(COMPACT_OPTION_LABELS_STORAGE_KEY);
  }
});
