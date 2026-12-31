import { useEffect, useState } from "react";
import Taro from "@tarojs/taro";
import { skillNoteGap } from "../platform/result-interaction.js";
import SkillUsageSummary from "./SkillUsageSummary.jsx";
import { Button, Text, View } from "@tarojs/components";
import SingleSkillResultRow from "./SingleSkillResultRow.jsx";

export default function SkillSlots({
  avoidFooter,
  choices,
  fallbackSkills = [],
  label,
  onChange,
  onOpenResult,
  onSelect,
  onSwap,
  presentation,
  resultsHidden = false,
  rows = [],
  selectedIndex,
  showSkillIcons = true,
  values,
}) {
  const [gap, setGap] = useState(0);
  const hasNote = presentation?.description || presentation?.effectHint || presentation?.usageSummary;
  useEffect(() => {
    if (!avoidFooter || !hasNote) return;
    let active = true;
    const measure = () => Taro.nextTick?.(() => {
      if (!active) return;
      const query = Taro.createSelectorQuery?.();
      if (!query?.selectViewport) return;
      query.select(".skill-panel--active .skill-context-note").boundingClientRect();
      query.select(".result-bar").boundingClientRect();
      query.selectViewport().scrollOffset();
      query.exec(([note, footer, viewport] = []) => {
        if (!active || !note || !footer || !Number.isFinite(viewport?.scrollTop)) return;
        setGap(previous => skillNoteGap(note, footer, viewport.scrollTop, previous));
      });
    });
    measure();
    Taro.onWindowResize?.(measure);
    return () => {
      active = false;
      Taro.offWindowResize?.(measure);
    };
  }, [avoidFooter, hasNote, presentation, onSwap]);

  const slotCount = Math.max(4, values?.length ?? 0, rows?.length ?? 0);
  return (
    <View
      aria-label={`${label}四技能`}
      className={onSwap ? "skill-slots skill-slots--matrix slot-order" : "skill-slots skill-slots--matrix"}
    >
      {onSwap ? (
        <Text className="exchange-tip" role="status">
          第{selectedIndex + 1}格「{rows[selectedIndex]?.skillName ?? fallbackSkills[selectedIndex]?.name}」与哪一格交换？
        </Text>
      ) : null}
      {Array.from({ length: slotCount }, (_, index) => {
        const row = rows[index];
        const fixed = Boolean(values[index]?.fixedSlotSource);
        if (onSwap) {
          const name = row?.skillName ?? fallbackSkills[index]?.name ?? "空位";
          return (
            <Button key={index} aria-label={`与第${index + 1}格${name}换位`}
              className={fixed || index === selectedIndex ? "exchange-target exchange-target--locked" : "exchange-target"} disabled={fixed || index === selectedIndex}
              hoverClass="button-hover" onClick={() => onSwap(index)}>
              <Text className="exchange-target__number">{index + 1}</Text>{name}{fixed ? " · 固定" : ""}
            </Button>
          );
        }

        return (
          <SingleSkillResultRow
            choices={choices}
            compact
            otherSlots={values.map((entry, i) => i === index ? null : entry)}
            fixed={fixed}
            fallbackSkill={fallbackSkills[index] ?? row}
            label={`${label}技能 ${index + 1}`}
            key={index}
            onChange={(value) => {
              onChange(index, value);
              onSelect(index);
            }}
            onOpen={values[index] == null ? undefined : () => onSelect(index)}
            onOpenResult={() => {
              if (selectedIndex === index) onOpenResult?.(index);
              else onSelect(index);
            }}
            resultsHidden={resultsHidden}
            row={row}
            selected={selectedIndex === index}
            showSkillIcons={showSkillIcons}
            value={values[index]}
          />
        );
      })}
      {hasNote ? (
        <View
          aria-label={`${label}\u5f53\u524d\u6280\u80fd\u8bf4\u660e`}
          className="skill-context-note"
          style={avoidFooter && gap ? { "--note-gap": `${gap}px` } : undefined}
        >
          {presentation.description ? (
            <Text className="skill-context-note__description">
              {presentation.description}
            </Text>
          ) : null}
          <SkillUsageSummary summary={presentation.usageSummary} usage={presentation.usage} nextHint={presentation.effectHint} details={presentation.usageDetails} />
          {presentation.effectHint && !presentation.usageSummary ? (
            <Text className={presentation.usageSummary ? "skill-usage__next" : "skill-context-note__effect"}>
              {presentation.effectHint}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
