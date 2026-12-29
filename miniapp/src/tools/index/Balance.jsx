import { useState } from "react";
import { Text, View } from "@tarojs/components";
import { Action, Pages, Search, Select } from "./ui.jsx";

const categories = [["", "全部调整"], ["stats", "种族值"], ["skills", "技能效果"], ["traits", "特性"], ["learnset", "学习途径"], ["other", "其他"]];
export default function Balance({ inspect, loadCatalog }) {
  const { patches, history } = loadCatalog();
  const [patchId, setPatch] = useState(patches[0].id);
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const rows = history({ patchId, category, query });
  const selected = patches.find(p => p.id === patchId);
  return <>
    <View className="rt-row"><Select label="调整日期" value={patchId} onChange={setPatch}
      options={[["", "全部日期"], ...patches.map(p => [p.id, p.seasonId + " · " + p.date])]} />
      <Select label="调整类型" value={category} options={categories} onChange={setCategory} /></View>
    <Search value={query} onChange={setQuery} placeholder="精灵、技能或首字母" />
    <View className="rt-row"><Text className="rt-title">{selected?.label || "全部记录"}</Text>
      <Text className="rt-hint">{selected?.status === "preview" && "公告 · "}{rows.length} 条</Text></View>
    <Pages key={patchId + category + query} rows={rows} render={({ patch, kind, id, name, items }) =>
      <View className="rt-entry" key={patch.id + id}>
        <View className="rt-row">
          <Text className="rt-name">{name}</Text>
          {!patchId && <Text className="rt-hint">{patch.date} {patch.status === "preview" && "公告"}</Text>}
          <Action kind="link" onClick={() => inspect(kind === "spirits" && id, kind === "skills" && id)}>查 S6</Action>
        </View>
        {items.map(({ label, before, after, note }, i) => <View className="rt-diff" key={i}>
          <Text className="rt-hint">{label}</Text>
          {before != null && <Text className="rt-before">{String(before)} → </Text>}
          <Text className="rt-name">{after != null ? String(after) : "移除"}</Text>
          {note && <Text className="rt-hint">{note}</Text>}
        </View>)}
      </View>} />
  </>;
}
