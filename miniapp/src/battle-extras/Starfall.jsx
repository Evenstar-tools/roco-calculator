import { useEffect, useMemo, useState } from "react";
import { Button, Input, Picker, ScrollView, Text, View } from "@tarojs/components";
import SeasonAssetImage from "../components/SeasonAssetImage.jsx";
import { withS6BossSkills } from "../shared/domain/battle-form.js";
import { hasCompleteRaceStats } from "../shared/domain/stat.js";
import {
  buildStarfallTemplateState, evaluateStarfallAt, findStarfallThreshold, getCurrentStarfallStacks,
  getStarfallSelection, STARFALL_TEMPLATES,
} from "../shared/domain/starfall-thresholds.js";
import { applyStarfallThreshold } from "../shared/state/starfall-thresholds.js";
import { createSpiritSearchIndex } from "../view-models/spirit-search.js";
import { NumberField } from "./Controls.jsx";

const templateDetails = { hp: "中立 · 生命60", defense: "中立 · 生命双防60", tank: "生命性格 · 生命双防60" };
const pageSize = 8;

function thresholdText(result) {
  if (!result) return "…";
  if (result.status === "found") return result.minimum + " 层";
  if (result.status === "unreachable") return "不可斩杀";
  return result.status === "uncertain" ? "待核验" : "不适用";
}

function threshold(request) {
  try {
    return findStarfallThreshold(request);
  } catch {
    return { status: "invalid", reason: "计算失败，请重新选择技能" };
  }
}

// 与共享榜单使用相同的模板、逐层计算和筛选口径。仅计算当前可见批次，
// 查询或技能变化即停掉上一批，不依赖微信和千岛是否提供 performance.now。
function useTemplates(request, spirits) {
  const cache = useMemo(() => new Map(), [request]);
  const [, refresh] = useState(0);
  useEffect(() => {
    const queue = spirits.filter(spirit => !cache.has(spirit.id));
    const stacks = getCurrentStarfallStacks(request.state, request.direction);
    let timer;
    let values = [];
    function step() {
      const spirit = queue[0];
      if (!spirit) return;
      try {
        const state = buildStarfallTemplateState({
          ...request, spiritId: spirit.id, templateId: STARFALL_TEMPLATES[values.length].id,
        });
        values.push(threshold({ ...request, state, stacks }));
      } catch {
        values.push({ status: "invalid", reason: "培养参数不可用" });
      }
      if (values.length === STARFALL_TEMPLATES.length) {
        cache.set(spirit.id, values);
        values = [];
        queue.shift();
        refresh(n => n + 1);
      }
      if (queue.length) timer = setTimeout(step, 0);
    }
    timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
  }, [request, spirits, cache]);
  return cache;
}

function Cultivation({ request, target, petImages, prefs, change, onApply }) {
  const { query = "", limit = pageSize, expanded } = prefs;
  const search = useMemo(() => createSpiritSearchIndex(request.snapshot), [request.snapshot]);
  const matches = useMemo(() => {
    const term = query.normalize("NFKC").toLowerCase().replace(/\s+/g, "").replace(/^#/, "");
    const found = search.items.filter(({ spirit, searchText }) => hasCompleteRaceStats(spirit.raceStats) &&
      (!term || searchText.includes(term) || String(spirit.dexNo ?? "").includes(term)));
    const rank = ({ nameText, spirit }) => term && (nameText === term || String(spirit.dexNo) === term) ? 0 :
      spirit.id === target.id ? 1 : 2;
    return found.sort((a, b) => rank(a) - rank(b)).map(item => item.spirit);
  }, [query, search, target.id]);
  const shown = useMemo(() => matches.slice(0, limit), [matches, limit]);
  const results = useTemplates(request, shown);
  const done = shown.filter(spirit => results.has(spirit.id)).length;
  function searchFor(value) {
    change({ query: value, limit: pageSize, expanded: null });
  }
  return <View className="bx-side">
    <View className="bx-line">
      <Input className="bx-query" aria-label="搜索星陨斩杀精灵" placeholder="名称、别名或图鉴号" value={query}
        onInput={event => searchFor(event.detail?.value ?? event.target?.value ?? "")} />
      {query ? <Button className="bx-btn" onClick={() => searchFor("")}>清空</Button> : null}
    </View>
    <Text className="bx-note">满血 · 无减伤和异常 · 不计防守特性</Text>
    <View className="bx-grid bx-note">
      <Text>{done < shown.length ? "计算 " + done + "/" + shown.length : matches.length + " 个形态"}</Text>
      {STARFALL_TEMPLATES.map(item => <Text key={item.id}>{item.label}</Text>)}
    </View>
    {shown.map(spirit => {
      const values = results.get(spirit.id);
      const open = expanded === spirit.id;
      const portrait = petImages?.[spirit.id] ?? spirit.imageUrl;
      const reasons = [...new Set(values?.map(value => value.reason).filter(Boolean))];
      return <View key={spirit.id}>
        <Button className={"bx-grid bx-row" + (open ? " bx-on" : "")} aria-expanded={open}
          aria-label={"选择" + spirit.fullName + "培养"} onClick={() => change({ expanded: open ? null : spirit.id })}>
          <View className="bx-identity">
            {portrait ? <SeasonAssetImage src={portrait} className="bx-avatar" mode="aspectFit" aria-hidden="true" /> : null}
            <View><Text>{spirit.fullName}</Text><Text className="bx-note">{spirit.id === target.id ? "当前目标" : spirit.types?.join(" · ")}</Text></View>
          </View>
          {STARFALL_TEMPLATES.map((item, i) => <Text key={item.id}>{thresholdText(values?.[i])}</Text>)}
        </Button>
        {open ? <View className="bx-options">
          {reasons.length ? <Text className="bx-note">{reasons.join(" · ")}</Text> : null}
          <Text className="bx-note">代入后恢复防守特性，按新对位复算。</Text>
          {STARFALL_TEMPLATES.map(item => <Button className="bx-btn bx-between" key={item.id}
            onClick={() => onApply({ spiritId: spirit.id, templateId: item.id })}>
            <Text>代入{item.label}</Text><Text className="bx-note">{templateDetails[item.id]}</Text>
          </Button>)}
        </View> : null}
      </View>;
    })}
    {!shown.length ? <Text className="bx-note">没有匹配的完整形态</Text> : null}
    {shown.length < matches.length ? <Button className="bx-btn" onClick={() => change({ limit: limit + pageSize })}>
      显示更多 · {shown.length}/{matches.length}
    </Button> : null}
  </View>;
}

export default function Starfall({ snapshot, state, base, direction, petImages, prefs, change, onApply, onClose }) {
  const { selectedSkillIndex, stacks } = prefs;
  // 保留完整图鉴供进化、特性和技能索引解析，只冻结查询副本以复用共享索引。
  const catalog = useMemo(() => ({ ...snapshot,
    spirits: Object.freeze([...snapshot.spirits]), skills: Object.freeze([...snapshot.skills]),
    learnsets: Object.freeze([...snapshot.learnsets]), traits: Object.freeze(snapshot.traits.map(t => Object.freeze({ ...t }))),
  }), [snapshot]);
  const request = useMemo(() => ({ snapshot: catalog, state: withS6BossSkills(catalog, base), direction, selectedSkillIndex }),
    [catalog, base, direction, selectedSkillIndex]);
  const selection = getStarfallSelection(catalog, request.state, direction, selectedSkillIndex);
  const options = selection.options;
  const selected = options.findIndex(item => item.index === selection.index);
  const [computed, setComputed] = useState(null);
  const [error, setError] = useState("");
  const current = useMemo(() => evaluateStarfallAt({ ...request, stacks }), [request, stacks]);
  useEffect(() => {
    const timer = setTimeout(() => setComputed({ request, result: threshold(request) }), 0);
    return () => clearTimeout(timer);
  }, [request]);
  const result = computed?.request === request ? computed.result : null;
  const found = result?.status === "found";
  function apply(values) {
    try {
      // 填层数只改目标印记和所选技能，不能把试算展开的特性、性格或首领技能写入存档。
      const next = applyStarfallThreshold({ ...request, state: values.templateId ? base : state, ...values });
      onApply(next.state, values);
    } catch (err) {
      setError(err.message);
    }
  }

  return <View className="bx-sheet" role="dialog" aria-modal="true" aria-label="星陨斩杀线">
    <View className="bx-line bx-between bx-heading">
      <Text>星陨斩杀线</Text>
      <Button className="bx-btn" aria-label="关闭星陨斩杀线" onClick={onClose}>关闭</Button>
    </View>
    <ScrollView className="bx-scroll" scrollY>
      <View className="bx-body">
        <View className="bx-line bx-between">
          <Text className="bx-name">{selection.spirit.fullName} → {selection.targetSpirit.fullName}</Text>
          {options.length > 1 || (options.length > 0 && !selection.selected) ? <Picker mode="selector" aria-label="星陨计算技能"
            range={options.map(option => option.skill.name)} value={Math.max(0, selected)}
            onChange={event => {
              setError("");
              change({ selectedSkillIndex: options[Number(event.detail.value)].index, expanded: null });
            }}>
            <View className="bx-btn">{selection.selected?.skill.name ?? "选择技能"} ▾</View>
          </Picker> : <Text>{selection.selected?.skill.name}</Text>}
        </View>
        <View className="bx-current">
          <View className="bx-line bx-between">
            <NumberField text="试算层数" label="试算星陨层数" value={stacks} onChange={value => change({ stacks: value })} />
            <Text className="bx-min" role="status">{found ? "最低 " + thresholdText(result) : result ? thresholdText(result) : "查线中…"}</Text>
          </View>
          {Number.isFinite(current.damage) ? <Text>伤害 {current.damage} · 目标 {current.targetHp}/{current.maxHp} HP</Text> : null}
          {current.freezePercent > 0 ? <Text className="bx-note">余血 ≤ {current.freezeThresholdHp} HP 冻结击倒，不额外扣血</Text> : null}
          {found ? <View className="bx-line bx-between">
            <Text>{current.lethal ? current.freezeLethal ? "冻结击倒" : "当前可斩杀" :
              result.minimum > stacks ? "还差 " + (result.minimum - stacks) + " 层" : "请按最低层数复算"}</Text>
            <Button className="bx-btn bx-primary" onClick={() => apply({ stacks: result.minimum })}>填入 {result.minimum} 层</Button>
          </View> : null}
          {result?.reason || current.reason ? <Text className="bx-note">{result?.reason || current.reason}</Text> : null}
          {prefs.applied ? <Text className="bx-note">已代入{prefs.applied}培养，已恢复防守特性</Text> : null}
          {error ? <Text role="alert">{error}</Text> : null}
        </View>
        <Text className="bx-note">0–99 层 · 单次出招{state.calculationOptions?.includeNegativeStatusSettlement ? " · 含冻结斩杀" : ""} · 不计回合末伤害</Text>
        {selection.selected ? <Button className="bx-btn bx-between" aria-expanded={Boolean(prefs.compare)}
          onClick={() => change({ compare: !prefs.compare })}>
          <Text>三档培养对比</Text><Text>{prefs.compare ? "收起" : "换目标"}</Text>
        </Button> : null}
        {selection.selected && prefs.compare ? <Cultivation request={request} target={selection.targetSpirit}
          petImages={petImages} prefs={prefs} change={change} onApply={apply} /> : null}
      </View>
    </ScrollView>
  </View>;
}
