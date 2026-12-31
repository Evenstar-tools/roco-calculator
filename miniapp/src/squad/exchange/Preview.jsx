import { useMemo, useState } from "react";
import { Button, Input, Text, View } from "@tarojs/components";
import { getNature, STAT_LABELS } from "../../shared/domain/natures.js";
import { getSnapshotIndexes } from "../../shared/domain/snapshot-indexes.js";
import { ELEMENT_TYPES } from "../../shared/domain/type-chart.js";
import { squadConnection } from "../../services/squad-bridge.js";
import { Portrait } from "../panels.jsx";
import { idOf } from "../model.js";
import { inspectLineupIvs, recommendLineupIvs } from "../lineup.js";
import { magicName, modeName } from "./options.js";

const stats = ivs => Object.keys(ivs).filter(key => ivs[key] === 60).map(key => STAT_LABELS[key]).join("、");
const bloodName = id => id === 24 ? "奇异" : id === 19 ? "首领" : ELEMENT_TYPES[(id ?? 1) - 1];

export default function Preview({ draft, snapshot, onEdit, onSave }) {
  const { spirits, skills } = getSnapshotIndexes(snapshot);
  const [name, setName] = useState(draft.name);
  const [chosen, setChosen] = useState([]);
  const suggestions = useMemo(() => draft.members.map(m => recommendLineupIvs(m, snapshot)), [draft, snapshot]);
  const missing = suggestions.flatMap((entry, i) => entry ? [i] : []);
  const occupied = draft.members.filter(Boolean);
  const moveCount = occupied.reduce((sum, m) => sum + m.skills.four.filter(idOf).length, 0);
  const petImages = squadConnection()?.petImages;

  function save() {
    if (!name.trim()) return;
    const members = draft.members.map((member, i) => chosen.includes(i)
      ? { ...member, displayIvs: { ...suggestions[i].values }, ivsPending: false }
      : member);
    onSave({ ...draft, name: name.trim(), members });
  }

  return <View className="sq-card sq-ex">
    <View className="sq-row">
      <View className="sq-fit">
        <Text className="sq-strong">{occupied.length} 只精灵 · {moveCount} 招</Text>
        <Text className="sq-sub">{modeName(draft.lineup.mode)} · {magicName(draft.lineup.magicId)}</Text>
      </View>
      <Button className="sq-btn" onClick={onEdit}>修改阵容码</Button>
    </View>
    <View className="sq-row">
      <Text>新队名</Text>
      <Input className="sq-field sq-fit" value={name} maxlength={80} aria-label="新队伍名称"
        onInput={e => setName(e.detail?.value ?? e.target?.value ?? "")} />
    </View>
    <View className="sq-row">
      <Text className="sq-secondary sq-fit">个体按原码或推荐各计 60，未选按 0</Text>
      {missing.length > 1 && <Button className="sq-btn" onClick={() => setChosen(chosen.length === missing.length ? [] : missing)}>
        {chosen.length === missing.length ? "取消全部推荐" : "缺失项全选"}</Button>}
    </View>
    {draft.members.map((member, i) => {
      if (!member) return null;
      const spirit = spirits[member.spiritId];
      const { talents, bloodlineId } = member.lineupSource;
      const suggestion = suggestions[i];
      const selected = chosen.includes(i);
      return <View className="sq-ex-member" key={i}>
        <View className="sq-row">
          <Portrait spirit={spirit} petImages={petImages} />
          <View className="sq-fit">
            <Text className="sq-move">{i + 1}. {spirit.fullName}</Text>
            <Text className="sq-secondary">{getNature(member.natureId).name} · {bloodName(bloodlineId)}血脉</Text>
          </View>
        </View>
        <Text>{member.skills.four.slice(0, 4).map(move => skills[idOf(move)]?.name ?? "空招").join(" / ")}</Text>
        {suggestion ? <View className="sq-row">
          <View className="sq-fit">
            <Text className="sq-sub">{selected ? "已采用" : "个体未选"} · {suggestion.reason}</Text>
            <Text className="sq-ex-stats">{stats(suggestion.values)}</Text>
          </View>
          <Button className={"sq-btn" + (selected ? " sq-on" : "")} aria-pressed={selected}
            onClick={() => setChosen(selected ? chosen.filter(slot => slot !== i) : [...chosen, i])}>
            {selected ? "取消推荐" : "采用推荐"}</Button>
        </View> : inspectLineupIvs(talents).status === "selected"
          ? <Text className="sq-ex-stats">原码个体 · {stats(member.displayIvs)}</Text>
          : <Text className="sq-limit">个体待确认 · 保留原码，暂按 0</Text>}
      </View>;
    })}
    <Button className="sq-btn sq-primary sq-wide" disabled={!name.trim()} onClick={save}>确认并新建队伍</Button>
  </View>;
}
