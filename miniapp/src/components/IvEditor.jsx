import { useRef, useState } from "react";
import { Input, Text, View } from "@tarojs/components";
import { clampDisplayIv } from "../view-models/combatant.js";

const SIDE_LABELS = {
  attacker: "攻击方",
  defender: "防守方",
};

function getInputValue(event) {
  return event?.detail?.value ?? event?.target?.value ?? "";
}

function StatEditor({ lowered, onChange, raised, sideLabel, stat }) {
  const [empty, setEmpty] = useState(false);
  const [focused, setFocused] = useState(false);
  const before = useRef(stat.panel).current;
  const changed = before !== stat.panel;

  function handleInput(event) {
    const text = getInputValue(event);
    setEmpty(text === "");
    const value = clampDisplayIv(text);
    if (value !== stat.displayIv) onChange(value);
  }

  return (
    <View
      aria-label={`${sideLabel}${stat.label}能力`}
      className={`iv-editor__stat${stat.displayIv === 60 ? " iv-editor__stat--max" : ""}${focused ? " iv-editor__stat--focused" : ""}`}
    >
      <Text className={`iv-editor__stat-name${raised ? " iv-editor__stat-name--raised" : lowered ? " nature-picker__effect-down" : ""}`}>
        {stat.label}{raised ? "↑" : lowered ? "↓" : ""}
      </Text>
      <Text aria-label={`种族 ${stat.race}`} className="iv-editor__race">{stat.race}</Text>
      <Input
        aria-label={`${sideLabel}${stat.label}个体值`}
        className="iv-editor__input"
        inputMode="numeric"
        max={60}
        min={0}
        onFocus={() => setFocused(true)}
        onBlur={() => { setEmpty(false); setFocused(false); }}
        onInput={handleInput}
        confirmType="done"
        type="number"
        value={empty && !stat.displayIv ? "" : String(stat.displayIv)}
      />
      <Text aria-label={`面板 ${stat.panel}`} className="iv-editor__panel">
        {changed && <Text className="iv-before">{before} → </Text>}{stat.panel}
      </Text>
    </View>
  );
}

export default function IvEditor({ onChange, raisedStat, loweredStat, side, sideLabel = SIDE_LABELS[side] ?? "当前", stats }) {
  return (
    <View aria-label={`${sideLabel}六项能力`} className={`iv-editor iv-editor--${side}`}>
      <View className="iv-editor__head">
        <Text>能力</Text><Text>种族</Text><Text>个体 0–60</Text><Text className="iv-editor__panel-label">面板</Text>
      </View>
      {stats.map((stat) => (
        <StatEditor
          key={stat.key}
          onChange={(value) => onChange(stat.key, value)}
          raised={raisedStat === stat.key}
          lowered={loweredStat === stat.key}
          sideLabel={sideLabel}
          stat={stat}
        />
      ))}
    </View>
  );
}
