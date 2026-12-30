import { useEffect, useMemo, useState } from "react";
import { Button, Picker, ScrollView, Text, View } from "@tarojs/components";
import { matchup, resistances } from "./model.js";
import "./index.css";
import { getSnapshotIndexes } from "../../shared/domain/snapshot-indexes.js";
import { changeMember, emptyTeam, pickMember } from "../model.js";
import { slotLabel, teamLabel } from "../labels.js";
import { Editor, Portrait, SearchList } from "../panels.jsx";

const times = value => Number.isFinite(value) ? "×" + value : "—";
const effect = v => v == null ? "" : v === 0 ? "免疫" : v < 1 ? "抵抗" : v > 1 ? "克制" : "等倍";
const tone = v => v == null ? " sm-empty" : v < 1 ? " sm-resist" : v > 1 ? " sm-strong" : "";

function Details({ chart, attacker, defender, cell, expanded, setExpanded }) {
  const { multiplier, skillName, skillType, sourceKind } = cell;
  const incoming = expanded ? resistances(chart, defender.types) : [];
  const weak = expanded ? resistances(chart, defender.types, true) : [];
  return <View className="sq-card sm-detail" aria-label="单元格详情">
    <View className="sm-names">
      <Text aria-label={attacker.name}>{attacker.slotIndex + 1} · {slotLabel(attacker.name)}</Text>
      <Text className="sq-secondary">→</Text>
      <Text className="sm-defender" aria-label={defender.name}>{defender.slotIndex + 1} · {slotLabel(defender.name)}</Text>
    </View>
    <View className="sq-row">
      <View className="sq-fit">
        <Text className="sm-move">{cell.missing ? "属性倍率待核" : multiplier == null ? "无已知攻击招式" :
          (skillName || "招式名待核") + (sourceKind === "wish-power" ? "（血脉）" : "")}</Text>
        <Text className="sm-note">{skillType ? skillType + " → " : "防守属性 "}{defender.types.join("／")}</Text>
      </View>
      <Text className={"sm-value" + tone(multiplier)}>{effect(multiplier)} {times(multiplier)}</Text>
      <Button className="sq-btn" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? "收起抗性" : "查看抗性"}
      </Button>
    </View>
    {expanded && <View className="sm-resists">
      <View className="sm-types">
        <Text className="sq-bad">弱点</Text>
        {weak.length ? weak.map(v => <Text className="sm-type" key={v.type}>{v.type} {times(v.multiplier)}</Text>) :
          <Text className="sm-type">无已知弱点</Text>}
      </View>
      <Text className="sm-note">{defender.name} · 抵抗与免疫</Text>
      <View className="sm-types">
        {incoming.length ? incoming.map(v => <Text className="sm-type" key={v.type}>{v.type} {times(v.multiplier)}</Text>) :
          <Text className="sm-type">无已知抗性</Text>}
      </View>
    </View>}
  </View>;
}

function Matrix({ ctx, team, opponent, ownSlot, select, view, setView }) {
  const { snapshot, petImages } = ctx;
  const { spirits } = getSnapshotIndexes(snapshot);
  const { reverse, wish, expanded } = view;
  const { attackers, defenders, cells, skipped } = useMemo(() => matchup(snapshot,
    reverse ? opponent.members : team.members, reverse ? team.members : opponent.members, wish),
  [snapshot, team.members, opponent.members, reverse, wish]);
  if (!team.members.some(Boolean)) return <Text className="sm-note">请先在我方队伍添加精灵</Text>;
  if (!opponent.members.some(Boolean)) return <View className="sq-card">
    <Text>我方 · {team.members.map(m => spirits[m?.spiritId]?.fullName).filter(Boolean).join("、")}</Text>
  </View>;
  if (!attackers.length || !defenders.length) return <Text className="sm-note">双方各需一只属性完整的精灵</Text>;
  const row = Math.max(0, attackers.findIndex(m => m.slotIndex === (reverse ? opponent.slot : ownSlot)));
  const col = Math.max(0, defenders.findIndex(m => m.slotIndex === (reverse ? ownSlot : opponent.slot)));
  function head(m, active) {
    return <View className={"sm-head sq-fit" + (active ? " sm-focus" : "")} key={m.slotIndex} aria-label={m.name}>
      <Portrait spirit={spirits[m.spiritId]} petImages={petImages} />
      <Text className="sm-num">{m.slotIndex + 1}</Text>
    </View>;
  }
  return <>
    <Text className="sm-note">最高属性倍率{cells.some(r => r.some(v => v.multiplier == null)) ? " · — 暂无结果" : ""}</Text>
    {skipped > 0 && <Text className="sq-bad">{skipped} 位资料不全，未纳入对位</Text>}
    <View className="sm-board">
      <View className="sm-pinned">
        <Details chart={snapshot.typeChart} attacker={attackers[row]} defender={defenders[col]} cell={cells[row][col]}
          expanded={expanded} setExpanded={value => setView({ ...view, expanded: value })} />
        <View className="sm-row"><Text className="sm-head sm-key">攻＼守</Text>
          {defenders.map((m, i) => head(m, i === col))}
        </View>
      </View>
    <View className="sm-matrix" aria-label="队伍六乘六对位">
      {attackers.map((attacker, i) => <View key={attacker.slotIndex} className={"sm-row" + (i === row ? " sm-row-focus" : "")}>
        {head(attacker, i === row)}
        {cells[i].map((v, j) => {
          const selected = i === row && j === col;
          return <Button key={v.defenderSlotIndex}
            aria-label={attacker.name + "对" + defenders[j].name + "打击" + times(v.multiplier)}
            aria-pressed={selected} className={"sm-cell" + tone(v.multiplier) + (j === col ? " sm-col-focus" : "") + (selected ? " sm-selected" : "")}
            onClick={() => reverse ? select(v.defenderSlotIndex, v.attackerSlotIndex) : select(v.attackerSlotIndex, v.defenderSlotIndex)}>
            {times(v.multiplier)}
          </Button>;
        })}
      </View>)}
    </View>
    </View>
  </>;
}

export default function Matchup({ ctx, team, teams = [], draft, onClose }) {
  const { snapshot, petImages } = ctx;
  const { spirits } = getSnapshotIndexes(snapshot);
  const sources = teams.filter(t => t.members.some(Boolean));
  const labels = sources.map(t => teamLabel(teams, t));
  const saved = draft?.current;
  const [source, setSource] = useState(() => saved?.source ?? Math.max(0, sources.findIndex(t => t !== team)));
  const [opponent, setOpponent] = useState(() => saved?.opponent ?? emptyTeam("现场队伍"));
  const [previous, setPrevious] = useState(saved?.previous);
  const [view, setView] = useState(saved?.view ?? { reverse: false, wish: false, expanded: false });
  const [panel, setPanel] = useState("");
  const [query, setQuery] = useState(saved?.query ?? { text: "", type: "", page: 0 });
  const [ownSlot, setOwnSlot] = useState(saved?.ownSlot ?? team.slot);
  const [stars, setStars] = useState(saved?.stars ?? []);
  // Retain the drill only in the owning squad page. Never write opponents to saved teams.
  useEffect(() => {
    if (draft) draft.current = { source, opponent, previous, view, ownSlot, query, stars };
  }, [draft, source, opponent, previous, view, ownSlot, query, stars]);
  const candidates = stars.filter(id => !opponent.members.some(m => m?.spiritId === id));
  const [error, setError] = useState("");
  const current = opponent.members[opponent.slot];
  const spirit = spirits[current?.spiritId];
  function show(next) { setPanel(next); setError(""); }
  function attempt(fn) {
    try { fn(); setError(""); } catch (e) { setError(e.message || "操作失败，请重试"); }
  }
  function change(member) {
    setPrevious(opponent);
    const { members } = changeMember(opponent, member);
    setOpponent({ ...opponent, members, slot: member ? opponent.slot : Math.max(0, members.findIndex(Boolean)) });
    setError("");
  }
  function select(own, other) {
    setOwnSlot(own);
    setOpponent({ ...opponent, slot: other });
  }
  function load() {
    setPrevious(opponent);
    const chosen = sources[source];
    const members = Array.from({ length: 6 }, (_, i) => chosen.members[i] ?? null);
    setOpponent({ name: chosen.name, slot: members.findIndex(Boolean), members: JSON.parse(JSON.stringify(members)) });
    show("");
  }
  const content = <>
    <View className="sq-row">
      <Text className="sq-strong sq-fit sm-own">我方 · {teamLabel(teams, team)}</Text>
      {previous && !panel ? <Button className="sq-btn sm-undo" onClick={() => {
        setOpponent(previous); setPrevious(null); show("");
      }}>撤回对手</Button> : <Text className="sq-secondary">临时对手</Text>}
    </View>
    {sources.length > 0 && !panel && <View className="sq-row">
      <View className="sq-fit">
        <Picker mode="selector" aria-label="导入现有队伍" range={labels} value={source}
          onChange={e => setSource(Number(e.detail.value))}>
          <View className="sq-choice sm-choice"><Text className="sq-cut">{labels[source]}</Text><Text>⌄</Text></View>
        </Picker>
      </View>
      <Button className="sq-btn sq-primary" disabled={!sources[source]} onClick={load}>导入为对手</Button>
    </View>}
    <View className="sm-roster" aria-label="现场队伍成员">
      {opponent.members.map((m, i) => {
        const s = spirits[m?.spiritId];
        return <Button className={"sq-slot sq-fit" + (m && opponent.slot === i ? " sq-on" : "")}
          key={i} aria-label={"编辑现场" + (s?.fullName ?? "空位") + " " + (i + 1)}
          onClick={() => { setOpponent({ ...opponent, slot: i }); show(s && !m.needsRepair && m.displayIvs && Array.isArray(m.skills?.four) ? "edit" : "pick"); }}>
          <Text className="sm-num">{i + 1}</Text>
          {s ? <Portrait spirit={s} petImages={petImages} /> : <Text className="sq-plus">＋</Text>}
          {m && <Text className="sq-cut">{slotLabel(s?.fullName ?? "待核", true)}</Text>}
        </Button>;
      })}
    </View>
    {panel && <View className="sq-row">
      <Text className="sq-strong sq-fit">对手 · {opponent.slot + 1} 号位</Text>
      {current && <Button className="sq-btn sq-bad" onClick={() => { change(null); show(""); }}>清空</Button>}
      <Button className="sq-btn" onClick={() => show("")}>收起</Button>
    </View>}
    {error && <Text className="sq-bad" role="alert">{error}</Text>}
    {panel === "pick" && <SearchList ctx={ctx} query={query} setQuery={setQuery} team={opponent}
      shortlist={{ ids: stars }} candidates={candidates}
      onStar={id => setStars(stars.includes(id) ? stars.filter(k => k !== id) : [id, ...stars])}
      onPick={id => attempt(() => { change(pickMember(ctx, id)); show(""); })} />}
    {panel === "edit" && spirit && <Editor snapshot={snapshot} member={current} spirit={spirit}
      attempt={attempt} change={change} browse={() => show("pick")} />}
    <View className="sm-panel" style={{ display: panel ? "none" : "flex" }}>
      <Matrix ctx={ctx} team={team} opponent={opponent} ownSlot={ownSlot} select={select} view={view} setView={setView} />
    </View>
  </>;
  return <>
    <View className="sq-head sm-toolbar">
      <Button className="sq-btn" onClick={onClose}>返回</Button>
      {!panel && opponent.members.some(Boolean) ? <>
        <Button className="sq-btn sq-on sq-fit" aria-label="切换攻击方向" onClick={() => setView({ ...view, reverse: !view.reverse })}>
          {view.reverse ? "对手攻 → 我方守" : "我方攻 → 对手守"} ⇄
        </Button>
        <Button aria-pressed={view.wish} aria-label="计入愿力冲击" className={"sq-btn" + (view.wish ? " sq-on" : "")}
          onClick={() => setView({ ...view, wish: !view.wish })}>{view.wish ? "✓ " : "＋ "}愿力冲击</Button>
      </> : <Text className="sq-strong">队伍对位</Text>}
    </View>
    <ScrollView scrollY className="sq-scroll">
      <View className="sq-main sm-body">{content}</View>
    </ScrollView>
  </>;
}
