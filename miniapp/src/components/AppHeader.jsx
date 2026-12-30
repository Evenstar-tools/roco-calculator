import { useState } from "react";
import { useFormPreferences } from "../state/form-preferences.jsx";
import { Button, Image, Picker, ScrollView, Text, View } from "@tarojs/components";
import caretRightIcon from "../assets/icons/caret-right.png";
import caretDownIcon from "../assets/icons/caret-down.png";
import shuffleIcon from "../assets/icons/shuffle.png";
import { SEASON_THEMES } from "../state/season-theme.js";
import {
  MINIAPP_RELEASE_LABEL,
  MINIAPP_UPDATE_DATE,
} from "../version.js";

const TOOL_GROUPS = [
  ["对战", [["squad", "队伍"], ["library", "配置库"], ["deer", "电鹿斩杀线"], ["transmission", "传动计算器"]]],
  ["图鉴", [["types", "属性查询"], ["skills", "技能检索"], ["trial", "种族值试算"], ["balance", "平衡调整回顾"]]],
  ["排行", [["speed", "速度线排行"], ["durability", "耐久排行"]]],
];

export default function AppHeader({
  commonConfigCount = 0,
  commonPresetCount = 0,
  commonConfigStatus,
  dataVersion,
  damageComparisonEnabled = false,
  onDamageComparisonChange,
  memoryEnabled = true,
  negativeStatusEnabled = false,
  onImportCommonConfig,
  onMemoryChange,
  onNegativeStatusChange,
  onQuickUndoChange,
  onReset,
  onOpenRanking,
  onOpenTool,
  onTeamAnalysisChange,
  onTypeAnalysisChange,
  quickUndoEnabled = true,
  classicCalculatorColorsEnabled = false,
  onClassicCalculatorColorsChange,
  seasonTheme = { preference: "s6", id: "s6" },
  onSeasonThemeChange,
  teamAnalysisEnabled = false,
  typeAnalysisEnabled = false,
}) {
  const formMemory = useFormPreferences();
  const [toolsOpen, setToolsOpen] = useState(false);
  const [alsoFavorite, setAlsoFavorite] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const resolvedCommonConfigStatus = commonConfigStatus
    ?? (commonConfigCount > 0 ? "update" : "available");
  const commonConfigCurrent = resolvedCommonConfigStatus === "current";
  const randomTheme = seasonTheme.preference === "random";
  const seasonOptions = randomTheme
    ? [{ id: null, label: `随机 · ${seasonTheme.id.toUpperCase()}` }, ...SEASON_THEMES]
    : SEASON_THEMES;
  const seasonIndex = randomTheme ? 0 : Math.max(0, seasonOptions.findIndex(({ id }) => id === seasonTheme.id));

  async function resetCurrentPage() {
    const completed = await onReset?.();
    if (completed) {
      setSettingsOpen(false);
    }
  }

  return (
    <View className={settingsOpen || toolsOpen
      ? "app-header-shell app-header-shell--settings-open"
      : "app-header-shell"}
    >
      <View className="app-header">
        <View className="app-header__identity">
          <Text className="app-header__title">
            <Text className="app-header__season-title">S6</Text> 共绘祈愿
          </Text>
        </View>
        <View className="app-header__actions">
          <Button
            aria-expanded={toolsOpen}
            aria-label="打开工具箱"
            className="app-header__action app-header__tools"
            hoverClass="button-hover"
            onClick={() => setToolsOpen(true)}
          >
            <Text className="tool-mark" aria-hidden="true" />工具
          </Button>
          <View className="header-divider" aria-hidden="true" />
          <Button
            aria-expanded={settingsOpen}
            aria-label="打开设置"
            className={settingsOpen
              ? "app-header__action app-header__action--expanded"
              : "app-header__action"}
            hoverClass="button-hover"
            onClick={() => { setAlsoFavorite(false); setSettingsOpen(true); }}
          >
            <Text className="header-gear" aria-hidden="true">⚙︎</Text>
          </Button>
        </View>
      </View>
      {toolsOpen ? (
        <View className="settings-sheet__overlay" onClick={() => setToolsOpen(false)}>
          <View role="dialog" aria-label="工具箱" aria-modal="true" className="settings-sheet tools-sheet"
            onClick={(event) => event.stopPropagation?.()}>
            <View className="settings-sheet__header">
              <Text className="settings-sheet__title">工具箱</Text>
              <Button aria-label="关闭工具箱" className="settings-sheet__close" onClick={() => setToolsOpen(false)}>×</Button>
            </View>
            <ScrollView scrollY className="settings-sheet__body">
              {TOOL_GROUPS.map(([title, items]) => (
                <View className="tools-sheet__group" key={title}>
                  <Text className="tools-sheet__label">{title}</Text>
                  <View className="tools-sheet__grid">
                    {items.map(([key, label]) => (
                      <Button key={key} className="tools-sheet__button" aria-label={label} hoverClass="button-hover"
                        onClick={() => {
                          setToolsOpen(false);
                          if (key === "speed" || key === "durability") onOpenRanking?.(key);
                          else onOpenTool?.(key);
                        }}>
                        {label}
                      </Button>
                    ))}
                  </View>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      ) : null}
      {settingsOpen ? (
        <View
          aria-label="关闭设置遮罩"
          className="settings-sheet__overlay"
          onClick={() => setSettingsOpen(false)}
        >
          <View
            aria-label="设置"
            aria-modal="true"
            className="settings-sheet"
            onClick={(event) => event.stopPropagation?.()}
            role="dialog"
          >
            <View className="settings-sheet__header">
              <View className="settings-sheet__heading">
                <Text className="settings-sheet__title">设置</Text>
              </View>
              <Button
                aria-label="关闭设置"
                className="settings-sheet__close"
                hoverClass="button-hover"
                onClick={() => setSettingsOpen(false)}
              >
                完成
              </Button>
            </View>
            <ScrollView className="settings-sheet__body" scrollY>
              <View className="settings-sheet__body-content">
              <Text className="settings-sheet__group-label">计算设置</Text>
              <Button
                aria-label="重置本页"
                className="settings-sheet__reset"
                hoverClass="settings-sheet__reset--pressed"
                onClick={resetCurrentPage}
              >
                <View className="settings-sheet__copy">
                  <Text className="settings-sheet__label">重置本页</Text>
                  <Text className="settings-sheet__description">
                    恢复计算参数，不影响收藏
                  </Text>
                </View>
                <Image alt="" aria-hidden="true" className="settings-sheet__entry-icon" mode="aspectFit" src={caretRightIcon} />
              </Button>
              <View className="settings-sheet__divider" />
              <Button
                aria-label={commonConfigCurrent
                  ? "PVP热门配置已更新"
                  : "导入PVP热门配置"}
                className={commonConfigCurrent
                  ? "settings-sheet__action-row settings-sheet__action-row--current"
                  : "settings-sheet__action-row"}
                disabled={commonConfigCurrent}
                hoverClass={commonConfigCurrent
                  ? "none"
                  : "settings-sheet__action-row--pressed"}
                onClick={() => onImportCommonConfig?.(alsoFavorite)}
              >
                <View className="settings-sheet__copy">
                  <Text className="settings-sheet__label">常用精灵配置</Text>
                  <Text className="settings-sheet__description">
                    {commonConfigCurrent
                      ? `当前 ${commonConfigCount} 只，已是最新`
                      : `${commonPresetCount || ""}${commonPresetCount ? " 只 · " : ""}保留个人修改与已有收藏`}
                  </Text>
                </View>
                <Text className="settings-sheet__action-text">
                  {commonConfigCurrent
                    ? "已更新"
                    : commonConfigCount > 0
                      ? "更新"
                      : "导入"}
                </Text>
              </Button>
              {!commonConfigCurrent ? (
                <Button className="preset-favorite" role="checkbox" aria-checked={alsoFavorite}
                  aria-label="同时收藏常用精灵" onClick={() => setAlsoFavorite(!alsoFavorite)}>
                  <Text aria-hidden="true">{alsoFavorite ? "☑" : "☐"}</Text> 同时收藏常用精灵
                </Button>
              ) : null}
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__row">
                <View className="settings-sheet__copy">
                  <Text className="settings-sheet__label">配置记忆</Text>
                  <Text className="settings-sheet__description">
                    开启后自动恢复上次页面
                  </Text>
                </View>
                <Button
                  aria-checked={memoryEnabled}
                  aria-label="配置记忆"
                  className={memoryEnabled
                    ? "settings-sheet__switch settings-sheet__switch--on"
                    : "settings-sheet__switch"}
                  hoverClass="settings-sheet__switch--pressed"
                  onClick={() => onMemoryChange?.(!memoryEnabled)}
                  role="switch"
                >
                  <View className="settings-sheet__switch-thumb" />
                </Button>
              </View>
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__row settings-sheet__row--season">
                <Text className="settings-sheet__label">赛季主题</Text>
                <View className="settings-season__controls">
                  <Picker aria-label="赛季主题" className="settings-season__picker" mode="selector"
                    range={seasonOptions.map(({ label }) => label)} value={seasonIndex}
                    onChange={(event) => {
                      const selected = seasonOptions[Number(event.detail.value)];
                      if (selected?.id) onSeasonThemeChange?.(selected.id);
                    }}>
                    <View className="settings-season__value">
                      <Text>{seasonOptions[seasonIndex].label}</Text>
                      <Image alt="" aria-hidden="true" className="settings-season__caret" mode="aspectFit" src={caretDownIcon} />
                    </View>
                  </Picker>
                  <Button aria-label="每次进入随机主题" aria-pressed={randomTheme}
                    className={randomTheme ? "settings-season__random settings-season__random--active" : "settings-season__random"}
                    hoverClass="button-hover" onClick={() => onSeasonThemeChange?.(randomTheme ? seasonTheme.id : "random")}>
                    <Image alt="" aria-hidden="true" className="settings-season__shuffle" mode="aspectFit" src={shuffleIcon} />
                  </Button>
                </View>
              </View>
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__row">
                <View className="settings-sheet__copy">
                  <Text className="settings-sheet__label">计算区用经典配色</Text>
                  <Text className="settings-sheet__description">只恢复计算区配色，保留赛季背景与页头</Text>
                </View>
                <Button aria-checked={classicCalculatorColorsEnabled} aria-label="计算界面保持经典配色"
                  className={classicCalculatorColorsEnabled
                    ? "settings-sheet__switch settings-sheet__switch--on settings-season__classic-toggle"
                    : "settings-sheet__switch settings-season__classic-toggle"}
                  hoverClass="settings-sheet__switch--pressed"
                  onClick={() => onClassicCalculatorColorsChange?.(!classicCalculatorColorsEnabled)} role="switch">
                  <View className="settings-sheet__switch-thumb" />
                </Button>
              </View>
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__row">
                <View className="settings-sheet__copy">
                  <Text className="settings-sheet__label">记住切形态偏好</Text>
                  <Text className="settings-sheet__description">攻守分别记住保留配置或载入预设</Text>
                </View>
                <Button
                  aria-checked={Boolean(formMemory?.preferences)}
                  aria-label="记住切形态偏好"
                  className={formMemory?.preferences
                    ? "settings-sheet__switch settings-sheet__switch--on"
                    : "settings-sheet__switch"}
                  hoverClass="settings-sheet__switch--pressed"
                  onClick={formMemory?.toggle}
                  role="switch"
                >
                  <View className="settings-sheet__switch-thumb" />
                </Button>
              </View>
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__row">
                <View className="settings-sheet__copy">
                  <Text className="settings-sheet__label">
                    队伍防守面分析
                  </Text>
                  <Text className="settings-sheet__description">
                    查看六人队伍受到各属性攻击时的伤害倍率
                  </Text>
                </View>
                <Button
                  aria-checked={teamAnalysisEnabled}
                  aria-label="队伍防守面分析"
                  className={teamAnalysisEnabled
                    ? "settings-sheet__switch settings-sheet__switch--on"
                    : "settings-sheet__switch"}
                  hoverClass="settings-sheet__switch--pressed"
                  onClick={() => onTeamAnalysisChange?.(!teamAnalysisEnabled)}
                  role="switch"
                >
                  <View className="settings-sheet__switch-thumb" />
                </Button>
              </View>
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__row">
                <View className="settings-sheet__copy">
                  <Text className="settings-sheet__label">
                    属性克制与打击面
                  </Text>
                  <Text className="settings-sheet__description">
                    在结果中显示自身弱点、抗性和四技能覆盖
                  </Text>
                </View>
                <Button
                  aria-checked={typeAnalysisEnabled}
                  aria-label="属性克制与打击面"
                  className={typeAnalysisEnabled
                    ? "settings-sheet__switch settings-sheet__switch--on"
                    : "settings-sheet__switch"}
                  hoverClass="settings-sheet__switch--pressed"
                  onClick={() => onTypeAnalysisChange?.(!typeAnalysisEnabled)}
                  role="switch"
                >
                  <View className="settings-sheet__switch-thumb" />
                </Button>
              </View>
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__row">
                <View className="settings-sheet__copy">
                  <Text className="settings-sheet__label">负面状态结算</Text>
                  <Text className="settings-sheet__description">
                    计算灼烧、冻结、寄生、中毒与引电结算
                  </Text>
                </View>
                <Button
                  aria-checked={negativeStatusEnabled}
                  aria-label="负面状态结算"
                  className={negativeStatusEnabled
                    ? "settings-sheet__switch settings-sheet__switch--on"
                    : "settings-sheet__switch"}
                  hoverClass="settings-sheet__switch--pressed"
                  onClick={() => onNegativeStatusChange?.(!negativeStatusEnabled)}
                  role="switch"
                >
                  <View className="settings-sheet__switch-thumb" />
                </Button>
              </View>
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__row">
                <View className="settings-sheet__copy">
                  <Text className="settings-sheet__label">承伤对比</Text>
                  <Text className="settings-sheet__description">在技能结果旁显示全精灵承伤对比入口</Text>
                </View>
                <Button
                  aria-checked={damageComparisonEnabled}
                  aria-label="承伤对比"
                  className={damageComparisonEnabled
                    ? "settings-sheet__switch settings-sheet__switch--on"
                    : "settings-sheet__switch"}
                  hoverClass="settings-sheet__switch--pressed"
                  onClick={() => onDamageComparisonChange?.(!damageComparisonEnabled)}
                  role="switch"
                >
                  <View className="settings-sheet__switch-thumb" />
                </Button>
              </View>
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__row">
                <View className="settings-sheet__copy">
                  <Text className="settings-sheet__label">快捷撤回</Text>
                  <Text className="settings-sheet__description">
                    撤回上一步操作
                  </Text>
                </View>
                <Button
                  aria-checked={quickUndoEnabled}
                  aria-label="快捷撤回"
                  className={quickUndoEnabled
                    ? "settings-sheet__switch settings-sheet__switch--on"
                    : "settings-sheet__switch"}
                  hoverClass="settings-sheet__switch--pressed"
                  onClick={() => onQuickUndoChange?.(!quickUndoEnabled)}
                  role="switch"
                >
                  <View className="settings-sheet__switch-thumb" />
                </Button>
              </View>
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__source">
                <Text className="settings-sheet__label">数据来源</Text>
                <Text className="settings-sheet__description">
                  数据快照：{dataVersion || "待确认"}
                </Text>
                <Text className="settings-sheet__description">
                  数据素材来源：BWIKI 洛克王国公开资料
                </Text>
                <Text className="settings-sheet__description">
                  使用体验、功能优化或 Bug 反馈：QQ 1215583051
                </Text>
              </View>
              <View className="settings-sheet__divider" />
              <View className="settings-sheet__source">
                <Text className="settings-sheet__label">当前版本</Text>
                <Text className="settings-sheet__description">
                  {MINIAPP_RELEASE_LABEL}
                </Text>
                <Text className="settings-sheet__description">
                  更新于 {MINIAPP_UPDATE_DATE}
                </Text>
              </View>
              </View>
            </ScrollView>
          </View>
        </View>
      ) : null}
    </View>
  );
}
