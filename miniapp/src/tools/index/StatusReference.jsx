import { useState } from "react";
import { Button, ScrollView, Text, View } from "@tarojs/components";
import ElementIcon from "../../components/ElementIcon.jsx";
import { MARK_DEFINITIONS } from "../../shared/domain/marks.js";
import { NEGATIVE_STATUS_DEFINITIONS, NEGATIVE_STATUS_KEYS } from "../../shared/domain/negative-status.js";
import { Search } from "./ui.jsx";
import "./status-reference.css";

const groups = { status: "持续异常", negative: "负面印记", positive: "正面印记" };

// 国服 Web f1ae496f StatusReference。只展示规则，不读写对局。
const statuses = {
  burn: ["每层造成生命基数 2% 的火系伤害。", "取最大生命，基数上限 1000。受克制影响，火系免疫。通常结算后层数减半，向下取整。"],
  freeze: ["每层冻结 5% 最大生命。", "剩余生命不高于冻结阈值时判定击倒，不直接扣除这部分生命。冰系免疫。"],
  parasitism: ["每层造成最大生命 2% 的伤害，并回复进攻方生命。", "草系免疫，不受克制影响。回复不超过进攻方缺失生命。"],
  poison: ["每层造成最大生命 3% 的毒系伤害。", "受克制影响，毒系、机械系免疫。与中毒印记分开计算。"],
  electrified: ["每凑齐 2 层，触发一次最大生命 25% 的电系伤害。", "受克制影响，电系免疫。触发后消耗对应层数。"],
};

const markScope = {
  slow: ["翼", "速度计算"], starfall: ["幻", "条件触发"],
  momentum: ["普通", "威力计算"], attack: ["武", "威力计算"],
  tailwind: ["翼", "条件触发"], charge: ["电", "条件触发"],
  reassembly: ["幻", "条件触发", "攻击技能触发。1～2 层为 100% 幻系伤害，3 层及以上为 300%。"],
  "dragon-bite": ["龙", "触发计数", "印记生效时按已触发次数计算，层数与次数分开。与手动能力等级叠加，总等级上限 99 层，请勿重复填写。"],
  poison: ["毒"], thorn: ["地"], "spirit-drop": ["幽"],
  wet: ["水"], photosynthesis: ["草"], sprout: ["萌"], undertow: ["水"],
};

function entries(group) {
  if (group === "status") return NEGATIVE_STATUS_KEYS.map(id => {
    const { label, type } = NEGATIVE_STATUS_DEFINITIONS[id];
    const [summary, note] = statuses[id];
    return { id, name: label, type, summary, note, scope: "异常结算" };
  });
  return MARK_DEFINITIONS[group].map(mark => {
    const [type, scope = "仅作说明", note] = markScope[mark.id] ?? [];
    const name = group === "negative" && mark.id === "poison" ? "中毒印记" : mark.name;
    return { ...mark, name, type, scope, note };
  });
}

export default function StatusReference({ connection }) {
  const initial = connection?.state?.group;
  const [group, setGroup] = useState(Object.hasOwn(groups, initial) ? initial : "status");
  const [query, setQuery] = useState("");
  const term = query.trim();
  const rows = entries(group).filter(row => row.name.includes(term));

  return <View className="rt-body rt-reference">
    <View className="rt-tabs" aria-label="说明分组">
      {Object.entries(groups).map(([key, label]) => <Button key={key}
        className={group === key ? "rt-button rt-active" : "rt-button"} aria-pressed={group === key}
        onClick={() => { setGroup(key); setQuery(""); }}>{label}</Button>)}
    </View>
    <Search placeholder={"搜索" + groups[group]} value={query} onChange={setQuery} />
    <ScrollView scrollY className="rt-ref-list" key={group + term}>
      {rows.map(({ id, type, name, scope, summary, note }) => <View key={id} className="rt-ref-entry">
        <View className="rt-row">
          <View className="rt-inline">
            {type && <ElementIcon type={type} />}
            <Text className="rt-title">{name}</Text>
          </View>
          <Text className={scope === "仅作说明" ? "rt-hint" : "rt-ref-scope"}>{scope}</Text>
        </View>
        <Text className="rt-desc">{summary}</Text>
        {note && <Text className="rt-hint rt-ref-note">{note}</Text>}
      </View>)}
      {!rows.length ? <View role="status" className="rt-empty rt-hint">未找到对应条目</View> :
        <Text className="rt-hint rt-ref-footer">{group === "status"
          ? "开启异常结算后，按所选技能和层数计算，不自动模拟整场对局。"
          : "标签仅标明计算范围，是否生效取决于当前条件。未模拟入场、能量及全部回合事件。"}</Text>}
    </ScrollView>
  </View>;
}
