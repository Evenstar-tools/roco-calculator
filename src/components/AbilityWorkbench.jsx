import { useToolLocale as useLocale } from "../i18n/useToolLocale.js";
import { TeamSpeedOrder } from "./TeamSpeedOrder.jsx";
import {
  ArrowLeft,
  Crosshair,
  Eye,
  EyeSlash,
  Info,
  LockSimple,
  LockSimpleOpen,
  MagnifyingGlass,
} from "@phosphor-icons/react";
import { createSpeedTargetCatalog, DEFAULT_RANKING_PROFILES, speedQuery, speedReference, speedBadge, speedMatchSummary } from "../features/team-ability/domain/ranking-tools.js";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  analyzeSpeedBreakpoints,
  isDurabilityBuildApplicable,
  recommendDurabilityBuilds,
} from "../features/team-ability/domain/ability-analysis.js";
import {
  BINARY_60_MAX3_RULESET_ID,
  transitionAbilityInvestment,
  validateAbilityInvestment,
} from "../features/team-ability/domain/ability-investment.js";
import {
  createDurabilityRanking,
  selectDurabilityRanking,
} from "../features/team-ability/domain/durability-ranking.js";
import { calculateDurability } from "../features/team-ability/domain/durability.js";
import {
  findNearestSpeedTarget,
  groupSpeedTargets,
  SPEED_TARGET_PROFILES,
} from "../features/team-ability/domain/speed-targets.js";
import { createSpeedModifiers } from "../features/team-ability/domain/speed-modifiers.js";
import SpeedAxisNavigator from "./SpeedAxisNavigator.jsx";
import {
  getNature,
  getNatureMultipliers,
  STAT_LABELS,
} from "../domain/natures.js";
import {
  calculateAllPanelStats,
  hasCompleteRaceStats,
} from "../domain/stat.js";
import { NatureSelect } from "./NatureSelect.jsx";
import { StatIcon } from "./StatIcon.jsx";
import { SpiritImage } from "./SpiritImage.jsx";
import { useDeferredPortraits } from "../hooks/useDeferredPortraits.js";
import { FeatureBoundary } from "../runtime/FeatureBoundary.jsx";
import { recoverableLazy } from "../runtime/chunk-recovery.js";
const DurabilityRankingView = recoverableLazy(() => import("./RankingsPanel.jsx").then((module) => ({ default: module.DurabilityRankingView })));

const INVESTMENT_STATS = Object.freeze([
  { key: "physicalAttack", label: "物攻" },
  { key: "magicalAttack", label: "魔攻" },
  { key: "speed", label: "速度" },
  { key: "hp", label: "生命" },
  { key: "physicalDefense", label: "物防" },
  { key: "magicalDefense", label: "魔防" },
]);

const BUILD_OBJECTIVES = Object.freeze([
  { key: "combined", label: "综合承伤", goal: "综合耐久", recommended: true },
  { key: "physical", label: "物理承伤", goal: "物理耐久" },
  { key: "magical", label: "魔法承伤", goal: "魔法耐久" },
]);

const METRIC_ENTRIES = Object.freeze([
  ["combined", "综合耐久"],
  ["physical", "物理耐久"],
  ["magical", "魔法耐久"],
]);

const METRIC_LABELS = Object.freeze(Object.fromEntries(METRIC_ENTRIES));

const SPEED_STATUS_LABELS = Object.freeze({
  CURRENTLY_REACHED: "当前已达标",
  INVALID_INVESTMENT: "请先修正个体值分配",
  NO_INVESTMENT_SLOT: "速度未达标 · 无可用位置",
  REQUIRES_SPEED_INVESTMENT: "需要启用速度60",
  UNREACHABLE_WITH_SPEED_INVESTMENT: "即使速度60也无法达到",
});

const SPECIAL_SPEED_PROFILE_ID = "special";
const SPEED_PROFILE_OPTIONS = Object.freeze([
  ...Object.values(SPEED_TARGET_PROFILES),
  Object.freeze({ id: SPECIAL_SPEED_PROFILE_ID, label: "特殊口径" }),
]);
const DEFAULT_SPEED_PROFILE_IDS = Object.freeze([
  "positive-max",
  "neutral-max",
  "neutral-zero",
  SPECIAL_SPEED_PROFILE_ID,
]);

const OVERVIEW_FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function trapOverviewFocus(event, container) {
  if (event.key !== "Tab" || !container) return;
  const focusable = [...container.querySelectorAll(OVERVIEW_FOCUSABLE_SELECTOR)]
    .filter((element) => !element.closest("details:not([open])") || element.matches("summary"));
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function speedTargetLabel(target, t) {
  return target
    ? `${t(target.name)} · ${target.speed}（${t(target.profileLabel)}${target.specialLabel ? ` · ${t(target.specialLabel)}` : ""}）`
    : "";
}

function speedTargetMeta(target, { compact = false, withoutProfile = false } = {}, t) {
  const role = target.formRole === "boss" ? ` · ${t("首领")}` : "";
  // 名字卡旁已有口径圆标，只补种族速度和特殊配置。
  const context = withoutProfile
    ? target.specialLabel ? t(target.specialLabel) : ""
    : target.specialLabel && compact
      ? t(target.specialLabel)
      : `${t(target.profileLabel)}${target.specialLabel ? ` · ${t(target.specialLabel)}` : ""}`;
  return `${t("{value}族", { value: target.spirit.raceStats.speed })}${role}${context ? ` · ${context}` : ""}`;
}

function cloneConfiguration(configuration) {
  if (!configuration) return null;
  return {
    ...configuration,
    displayIvs: Object.fromEntries(
      INVESTMENT_STATS.map(({ key }) => [
        key,
        Number(configuration.displayIvs?.[key] ?? 0),
      ]),
    ),
    natureId: configuration.natureId ?? configuration.nature ?? "neutral",
    skills: configuration.skills
      ? {
          ...configuration.skills,
          four: [...(configuration.skills.four ?? [])],
        }
      : { four: [], single: null },
  };
}

function configurationSignature(configuration, source) {
  return JSON.stringify({
    displayIvs: configuration
      ? Object.fromEntries(
          INVESTMENT_STATS.map(({ key }) => [
            key,
            Number(configuration.displayIvs?.[key] ?? 0),
          ]),
        )
      : null,
    natureId: configuration
      ? (configuration.natureId ?? configuration.nature ?? "neutral")
      : null,
    level: configuration?.level ?? 60,
    source,
    spiritId: configuration?.spiritId ?? null,
  });
}

function sourceIdentitySignature(configuration, source) {
  return JSON.stringify({
    source,
    spiritId: configuration?.spiritId ?? null,
  });
}

function serializedConfiguration(configuration) {
  // Persistence may reorder keys; equivalent saved configurations are still the same acknowledgement.
  return JSON.stringify(cloneConfiguration(configuration), (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => left.localeCompare(right)))
      : value);
}

function calculationConfiguration(configuration, spirit) {
  return {
    ...configuration,
    spirit,
    natureId: configuration.natureId ?? configuration.nature ?? "neutral",
    raceStats: spirit.raceStats,
  };
}

function formatNumber(value) {
  return Number.isFinite(value) ? Math.round(value).toLocaleString("zh-CN") : "—";
}

function assetUrl(spirit) {
  return spirit?.asset?.localUrl ?? spirit?.assetUrl ?? null;
}

function exclusionLabel(reason) {
  if (reason === "GROWTH_FORM") return "成长形态不参与标准榜";
  if (reason === "INCOMPLETE_RACE_STATS") return "种族值尚未确认";
  return "尚未确认为最终形态或首领";
}

function getSourceActionLabel(source) {
  if (source?.kind === "side") {
    return source.side === "attacker" ? "应用回攻击方" : "应用回防御方";
  }
  return "应用到成员";
}

function isCurrentBuild(result, configuration) {
  if (!result || !configuration) return false;
  return (
    getNature(result.natureId).id ===
      getNature(configuration.natureId ?? configuration.nature).id &&
    INVESTMENT_STATS.every(
      ({ key }) => Number(result.values[key]) === Number(configuration.displayIvs?.[key]),
    )
  );
}

function CurrentSummary({ durability, panel, label }) {
  const { t } = useLocale();
  return (
    <section aria-label={t("{v0}摘要", { v0: label })} className="ability-current-summary">
      <strong>{t(label)}</strong>
      {[
        ["速度", panel?.speed], ["综合耐久", durability?.display.combined],
        ["物理耐久", durability?.display.physical], ["魔法耐久", durability?.display.magical],
      ].map(([label, value]) => (
        <span key={label}>
          <small>{t(label)}</small><b>{formatNumber(value)}</b>
        </span>
      ))}
    </section>
  );
}

function InvestmentPicker({ natureId, onChange, onReplace, panel, validation, values }) {
  const { t } = useLocale();
  const [replacementStat, setReplacementStat] = useState(null);
  const replacementLabel = INVESTMENT_STATS.find(
    ({ key }) => key === replacementStat,
  )?.label;

  function selectStat(key, selected) {
    if (selected && validation.remainingSlots === 0) {
      setReplacementStat(key);
      return;
    }
    setReplacementStat(null);
    onChange(key, selected);
  }

  return (
    <section className="ability-investment-panel">
      <header>
        <div>
          <strong>{t("个体值分配")}</strong>
          <small>{t("个体")} 0 / 60</small>
        </div>
        <span>{t("已用")}{" "}{validation.activeCount} / {validation.maxActiveStats}
        </span>
      </header>
      <div aria-label={t("个体值分配")} className="ability-investments" role="group">
        {INVESTMENT_STATS.map(({ key, label }) => {
          const selected = Number(values[key]) > 0;
          return (
            <button
              aria-label={t("{v0}{v1}个体值，当前{v2}", { v0: selected ? "取消" : "选择", v1: label, v2: values[key] })}
              aria-pressed={selected}
              key={key}
              onClick={() => selectStat(key, !selected)}
              type="button"
            >
              <span className="ability-investments__label">
                <StatIcon gain={getNature(natureId).upStat === key} size={17} stat={key} />
                <span>{t(label)}</span>
              </span>
              <span aria-label={t("{v0}实际值", { v0: label })} className="ability-investments__value">
                {formatNumber(panel?.[key])}
              </span>
              <span className="ability-investments__iv">
                <small className="sr-only">{t("个体")}</small>
                <strong>{values[key]}</strong>
              </span>
            </button>
          );
        })}
      </div>
      {replacementStat ? (
        <div aria-label={t("替换个体值")} className="ability-investment-replace" role="dialog">
          <span>{t("要将")}{replacementLabel}{t("设为 60，请选择替换一项：")}</span>
          <div>
            {INVESTMENT_STATS.filter(({ key }) => Number(values[key]) > 0).map(({ key, label }) => (
              <button
                key={key}
                onClick={() => {
                  onReplace(key, replacementStat);
                  setReplacementStat(null);
                }}
                type="button"
              >{t("替换")}{t(label)}
              </button>
            ))}
            <button onClick={() => setReplacementStat(null)} type="button">{t("取消")}</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function SpeedProfilePicker({ onProfilesChange, profileIds }) {
  const { t, locale } = useLocale();
  return (
    <div className="ability-speed__profile-picker">
      <span>{t("口径")}</span>
      <details>
        <summary aria-label={t("速度目标口径")}>
          {profileIds
            .map((id) => SPEED_PROFILE_OPTIONS.find((entry) => entry.id === id)?.label)
            .filter(Boolean)
            .map(label => t(label))
            .join(locale === "en" ? ", " : "、")}
        </summary>
        <fieldset>
          <legend>{t("速度口径")}</legend>
          {SPEED_PROFILE_OPTIONS.map((entry) => (
            <label key={entry.id}>
              <input
                checked={profileIds.includes(entry.id)}
                disabled={profileIds.length === 1 && profileIds.includes(entry.id)}
                onChange={(event) => {
                  const next = event.target.checked
                    ? [...profileIds, entry.id]
                    : profileIds.filter((id) => id !== entry.id);
                  onProfilesChange(next);
                }}
                type="checkbox"
              />
              {t(entry.label)}
            </label>
          ))}
        </fieldset>
      </details>
    </div>
  );
}

const SPEED_PROFILE_LETTERS = Object.freeze({ "positive-max": "极", "neutral-max": "满", "positive-zero": "性", "neutral-zero": "无", "negative-zero": "减", [SPECIAL_SPEED_PROFILE_ID]: "特" });

function SpeedProfilePills({ onProfilesChange, profileIds }) {
  const { t } = useLocale();
  return (
    <div aria-label={t("速度口径")} className="speed-profile-pills" role="group">
      {SPEED_PROFILE_OPTIONS.map((entry) => {
        const checked = profileIds.includes(entry.id);
        const label = entry.id === "positive-max" ? "极限速度" : entry.id === "neutral-max" ? "仅60个体" : entry.label;
        return (
          <label className={`speed-profile-pill is-${entry.id}`} key={entry.id}>
            <input
              checked={checked}
              disabled={checked && profileIds.length === 1}
              onChange={() => onProfilesChange(checked ? profileIds.filter((id) => id !== entry.id) : [...profileIds, entry.id])}
              type="checkbox"
            />
            <i aria-hidden="true">{t(SPEED_PROFILE_LETTERS[entry.id])}</i>
            {t(label)}
          </label>
        );
      })}
    </div>
  );
}

function SpeedTargetPicker({ onTargetChange, selected, targets }) {
  const { t } = useLocale();
  const [targetInput, setTargetInput] = useState(null);
  const targetOptions = targetInput === null
    ? []
    : targets.filter((target) => {
        const query = targetInput.trim();
        if (!query) return true;
        return [target.name, target.speed, target.qualifier, t(target.name), t(target.qualifier), ...(target.spirit?.aliases ?? [])].join(" ").toLocaleLowerCase().includes(query.toLocaleLowerCase());
      }).slice(0, 12);

  function lockTarget(target) {
    onTargetChange(target.id);
    setTargetInput(null);
  }

  return (
    <div
      className="ability-speed__target-picker"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setTargetInput(null);
      }}
    >
      <span>{t("目标精灵")}</span>
      <div className="ability-speed__target-input">
        <MagnifyingGlass aria-hidden="true" size={15} />
        <input
          aria-label={t("速度目标精灵")}
          title={speedTargetLabel(selected, t)}
          onChange={(event) => setTargetInput(event.target.value)}
          onFocus={() => setTargetInput("")}
          onClick={() => { if (targetInput === null) setTargetInput(""); }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && targetInput !== null) {
              event.preventDefault();
              event.stopPropagation();
              setTargetInput(null);
              return;
            }
            if (event.key === "Enter" && targetInput !== null) {
              event.preventDefault();
              if (!targetInput.trim()) setTargetInput(null);
              else if (targetOptions[0]) lockTarget(targetOptions[0]);
            }
          }}
          placeholder={t("搜索")}
          role="combobox"
          type="search"
          value={targetInput ?? speedTargetLabel(selected, t)}
        />
        {targetInput !== null ? (
          <div
            aria-label={t("速度目标候选")}
            className="ability-speed__target-options"
            role="listbox"
          >
            {targetOptions.map((target) => (
              <button
                aria-label={t("选择{v0} {v1} {v2}{v3}", { v0: target.name, v1: target.speed, v2: target.profileLabel, v3: target.specialLabel ? ` ${target.specialLabel}` : "" })}
                aria-selected={target.id === selected?.id}
                data-target-id={target.id}
                key={target.id}
                onClick={() => lockTarget(target)}
                onMouseDown={(event) => event.preventDefault()}
                role="option"
                type="button"
              >
                {assetUrl(target.spirit) ? <SpiritImage name={target.name} alt="" loading="lazy" decoding="async" src={assetUrl(target.spirit)} /> : null}
                <span>
                  <strong>{t(target.name)}</strong>
                  <small>{speedTargetMeta(target, {}, t)}</small>
                </span>
                <b>{target.speed}</b>
              </button>
            ))}
            {targetOptions.length === 0 ? <p>{t("无匹配精灵")}</p> : null}
          </div>
        ) : null}
      </div>
      {targetInput === null && selected ? (
        <span className="ability-speed__selected-target">{speedTargetLabel(selected, t)}</span>
      ) : null}
    </div>
  );
}

function SpeedRail({
  activeModifierIds,
  currentSpeed,
  currentSpirit,
  isDraft,
  modifiers,
  onOpenOverview,
  onProfilesChange,
  onToggleModifier,
  onTargetChange,
  openOverviewButtonRef,
  profileIds,
  speedAnalysis,
  targets,
  targetId,
}) {
  const { t } = useLocale();
  const railRef = useRef(null);
  const selectedTargetRef = useRef(null);
  const currentMarkerRef = useRef(null);
  const dragRef = useRef({ active: false, moved: false, scrollLeft: 0, startX: 0 });
  const selected = targets.find((target) => target.id === targetId) ?? targets[0];
  const relation = !selected ? null : currentSpeed > selected.speed ? "faster" : currentSpeed === selected.speed ? "equal" : "slower";
  const comparisonLabel = { faster: "可以先手", equal: "同速需拼速", slower: "无法先手" }[relation];
  const targetGroups = useMemo(() => groupSpeedTargets(targets), [targets]);
  const modifierGroups = Object.values(modifiers.reduce((groups, modifier) => {
    (groups[modifier.groupId] ??= []).push(modifier);
    return groups;
  }, {}));
  const railItems = [
    ...targetGroups.map((group) => {
      const target = group.targets.find((item) => item.id === selected?.id) ?? group.targets[0];
      return {
        id: `speed:${group.speed}`,
        kind: "target",
        speed: group.speed,
        target,
      };
    }),
    { id: "current-configuration", kind: "current", speed: currentSpeed },
  ].sort((left, right) => right.speed - left.speed || left.id.localeCompare(right.id));

  useEffect(() => {
    const viewport = railRef.current;
    const target = selectedTargetRef.current;
    if (!viewport || !target) return;
    function centerMarkers() {
      // Use whole speed markers at both edges, including after a drawer resize.
      const minWidth = Number.parseFloat(getComputedStyle(viewport).getPropertyValue("--marker-min")) || 116;
      const count = Math.max(1, Math.floor(viewport.clientWidth / minWidth));
      const step = viewport.clientWidth / count || minWidth;
      viewport.style.setProperty("--marker-step", step + "px");
      const current = currentMarkerRef.current;
      const left = Math.min(target.offsetLeft, current?.offsetLeft ?? target.offsetLeft);
      const right = Math.max(target.offsetLeft + target.offsetWidth, current ? current.offsetLeft + current.offsetWidth : 0);
      // 相邻时同时展示本体与目标；相距太远时定位目标，避免两个标记都在屏外。
      const center = right - left <= viewport.clientWidth + 1
        ? (left + right) / 2
        : target.offsetLeft + target.offsetWidth / 2;
      viewport.scrollTo?.({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        left: Math.round((center - viewport.clientWidth / 2) / step) * step,
      });
    }
    centerMarkers();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(centerMarkers);
    observer?.observe(viewport);
    return () => observer?.disconnect();
  }, [currentSpeed, profileIds, selected?.id]);

  function startDrag(event) {
    if (event.button !== 0 || event.pointerType === "touch") return;
    dragRef.current = {
      active: true,
      moved: false,
      scrollLeft: railRef.current?.scrollLeft ?? 0,
      startX: event.clientX,
    };
  }

  function moveDrag(event) {
    if (!dragRef.current.active || !railRef.current) return;
    if (event.buttons === 0) {
      dragRef.current.active = false;
      return;
    }
    const delta = event.clientX - dragRef.current.startX;
    if (Math.abs(delta) <= 4 && !dragRef.current.moved) return;
    // 普通点击交给目标按钮，只有实际拖动才接管指针。
    if (!dragRef.current.moved) event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current.moved = true;
    railRef.current.scrollLeft = dragRef.current.scrollLeft - delta;
  }

  function endDrag(event) {
    dragRef.current.active = false;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function selectTarget(targetIdToSelect, event) {
    const dragged = dragRef.current.moved;
    dragRef.current.moved = false;
    // 拦截拖动产生的指针点击，不吞掉键盘或辅助技术的激活。
    if (dragged && event.detail !== 0) return;
    onTargetChange(targetIdToSelect);
  }

  return (
    <section className="ability-section ability-speed" aria-label={t("速度目标")}>
      <header className="ability-section__title">
        <span>1</span>
        <div>
          <h4>{t("速度目标")}</h4>
          <small className="ability-speed__comparison" data-relation={relation}>
            {selected ? t("{v0} {v1} / 目标 {v2} · {v3}", { v0: isDraft ? "试算" : "当前", v1: formatNumber(currentSpeed), v2: formatNumber(selected.speed), v3: comparisonLabel }) : t("选择目标后分析")}
          </small>
          {speedAnalysis && speedAnalysis.status !== "CURRENTLY_REACHED" ? (
            <small>{t(SPEED_STATUS_LABELS[speedAnalysis.status])}</small>
          ) : null}
        </div>
        <div className="ability-speed__controls">
          <SpeedProfilePicker
            onProfilesChange={onProfilesChange}
            profileIds={profileIds}
          />
          <SpeedTargetPicker
            onTargetChange={onTargetChange}
            selected={selected}
            targets={targets}
          />
        </div>
      </header>
      {modifiers.length > 0 ? (
        <div className="ability-speed__modifiers">
          <span>{t("本体额外速度")}</span>
          <div>
            {modifierGroups.map((group) => {
              const stacked = group.every(({ stack }) => Number.isInteger(stack));
              const active = group.find(({ id }) => activeModifierIds.includes(id));
              if (stacked) {
                const name = group[0].label.replace(/（\d+层）$/, "");
                return (
                  <label className="ability-speed__stack" key={group[0].groupId}>
                    <span>{t(name)}</span>
                    <select
                      aria-label={t("{v0}层数", { v0: name })}
                      onChange={(event) => {
                        if (!event.target.value) {
                          if (active) onToggleModifier(active, false);
                          return;
                        }
                        onToggleModifier(group.find(({ id }) => id === event.target.value), true);
                      }}
                      value={active?.id ?? ""}
                    >
                      <option value="">{t("未触发")}</option>
                      {group.map((modifier) => (
                        <option key={modifier.id} value={modifier.id}>
                          {modifier.stack}{t("层 +")}{modifier.amount}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              }
              return group.map((modifier) => (
                <label key={modifier.id}>
                  <input
                    checked={activeModifierIds.includes(modifier.id)}
                    onChange={(event) => onToggleModifier(modifier, event.target.checked)}
                    type="checkbox"
                  />
                  <span>{t(modifier.label)} +{modifier.amount}</span>
                </label>
              ));
            })}
          </div>
          <strong>
            {isDraft ? t("试算") : t("当前")} {formatNumber(currentSpeed)}
          </strong>
        </div>
      ) : null}
      <div
        aria-label={t("速度排行榜横轴")}
        className="ability-speed__viewport"
        onKeyDown={(event) => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          railRef.current?.scrollBy?.({
            behavior: "smooth",
            left: event.key === "ArrowLeft" ? -240 : 240,
          });
        }}
        onPointerCancel={endDrag}
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        ref={railRef}
        role="region"
        tabIndex="0"
      >
        <div className="ability-speed__rail" role="list" aria-label={t("速度排行断点")}>
          <span aria-hidden="true" className="ability-speed__line" />
          {railItems.map((item) => item.kind === "current" ? (
            <div className="ability-speed__marker is-current" key={item.id} ref={currentMarkerRef} role="listitem">
              {assetUrl(currentSpirit) ? <SpiritImage name={currentSpirit?.fullName} alt="" src={assetUrl(currentSpirit)} /> : null}
              <b>{formatNumber(item.speed)}</b>
              <span>{isDraft ? t("试算配置") : t("当前配置")}</span>
            </div>
          ) : (
            <button
              aria-current={item.target.id === selected?.id ? "true" : undefined}
              aria-label={t("选择速度目标{v0}，速度{v1}{v2}", { v0: item.target.name, v1: item.target.speed, v2: item.target.specialLabel ? `，${item.target.specialLabel}` : "" })}
              className={`ability-speed__marker${item.target.id === selected?.id ? " is-target" : ""}`}
              key={item.id}
              onClick={(event) => selectTarget(item.target.id, event)}
              ref={item.target.id === selected?.id ? selectedTargetRef : null}
              role="listitem"
              type="button"
            >
              {assetUrl(item.target.spirit) ? <SpiritImage name={item.target.name} alt="" src={assetUrl(item.target.spirit)} /> : null}
              <b>{item.target.speed}</b>
              <span>{t(item.target.name)}</span>
              <small>
                {speedTargetMeta(item.target, { compact: true }, t)}
              </small>
            </button>
          ))}
        </div>
      </div>
      <button
        className="ability-speed__table-toggle"
        onClick={onOpenOverview}
        ref={openOverviewButtonRef}
        type="button"
      >
        <span>{t("速度一览")}</span>
        <small>{targetGroups.length}{t("档 · 同优先度，仅比较速度")}</small>
      </button>
    </section>
  );
}

export function SpeedOverview({
  location,
  onLocateResult,
  onLocateBase,
  detail,
  detailPanel,
  backButtonRef,
  currentSpeed,
  isDraft = false,
  locateTargetId,
  onBack,
  onProfilesChange,
  onTargetChange,
  profileIds,
  targetId,
  targets,
  standalone = false,
  query = "",
  onQueryChange,
  queryMode = "auto",
  onQueryModeChange,
  defaultProfileIds = DEFAULT_RANKING_PROFILES,
}) {
  const { t } = useLocale();
  const locateTargetRef = useRef(null);
  const referenceRef = useRef(null);
  const scrollRef = useRef(null);
  const [iconOnly, setIconOnly] = useState(true);
  const [jump, setJump] = useState(0);
  const selected = standalone ? null : targets.find((target) => target.id === targetId) ?? targets[0];
  const activeTargetId = standalone ? targetId : selected?.id;
  const targetGroups = useMemo(() => groupSpeedTargets(targets), [targets]);
  const search = speedQuery(query, queryMode);
  // Keep the parsed number/null as a primitive memo dependency.
  const referenceSpeed = standalone ? location?.speed ?? (search.kind === "actual" && search.value !== null ? Number(search.value) : null) : null;
  const reference = useMemo(() => speedReference(targetGroups, referenceSpeed), [targetGroups, referenceSpeed]);
  const referenceValue = reference?.value;
  const matchSummary = standalone && query && reference ? speedMatchSummary(targets, reference.value) : "";
  const namedTargets = standalone && query ? [...new Map(targets.filter(target => search.kind === "text" || target.matchReasons?.some(reason => reason === "图鉴号" || reason === "名称 / 别名")).map(target => [`${target.spiritId}:${target.level ?? 60}`, target])).values()] : [];
  const namedLocations = namedTargets.map(target => <button type="button" key={target.id} onClick={() => onLocateResult?.(target.speed, target.id)}>{t("定位")}{" "}{t(target.name)}</button>);
  const hasBaseMatch = standalone && query && targets.some(target => target.matchReasons?.includes("种族速度"));
  const hasActualMatch = targets.some(target => target.matchReasons?.includes("实际速度"));
  const baseOnlyMatch = hasBaseMatch && !hasActualMatch;
  const displayGroups = baseOnlyMatch ? targetGroups : reference?.groups ?? targetGroups;
  const { isDeferred: isPortraitDeferred, loading: portraitLoading } = useDeferredPortraits(scrollRef, displayGroups);
  const axisItems = useMemo(() => displayGroups.map((group) => ({ key: String(group.speed), value: group.speed })), [displayGroups]);
  const nearestCurrentTarget = standalone ? null : findNearestSpeedTarget(targets, currentSpeed);
  const resolvedLocateTargetId = targets.some((target) => target.id === locateTargetId)
    ? locateTargetId
    : nearestCurrentTarget?.id;

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      locateTargetRef.current?.scrollIntoView?.({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [profileIds, resolvedLocateTargetId]);

  useEffect(() => {
    if (!standalone || referenceValue === undefined || resolvedLocateTargetId) return;
    const frame = requestAnimationFrame(() => {
      const row = referenceRef.current;
      const scroll = scrollRef.current;
      if (row && scroll) scroll.scrollTop += row.getBoundingClientRect().top - scroll.getBoundingClientRect().top - (scroll.querySelector("thead")?.offsetHeight ?? 0);
    });
    return () => cancelAnimationFrame(frame);
  }, [standalone, search.kind, search.value, profileIds, jump, iconOnly, location, referenceValue, resolvedLocateTargetId]);

  return (
    <section
      aria-label={t("速度一览")}
      className={`ability-full-ranking ability-speed-overview${standalone ? " rank-speed-standalone" : ""}${iconOnly ? " is-icon-only" : ""}`}
      onKeyDown={(event) => {
        if (event.key === "Tab" && !standalone) {
          event.stopPropagation();
          trapOverviewFocus(event, event.currentTarget);
          return;
        }
        if (event.key === "Escape") {
          if (standalone && detail) return;
          event.preventDefault();
          event.stopPropagation();
          onBack();
        }
      }}
      role="region"
    >
      {!standalone ? <header>
        <button onClick={onBack} ref={backButtonRef} type="button">
          <ArrowLeft aria-hidden="true" size={17} />{t("返回能力分析")}</button>
        <div>
          <h4>{t("速度一览")}</h4>
          <small>
            {isDraft ? t("试算配置") : t("当前配置")} {formatNumber(currentSpeed)} · {targetGroups.length}{t("档")}</small>
        </div>
      </header> : null}

      <div className="ability-speed-overview__controls">
        <button type="button" className="speed-portrait-toggle" aria-label={iconOnly ? t("显示精灵文字") : t("隐藏精灵文字")} aria-pressed={iconOnly} title={iconOnly ? t("显示精灵文字") : t("隐藏精灵文字")} onClick={() => setIconOnly(!iconOnly)}>{iconOnly ? <Eye size={19} /> : <EyeSlash size={19} />}</button>
        {standalone ? null : <SpeedProfilePicker
          onProfilesChange={onProfilesChange}
          profileIds={profileIds}
        />}
        {standalone ? <label className="rank-search"><MagnifyingGlass size={16} /><input data-search aria-label={t("搜索速度榜精灵")} placeholder={t("搜索名字、图鉴号，或输入速度（如 137）")} value={query} onChange={(event) => onQueryChange(event.target.value)} /></label> : <SpeedTargetPicker
          onTargetChange={onTargetChange}
          selected={selected}
          targets={targets}
        />}
      </div>

      {standalone && query ? <div className="speed-query-guide">

        <div className="speed-reference-summary" role="status">{search.invalid ? <span>{t("请输入非负整数速度值")}</span> : reference ? <><span>{matchSummary ? <span className="speed-match-summary">{matchSummary.split("；").map(item => { const [label, ...value] = item.split("："); return <span key={label}>{t(label)}：<strong>{t(value.join("："))}</strong></span>; })}</span> : null}{t("当前结果比")}{" "}<b>{reference.value}</b>{" "}{t("快")}{" "}<b>{reference.faster}</b>{" "}{t("· 同速")}{" "}<b>{reference.equal}</b>{" "}{t("· 慢")}{" "}<b>{reference.slower}</b>{" "}{t("个配置")}</span><span className="speed-locate-actions">{namedLocations}{hasBaseMatch ? <button type="button" onClick={() => onLocateBase?.(reference.value)}>{t("定位种族")}{" "}{reference.value}</button> : null}{!baseOnlyMatch ? <button type="button" onClick={() => { if (onLocateResult) onLocateResult(reference.value); setJump(jump + 1); }}>{t("定位")}{" "}{reference.value}</button> : null}</span></> : <><span>{search.kind === "base" && search.value !== null ? t("种族速度 {v0} · 按实际速度排列", { v0: search.value }) : t("输入名称找精灵，输入速度看快慢")}</span><span className="speed-locate-actions">{namedLocations}</span></>}</div>
      </div> : null}

      {standalone ? <div className="rank-summary"><SpeedProfilePills onProfilesChange={onProfilesChange} profileIds={profileIds} /><span>{t("共")}{" "}{targetGroups.length}{" "}{t("档 · 同速聚合")}</span><button type="button" onClick={() => {onQueryChange(""); onQueryModeChange("auto"); onProfilesChange([...defaultProfileIds]);}}>{t("重置")}</button></div> : <div className="ability-speed-overview__selection" role="status">
        <span>{isDraft ? t("试算配置") : t("当前配置")} <b>{formatNumber(currentSpeed)}</b></span>
        {selected ? (
          <span>{t("已选目标")}{" "}<b>{t(selected.name)} · {formatNumber(selected.speed)}</b></span>
        ) : null}
      </div>}

      <div className={standalone ? "speed-navigable" : "speed-navigable-inline"}>
      {standalone ? <SpeedAxisNavigator scrollRef={scrollRef} items={axisItems} label={t("速度轴")} /> : null}
      <div ref={scrollRef} className="ability-speed__table-wrap ability-speed-overview__table-wrap">
        <table aria-label={t("速度档位表")} className="ability-speed__table">
          <colgroup>
            <col className="ability-speed__table-value" />
            <col />
          </colgroup>
          <thead>
            <tr>
              <th>{t("速度")}</th>
              <th>{t("精灵 · 最终形态与首领")}</th>
            </tr>
          </thead>
          <tbody>
            {displayGroups.map((group) => (
              <tr
                className={group.speed === reference?.value || group.targets.some((target) => target.id === activeTargetId) ? "is-selected" : ""}
                ref={group.speed === reference?.value ? referenceRef : null}
                data-speed-nav-key={String(group.speed)}
                key={group.speed}
              >
                <th scope="row">
                  <span className="ability-speed-overview__tier-value">{group.speed}{reference ? <small>{group.speed === reference.value ? t("基准") : `${group.speed > reference.value ? "+" : ""}${group.speed - reference.value}`}</small> : null}</span>
                  {group.targets.length ? <small className="ability-speed-overview__tier-count">{t("{count} 个", { count: group.targets.length })}</small> : null}
                </th>
                <td>
                  <div className={`ability-speed__tier-spirits${standalone && iconOnly && group.targets.length ? " is-contained" : ""}`}
                    style={standalone && iconOnly && group.targets.length ? { "--speed-target-count": group.targets.length } : undefined}>
                    {!group.targets.length ? <span className="rank-note">{t("基准位置 · 没有同速配置")}</span> : null}
                    {group.targets.map((target) => {
                      const source = assetUrl(target.spirit);
                      const deferred = isPortraitDeferred(source);
                      return <button
                        aria-label={t("在速度表选择{v0}，速度{v1}{v2}", { v0: target.name, v1: target.speed, v2: target.specialLabel ? `，${target.specialLabel}` : "" })}
                        aria-pressed={target.id === activeTargetId}
                        key={target.id}
                        onClick={() => onTargetChange(target.id)}
                        ref={target.id === resolvedLocateTargetId ? locateTargetRef : null}
                        data-deferred-portrait={deferred ? source : undefined}
                        title={`${target.matchReasons?.length ? `${t("命中{value}", { value: target.matchReasons.map(reason => t(reason)).join(" · ") })} · ` : ""}${t(target.name)} · ${t(target.qualifier)} · ${t(target.formRole === "boss" ? "首领" : "最终形态")}`}
                        type="button"
                      >
                        {source ? deferred ? <span aria-hidden="true" className="speed-portrait-placeholder" /> : <SpiritImage name={target.name} showLoadingName className="speed-portrait-placeholder" alt="" loading={portraitLoading} decoding="async" src={source} /> : null}
                        {iconOnly ? null : <span>
                          <strong>{t(target.name)}</strong>
                          <small>{speedTargetMeta(target, { withoutProfile: true }, t)}</small>
                        </span>}
                        <small className={`speed-profile-badge is-${target.profileId}`}>{speedBadge(target).split("·").map((part) => t(part)).join("·")}</small>
                      </button>;
                    })}
                  </div>
                  {detail && group.targets.some(target => target.id === detail.id) ? detailPanel : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </div>
    </section>
  );
}

function BuildCard({ current, currentDurability, objective, onApply, result, source }) {
  const { t } = useLocale();
  if (!result) {
    return (
      <article className="ability-build-card is-empty">
        <h5>{t(objective.label)}</h5>
        <p>{t("当前锁定条件下没有合法方案。")}</p>
      </article>
    );
  }
  const nature = getNature(result.natureId);
  const natureLabel = nature.id === "neutral"
    ? "普通（无修正）"
    : `${nature.name}（+${STAT_LABELS[nature.upStat]} -${STAT_LABELS[nature.downStat]}）`;
  const applied = isCurrentBuild(result, current);
  return (
    <article className={`ability-build-card${objective?.recommended ? " is-recommended" : ""}`}>
      <header>
        <div>
          <h5>{t(objective.label)}</h5>
          <span>{t("性格：")}{natureLabel}</span>
        </div>
        {objective.recommended ? <b>{t("推荐")}</b> : null}
      </header>
      <div className="ability-build-card__allocation">
        {INVESTMENT_STATS.filter(({ key }) => result.values[key] === 60).map(({ key, label }) => (
          <span key={key}>{t(label)} 60</span>
        ))}
      </div>
      <dl>
        <div>
          <dt>{t("速度")}</dt>
          <dd>{formatNumber(result.effectiveSpeed ?? result.panel.speed)}</dd>
        </div>
        {METRIC_ENTRIES.map(([metric, label]) => {
          const next = result.durability.display[metric];
          const current = currentDurability?.display[metric];
          const delta = Number.isFinite(current) ? next - current : null;
          return (
            <div key={metric}>
              <dt>{t(label)}</dt>
              <dd>
                {formatNumber(next)}
                {Number.isFinite(delta) ? (
                  <small className={delta > 0 ? "is-positive" : delta < 0 ? "is-negative" : ""}>
                    {delta > 0 ? "+" : ""}{formatNumber(delta)}
                  </small>
                ) : null}
              </dd>
            </div>
          );
        })}
      </dl>
      <button disabled={applied} onClick={() => onApply(result)} type="button">
        {applied ? t("当前方案") : getSourceActionLabel(source)}
      </button>
    </article>
  );
}

function nearbyRankingRows(rows, currentSpiritId, limit = 4) {
  const currentIndex = rows.findIndex((entry) => entry.spiritId === currentSpiritId);
  if (currentIndex < 0) return rows.slice(0, limit);
  const start = Math.min(
    Math.max(currentIndex - 1, 0),
    Math.max(rows.length - limit, 0),
  );
  return rows.slice(start, start + limit);
}

function RankingPodium({ active, currentSpiritId, metric, rows }) {
  const { t } = useLocale();
  const visibleRows = nearbyRankingRows(rows, currentSpiritId);
  const currentEntryId = rows.find(entry => entry.spiritId === currentSpiritId)?.id;
  return (
    <section
      aria-label={t("{v0}当前附近排名", { v0: METRIC_LABELS[metric] })}
      className={`ability-ranking-podium${active ? " is-active" : ""}`}
    >
      <h5>{METRIC_LABELS[metric]}</h5>
      <ol>
        {visibleRows.map((entry) => (
          <li
            aria-current={entry.id === currentEntryId ? "true" : undefined}
            className={entry.id === currentEntryId ? "is-current" : ""}
            key={entry.id}
          >
            <span>{entry.globalRank[metric]}</span>
            {assetUrl(entry.spirit) ? <SpiritImage name={entry.name} alt="" src={assetUrl(entry.spirit)} /> : null}
            <strong>{t(entry.name)}</strong>
            <b>{formatNumber(entry.durability.display[metric])}</b>
          </li>
        ))}
      </ol>
    </section>
  );
}

function FullRanking(props) {
  const { t } = useLocale();
  return <FeatureBoundary fallback={<div role="status">{t("正在打开耐久榜…")}</div>}><DurabilityRankingView {...props} /></FeatureBoundary>;
}

export function AbilityWorkbench({
  configuration,
  teamMembers,
  onSelectMember,
  onApplyMember,
  onApplySide,
  onDirtyChange,
  snapshot,
  source,
}) {
  const { t } = useLocale();
  const backButtonRef = useRef(null);
  const currentRankingRowRef = useRef(null);
  const openRankingButtonRef = useRef(null);
  const openSpeedOverviewButtonRef = useRef(null);
  const pendingAppliedConfigurationRef = useRef(null);
  const previousIncomingSignatureRef = useRef(
    serializedConfiguration(configuration),
  );
  const previousSourceIdentityRef = useRef(
    sourceIdentitySignature(configuration, source),
  );
  const scrollRef = useRef(null);
  const restoreScrollRef = useRef(0);
  const sourceSignature = configurationSignature(configuration, source);
  const sourceIdentity = sourceIdentitySignature(configuration, source);
  const incomingSignature = serializedConfiguration(configuration);
  const [baselineSignature, setBaselineSignature] = useState(sourceSignature);
  const [baselineConfiguration, setBaselineConfiguration] = useState(() =>
    cloneConfiguration(configuration),
  );
  const [draft, setDraft] = useState(() => cloneConfiguration(configuration));
  const [detailPage, setDetailPage] = useState("analysis");
  const [rankingResistance, setRankingResistance] = useState(undefined);
  const [lockedDimensions, setLockedDimensions] = useState(() =>
    ["physicalAttack", "magicalAttack"].filter(
      (stat) => Number(configuration?.displayIvs?.[stat]) === 60,
    ),
  );
  const [metric, setMetric] = useState("combined");
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [showCalculation, setShowCalculation] = useState(false);
  const [speedMode, setSpeedMode] = useState("keep");
  const [speedProfileIds, setSpeedProfileIds] = useState(DEFAULT_SPEED_PROFILE_IDS);
  const [activeSpeedModifierIds, setActiveSpeedModifierIds] = useState([]);
  const [targetId, setTargetId] = useState("");
  const [templateId, setTemplateId] = useState("standard-hp-v1");
  const [applyStatus, setApplyStatus] = useState("");

  useEffect(() => {
    const identityChanged = previousSourceIdentityRef.current !== sourceIdentity;
    const configurationChanged =
      previousIncomingSignatureRef.current !== incomingSignature;
    previousSourceIdentityRef.current = sourceIdentity;
    previousIncomingSignatureRef.current = incomingSignature;
    if (!identityChanged && !configurationChanged) return;
    if (
      !identityChanged &&
      pendingAppliedConfigurationRef.current === incomingSignature
    ) {
      pendingAppliedConfigurationRef.current = null;
      return;
    }

    const nextConfiguration = JSON.parse(incomingSignature);
    const nextSource = JSON.parse(sourceIdentity).source;
    setDraft(nextConfiguration);
    setBaselineConfiguration(nextConfiguration);
    setBaselineSignature(configurationSignature(nextConfiguration, nextSource));
    setLockedDimensions(
      ["physicalAttack", "magicalAttack"].filter(
        (stat) => Number(nextConfiguration?.displayIvs?.[stat]) === 60,
      ),
    );
    setDetailPage("analysis");
    setActiveSpeedModifierIds([]);
    if (identityChanged) {
      setSpeedMode("keep");
      setSpeedProfileIds(DEFAULT_SPEED_PROFILE_IDS);
      setTargetId("");
    }
    setApplyStatus("");
  }, [incomingSignature, sourceIdentity]);

  const spirit = useMemo(
    () => (snapshot.spirits ?? []).find((entry) => entry.id === draft?.spiritId) ?? null,
    [draft?.spiritId, snapshot.spirits],
  );
  const ready = Boolean(draft && spirit && hasCompleteRaceStats(spirit.raceStats));
  const validation = useMemo(
    () => validateAbilityInvestment({ values: draft?.displayIvs ?? {} }),
    [draft?.displayIvs],
  );
  const configured = useMemo(() => ready ? calculationConfiguration(draft, spirit) : null, [ready, draft, spirit]);
  const baselineConfigured = useMemo(() => ready ? calculationConfiguration(baselineConfiguration, spirit) : null, [ready, baselineConfiguration, spirit]);
  const panel = useMemo(
    () =>
      configured
        ? calculateAllPanelStats({
            displayIvs: configured.displayIvs,
            natureMultipliers: getNatureMultipliers(configured.natureId),
            spirit: configured.spirit,
            level: configured.level ?? 60,
          })
        : null,
    [configured],
  );
  const baselinePanel = useMemo(
    () =>
      baselineConfigured
        ? calculateAllPanelStats({
            displayIvs: baselineConfigured.displayIvs,
            natureMultipliers: getNatureMultipliers(
              baselineConfigured.natureId,
            ),
            spirit: baselineConfigured.spirit,
            level: baselineConfigured.level ?? 60,
          })
        : null,
    [baselineConfigured],
  );
  const baselineDurability = useMemo(
    () =>
      baselinePanel
        ? calculateDurability({
            magicalDefense: baselinePanel.magicalDefense,
            maxHp: baselinePanel.hp,
            physicalDefense: baselinePanel.physicalDefense,
          })
        : null,
    [baselinePanel],
  );
  const speedTargets = useMemo(() => groupSpeedTargets(
    createSpeedTargetCatalog({ snapshot, profiles: speedProfileIds }).map((target) =>
      target.specialLabel ? target : { ...target, id: `${target.profileId}:${target.id}` }),
  ).flatMap(({ targets }) => targets), [snapshot, speedProfileIds]);
  const speedModifiers = useMemo(
    () => panel ? createSpeedModifiers({
      configuration: draft,
      currentSpeed: panel.speed,
      snapshot,
      spirit,
    }) : [],
    [draft, panel, snapshot, spirit],
  );
  const activeSpeedModifiers = speedModifiers.filter((modifier) =>
    activeSpeedModifierIds.includes(modifier.id),
  );
  const speedBonus = activeSpeedModifiers.reduce(
    (total, modifier) => total + modifier.amount,
    0,
  );
  const nearestTarget = panel
    ? findNearestSpeedTarget(speedTargets, panel.speed + speedBonus)
    : null;
  const selectedTarget = speedTargets.find((entry) => entry.id === targetId) ?? nearestTarget;
  const resolvedTargetId = selectedTarget?.id ?? "";
  // Percentage-based speed modifiers must be recomputed from the final candidate speed.
  const speedBonusForSpeed = useMemo(() => {
    if (!activeSpeedModifierIds.length) return undefined;
    const cache = new Map();
    return (currentSpeed) => {
      if (!cache.has(currentSpeed)) cache.set(currentSpeed, createSpeedModifiers({
        configuration: draft, currentSpeed, snapshot, spirit,
      }).filter(({ id }) => activeSpeedModifierIds.includes(id))
        .reduce((total, modifier) => total + modifier.amount, 0));
      return cache.get(currentSpeed);
    };
  }, [activeSpeedModifierIds, draft, snapshot, spirit]);
  const speedAnalysis = useMemo(
    () =>
      configured && selectedTarget
        ? analyzeSpeedBreakpoints({
            configuration: configured,
            rulesetId: BINARY_60_MAX3_RULESET_ID,
            snapshotId: snapshot.meta?.id,
            speedBonus,
            speedBonusForSpeed,
            target: selectedTarget.speed,
          })
        : null,
    [configured, selectedTarget, snapshot.meta?.id, speedBonus, speedBonusForSpeed],
  );
  const speedConstraint = useMemo(() => speedMode === "at-least"
    ? { flatBonus: speedBonus, speedBonusForSpeed, mode: "at-least", targetSpeed: selectedTarget?.speed }
    : { flatBonus: speedBonus, speedBonusForSpeed, mode: speedMode }, [speedBonus, speedBonusForSpeed, speedMode, selectedTarget?.speed]);
  const recommendations = useMemo(() => {
    if (!configured || !validation.valid) return null;
    return recommendDurabilityBuilds({
      current: configured,
      compareDefensiveNatures: true,
      lockedDimensions,
      rulesetId: BINARY_60_MAX3_RULESET_ID,
      snapshotId: snapshot.meta?.id,
      speedConstraint,
    });
  }, [configured, lockedDimensions, snapshot.meta?.id, speedConstraint, validation.valid]);
  const previewRanking = useMemo(() => createDurabilityRanking({
    spiritFilterRevision: snapshot.meta?.revisions?.spiritFilter,
    spirits: snapshot.spirits ?? [],
    templateId: "standard-hp-v1",
  }), [snapshot.meta?.revisions?.spiritFilter, snapshot.spirits]);
  const previewRankings = useMemo(() => Object.fromEntries(
    Object.keys(METRIC_LABELS).map((sortBy) => [sortBy, selectDurabilityRanking(previewRanking, { sortBy }).rows]),
  ), [previewRanking]);
  const currentRankingEntry = previewRankings.combined.find(
    (entry) => entry.spiritId === spirit?.id,
  );
  const currentExclusion = previewRanking.excluded.find((entry) => entry.spiritId === spirit?.id);
  const dirty = Boolean(
    draft && configurationSignature(draft, source) !== baselineSignature,
  );

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  if (!configuration || !spirit) {
    return (
      <section aria-label={t("能力分析")} className="ability-workbench ability-workbench--empty">
        <Crosshair aria-hidden="true" size={34} />
        <h4>{t("先选择一只精灵")}</h4>
        <p>{t("能力分析每次只处理当前成员或临时攻防方配置。")}</p>
      </section>
    );
  }

  if (!ready) {
    return (
      <section aria-label={t("能力分析")} className="ability-workbench ability-workbench--empty">
        <Info aria-hidden="true" size={34} />
        <h4>{t("种族值待确认")}</h4>
        <p>{t("当前精灵缺少完整六维，暂时无法进行能力分析。")}</p>
      </section>
    );
  }

  function updateDraft(next) {
    setDraft(next);
  }

  function updateInvestment(stat, selected) {
    const transition = transitionAbilityInvestment({
      rulesetId: BINARY_60_MAX3_RULESET_ID,
      selected,
      stat,
      values: draft.displayIvs,
    });
    if (transition.changed) {
      updateDraft({ ...draft, displayIvs: transition.values });
    }
  }

  function replaceInvestment(removeStat, addStat) {
    const removed = transitionAbilityInvestment({
      rulesetId: BINARY_60_MAX3_RULESET_ID,
      selected: false,
      stat: removeStat,
      values: draft.displayIvs,
    });
    const added = transitionAbilityInvestment({
      rulesetId: BINARY_60_MAX3_RULESET_ID,
      selected: true,
      stat: addStat,
      values: removed.values,
    });
    if (removed.changed && added.changed) {
      updateDraft({ ...draft, displayIvs: added.values });
    }
  }

  function applyBuild(result) {
    if (!isDurabilityBuildApplicable({ current: configured, candidate: result, lockedDimensions, speedConstraint })) {
      setApplyStatus("方案不再满足当前约束，请重新选择");
      return;
    }
    const next = {
      ...draft,
      displayIvs: { ...result.values },
      natureId: result.natureId,
    };
    const nextIncomingSignature = serializedConfiguration(next);
    pendingAppliedConfigurationRef.current = nextIncomingSignature;
    const applied =
      source?.kind === "side"
        ? onApplySide?.(next)
        : onApplyMember?.(next);
    if (applied === false) {
      pendingAppliedConfigurationRef.current = null;
      setApplyStatus("应用失败，请重试");
      return;
    }
    setDraft(next);
    setBaselineConfiguration(cloneConfiguration(next));
    setBaselineSignature(configurationSignature(next, source));
    setApplyStatus(`方案已${getSourceActionLabel(source)}`);
  }

  function openFullRanking() {
    const scrollContainer =
      scrollRef.current?.closest(".team-drawer__editor-pane") ??
      scrollRef.current;
    restoreScrollRef.current = scrollContainer?.scrollTop ?? 0;
    setDetailPage("ranking");
    requestAnimationFrame(() => {
      const nextScrollContainer =
        scrollRef.current?.closest(".team-drawer__editor-pane") ??
        scrollRef.current;
      if (nextScrollContainer) nextScrollContainer.scrollTop = 0;
      currentRankingRowRef.current?.scrollIntoView?.({ block: "center" });
      backButtonRef.current?.focus({ preventScroll: true });
    });
  }

  function closeFullRanking() {
    setDetailPage("analysis");
    requestAnimationFrame(() => {
      const scrollContainer =
        scrollRef.current?.closest(".team-drawer__editor-pane") ??
        scrollRef.current;
      if (scrollContainer) {
        scrollContainer.scrollTop = restoreScrollRef.current;
      }
      openRankingButtonRef.current?.focus();
    });
  }

  function openSpeedOverview() {
    const scrollContainer =
      scrollRef.current?.closest(".team-drawer__editor-pane") ??
      scrollRef.current;
    restoreScrollRef.current = scrollContainer?.scrollTop ?? 0;
    setDetailPage("speed");
    requestAnimationFrame(() => {
      const nextScrollContainer =
        scrollRef.current?.closest(".team-drawer__editor-pane") ??
        scrollRef.current;
      if (nextScrollContainer) nextScrollContainer.scrollTop = 0;
      backButtonRef.current?.focus({ preventScroll: true });
    });
  }

  function closeSpeedOverview() {
    setDetailPage("analysis");
    requestAnimationFrame(() => {
      const scrollContainer =
        scrollRef.current?.closest(".team-drawer__editor-pane") ??
        scrollRef.current;
      if (scrollContainer) {
        scrollContainer.scrollTop = restoreScrollRef.current;
      }
      openSpeedOverviewButtonRef.current?.focus();
    });
  }

  if (detailPage === "speed") {
    return (
      <div className="ability-workbench" ref={scrollRef}>
        <SpeedOverview
          backButtonRef={backButtonRef}
          currentSpeed={panel.speed + speedBonus}
          isDraft={dirty}
          locateTargetId={targetId}
          onBack={closeSpeedOverview}
          onProfilesChange={(nextProfileIds) => {
            setSpeedProfileIds(nextProfileIds);
            setApplyStatus("");
          }}
          onTargetChange={(nextTargetId) => {
            if (!nextTargetId) return;
            setTargetId(nextTargetId);
            setApplyStatus("");
          }}
          profileIds={speedProfileIds}
          targetId={resolvedTargetId}
          targets={speedTargets}
        />
      </div>
    );
  }

  if (detailPage === "ranking") {
    return (
      <div className="ability-workbench" ref={scrollRef}>
        <FullRanking
          snapshot={snapshot}
          resistance={rankingResistance}
          setResistance={setRankingResistance}
          backButtonRef={backButtonRef}
          currentRowRef={currentRankingRowRef}
          currentSpiritId={spirit.id}
          metric={metric}
          onBack={closeFullRanking}
          query={query}
          roleFilter={roleFilter}
          setMetric={setMetric}
          setQuery={setQuery}
          setRoleFilter={setRoleFilter}
          setTemplateId={setTemplateId}
          templateId={templateId}
        />
      </div>
    );
  }

  const displayedBuilds = BUILD_OBJECTIVES.map((objective) => ({
    key: objective.key, objective, result: recommendations?.results?.[objective.key] ?? null,
  }));
  const manualControls = (
    <details className="ability-manual" open={!validation.valid || undefined}>
      <summary>
        <strong>{t("手动微调")}</strong>
        <span>{t(getNature(draft.natureId).name)} · {t(INVESTMENT_STATS
          .filter(({ key }) => Number(draft.displayIvs[key]) > 0)
          .map(({ key, label }) => `${label} ${draft.displayIvs[key]}`)
          .join(" / ") || t("无个体投入"))}</span>
      </summary>
      <div className="ability-draft-controls">
        <InvestmentPicker
          natureId={draft.natureId}
          onChange={updateInvestment}
          onReplace={replaceInvestment}
          panel={panel}
          validation={validation}
          values={draft.displayIvs}
        />
        <label className="ability-draft-nature">
          <span>{t("性格")}</span>
          <NatureSelect
            ariaLabel={t("能力分析性格")}
            onChange={(natureId) => updateDraft({ ...draft, natureId })}
            value={draft.natureId}
          />
        </label>
      </div>
    </details>
  );

  return (
    <div
      aria-label={t("能力分析")}
      className="ability-workbench"
      ref={scrollRef}
      role="region"
    >
      <CurrentSummary durability={baselineDurability} panel={baselinePanel} label={source?.kind === "side" ? t("当前配置") : t("已保存配置")} />
      {dirty ? (
        <p className="ability-draft-status" role="status">{t("试算草稿 · 尚未")}{source?.kind === "side" ? t("应用回计算器") : t("应用到成员")}
        </p>
      ) : null}

      {!validation.valid ? (
        <>
          <div className="ability-rule-warning" role="alert">
            <Info aria-hidden="true" size={19} weight="fill" />
            <div>
              <strong>{t("历史配置不符合个体值分配规则")}</strong>
              <span>{t("原值已保留，计算暂停。请在草稿中明确改为最多三项 60。")}</span>
            </div>
            <button
              onClick={() =>
                updateDraft({
                  ...draft,
                  displayIvs: Object.fromEntries(INVESTMENT_STATS.map(({ key }) => [key, 0])),
                })
              }
              type="button"
            >{t("清空个体值并重选")}</button>
          </div>
          {manualControls}
        </>
      ) : (
        <>
          <SpeedRail
            activeModifierIds={activeSpeedModifierIds}
            currentSpeed={panel.speed + speedBonus}
            currentSpirit={spirit}
            isDraft={dirty}
            modifiers={speedModifiers}
            onOpenOverview={openSpeedOverview}
            onProfilesChange={(nextProfileIds) => {
              setSpeedProfileIds(nextProfileIds);
              setApplyStatus("");
            }}
            onTargetChange={(nextTargetId) => {
              if (!nextTargetId) return;
              setTargetId(nextTargetId);
              setApplyStatus("");
            }}
            onToggleModifier={(modifier, selected) => {
              setActiveSpeedModifierIds((current) => selected
                ? [
                    ...current.filter((id) =>
                      speedModifiers.find((entry) => entry.id === id)?.groupId !== modifier.groupId,
                    ),
                    modifier.id,
                  ]
                : current.filter((id) => id !== modifier.id));
              setApplyStatus("");
            }}
            openOverviewButtonRef={openSpeedOverviewButtonRef}
            speedAnalysis={speedAnalysis}
            profileIds={speedProfileIds}
            targetId={resolvedTargetId}
            targets={speedTargets}
          />
          {teamMembers && <TeamSpeedOrder snapshot={snapshot} members={teamMembers} currentIndex={source?.index}
            opponentSpeed={selectedTarget?.speed} onSelect={onSelectMember} />}

          {manualControls}
          <section aria-label={t("耐久方案对比")} className="ability-section ability-builds">
            <header className="ability-section__title">
              <span>2</span>
              <div>
                <h4>{t("耐久方案对比")}</h4>
              </div>
              <div className="ability-build-constraints">
                <label>
                  <span>{t("速度")}</span>
                  <select
                    aria-label={t("推荐速度约束")}
                    onChange={(event) => {
                      setSpeedMode(event.target.value);
                    }}
                    value={speedMode}
                  >
                    <option value="keep">{t("保留当前速度")}</option>
                    <option value="at-least">{t("达到目标速度")}</option>
                    <option value="unlocked">{t("只看耐久")}</option>
                  </select>
                </label>
                {["physicalAttack", "magicalAttack"].map((stat) => {
                  const label = INVESTMENT_STATS.find((entry) => entry.key === stat).label;
                  const locked = lockedDimensions.includes(stat);
                  return (
                    <button
                      aria-pressed={locked}
                      key={stat}
                      onClick={() => {
                        setLockedDimensions((current) =>
                          locked
                            ? current.filter((entry) => entry !== stat)
                            : [...current, stat],
                        );
                      }}
                      type="button"
                    >
                      {locked ? <LockSimple aria-hidden="true" size={14} /> : <LockSimpleOpen aria-hidden="true" size={14} />}
                      {t(label)}{locked ? t("已锁") : t("未锁")}
                    </button>
                  );
                })}
              </div>
            </header>
            {recommendations?.status === "no-solution" ? (
              <p className="ability-builds__conflict">{t("当前锁定和速度目标冲突，未生成非法方案。")}{recommendations.conflicts[0]?.code === "SPEED_TARGET_UNREACHABLE" ? t("即使速度60也无法达到。") : t("请解除锁定或调整速度约束。")}
              </p>
            ) : null}
            <div className="ability-build-grid">
              {displayedBuilds.map(({ key, objective, result }) => (
                <BuildCard
                  current={baselineConfiguration}
                  currentDurability={baselineDurability}
                  key={key}
                  objective={objective}
                  onApply={applyBuild}
                  result={result ? { ...result, objective: objective.key } : null}
                  source={source}
                />
              ))}
            </div>
            {applyStatus ? (
              <p className="ability-apply-status" role="status">{applyStatus}</p>
            ) : null}
            <button className="ability-calculation-toggle" onClick={() => setShowCalculation((current) => !current)} type="button">
              {showCalculation ? t("收起计算依据") : t("查看计算依据")}
            </button>
            {showCalculation ? (
              <div className="ability-calculation-note">
                <code>{t("物理 = 最大生命 × 物防")}</code>
                <code>{t("魔法 = 最大生命 × 魔防")}</code>
                <code>{t("综合 = 最大生命 × 物防 × 魔防 ÷ (物防 + 魔防)")}</code>
                <span>{t("展示值统一 Math.round；推荐仅枚举 0/60 且不超过三项的合法组合。")}</span>
              </div>
            ) : null}
          </section>

          <section aria-label={t("标准耐久榜定位")} className="ability-section ability-ranking-preview">
            <header className="ability-section__title">
              <span>3</span>
              <div>
                <h4>{t("标准耐久榜定位")}</h4>
              </div>
              <span className="ability-ranking-template">{t("仅最终形态 + 首领")}</span>
            </header>
            {currentRankingEntry ? (
              <div className="ability-ranking-current">
                <span aria-hidden="true">✓</span>
                {t(currentRankingEntry.name)}{t("：物理第")}{" "}{currentRankingEntry.globalRank.physical}{t("、魔法第")}{" "}{currentRankingEntry.globalRank.magical}{t("、综合第")}{" "}{currentRankingEntry.globalRank.combined}
              </div>
            ) : (
              <div className="ability-ranking-current is-excluded">
                <Info aria-hidden="true" size={17} weight="fill" />
                {t(spirit.fullName)}{t("未入榜：")}{t(exclusionLabel(currentExclusion?.reason))}
              </div>
            )}
            <div
              aria-label={t("榜单预览指标")}
              className="ability-ranking-preview-metrics"
              role="group"
            >
              {Object.entries(METRIC_LABELS).map(([key, label]) => (
                <button
                  aria-pressed={metric === key}
                  key={key}
                  onClick={() => setMetric(key)}
                  type="button"
                >
                  {t(label)}
                </button>
              ))}
            </div>
            <div className="ability-ranking-grid">
              <RankingPodium active={metric === "physical"} currentSpiritId={spirit.id} metric="physical" rows={previewRankings.physical} />
              <RankingPodium active={metric === "magical"} currentSpiritId={spirit.id} metric="magical" rows={previewRankings.magical} />
              <RankingPodium active={metric === "combined"} currentSpiritId={spirit.id} metric="combined" rows={previewRankings.combined} />
            </div>
            <footer>
              <button onClick={openFullRanking} ref={openRankingButtonRef} type="button">{t("查看完整耐久榜")}</button>
            </footer>
          </section>
        </>
      )}
    </div>
  );
}
