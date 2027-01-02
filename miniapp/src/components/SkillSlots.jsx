import { useEffect, useState } from "react";
import Taro from "@tarojs/taro";
import { skillNoteGap } from "../platform/result-interaction.js";
import SkillUsageSummary from "./SkillUsageSummary.jsx";
import { Text, View } from "@tarojs/components";
import SingleSkillResultRow from "./SingleSkillResultRow.jsx";
import SkillEditor from "./SkillEditor.jsx";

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
    if (onSwap || !avoidFooter || !hasNote) return;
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
  if (onSwap) return (
    <SkillEditor
      choices={choices}
      fallbackSkills={fallbackSkills}
      label={label}
      onChange={onChange}
      onSwap={onSwap}
      rows={rows}
      showSkillIcons={showSkillIcons}
      slotCount={slotCount}
      values={values}
    />
  );
  return (
    <View
      aria-label={`${label}四技能`}
      className="skill-slots skill-slots--matrix"
    >
      {Array.from({ length: slotCount }, (_, index) => {
        const row = rows[index];
        const fixed = Boolean(values[index]?.fixedSlotSource);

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
