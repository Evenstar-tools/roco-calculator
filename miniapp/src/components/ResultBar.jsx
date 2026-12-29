import { forwardRef, useEffect } from "react";
import Taro from "@tarojs/taro";
import { Button, Text, View } from "@tarojs/components";
import { RESULT_TRIGGER_ID } from "../platform/result-interaction.js";
import { actualDamagePercent, battleReport, damagePresentation, resultTone, shortForm } from "../view-models/result-presentation.js";
import DamageSegments from "./DamageSegments.jsx";
import CurrentHpInput from "./CurrentHpInput.jsx";

const ResultBar = forwardRef(function ResultBar(
  {
    mode = "single",
    onCurrentHpChange,
    onHeightChange,
    open,
    onOpen,
    onOpenComparison,
    selectedSkillIndex = 0,
    targetKey,
    view,
  },
  ref,
) {
  const exact = view?.status === "exact";
  const result = view?.selectedResult;
  const presentation = battleReport(view);
  const damageTone = resultTone(exact ? presentation.percent : null);
  const { fallen, freezeText, hpChange, outcome, percentText, split } = presentation;
  const adjusted = view?.defenderHp < view?.defenderMaxHp;
  const transition = adjusted && !fallen && !presentation.lethal && !freezeText && !split && hpChange;
  const detail = split || freezeText || (presentation.lethal ? hpChange : "");
  const damagePercent = percentText || "—";
  const source = shortForm(view?.attackerName) ?? "出招";
  const target = shortForm(view?.defenderName) ?? "目标";
  const species = source.split("·")[0] + "·";
  const pairedForms = source !== target && source.startsWith(species) && target.startsWith(species);
  const stacked = presentation.label === "伤害" && (detail || transition || String(presentation.damage).length > 2);
  const targetHp = Number.isFinite(view?.defenderHp)
    ? view.defenderHp
    : "";
  const targetMaxHp = Number.isFinite(view?.defenderMaxHp)
    ? view.defenderMaxHp
    : null;
  const unresolved = view?.message === "非伤害技能不计算伤害" ? "非伤害技能" : view?.message ?? "请选择技能";
  const skillCount = Math.max(1, view?.rows?.length ?? 0);
  const skillPosition = mode === "four"
    ? `${Math.min(skillCount - 1, Math.max(0, selectedSkillIndex)) + 1}/${skillCount}`
    : null;

  useEffect(() => {
    if (!onHeightChange) return;
    let active = true;
    const report = rect => {
      if (active && rect?.height > 0) onHeightChange(Math.ceil(rect.height));
    };
    const element = typeof document !== "undefined" ? document.querySelector(".result-bar") : null;
    const measure = () => {
      if (element) report(element.getBoundingClientRect());
      else Taro.createSelectorQuery?.().select(".result-bar").boundingClientRect(report).exec();
    };
    const observer = element && typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(element);
    let timer;
    if (!element && typeof Taro.nextTick === "function") Taro.nextTick(measure);
    else timer = setTimeout(measure, 0);
    Taro.onWindowResize?.(measure);
    return () => {
      active = false;
      clearTimeout(timer);
      observer?.disconnect();
      Taro.offWindowResize?.(measure);
    };
  }, [onHeightChange, view, mode, onOpenComparison]);

  return (
    <View aria-label="当前伤害结果" className={onOpenComparison ? "result-bar result-bar--compare" : "result-bar"}>
      <View className="result-bar__matchup">
        <View className="result-bar__names">
          <Text className="result-bar__attacker-name" aria-label={source}>{pairedForms ? source.slice(species.length) : source}</Text>
          <Text className="result-bar__arrow">→</Text>
          <Text className="result-bar__defender-name" aria-label={target}>{pairedForms ? target.slice(species.length) : target}</Text>
        </View>
        <View className="result-bar__skill-row">
          <Text className="result-bar__skill">
            {result?.skillName ?? view?.rows?.[selectedSkillIndex]?.skillName ?? (exact ? "" : unresolved)}
          </Text>
          {skillPosition ? (
            <Text className="result-bar__skill-position">{skillPosition}</Text>
          ) : null}
        </View>
      </View>
      <View className={detail ? "result-bar__metrics has-detail" : "result-bar__metrics"}>
        {exact ? <>
        <View className={stacked ? "result-bar__primary-value bar-stack" : "result-bar__primary-value"}>
          <Text aria-label={fallen ? "理论伤害" : "确定性伤害"} className="result-bar__damage">
            {exact ? presentation.damage ?? "—" : "--"}
          </Text>
          <View className="result-bar__metric-copy">
            <Text className="result-bar__metric-label">{presentation.label}</Text>
            {percentText ? <Text className="result-bar__ratio">满血 <Text
              aria-label={presentation.detail ?? `伤害占目标生命上限 ${damagePercent}`}
              className={`result-bar__percent result-bar__percent--${damageTone}`}
            >
              {damagePercent}
            </Text></Text> : null}
          </View>
        </View>
        <View className="result-bar__verdict">
          <Text className={`result-bar__remaining result-bar__mobile-remaining${presentation.lethal ? " is-lethal" : ""}`}>
            {transition || outcome}
          </Text>
          {detail ? <Text className="result-bar__detail">{detail}</Text> : null}
        </View>
        </> : <Text className="result-bar__unknown">{unresolved}</Text>}
      </View>
      <View className="result-bar__health">
        <View aria-label={presentation.detail ?? "伤害占目标生命比例"} className="result-bar__track">
          <View className="result-bar__track-line">
            <DamageSegments presentation={presentation} className={`result-bar__track-fill result-bar__track-fill--${damageTone}`} />
          </View>
          <Text className="result-bar__track-value">
            {exact ? damagePercent : "--"}
          </Text>
        </View>
        <View className="result-bar__target-hp">
          <Text>目标 HP</Text>
          <CurrentHpInput
            label="结果栏目标当前生命"
            className="result-bar__target-input"
            maxHp={targetMaxHp}
            onChange={onCurrentHpChange}
            resetKey={targetKey}
            value={targetHp}
          />
          <Text className="result-bar__target-max">
            {targetMaxHp === null ? "/ --" : `/ ${targetMaxHp}`}
          </Text>
        </View>
      </View>
      {view?.rows?.length ? (
        <View aria-label="技能结果概览" className="result-bar__rows">
          {view.rows.slice(0, 4).map((row, index) => {
            const rowExact =
              row?.status === "exact" &&
              Number.isFinite(row?.hpPercent);
            const rowPresentation = damagePresentation(row);
            const rowTone = resultTone(rowExact ? rowPresentation.percent : null);
            return (
              <View
                className="result-bar__row"
                key={`${row?.skillId ?? "slot"}-${index}`}
              >
                <Text className="result-bar__row-index">{index + 1}</Text>
                <Text className="result-bar__row-name">
                  {row?.skillName ?? `技能 ${index + 1}`}
                </Text>
                <View className="result-bar__row-track">
                  <DamageSegments presentation={rowPresentation} className={`result-bar__row-track-fill--${rowTone}`} />
                </View>
                <Text className="result-bar__row-damage">
                  {rowExact ? rowPresentation.damage ?? "—" : "--"}
                </Text>
                <Text
                  className={`result-bar__row-percent result-bar__row-percent--${rowTone}`}
                >
                  {rowExact ? `${actualDamagePercent(rowPresentation).toFixed(1)}%` : "--"}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
      <View className="dc-result-actions">
      {result?.gainSummary ? (
        <View className="result-bar__gains result-sheet__conditions" aria-label="计算条件">
          <Text className="result-sheet__section-title">计算条件</Text>
          <Text className="result-sheet__gains"><Text className="result-sheet__gain-label">增益来源</Text>　{result.gainSummary}</Text>
        </View>
      ) : null}
      <Button
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="展开伤害结果"
        className="result-bar__action"
        id={RESULT_TRIGGER_ID}
        onClick={onOpen}
        ref={ref}
        tabIndex={0}
      >
        <Text className="result-bar__action-label">详情</Text>
      </Button>
      {onOpenComparison ? <Button className="dc-entry" onClick={onOpenComparison}>承伤对比</Button> : null}
      </View>
    </View>
  );
});

export default ResultBar;
