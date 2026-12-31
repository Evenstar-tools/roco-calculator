import { useMemo, useRef, useState } from "react";
import { Picker, ScrollView, Text, View } from "@tarojs/components";
import { querySpiritFamilies, spiritSkills, acquisitionSummary, matchesSource } from "../models/query.js";
import { ELEMENT_TYPES } from "../../shared/domain/type-chart.js";
import { isSpiritDiscoveryHidden } from "../../shared/domain/spirit-discovery.js";
import { Action, Pages, Search, Select, SkillLabel, Tabs, searchSkills, stats } from "./ui.jsx";
import "./skills.css";

const categories = { physical: "物攻", magical: "魔攻", status: "状态", defense: "防御", dual: "双攻" };
const sources = [["", "全部途径"], ["default", "默认 / 等级"], ["技能石", "技能石"], ["血脉", "血脉"]];
const attr = [["", "全部属性"], ...ELEMENT_TYPES.map(type => [type, type])];
const kinds = [["", "全部种类"], ...Object.entries(categories)];
function Skill({ skill, spirit, expanded, onExpand, onPick, gain }) {
  const cost = spirit ? skill.costBySpiritId?.[spirit.id] ?? skill.cost : skill.costBySpiritId
    ? [...new Set([skill.cost, ...Object.values(skill.costBySpiritId)])].join("/") : skill.cost;
  return <View className="rt-entry">
    <View className="rt-row">
      <Action kind="item" onClick={onExpand}>
        <SkillLabel skill={skill} />
        <Text className="rt-hint">{gain && "新增 · "}{categories[skill.category] || "未定"} · 威力 {skill.basePower ?? "—"} · 能耗 {cost ?? "—"}</Text>
        {skill.methods && <Text className="rt-method">{acquisitionSummary(skill.methods)}</Text>}
      </Action>
      <Action kind="link" onClick={onPick}>查精灵</Action>
    </View>
    {expanded && <View className="rt-desc">{skill.description || "暂无效果说明"}</View>}
  </View>;
}

function Stats({ spirit }) {
  const race = spirit.raceStats;
  return <>
    <View className="rt-row"><Text className="rt-title">{spirit.fullName}</Text>
      <Text className="rt-hint">{[spirit.types?.join(" / "), spirit.stage].filter(Boolean).join(" · ")}</Text></View>
    {race && <View className="rt-stats">{stats.map(([id, name]) => <View key={id}>
      <Text className="rt-hint">{name}</Text><Text className="rt-name">{race[id] ?? "—"}</Text>
    </View>)}</View>}
    {spirit.traitName && <View className="rt-desc"><Text className="rt-name">{spirit.traitName}　</Text>{spirit.traitDescription}</View>}
  </>;
}

function Family({ group, skills, learnsets, onOpen }) {
  const member = group.representative;
  const entry = learnsets.get(member.id);
  return <Action kind="family" onClick={() => onOpen(member.id, group.members)} label={member.fullName + " 查看技能"}>
    <View className="rt-row">
      <Text className="rt-name">{member.fullName}</Text>
      <Text className="rt-hint">{[member.types?.join(" / "), group.members.length + " 形态"].filter(Boolean).join(" · ")}　›</Text>
    </View>
    {skills.map(skill => <Text className="rt-hint" key={skill.id}>
      {skills.length > 1 && skill.name + " · "}{acquisitionSummary(entry?.acquisitions?.[skill.id] ?? [])}
    </Text>)}
  </Action>;
}

const familyId = spirit => spirit.familyId ?? spirit.id;
const empty = [];

export default function Skills({ initial = {}, loadCatalog }) {
  const { getSeason, seasons } = loadCatalog();
  const [current, setCurrent] = useState(seasons[0]);
  const season = getSeason(current);
  const [page, show] = useState(() => initial.spirit
    ? { mode: "spirit", target: initial.spirit }
    : { mode: "skill", ids: initial.skill ? [initial.skill] : [] });
  const { mode, target, ids = empty, adding, query = "", learner = "", source = "", type = "",
    category = "", filter = "", open, back } = page;
  const saved = useRef({});
  const position = useRef(0);
  const [screen, setScreen] = useState(0);
  const capture = () => ({ ...page, top: position.current });
  function setPage(next, reset = false) {
    if (reset) saved.current = {};
    else saved.current[mode] = capture();
    position.current = next.top ?? 0;
    show(next);
    setScreen(id => id + 1);
  }
  const patch = values => {
    const retain = Object.hasOwn(values, "open") && !Object.hasOwn(values, "target");
    if (!retain) position.current = 0;
    show({ ...page, ...values, ...(!retain && { step: 1, top: 0 }) });
  };
  const paging = { start: page.step, onPage: step => show(current => ({ ...current, step })) };
  const spirit = season.spirits.find(item => item.id === target);
  const selected = ids.map(id => season.skills.find(skill => skill.id === id)).filter(Boolean);
  const bySpirit = mode === "spirit" && !spirit;
  const learners = mode === "skill" && !!selected.length && !adding;
  const related = spirit ? season.spirits.filter(item => familyId(item) === familyId(spirit) && !isSpiritDiscoveryHidden(item)) : empty;
  const learnsets = useMemo(() => new Map(season.learnsets.map(entry => [entry.spiritId, entry])), [season]);
  const gains = spirit && season.gains.get(spirit.id);
  const learnable = useMemo(() => spirit ? spiritSkills(season, spirit.id) : empty, [season, spirit]);
  const missing = spirit && !learnable.length;
  const families = useMemo(() => bySpirit ? querySpiritFamilies(season, { query }) : learners
    ? querySpiritFamilies(season, { query: learner, skillIds: ids, source }) : [],
    [season, bySpirit, learners, query, learner, ids, source]);
  const rows = useMemo(() => {
    if (bySpirit || learners) return [];
    let pool = spirit ? learnable : season.skills;
    if (adding) pool = pool.filter(skill => !ids.includes(skill.id));
    if (filter === "new") pool = pool.filter(skill => spirit ? gains?.includes(skill.id) : season.newSkills.has(skill.id));
    if (filter === "gains") pool = pool.filter(skill => [...season.gains.values()].some(list => list.includes(skill.id)));
    if (source && spirit) pool = pool.filter(skill => skill.methods.some(text => matchesSource(text, source)));
    return searchSkills(pool.filter(skill => (!type || skill.type === type) && (!category || skill.category === category)), query);
  }, [season, query, spirit, bySpirit, learners, learnable, type, category, source, filter, gains, adding, ids]);

  // 列表和详情各管自己的筛选。反查时保留来源页，取消加招也回到原交集。
  function choose(skill) {
    if (adding) setPage({ ...back, ids: [...ids, skill.id] });
    else setPage({ mode: "skill", ids: [skill.id], back: capture() });
  }
  function remove(id) {
    const rest = ids.filter(value => value !== id);
    if (!rest.length) setPage((adding ? back.back : back) ?? { mode: "skill" });
    else if (adding) setPage({ ...back, ids: rest });
    else patch({ ids: rest });
  }
  function openSpirit(id, members) {
    setPage({ mode: "spirit", target: id, back: capture(), matches: learners ? members.map(item => item.id) : null });
  }
  const backName = back?.target && season.spirits.find(item => item.id === back.target)?.fullName;
  const returnTo = spirit ? (back?.ids?.length ? "返回可学精灵" : "更换精灵")
    : learners && backName ? "返回" + backName + "技能" : "";
  const key = [query, learner, current, mode, target, ids.join(","), source, type, category, filter, adding].join("|");
  return <ScrollView key={screen} className="rt-scroll" scrollY scrollTop={page.top ?? 0}
    onScroll={event => { position.current = event.detail?.scrollTop ?? event.currentTarget.scrollTop; }}>
    <View className="rt-body rt-skills">
    <View className="rt-row rt-query-nav">
      <Tabs label="检索方向" value={mode} options={[["skill", "技能查精灵"], ["spirit", "精灵查技能"]]}
        onChange={id => { if (id !== mode) setPage(saved.current[id] ?? { mode: id }); }} />
      <Select label="查询赛季" options={seasons.map(id => [id, id])} value={current}
        onChange={id => { if (id !== current) { setCurrent(id); setPage({ mode }, true); } }} />
    </View>
    {returnTo && <View className="rt-row">
      <Action kind="link" onClick={() => setPage(back ?? { mode })}>‹ {returnTo}</Action>
      {related.length > 1 && <Picker aria-label="同族形态" mode="selector" range={related.map(item => item.fullName)}
        value={related.findIndex(item => item.id === target)} onChange={event => {
          const id = related[Number(event.detail.value)]?.id;
          if (id && id !== target) patch({ target: id, open: "", filter: "" });
        }}>
        <View className="rt-select">切换形态 · {related.length} ⌄</View>
      </Picker>}
    </View>}
    {spirit && <Stats spirit={spirit} />}
    {spirit && !missing && page.matches && !page.matches.includes(target) &&
      <Text className="rt-hint">此形态不在上次可学结果中</Text>}
    {!!selected.length && <>
      <View className="rt-wrap">{selected.map(skill => <Action key={skill.id} active onClick={() => remove(skill.id)}>
        {skill.name} ×
      </Action>)}
        {ids.length < 4 && <Action onClick={() => setPage(adding ? back : { mode, ids, adding: true, back: capture() })}>
          {adding ? "取消" : "＋ 技能"}
        </Action>}
      </View>
      {learners && selected.length === 1 && <Text className="rt-desc">{selected[0].description}</Text>}
    </>}
    {!missing && <Search placeholder={learners ? "搜索可学家族、编号或拼音" : bySpirit ? "精灵名、编号或拼音" : "技能名、效果或拼音"}
      value={learners ? learner : query} onChange={v => patch(learners ? { learner: v } : { query: v })} />}
    {!bySpirit && !adding && !missing && <View className="rt-row">
      {!learners && <>
        <Select options={attr} label="属性" value={type} onChange={v => patch({ type: v })} />
        <Select options={kinds} label="种类" value={category} onChange={v => patch({ category: v })} />
      </>}
      {(learners || spirit) && <Select label="学习途径" options={sources} value={source} onChange={v => patch({ source: v })} />}
      {learners && <Text className="rt-hint">{ids.length > 1 ? "同时可学 · " : "可学 · "}{families.length} 族</Text>}
      {learners && !!source && <Action kind="link" onClick={() => patch({ learner: "", source: "" })}>清除筛选</Action>}
      {!learners && !spirit && current !== "S3" && <Select label="赛季变动" value={filter}
        options={[["", "全部技能"], ["new", "赛季新增"], ["gains", "新增可学"]]} onChange={v => patch({ filter: v })} />}
    </View>}
    {!missing && (current === "S6" || (spirit && current !== "S3" && gains?.length > 0)) &&
      <View className="rt-row">
        {current === "S6" && <Text className="rt-hint">S6 预览 · 未列出不代表无法学习</Text>}
        {spirit && current !== "S3" && gains?.length > 0 && <Action kind="link" active={filter === "new"}
          label={filter ? "显示全部可学技能" : "只看新增可学技能 " + gains.length}
          onClick={() => patch({ filter: filter ? "" : "new" })}>{filter ? "显示全部" : "只看新增 " + gains.length}</Action>}
      </View>}
    {learners || bySpirit ? <Pages key={key} {...paging} rows={families} empty={learners ? "没有匹配家族，可清除筛选或减少技能" : "没有匹配精灵"}
      render={group => <Family key={group.id} group={group} skills={selected} learnsets={learnsets} onOpen={openSpirit} />} /> :
      <Pages key={key} {...paging} rows={rows} empty={missing ? "该形态的可学技能暂未收录" : "没有匹配结果"}
        render={skill => <Skill key={skill.id} skill={skill} spirit={spirit}
          expanded={open === skill.id} onExpand={() => patch({ open: open === skill.id ? "" : skill.id })}
          gain={spirit ? gains?.includes(skill.id) : season.newSkills.has(skill.id)}
          onPick={() => choose(skill)} />} />}
    </View>
  </ScrollView>;
}
