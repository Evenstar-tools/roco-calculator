import { useMemo, useState } from "react";
import { Text, View } from "@tarojs/components";
import { chooseDefaultSkillIds, getSkillChoices } from "../../shared/domain/skill-loadout.js";
import { isFixed, slotDriveLayers, windStacksFromDrive, isPositionRelated } from "../models/transmission.js";
import { advanceRound, available, initialRound } from "../models/round.js";
import { Action, Finder, Select, Tabs } from "./ui.jsx";
import SeasonAssetImage from "../../components/SeasonAssetImage.jsx";

const traits = ["向心力", "向心加速度", "翼轴", "贪心算法", "盲拧", "机械变式", "风速仪", "正位宝剑", "宝剑王牌", "有求必应", "一意孤行"];
const examples = ["轮班", "齿轮切开", "杠杆置换", "钢钻"];
// 技能换槽后沿用自己的图标。外站图不可用时用招名首字和原槽色，不回退为相同的属性图。
function DriveIcon({ skill, origin, failed, onFailure }) {
  const src = skill.iconUrl;
  return /^https:\/\//u.test(src) && !failed.has(src)
    ? <SeasonAssetImage aria-hidden="true" className="rt-drive-icon" mode="aspectFit" src={src} onError={() => onFailure(src)} />
    : <Text aria-hidden="true" className={"rt-drive-token rt-origin-" + origin}>{skill.name.slice(0, 1)}</Text>;
}

export default function Transmission({ snapshot, connection }) {
  const [failed, setFailed] = useState(() => new Set());
  const [spirit, setSpirit] = useState(null);
  const [trait, setTrait] = useState("");
  const [initial, setInitial] = useState(() => examples.map(name => snapshot.skills.find(s => s.name === name)));
  const [state, setState] = useState(() => initialRound(initial));
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(-1);
  const [branch, setBranch] = useState("power");
  const [issue, setIssue] = useState("");
  const [picking, setPicking] = useState(null);
  const [swap, setSwap] = useState(null);
  const [log, setLog] = useState(0);
  const [saved, setSaved] = useState(null);
  const active = state.round > 0;
  const layers = slotDriveLayers(state.slots, trait);
  const choices = useMemo(() => {
    const all = spirit ? getSkillChoices(snapshot, spirit.id).filter(s => s.learnable) : snapshot.skills;
    return [...all].sort((a, b) => Number(isPositionRelated(b)) - Number(isPositionRelated(a)));
  }, [spirit, snapshot]);
  function reset(slots, nextTrait = trait) {
    setInitial(slots); setState(initialRound(slots)); setHistory([]); setTrait(nextTrait);
    setIssue(""); setBranch("power"); setSelected(-1); setSwap(null); setPicking(null); setLog(0);
  }
  const sides = Object.values(connection?.state?.sides ?? {}).filter(side => side?.spiritId && side.skills?.four?.length === 4);
  function chooseSpirit(next, side) {
    setSpirit(next);
    const config = side ?? connection?.library?.entries?.find(item => item.spiritId === next.id && !item.needsRepair);
    const ids = (Array.isArray(config?.skills) ? config.skills : config?.skills?.four) ?? chooseDefaultSkillIds(snapshot, next.id);
    const slots = Array.from({ length: 4 }, (_, i) => snapshot.skills.find(skill => skill.id === (ids[i]?.skillId ?? ids[i]?.id ?? ids[i])));
    const matched = snapshot.traits.find(t => next.traitIds?.includes(t.id) && traits.includes(t.name));
    reset(slots, matched?.name || "");
  }
  function chooseSlot(i) {
    setIssue("");
    if (active) { setSelected(selected === i ? -1 : i); setBranch("power"); return; }
    if (swap === null) { setPicking(i); return; }
    if (swap < 0) { setSwap(i); return; }
    const next = [...state.slots];
    [next[swap], next[i]] = [next[i], next[swap]];
    reset(next);
  }
  function reconfigure() {
    setSaved({ state, history, initial, spirit, trait, selected, branch, log, issue });
    reset(initial);
  }
  function resume() {
    setState(saved.state); setHistory(saved.history); setInitial(saved.initial);
    setTrait(saved.trait); setSpirit(saved.spirit); setSelected(saved.selected);
    setBranch(saved.branch); setLog(saved.log); setIssue(saved.issue);
    setSaved(null); setSwap(null); setPicking(null);
  }
  function advance() {
    const next = advanceRound(state, selected, trait, branch);
    if (next.issue) { setIssue(next.issue); return; }
    setSaved(null);
    setHistory([...history, { state, selected, branch }]);
    setState(next); setSelected(-1); setBranch("power"); setIssue(""); setLog(next.round);
  }
  function undo() {
    const prior = history.at(-1);
    setState(prior.state); setSelected(prior.selected); setBranch(prior.branch);
    setHistory(history.slice(0, -1)); setIssue(""); setLog(prior.state.round);
  }
  if (picking === "spirit") return <Finder snapshot={snapshot} placeholder="搜索精灵" onClose={() => setPicking(null)} onPick={chooseSpirit} />;
  if (picking != null) return <Finder skills={choices} placeholder={"第 " + (picking + 1) + " 槽 · 技能或效果"}
    onClose={() => setPicking(null)} onPick={skill => reset(initial.map((old, i) => picking === i ? skill : old))} />;
  return <>
    <View className="rt-row">
      <Text className="rt-title">{active ? "第 " + state.round + " 回合" : swap == null ? "配置技能"
        : swap < 0 ? "选择要调换的技能" : "与 " + (swap + 1) + " 号位互换"}</Text>
      {active ? <Action kind="link" onClick={reconfigure}>重配</Action> :
        <Action kind="link" active={swap != null} onClick={() => setSwap(swap == null ? -1 : null)}>{swap == null ? "调换位置" : "取消调换"}</Action>}
    </View>
    {saved && <Action kind="wide" onClick={resume}>继续第 {saved.state.round} 回合</Action>}
    {!active ? <View className="rt-row">
      <Action onClick={() => setPicking("spirit")}>{spirit?.fullName ?? "选择精灵"} ›</Action>
      {spirit && <Action kind="link" onClick={() => { setSpirit(null); reset(initial, ""); }}>不限</Action>}
      <Select label="传动特性" options={[["", "无位置特性"], ...traits.map(name => [name, name])]}
        value={trait} onChange={value => reset(initial, value)} />
    </View> : <View className="rt-hint">{spirit?.fullName ?? "自由配招"} · {trait || "无位置特性"}</View>}
    {!active && sides.length > 0 && <View className="rt-wrap"><Text className="rt-hint">带入</Text>
      {sides.map((side, i) => {
        const current = snapshot.spirits.find(item => item.id === side.spiritId);
        return current && <Action key={i} kind="link" onClick={() => chooseSpirit(current, side)}>{current.fullName}</Action>;
      })}
    </View>}
    <View className="rt-grid">{state.slots.map((skill, i) => <Action key={i} kind="slot" active={swap === i || selected === i}
      disabled={active && !available(state, i, trait)} onClick={() => chooseSlot(i)}>
      <View className="rt-row"><Text className="rt-hint">{i + 1} 号位</Text>
        <Text className="rt-method">{isFixed(skill) ? "固定" : "传动 " + layers[i]}</Text></View>
      <View className="rt-row">
        {skill ? <View className="rt-inline">
          <DriveIcon key={skill.id} skill={skill} origin={initial.findIndex(item => item?.id === skill.id)}
            failed={failed} onFailure={src => setFailed(old => new Set(old).add(src))} />
          <Text>{skill.name}</Text>
        </View> : "＋ 选择技能"}
        {!active && swap == null && <Text className="rt-chevron">›</Text>}
      </View>
      {active && !available(state, i, trait) && <Text className="rt-hint">不可用</Text>}
    </Action>)}</View>
    <View className="rt-row rt-round-action">
      {active && <Action onClick={undo}>撤销</Action>}
      <Action kind="primary" onClick={advance}>{!active ? (saved ? "重新开局" : "开始传动")
        : (selected >= 0 ? state.slots[selected].name : "待机") + " · 下回合"}</Action>
    </View>
    {issue && <View className="rt-warning">{issue}</View>}
    {state.slots[selected]?.name === "轮班" && <Tabs label="轮班分支" options={[["power", "1 号位加威"], ["drive", "额外传动"]]} value={branch} onChange={setBranch} />}
    {selected >= 0 && <View className="rt-desc">{state.slots[selected].description}</View>}
    {trait === "风速仪" && <View className="rt-desc">累计传动 {state.drive} · 风起印记 {windStacksFromDrive(state.drive)} 层</View>}
    {active && <View className="rt-title">回合记录</View>}
    {state.log.map(entry => <View key={entry.round} className="rt-entry">
      <Action kind="list" onClick={() => setLog(log === entry.round ? 0 : entry.round)}>
        <Text>第 {entry.round} 回合</Text><Text className="rt-hint">{entry.label ? "上回合 · " + entry.label : "入场"}　{log === entry.round ? "⌃" : "⌄"}</Text>
      </Action>
      {log === entry.round && <View className="rt-desc">
        <View>{entry.sources.map(s => s.name + " " + s.total).join(" / ")}</View>
        {entry.steps.map((names, i) => <View key={i}>第 {i + 1} 步 · {names.join(" → ")}</View>)}
        {!entry.steps.length && <View>本回合未调位</View>}
      </View>}
    </View>)}
  </>;
}
