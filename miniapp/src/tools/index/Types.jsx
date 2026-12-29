import { useState } from "react";
import { Text, View } from "@tarojs/components";
import ElementIcon from "../../components/ElementIcon.jsx";
import { ELEMENT_TYPES } from "../../shared/domain/type-chart.js";
import { buildTypeQuery, findFinalDualTypeSpirits, toggleQueryType } from "../models/types.js";
import { Action, Tabs } from "./ui.jsx";

export default function Types({ snapshot, inspect }) {
  const [types, setTypes] = useState(["火"]);
  const [direction, setDirection] = useState("defense");
  const [detail, setDetail] = useState("");
  const result = buildTypeQuery(types, snapshot.typeChart)[direction];
  const entries = [...new Set(result.map(entry => entry.multiplier))].sort((a, b) => b - a);
  const matches = findFinalDualTypeSpirits(snapshot.spirits, types, snapshot.meta);
  return <>
    <View className="rt-row"><Text className="rt-title">{types.join(" / ") || "选择属性"}</Text>
      <Action kind="link" onClick={() => setTypes([])}>清空</Action></View>
    <View className="rt-elements">
      {ELEMENT_TYPES.map(type => <Action key={type} active={types.includes(type)}
        onClick={() => {
          setTypes(types.length === 2 && !types.includes(type) ? [types[1], type] : toggleQueryType(types, type));
          setDetail("");
        }}><ElementIcon type={type} /><Text>{type}</Text></Action>)}
    </View>
    <Tabs label="方向" value={direction} onChange={setDirection}
      options={[["defense", "防守承伤"], ["offense", "进攻克制"]]} />
    {!types.length && <Text className="rt-hint">选一到两种属性，查看克制倍率</Text>}
    {types.length === 2 && <Text className="rt-hint">{direction === "defense" ? "双属性承伤相乘" : "取两种攻击中倍率较高的一个"}</Text>}
    {entries.map(multiplier => <View className="rt-effect" key={multiplier}>
      <Text className={multiplier > 1 ? "rt-up" : multiplier < 1 ? "rt-down" : ""}>{multiplier}×</Text>
      <View className="rt-wrap">{result.filter(row => row.multiplier === multiplier).map(row =>
        <Action key={row.type} active={detail === row.type} onClick={() => setDetail(detail === row.type ? "" : row.type)}>
          <ElementIcon type={row.type} /><Text>{row.type}</Text></Action>)}</View>
      {result.find(row => row.type === detail && row.multiplier === multiplier)?.parts.map(part =>
        <Text key={part.type} className="rt-hint rt-full">
          {direction === "defense" ? detail + " → " + part.type : part.type + " → " + detail}　{part.multiplier}×
        </Text>)}
    </View>)}
    {types.length === 2 && <><View className="rt-title">最终形态 · {matches.length}</View>
      <View className="rt-wrap">{matches.map(item => <Action key={item.id} onClick={() => inspect(item.id)}>{item.fullName}</Action>)}</View></>}
  </>;
}
