import { useEffect, useState } from "react";
import { Button, Input, Text, View } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { openTool } from "../services/tool-bridge.js";
import {
  MARK_DEFINITIONS,
  dragonBiteAttackLevelBonus,
  normalizeMarksState,
} from "../shared/domain/marks.js";

const SIDE_LABELS = {
  attacker: "攻击方",
  defender: "防守方",
};

const POLARITY_LABELS = {
  negative: "负面",
  positive: "正面",
};

export function StatusHelp({ group, label }) {
  function open(event) {
    event.stopPropagation();
    openTool("reference", { group }).catch(() => Taro.showToast({ title: "说明打开失败，请重试", icon: "none" }));
  }
  return <Button className="condition-editor__status-toggle" aria-label={label} onClick={open}>说明</Button>;
}

function eventValue(event) {
  return event?.detail?.value ?? event?.target?.value ?? "";
}

function normalizeSideMarks(marks, side) {
  return normalizeMarksState({ [side]: marks })[side];
}

function DragonBiteTriggers({ onChange, sideLabel, value }) {
  const { stacks, triggerCount } = value;
  function change(count) {
    if (stacks) onChange({ ...value, triggerCount: count });
  }
  function step(delta) {
    const down = delta < 0;
    const disabled = !stacks || triggerCount === (down ? 0 : 99);
    return <Button
      aria-label={`${sideLabel}${down ? "减少" : "增加"}龙噬触发次数`}
      className={"condition-editor__step-button" + (disabled ? " condition-editor__step-button--disabled" : "")}
      disabled={disabled}
      onClick={() => change(triggerCount + delta)}
    >{down ? "−" : "+"}</Button>;
  }
  return <>
    <View className="condition-editor__field-heading">
      <Text className="condition-editor__label">已触发次数</Text>
      <Text className="condition-editor__power-status">双攻 +{dragonBiteAttackLevelBonus({ positive: value }) * 10}%</Text>
    </View>
    <View className="condition-editor__number-stepper">
      {step(-1)}
      <Input aria-label={`${sideLabel}龙噬触发次数`} className="condition-editor__input"
        disabled={!stacks} type="number" min={0} max={99} value={triggerCount}
        onInput={event => change(eventValue(event))} />
      {step(1)}
    </View>
  </>;
}

function MarkSlot({ onChange, polarity, sideLabel, value }) {
  const label = POLARITY_LABELS[polarity];
  const selected = MARK_DEFINITIONS[polarity].find(
    (mark) => mark.id === value.id,
  );

  function select(id) {
    if (id === "dragon-bite" && value.id === id) return;
    onChange({
      id,
      stacks: id ? Math.max(1, value.stacks) : 0,
    });
  }

  return (
    <View className="mark-editor__slot">
      <View className="condition-editor__field-heading">
        <Text className="condition-editor__label">{label}印记</Text>
        <StatusHelp group={polarity} label={`查看${sideLabel}${label}印记说明`} />
      </View>
      <View className="condition-editor__choices mark-editor__choices">
        <Button
          aria-label={`${sideLabel}${label}印记无`}
          aria-pressed={!selected}
          className={
            !selected
              ? "mark-editor__control condition-editor__choice condition-editor__choice--active"
              : "mark-editor__control condition-editor__choice"
          }
          onClick={() => select(null)}
        >
          无
        </Button>
        {MARK_DEFINITIONS[polarity].map((mark) => (
          <Button
            aria-label={`${sideLabel}${label}印记${mark.name}`}
            aria-pressed={value.id === mark.id}
            className={
              value.id === mark.id
                ? "mark-editor__control condition-editor__choice condition-editor__choice--active"
                : "mark-editor__control condition-editor__choice"
            }
            key={mark.id}
            onClick={() => select(mark.id)}
          >
            {mark.name}
          </Button>
        ))}
      </View>
      <View
        aria-hidden={!selected}
        className={
          selected
            ? "mark-editor__stacks condition-editor__field condition-editor__field--number"
            : "mark-editor__stacks mark-editor__stacks--hidden condition-editor__field condition-editor__field--number"
        }
      >
        <Text className="condition-editor__label">
          {selected?.id === "reassembly" ? "倍率档（1=100%，3=300%）" : "层数"}
        </Text>
        <Input
          aria-label={selected
            ? selected.id === "reassembly"
              ? `${sideLabel}重组倍率档`
              : `${sideLabel}${selected.name}层数`
            : undefined}
          className="mark-editor__control condition-editor__input"
          disabled={!selected}
          inputMode="numeric"
          max={selected?.id === "reassembly" ? 3 : 99}
          min={0}
          onInput={(event) => {
            if (!selected) return;
            onChange({ ...value, stacks: eventValue(event) });
          }}
          type="number"
          value={selected ? value.stacks : 0}
        />
      </View>
      {selected?.id === "dragon-bite" && (
        <DragonBiteTriggers onChange={onChange} sideLabel={sideLabel} value={value} />
      )}
    </View>
  );
}

export default function MarkEditor({ marks, onChange, side, sideLabel = SIDE_LABELS[side] ?? side }) {
  const [draft, setDraft] = useState(() =>
    normalizeSideMarks(marks, side),
  );

  useEffect(() => {
    setDraft(normalizeSideMarks(marks, side));
  }, [marks, side]);

  function update(polarity, value) {
    const next = normalizeMarksState({
      [side]: {
        ...draft,
        [polarity]: value,
      },
    })[side];
    setDraft(next);
    onChange(polarity, next[polarity]);
  }

  return (
    <View aria-label={`${sideLabel}印记`} className="mark-editor">
      <Text className="condition-editor__label">{sideLabel}印记</Text>
      {(["positive", "negative"]).map((polarity) => (
        <MarkSlot
          key={polarity}
          onChange={(value) => update(polarity, value)}
          polarity={polarity}
          sideLabel={sideLabel}
          value={draft[polarity]}
        />
      ))}
    </View>
  );
}
