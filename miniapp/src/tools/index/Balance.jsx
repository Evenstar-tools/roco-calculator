import { useMemo, useState } from "react";
import { Text, View } from "@tarojs/components";
import SeasonAssetImage from "../../components/SeasonAssetImage.jsx";
import { Action, Pages, Search, Select } from "./ui.jsx";

// 同一公告里，技能本身和可学习精灵各有记录。按整组变更匹配，保留不同数值、途径和日期。
function groupChanges(rows) {
  const grouped = new Map();
  function add(row, name, changes) {
    // 有的技能额外附上完全相同的「文案」前后句，只需留下限定说明。
    const wording = changes.find(i => i.kind === "wording" && i.note && changes.some(j =>
      j.kind === "mechanic" && i.field === j.field && i.before === j.before && i.after === j.after));
    const items = wording ? changes.filter(i => i !== wording) : changes;
    const key = JSON.stringify([row.patch.id, name, items.map(i => JSON.stringify(i)).sort()]);
    if (!grouped.has(key)) grouped.set(key, { key, patch: row.patch, name, items, members: [] });
    const group = grouped.get(key);
    if (wording) group.note = wording.note;
    if (row.kind === "skills") {
      group.kind = row.kind;
      group.id = row.id;
    } else if (!group.members.some(m => m.id === row.id)) group.members.push(row);
  }
  for (const row of rows) {
    if (row.kind === "skills") {
      add(row, row.name, row.items);
      continue;
    }
    const items = [];
    const skills = new Map();
    for (const item of row.items) {
      const split = item.category === "skills" ? item.label.lastIndexOf("·") : -1;
      if (split > 0) {
        const name = item.label.slice(0, split);
        if (!skills.has(name)) skills.set(name, []);
        skills.get(name).push({ ...item, label: item.label.slice(split + 1) });
      } else if (item.category === "learnset") add(row, "", [item]);
      else items.push(item);
    }
    for (const [name, changes] of skills) add(row, name, changes);
    if (items.length) grouped.set(row.patch.id + row.id, { ...row, items, key: row.patch.id + row.id });
  }
  return [...grouped.values()];
}

function Change({ item }) {
  const { before, after, label, note } = item;
  return <View className="rt-diff">
    <Text className="rt-hint">{label}</Text>
    {before != null && <Text className="rt-before">{String(before)} → </Text>}
    <Text className="rt-name">{after != null ? String(after) : "移除"}</Text>
    {note && <Text className="rt-hint">{note}</Text>}
  </View>;
}

const categories = [["", "全部调整"], ["stats", "种族值"], ["skills", "技能效果"], ["traits", "特性"], ["learnset", "学习途径"], ["other", "其他"]];
export default function Balance({ inspect, loadCatalog }) {
  const { patches, history, getSeason } = loadCatalog();
  const spirits = useMemo(() => new Map(getSeason("S6").spirits.map(s => [s.id, s])), [getSeason]);
  const [patchId, setPatch] = useState(patches[0].id);
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const rows = groupChanges(history({ patchId, category, query }));
  const selected = patches.find(p => p.id === patchId);
  // 历史公告单项最多涉及上百只，按组和组内精灵分批挂载，避免首屏同时创建整批头像。
  const large = rows.some(row => row.members?.length > 24);
  return <>
    <View className="rt-row"><Select label="调整日期" value={patchId} onChange={setPatch}
      options={[["", "全部日期"], ...patches.map(p => [p.id, p.seasonId + " · " + p.date])]} />
      <Select label="调整类型" value={category} options={categories} onChange={setCategory} /></View>
    <Search value={query} onChange={setQuery} placeholder="精灵、技能或首字母" />
    <View className="rt-row"><Text className="rt-title">{selected?.label || "全部记录"}</Text>
      <Text className="rt-hint">{selected?.status === "preview" && "公告 · "}{rows.length} 项</Text></View>
    <Pages key={patchId + category + query} rows={rows} pageSize={large ? 3 : 12} render={({ key, patch, kind, id, name, items, note, members }) =>
      <View className="rt-entry" key={key}>
        {!patchId && <Text className="rt-hint">{patch.date} {patch.status === "preview" && "公告"}</Text>}
        {name && <View className="rt-row">
          <Text className="rt-name">{name}</Text>
          {id && <Action kind="link" onClick={() => inspect(kind === "spirits" && id, kind === "skills" && id)}>查 S6</Action>}
        </View>}
        {items.map((item, i) => <Change key={i} item={item} />)}
        {note && <Text className="rt-hint">{note}</Text>}
        {members?.length > 1 && <Text className="rt-hint">涉及 {members.length} 只</Text>}
        {members?.length > 0 && <Pages rows={members} pageSize={24} render={member => {
          const image = spirits.get(member.id)?.imageUrl;
          return <Action key={member.id} kind="list" label={member.name + " 查 S6 技能"} onClick={() => inspect(member.id)}>
            <View className="rt-inline">
              {image && <SeasonAssetImage mode="aspectFit" className="rt-patch-pet" src={image} />}
              <Text className="rt-name">{member.name}</Text>
            </View>
            <Text className="rt-look">查 S6 技能 ›</Text>
          </Action>;
        }} />}
      </View>} />
  </>;
}
