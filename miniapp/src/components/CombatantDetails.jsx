import { useState } from "react";
import { Button, Text, View } from "@tarojs/components";
import { createCombatantView } from "../view-models/combatant.js";
import { calculateDurability } from "../shared/features/team-ability/domain/durability.js";
import IvEditor from "./IvEditor.jsx";
import NaturePicker from "./NaturePicker.jsx";

export default function CombatantDetails({
  configuration,
  beforeStats,
  afterStats,
  onAnalyze,
  onIvChange,
  onNatureChange,
  side,
  sideLabel,
  snapshot,
}) {
  const [expanded, setExpanded] = useState(false);
  const view = createCombatantView(snapshot, configuration);
  if (!view.spirit) return null;
  const stats = Object.fromEntries(view.stats.map((stat) => [stat.key, stat.panel]));
  const durability = [stats.hp, stats.physicalDefense, stats.magicalDefense].every(
    (value) => Number.isFinite(value) && value > 0,
  ) ? calculateDurability({ ...stats, maxHp: stats.hp }).display : null;

  return (
    <View className="combatant-details">
      <NaturePicker
        onChange={onNatureChange}
        side={side}
        sideLabel={sideLabel}
        value={view.nature.id}
      />
      {beforeStats}
      <IvEditor
        key={configuration.spiritId}
        onChange={onIvChange}
        loweredStat={view.nature.downStat}
        raisedStat={view.nature.upStat}
        side={side}
        sideLabel={sideLabel}
        stats={view.stats}
      />
      {afterStats}
      {durability ? (
        <View className="panel-durability">
          <View className="iv-tools">
            <Button className="panel-analysis" aria-expanded={expanded} aria-label="面板耐久"
              onClick={() => setExpanded(!expanded)}>面板耐久 {expanded ? "⌃" : "›"}</Button>
            {onAnalyze ? <Button className="panel-analysis" onClick={onAnalyze}>培养分析 ›</Button> : null}
          </View>
          {expanded && <View className="panel-durability__stats">
            <Text>物理 {durability.physical}</Text>
            <Text>魔法 {durability.magical}</Text>
            <Text>综合 {durability.combined}</Text>
          </View>}
        </View>
      ) : null}
    </View>
  );
}
