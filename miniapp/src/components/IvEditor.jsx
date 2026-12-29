import { useEffect, useState } from "react";
import { Input, Text, View } from "@tarojs/components";
import { clampDisplayIv } from "../view-models/combatant.js";

const SIDE_LABELS = {
  attacker: "攻击方",
  defender: "防守方",
};

function getInputValue(event) {
  return event?.detail?.value ?? event?.target?.value ?? "";
}

function StatEditor({ onChange, raised, sideLabel, stat }) {
  const [draft, setDraft] = useState(String(stat.displayIv));

  useEffect(() => {
    setDraft(String(stat.displayIv));
  }, [stat.displayIv]);

  function handleBlur(event) {
    const value = clampDisplayIv(getInputValue(event) || draft);
    setDraft(String(value));
    onChange(value);
  }

  return (
    <View
      aria-label={`${sideLabel}${stat.label}能力`}
      className={`iv-editor__stat${stat.displayIv === 60 ? " iv-editor__stat--max" : ""}`}
    >
      <Text className={`iv-editor__stat-name${raised ? " iv-editor__stat-name--raised" : ""}`}>
        {stat.label}{raised ? "↑" : ""}
      </Text>
      <Text aria-label={`种族 ${stat.race}`} className="iv-editor__race">{stat.race}</Text>
      <Input
        aria-label={`${sideLabel}${stat.label}个体值`}
        className="iv-editor__input"
        inputMode="numeric"
        max={60}
        min={0}
        onBlur={handleBlur}
        onInput={(event) => setDraft(String(getInputValue(event)))}
        type="number"
        value={draft}
      />
      <Text aria-label={`面板 ${stat.panel}`} className="iv-editor__panel">{stat.panel}</Text>
    </View>
  );
}

export default function IvEditor({ onChange, raisedStat, side, sideLabel = SIDE_LABELS[side] ?? "当前", stats }) {
  return (
    <View aria-label={`${sideLabel}六项能力`} className={`iv-editor iv-editor--${side}`}>
      <View className="iv-editor__head">
        <Text>能力</Text><Text>种族</Text><Text>个体</Text><Text>面板</Text>
      </View>
      {stats.map((stat) => (
        <StatEditor
          key={stat.key}
          onChange={(value) => onChange(stat.key, value)}
          raised={raisedStat === stat.key}
          sideLabel={sideLabel}
          stat={stat}
        />
      ))}
    </View>
  );
}
