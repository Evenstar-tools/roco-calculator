import { useEffect, useMemo, useRef, useState } from "react";
import Taro from "@tarojs/taro";
import { Button, Input, Picker, ScrollView, Text, View } from "@tarojs/components";
import { closeSquad, squadConnection } from "../services/squad-bridge.js";
import { abilityConnection, openAbility } from "../services/ability-bridge.js";
import { createRuntimeTaro } from "../services/runtime-taro.js";
import { getSnapshotIndexes } from "../shared/domain/snapshot-indexes.js";
import { battleSeats } from "../state/battle-seats.js";
import { activeTeam, addToEmpty, applyMember, availableCandidates, canRestore, changeMember, changeTeam, emptyTeam,
  loadCandidates, loadSquad, memberFrom, moveMember, pickMember, restoreBattle, saveSquad, toggleCandidate,
  trainedMember } from "./model.js";
import Exchange from "./exchange/index.jsx";
import { Analysis, Candidate, Editor, Portrait, SearchList } from "./panels.jsx";
import Matchup from "./match/index.jsx";
import { slotLabel, teamLabel } from "./labels.js";
import "../styles/tokens.css";
import "./index.css";

function leave() {
  return Taro.navigateBack({ delta: 1 }).catch(() => Taro.reLaunch({ url: "/pages/index/index" }));
}

export default function SquadPage() {
  const [ctx] = useState(squadConnection);
  const [storage] = useState(createRuntimeTaro);
  const [loaded] = useState(() => ctx && loadSquad(ctx, storage));
  useEffect(() => () => closeSquad(ctx), [ctx]);
  return <View className="page sq">
    {loaded?.state ? <Workspace ctx={ctx} loaded={loaded} storage={storage} /> :
      <View className="sq-empty"><Text>{loaded?.error || "请从计算器打开配队"}</Text>
        <Button className="sq-btn sq-primary" onClick={leave}>返回计算器</Button></View>}
  </View>;
}

const nameOf = s => s?.fullName ?? s?.name ?? "数据待更新";
const input = event => event.detail?.value ?? event.target?.value ?? "";
const newQuery = () => ({ text: "", type: "", page: 0 });
const initialAnalysis = { mode: "弱点", expanded: "" };

function Workspace({ ctx, loaded, storage }) {
  const [state, setState] = useState(loaded.state);
  const [nameDraft, setNameDraft] = useState(null);
  const [warning, setWarning] = useState(loaded.warning);
  const [panel, setPanel] = useState("member");
  const [candidate, setCandidate] = useState(null);
  const [query, setQuery] = useState(newQuery);
  const [shortlist, setShortlist] = useState(() => loadCandidates(ctx, storage));
  const [analysis, setAnalysis] = useState(initialAnalysis);
  const [analysisSlot, setAnalysisSlot] = useState(null);
  const [continuous, setContinuous] = useState(false);
  const [matchOpen, setMatchOpen] = useState(false);
  const [moving, setMoving] = useState(false);
  const matchDraft = useRef(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const history = useRef([]);
  const currentState = useRef(state);
  const training = useRef(null);
  useEffect(() => () => { training.current = null; }, []);
  const [undoBattle, setUndoBattle] = useState(() => canRestore(ctx.store));
  const { snapshot, petImages, store } = ctx;
  const battle = store.getState();
  const sides = battleSeats(battle);
  const { spirits } = getSnapshotIndexes(snapshot);
  const team = activeTeam(state), member = team.members[team.slot], spirit = spirits[member?.spiritId];
  const editing = panel === "member" || panel === "analysis";
  const candidates = useMemo(() => availableCandidates(snapshot, team.members, shortlist.ids),
    [snapshot, team.members, shortlist.ids]);
  const target = analysisSlot ?? team.slot;
  const occupied = team.members.flatMap((m, i) => m ? [i] : []);
  const firstEmpty = team.members.findIndex(m => !m);
  const labels = state.teams.map(t => teamLabel(state.teams, t));
  const pickOrigin = analysisSlot === null ? "member" : "analysis";

  function show(next) { training.current = null; setMoving(false); setPanel(next); setError(""); setNameDraft(null); }
  function save(next, record = true) {
    if (currentState.current !== state) return false;
    training.current = null;
    setMoving(false);
    if (state.active !== next.active || state.teams.length !== next.teams.length) matchDraft.current = null;
    currentState.current = next;
    if (record) history.current = [...history.current.slice(-19), state];
    const issue = saveSquad(ctx, storage, next, state);
    setWarning(issue);
    setState(next);
    setError("");
    return !issue;
  }
  function update(patch) { save(changeTeam(state, patch)); }
  function change(m) { update(changeMember(team, m)); }
  function attempt(fn) {
    try { fn(); } catch (e) { setError(e.message || "操作失败，请重试"); }
  }
  function browse() {
    setQuery(newQuery());
    setContinuous(false);
    setAnalysisSlot(null);
    show("pick");
  }
  function browseCandidates(resist = "", slot) {
    const fallback = member ? team.slot : occupied[0];
    if (fallback == null) return;
    setContinuous(false);
    setAnalysisSlot(resist && firstEmpty >= 0 ? firstEmpty : slot ?? fallback);
    setQuery({ ...newQuery(), resist, pool: !resist && candidates.length ? "候选" : "全部" });
    show("pick");
  }
  function train() {
    if (!member || (training.current && abilityConnection())) return;
    const token = {};
    training.current = token;
    openAbility({ snapshot, member, onApplyMember(updated) {
      // A training page can outlive a slot change, team switch, undo or unload.
      if (training.current !== token || currentState.current !== state ||
          activeTeam(currentState.current) !== team || team.members[team.slot] !== member) return false;
      const next = trainedMember(member, updated);
      if (!next) return false;
      change(next);
      return true;
    } }).then(opened => {
      if (!opened && training.current === token) { training.current = null; setError("培养页未打开，请重试"); }
    });
  }
  function chooseSlot(slot) {
    if (moving) {
      const patch = moveMember(team, slot);
      if (patch) update(patch);
      show("member");
      return;
    }
    if (slot !== team.slot) save(changeTeam(state, { slot }), false);
    show("member");
  }
  function findMember(id, except = -1) {
    return team.members.findIndex((m, i) => i !== except && m?.spiritId === id);
  }
  function propose(next, from) {
    if (!next || currentState.current !== state) return;
    const slot = from === "pick" ? target : team.slot;
    if (findMember(next.spiritId, from === "pick" ? -1 : slot) >= 0) return;
    if (team.members[slot]) {
      setCandidate({ team, slot, member: next, from, origin: from === "pick" ? pickOrigin : "member" });
      show("compare");
    } else if (from === "pick" && analysisSlot != null) {
      update({ ...changeMember({ ...team, slot }, next), slot });
      show("analysis");
    } else if (from === "pick" && continuous) {
      const patch = addToEmpty(team, next);
      if (!patch) return;
      update(patch);
      if (patch.slot === slot) show("member");
    } else { change(next); show("member"); }
  }
  function confirmCandidate() {
    if (candidate.team !== team || currentState.current !== state || !team.members[candidate.slot]) return;
    update({ ...changeMember({ ...team, slot: candidate.slot }, candidate.member), slot: candidate.slot });
    show(candidate.origin);
  }
  function addTeam(next) {
    save({ teams: [...state.teams, next], active: state.teams.length });
    show("member");
  }
  function rename() {
    const name = nameDraft.trim().slice(0, 24);
    if (!name) return;
    if (name !== team.name) update({ name });
    setNameDraft(null);
  }
  async function manage() {
    let tapIndex;
    try {
      ({ tapIndex } = await Taro.showActionSheet({
        itemList: ["新建队伍", "复制队伍", "重命名", "删除队伍"],
      }));
    } catch { return; }
    if (tapIndex === 0) addTeam(emptyTeam("队伍 " + (state.teams.length + 1)));
    if (tapIndex === 1) addTeam({ ...team, name: team.name + " 副本" });
    if (tapIndex === 2) setNameDraft(team.name);
    if (tapIndex === 3 && (await Taro.showModal({ title: "删除队伍", content: "删除「" + labels[state.active] + "」？",
      confirmText: "删除", confirmColor: "#c93732" })).confirm) {
      const teams = state.teams.filter((_, i) => i !== state.active);
      save({ teams: teams.length ? teams : [emptyTeam("队伍 1")], active: Math.max(0, state.active - 1) });
      show("member");
    }
  }
  async function remove() {
    if ((await Taro.showModal({ title: "移出队伍", content: "移出第 " + (team.slot + 1) + " 位的" + nameOf(spirit) + "？",
      confirmColor: "#c93732", confirmText: "移出" })).confirm) change(null);
  }
  function apply(side) {
    attempt(() => {
      applyMember(ctx, member, side);
      setUndoBattle(true);
      leave();
    });
  }
  const back = () => show(panel === "compare" ? candidate.from : panel === "pick" ? pickOrigin : "member");
  const title = { pick: analysisSlot == null ? "选择精灵" : team.members[target] ? "换人候选" : "补位候选", compare: "换人对比", code: "阵容码" }[panel];

  return <>
    <View className={editing && !matchOpen && nameDraft === null ? "sq-head sq-actions" : "sq-head"}>
      {matchOpen ? <>
        <Button className="sq-btn" onClick={() => setMatchOpen(false)}>返回</Button>
        <Text className="sq-strong">队伍对位</Text>
      </> : nameDraft !== null ? <>
        <Input className="sq-field sq-fit" aria-label="队伍名称" placeholder="队伍名称" value={nameDraft}
          focus confirmType="done" onInput={e => setNameDraft(input(e).slice(0, 24))} onConfirm={rename} />
        <Button className="sq-btn" onClick={() => setNameDraft(null)}>取消</Button>
        <Button className="sq-btn sq-primary" disabled={!nameDraft.trim()} onClick={rename}>保存</Button>
      </> : editing ? <>
        <View className="sq-name"><Picker mode="selector" range={labels}
          value={state.active} onChange={e => { save({ ...state, active: Number(e.detail.value) }); show("member"); }}>
          <View className="sq-title"><Text className="sq-cut">{labels[state.active]}</Text><Text>⌄</Text></View>
        </Picker></View>
        <Button className="sq-btn" onClick={manage}>管理</Button>
        <Button className="sq-btn sq-code" aria-label="阵容码" onClick={() => { setCode(""); show("code"); }}>
          <View className="sq-code-icon" aria-hidden="true" />阵容码
        </Button>
        <Button className="sq-btn sq-revert" aria-label="撤回" disabled={!history.current.length}
          onClick={() => { if (history.current.length) save(history.current.pop(), false); }}>↶</Button>
      </> : <>
        <Button className="sq-btn" onClick={back}>返回</Button>
        <Text className="sq-strong">{title}</Text>
        {panel === "pick" && analysisSlot != null ?
          <View className="sq-fit"><Picker mode="selector" aria-label={firstEmpty >= 0 ? "选择补入或换下位置" : "选择换下队员"}
            range={team.members.map((m, i) => (i + 1) + "位 · " + (m ? nameOf(spirits[m.spiritId]) : "空位"))}
            value={target} onChange={e => setAnalysisSlot(Number(e.detail.value))}>
            <View className="sq-choice sq-target"><Text className="sq-cut">{team.members[target] ? "换下" : "补入"} {target + 1}位 · {team.members[target] ? nameOf(spirits[team.members[target].spiritId]) : "空位"}</Text>⌄</View>
          </Picker></View> :
          panel !== "code" && <Text className="sq-secondary sq-fit">第 {panel === "compare" ? candidate.slot + 1 : team.slot + 1} 位</Text>}
        {panel === "pick" && analysisSlot == null && !member &&
          <Button className={"sq-btn" + (continuous ? " sq-on" : "")} aria-label="连续添加"
            aria-pressed={continuous} onClick={() => setContinuous(!continuous)}>{continuous ? "✓ " : ""}连续添加</Button>}
      </>}
    </View>
    {(warning || error) && <View className="sq-error sq-row" role="alert">
      <Text className="sq-fit">{error || warning}</Text>
      <Button className="sq-btn" onClick={() => error ? setError("") : save(state, false)}>{error ? "关闭" : "重试"}</Button>
    </View>}
    <ScrollView scrollY className={matchOpen ? "sq-hidden" : "sq-scroll"} key={panel + (panel === "pick" ? "" : "-" + team.slot)}>
      <View className="sq-main">
        {editing && <>
          <View className="sq-grid">
            {team.members.map((m, i) => {
              const s = spirits[m?.spiritId];
              return <Button key={i} aria-label={"第" + (i + 1) + "位 " + (m ? nameOf(s) : "添加精灵")}
                aria-pressed={panel === "member" && i === team.slot}
                className={"sq-slot" + (m ? "" : " sq-vacant") + (panel === "member" && i === team.slot ? " sq-on" : "")}
                onClick={() => chooseSlot(i)}>
                <Text className="sq-num">{i + 1}</Text>
                {m ? <><Portrait spirit={s} petImages={petImages} />
                  <Text className="sq-cut">{slotLabel(nameOf(s))}</Text></> : <Text className="sq-plus">＋</Text>}
              </Button>;
            })}
          </View>
          {moving ? <View className="sq-row sq-position">
            <Text className="sq-strong sq-fit">{nameOf(spirit)}移到第几位？</Text>
            <Button className="sq-btn" onClick={() => setMoving(false)}>取消</Button>
          </View> : <View className="sq-tabs">
            <Button className={"sq-tab" + (panel === "member" ? " sq-active" : "")} onClick={() => show("member")}>队员配置</Button>
            <Button className={"sq-tab" + (panel === "analysis" ? " sq-active" : "")}
              aria-label={`队伍分析 · ${occupied.length}/6`} onClick={() => show("analysis")}>分析 {occupied.length}/6</Button>
            {panel === "member" && member && <Button className="sq-tab sq-match-tab" onClick={() => setMoving(true)}>调位</Button>}
            <Button className="sq-tab sq-match-tab" disabled={!occupied.length} onClick={() => { training.current = null; setMatchOpen(true); }}>对位</Button>
          </View>}
          {panel === "analysis" ? <Analysis {...{ snapshot, team, analysis, setAnalysis }} onSelect={chooseSlot}
            onBrowse={browseCandidates} candidateCount={candidates.length} /> : <>
            {undoBattle && <Button className="sq-btn sq-undo" onClick={() => {
              if (!restoreBattle(store)) setError("计算器已更改，保留当前配置");
              setUndoBattle(false);
            }}>撤回上次代入</Button>}
            {spirit && <Editor {...{ snapshot, member, spirit, change, attempt, browse, train }} />}
            <View className="sq-card sq-import">
              {!spirit && <View className="sq-vacancy">
                <View className="sq-row">
                  <Text className="sq-strong sq-fit">第 {team.slot + 1} 位</Text>
                  <Text className="sq-secondary">空位</Text>
                </View>
                <Button className="sq-btn sq-primary" onClick={browse}>
                  <View className="sq-lens" aria-hidden="true" />从图鉴选择
                </Button>
              </View>}
              <Text className="sq-strong">从当前对局复制</Text>
              {sides.map(({ side, role, position }) => {
                const config = battle.sides[side];
                const pet = spirits[config.spiritId];
                const taken = findMember(config.spiritId, team.slot);
                const hint = taken < 0 ? "" : `已在${taken + 1}位`;
                return <Button className="sq-btn sq-copy" key={side} disabled={taken >= 0} aria-label={`复制${role} · ${position}${nameOf(pet)}${hint}`}
                  onClick={() => attempt(() => propose(memberFrom(snapshot, config), "member"))}>
                  <Portrait spirit={pet} petImages={petImages} />
                  <View className="sq-fit">
                    <View className="sq-strong">{nameOf(pet)}</View>
                    <Text className="sq-secondary"><Text className={role === "出招" ? "sq-source" : "sq-target-role"}>{role}</Text> · {position}</Text>
                  </View>
                  <Text className="sq-copy-link">{hint || "复制 ›"}</Text>
                </Button>;
              })}
            </View>
            {member && <Button className="sq-btn sq-remove" onClick={remove}>移出队伍</Button>}
          </>}
        </>}
        {panel === "pick" && <SearchList {...{ ctx, query, setQuery, team, shortlist, candidates }}
          onStar={id => setShortlist(toggleCandidate(ctx, storage, shortlist, id))}
          onPick={id => attempt(() => propose(pickMember(ctx, id), "pick"))} />}
        {panel === "compare" && <Candidate {...{ snapshot, petImages }} starred={candidates.includes(candidate.member.spiritId)} team={{ ...team, slot: candidate.slot }} next={candidate.member}
          wish={candidate.origin === "analysis" && analysis.mode === "进攻" && !!analysis.wish} />}
        {panel === "code" && <Exchange {...{ code, setCode, setError, team, snapshot, attempt, addTeam }}
          onUpdateTeam={next => save(changeTeam(state, next))} />}
      </View>
    </ScrollView>
    {matchOpen && <ScrollView scrollY className="sq-scroll">
      <View className="sq-main"><Matchup ctx={ctx} team={team} teams={state.teams} draft={matchDraft} /></View>
    </ScrollView>}
    {!matchOpen && panel === "member" && spirit && <View className="sq-footer">
      {sides.map(({ side, role, position }, i) => <Button key={side} className={"sq-btn sq-" + (i ? "defender" : "attacker")}
        onClick={() => apply(side)}>代入{position} · {role}</Button>)}
    </View>}
    {panel === "compare" && <View className="sq-footer">
      <Button className="sq-btn" onClick={back}>取消</Button>
      <Button className="sq-btn sq-primary" onClick={confirmCandidate}>确认替换</Button>
    </View>}
  </>;
}
