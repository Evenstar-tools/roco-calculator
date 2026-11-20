import "../../../platform/runtime-compat.js";
import { useEffect, useMemo, useState } from "react";
import Taro, { useRouter } from "@tarojs/taro";
import { Text, View } from "@tarojs/components";
import CalculatorHeader from "../../../components/CalculatorHeader.jsx";
import SeasonBackdrop from "../../../components/SeasonBackdrop.jsx";
import { createStorageAdapter } from "../../../services/storage-adapter.js";
import { createRuntimeTaro } from "../../../services/runtime-taro.js";
import { Action, Avatar, Bands, EntitySheet, NumberField, Sheet } from "../../controls.jsx";
import { BattleConditions, NameField, ProfileSheet, SkillConditions } from "../../settings.jsx";
import { BANDS, STATS, blankLog, evaluateReadings, exchangeOn, getPreview, hasMeasurements, hasValue,
  loadEncounterData, makeProfile, panelFor, range, readSession, resetRound, saveSession } from "../../model.js";
import { evilExchangeHealing, getOwnSkillIds, incomingSkillOptions, skillPreviewNotices } from "../../generated/rules.js";
import "./index.css";

const storage = createStorageAdapter(createRuntimeTaro());
const labels = { outgoing: "我打它", incoming: "它打我" };
const currentProfile = state => state.profiles.find(p => p.id === state.activeId);
const changeProfile = (state, patch) => ({ ...state, profiles: state.profiles.map(p => p.id === state.activeId ? { ...p, ...patch } : p) });
const nextId = () => "p-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
function notice(title) { Taro.showToast({ title, icon: "none" }); }
async function confirmClear(title, content) {
  try { return (await Taro.showModal({ title, content, confirmText: "确认", cancelText: "保留" })).confirm; }
  catch { return false; }
}
function predictedDamage(row, skill, incoming) {
  const axis = skill?.category === "magical" ? (incoming ? "magicalAttack" : "magicalDefense") : (incoming ? "physicalAttack" : "physicalDefense");
  return BANDS.map(([band, word]) => {
    const values = (row?.predictions || []).filter(p => (p.upStat === axis ? "up" : p.downStat === axis ? "down" : "neutral") === band);
    return { label: (word === "平" ? "平" : word) + STATS[axis], value: range(values.map(p => p.damage)) };
  });
}
function Workspace({ data }) {
  const route = useRouter();
  const seasonId = /^s[1-5]$/.test(route.params?.season || "") ? route.params.season : "s5";
  const [state, setState] = useState(() => readSession(storage, data));
  const [sheet, setSheet] = useState("");
  const [showHp, setShowHp] = useState(() => hasValue(state.hp));
  const [levelText, setLevelText] = useState("");
  const [levelError, setLevelError] = useState("");
  const [profileName, setProfileName] = useState("");
  const [nameMode, setNameMode] = useState("");
  const [focusField, setFocusField] = useState("");
  useEffect(() => { saveSession(state, storage); }, [state]);
  const profile = currentProfile(state), log = profile.log;
  const target = data.spirits.get(state.targetId), own = data.spirits.get(profile.spiritId);
  const isIncoming = state.direction === "incoming", slotIndex = isIncoming ? state.inSlot : state.outSlot;
  const slot = log[state.direction][slotIndex], skillId = isIncoming ? slot.skillId : profile.skills[slotIndex];
  const skill = data.skills.get(skillId);
  const incomingSkill1 = log.incoming[0], incomingSkill2 = log.incoming[1];
  const preview = useMemo(() => getPreview(state, profile, data), [data, state.targetId, state.level, state.shiny, state.targetDice,
    profile.spiritId, profile.level, profile.awakening, profile.natureId, profile.ivs, profile.manual, profile.panel, profile.panelIncludesDice,
    profile.dice, profile.trait, profile.skills, profile.conditions, incomingSkill1.skillId, incomingSkill1.conditions, incomingSkill2.skillId, incomingSkill2.conditions]);
  const verdict = useMemo(() => evaluateReadings(state, profile, preview, data), [data, state.hp, profile, preview]);
  const row = (isIncoming ? preview.incomingList : preview.outgoing)?.[slotIndex];
  const inline = verdict.bySlot[state.direction][slotIndex];
  const stats = useMemo(() => own ? panelFor(profile, data).panel : null,
    [own, data, profile.spiritId, profile.level, profile.manual, profile.natureId, profile.ivs, profile.panel]);
  const allowedSkills = useMemo(() => isIncoming ? incomingSkillOptions(data.catalog, state.targetId)
    : getOwnSkillIds(data.catalog, profile.spiritId).map(id => data.skills.get(id)).filter(Boolean), [data, isIncoming, profile.spiritId, state.targetId]);
  const patchState = patch => setState(s => ({ ...s, ...patch }));
  const patchProfile = patch => setState(s => changeProfile(s, patch));
  function patchSlot(patch) {
    setState(s => {
      const p = currentProfile(s), direction = s.direction, index = direction === "incoming" ? s.inSlot : s.outSlot;
      return changeProfile(s, { log: { ...p.log, [direction]: p.log[direction].map((o, i) => i === index ? { ...o, ...patch } : o) } });
    });
  }
  function patchExchange(patch) {
    setState(s => { const p = currentProfile(s); return changeProfile(s, { log: { ...p.log, exchange: { ...p.log.exchange, ...patch } } }); });
  }
  function openLevel() { setLevelText(state.level === "all" ? "" : String(state.level)); setLevelError(""); setSheet("level"); }
  async function selectTarget(entity) {
    if (entity.id !== state.targetId) {
      if (hasMeasurements(state) && !(await confirmClear("换一只奇遇野怪？", "本轮所有配置的实测读数和野怪骰子将清空，我方配置会保留。"))) return;
      setState(s => resetRound(s, entity.id)); setShowHp(false);
    }
    setSheet("");
  }
  async function selectOwn(entity) {
    if (entity.id !== profile.spiritId) {
      if (profile.spiritId && !(await confirmClear("更换我方精灵？", "当前配置会采用新精灵的面板和配招，清空此配置的读数。其他配置会保留。"))) return;
      const next = makeProfile(profile.id, entity.id, data);
      patchProfile({ ...next, name: profile.name === "我的配置" || profile.name === own?.name ? entity.name : profile.name });
    }
    setSheet("");
  }
  async function selectSkill(entity) {
    if (entity.id === skillId) { setSheet(""); return; }
    if ((hasValue(slot.damage) || hasValue(slot.percent)) && !(await confirmClear("更换这个技能？", "这个槽位的读数会清空，可继续使用其他槽位的记录。"))) return;
    if (isIncoming) patchSlot({ skillId: entity.id, damage: "", conditions: {} });
    else setState(s => {
      const p = currentProfile(s), index = s.outSlot;
      return changeProfile(s, { skills: p.skills.map((id, i) => i === index ? entity.id : id),
        log: { ...p.log, outgoing: p.log.outgoing.map((o, i) => i === index ? {} : o) } });
    });
    setSheet("");
  }
  async function startNext() {
    if (hasMeasurements(state) && !(await confirmClear("开始测下一只？", "会清空本轮所有实测读数和野怪骰子，继续使用当前精灵和等级。"))) return;
    setState(s => resetRound(s)); setShowHp(false); setSheet(""); notice("已开始新一轮");
  }
  async function clearDirection() {
    const fresh = blankLog(), dir = state.direction;
    if (!(await confirmClear("清空「" + labels[dir] + "」读数？", "配招、技能条件和另一方向的读数会保留。"))) return;
    const next = dir === "outgoing" ? { outgoing: fresh.outgoing, exchange: { ...log.exchange, healing: "" } }
      : { incoming: log.incoming.map(o => ({ ...o, damage: "" })) };
    patchProfile({ log: { ...log, ...next } }); setSheet("");
  }
  function moveTo(direction, index) {
    setSheet(""); let anchor = "enc-reading", input;
    if (direction === "hp") { setShowHp(true); anchor = "enc-target"; input = "enc-hp"; }
    else if (direction === "exchange") { patchState({ direction: "outgoing" }); anchor = "enc-exchange"; input = "enc-heal"; }
    else { patchState({ direction, [direction === "incoming" ? "inSlot" : "outSlot"]: index }); input = "enc-damage"; }
    setFocusField("");
    setTimeout(() => { Taro.pageScrollTo({ selector: "#" + anchor, duration: 150 }).catch(() => {}); setFocusField(input); }, 120);
  }
  function saveName() {
    const name = profileName.trim();
    if (!name) { notice("请输入配置名称"); return; }
    if (nameMode === "new") {
      const id = nextId(), fresh = makeProfile(id, "", data);
      setState(s => ({ ...s, profiles: [...s.profiles, { ...fresh, name }], activeId: id, outSlot: 0, inSlot: 0 }));
      setSheet("own");
    } else { patchProfile({ name }); setSheet("manage"); }
  }
  const summary = verdict.axes.filter(a => ["加", "减", "不变"].includes(a.value)).map(a => a.value === "不变" ? a.label + "不变" : a.value + a.label).slice(0, 2).join(" · ");
  const ex = log.exchange, exchangeEnabled = exchangeOn(profile);
  const exPercent = hasValue(ex.percent) ? Number(ex.percent) : NaN;
  const validExchange = Number.isFinite(exPercent) && exPercent >= 0 && exPercent < 100 && Math.round(exPercent * 100) / 100 === exPercent;
  const close = () => { setSheet(""); setFocusField(""); };
  return <View className={"page enc-page page--season-" + seasonId}>
    <SeasonBackdrop seasonId={seasonId}/>
    <View className="app-header-shell"><CalculatorHeader mode="encounter" seasonId={seasonId}>
      <Action kind="header" label="奇遇更多" onClick={() => setSheet("more")}>更多</Action></CalculatorHeader></View>
    <View className="enc-content">
      <View className="enc-card" id="enc-target">
        <View className="enc-between"><Text className="enc-section">奇遇野怪</Text>
          {target && <Action kind="link" onClick={() => setSheet("target")}>换野怪</Action>}</View>
        {target ? <View className="enc-entity"><Avatar entity={target}/><View className="enc-entity-copy"><Text className="enc-name">{target.name}</Text>
          <Text className="enc-muted">{target.types.join(" / ")} · {state.shiny ? "异色" : "普通"}</Text></View>
          {target.hasShinyForm && <Action active={state.shiny} label="切换异色" onClick={() => patchState({ shiny: !state.shiny })}>异色 {state.shiny ? "✓" : ""}</Action>}</View>
          : <View><Action kind="select" id="enc-choose-target" onClick={() => setSheet("target")}>选择奇遇野怪 <Text>›</Text></Action>
            <View className="enc-quick"><Text className="enc-muted">常用</Text>{["深蓝鲸", "呆呆铃"].map(name =>
              <Action key={name} id={"quick-target-" + (name === "深蓝鲸" ? "whale" : "lily")} onClick={() => selectTarget(data.catalog.spirits.find(s => s.name === name))}>{name}</Action>)}</View></View>}
        {target && <View>
          <View className="enc-levels"><Text className="enc-field-label">等级</Text>{[41, 42, 43].map(n =>
            <Action key={n} id={"level-" + n} active={state.level === n} onClick={() => patchState({ level: n })}>{n}</Action>)}
            <Action active={![41,42,43].includes(state.level)} onClick={openLevel}>{state.level === "all" ? "41–43" : [41,42,43].includes(state.level) ? "更多" : state.level + "级"}⌄</Action></View>
          {preview.targetHpByLevel.length > 0 ? <><Bands rows={preview.targetHpByLevel} label="生命"/>
            <View className="enc-between enc-hp-caption"><Text className="enc-muted">满血满盾总血量</Text>
              <Action kind="link" onClick={() => { setShowHp(v => !v); setFocusField(""); }}>{showHp ? "收起总血量" : hasValue(state.hp) ? "实测 " + state.hp : "录入已知总血量"}</Action></View>
            {showHp && <NumberField id="enc-hp" label="实测总血量" placeholder="游戏中的完整血量" value={state.hp} unit="HP" focus={focusField === "enc-hp"} onChange={hp => patchState({ hp })}/>}</>
            : <Text className="enc-error">{preview.reason || "该形态的奇遇血量资料暂缺"}</Text>}
        </View>}
      </View>
      <View className="enc-card enc-own"><View className="enc-between"><Text className="enc-section">我方配置</Text>
        <Action kind="link" id="enc-edit-own" onClick={() => setSheet(own ? "profile" : "own")}>{own ? "改配置" : "选择精灵"}</Action></View>
        {own ? <View className="enc-entity"><Avatar small entity={own}/><View className="enc-entity-copy">
          <Text className="enc-name enc-name--small">{profile.name === own.name ? own.name : profile.name + " · " + own.name}</Text>
          <Text className="enc-muted">{profile.level}级 · {Number(profile.awakening) + 5}星{stats ? " · " + (stats.physicalAttack >= stats.magicalAttack ? "物攻 " + stats.physicalAttack : "魔攻 " + stats.magicalAttack) : " · 面板待补"}</Text></View>
          <Action kind="line" onClick={() => setSheet("battle")}>战斗条件</Action></View>
          : <View><Text className="enc-help">录入伤害前，选一只出战精灵。</Text>
            <View className="enc-quick"><Text className="enc-muted">常用配置</Text>{["罗隐", "迪莫"].map(name =>
              <Action key={name} id={name === "罗隐" ? "quick-own-luo" : "quick-own-dimo"} onClick={() => selectOwn(data.catalog.spirits.find(s => s.name === name))}>{name}</Action>)}</View></View>}
      </View>
      {target && own && <View className="enc-card" id="enc-reading">
        <View className="enc-between"><Text className="enc-section">实测读数</Text><View className="enc-segment">
          {Object.entries(labels).map(([id, name]) => <Action key={id} id={"dir-" + id} active={id === state.direction} onClick={() => { patchState({ direction: id }); setFocusField(""); }}>{name}</Action>)}</View></View>
        <View className="enc-slots">{(isIncoming ? log.incoming.map(o => o.skillId) : profile.skills).map((id, i) => {
          const item = log[state.direction][i], filled = hasValue(item.damage) || hasValue(item.percent);
          return <Action key={i} id={"slot-" + i} active={slotIndex === i} label={"技能槽" + (i + 1) + " " + (data.skills.get(id)?.name || "待选")}
            onClick={() => { patchState({ [isIncoming ? "inSlot" : "outSlot"]: i }); setFocusField(""); }}>
            <Text>{data.skills.get(id)?.name || "选技能 " + (i + 1)}</Text>{filled && <Text className="enc-dot">•</Text>}</Action>;
        })}</View>
        <View className="enc-between enc-skill-line"><Action kind="skill" id="enc-choose-skill" onClick={() => setSheet("skill")}>{skill?.name || "选择技能"} <Text>⌄</Text></Action>
          {skill && <Action kind="link" onClick={() => setSheet("skillConditions")}>技能条件</Action>}</View>
        {skill ? <>
          {row?.status === "estimated" ? <View className="enc-estimates"><Text className="enc-muted">预计伤害</Text>
            {predictedDamage(row, skill, isIncoming).map(v => <View key={v.label}><Text className="enc-muted">{v.label}</Text><Text>{v.value}</Text></View>)}</View>
            : <Text className="enc-error">{row?.reason || preview.reason || "资料暂缺"}</Text>}
          <Text className="enc-help">{isIncoming ? "记录野怪打我方的实际跳字。" : "每招从满血满盾开始，照游戏跳字填写。"}</Text>
          {isIncoming && <View className="enc-chips">{[["total", "整招总伤"], ["perHit", "同值单段"]].map(([id, name]) =>
            <Action key={id} active={slot.unit === id} onClick={() => patchSlot({ unit: id })}>{name}</Action>)}</View>}
          <View className={isIncoming ? "" : "enc-two"}>
            <NumberField id="enc-damage" label={isIncoming && slot.unit === "perHit" ? "单段掉血" : "实际伤害"} value={slot.damage} focus={focusField === "enc-damage"} onChange={damage => patchSlot({ damage })}/>
            {!isIncoming && <NumberField id="enc-percent" label="野怪剩余血量" placeholder="0–100" unit="%" value={slot.percent} onChange={percent => patchSlot({ percent })} maxLength={3}/>}</View>
          {inline && <Text className={"enc-feedback enc-feedback--" + inline.tone}>{inline.text}{inline.text.includes("不能判断") ? "，换低威力技能再测。" : ""}</Text>}
        </> : <Text className="enc-help">选择游戏中野怪实际使用的技能，再填写伤害。</Text>}
        {!isIncoming && exchangeEnabled && <View className="enc-exchange" id="enc-exchange"><Text className="enc-subtitle">恶念交换</Text>
          <Text className="enc-help">我方满血，按野怪破盾后的本体结算。</Text>
          <View className="enc-two"><NumberField id="enc-heal" label="野怪回血" value={ex.healing} focus={focusField === "enc-heal"} onChange={healing => patchExchange({ healing })}/>
            <NumberField label="本体准确余血" unit="%" value={ex.percent} decimal onChange={percent => patchExchange({ percent })}/></View>
          {validExchange && !preview.evilExchangeUnavailableReason && <Text className="enc-help">预计回血（减 / 平 / 加） {BANDS.map(([k]) => range(preview.targetBodyHpByLevel.map(r => evilExchangeHealing(r[k], exPercent)))).join(" / ")}</Text>}
          {preview.evilExchangeUnavailableReason && <Text className="enc-error">{preview.evilExchangeUnavailableReason}</Text>}</View>}
      </View>}
    </View>
    <View className="enc-bottom"><View className="enc-bottom-inner"><View className="enc-bottom-copy">
      <Text className="enc-bottom-kicker">性格判断</Text><Text id="enc-verdict" className="enc-bottom-title">{verdict.title}</Text>
      {summary && <Text className="enc-bottom-summary">{summary}</Text>}</View>
      <Action id="enc-results" kind="result" onClick={() => setSheet("results")}>看结果 ›</Action></View></View>

    {["target","own","skill"].includes(sheet) && <EntitySheet key={sheet} kind={sheet} data={data} current={sheet === "target" ? state.targetId : sheet === "own" ? profile.spiritId : skillId}
      rows={sheet === "skill" ? allowedSkills : data.catalog.spirits} onChoose={sheet === "target" ? selectTarget : sheet === "own" ? selectOwn : selectSkill} onClose={close}/>}
    {sheet === "profile" && <ProfileSheet profile={profile} data={data} change={patchProfile} onChoose={() => setSheet("own")} onClose={close}/>}
    {sheet === "battle" && <BattleConditions data={data} profile={profile} state={state} save={v => setState(s => ({ ...changeProfile(s, { dice: v.own, trait: v.trait }), targetDice: v.target }))} onClose={close}/>}
    {sheet === "skillConditions" && <SkillConditions skill={skill} value={isIncoming ? slot.conditions : profile.conditions[skillId]} onClose={close}
      save={v => isIncoming ? patchSlot({ conditions: v }) : patchProfile({ conditions: { ...profile.conditions, [skillId]: v } })}/>}
    {sheet === "level" && <Sheet title="奇遇等级" onClose={close} footer={<Action kind="primary" onClick={() => {
      const value = Number(levelText); if (!Number.isInteger(value) || value < 1 || value > 60) { setLevelError("请输入 1–60 的整数"); return; }
      patchState({ level: value }); close();
    }}>使用这个等级</Action>}>
      <Action kind="wide" active={state.level === "all"} onClick={() => { patchState({ level: "all" }); close(); }}>等级不确定 · 合并 41–43 级</Action>
      <NumberField label="自定等级" placeholder="1–60" maxLength={2} value={levelText} onChange={setLevelText}/>
      {levelError && <Text className="enc-error">{levelError}</Text>}</Sheet>}
    {sheet === "more" && <Sheet title="奇遇更多" onClose={close}>
      <Action kind="menu" onClick={() => setSheet("manage")}>管理我方配置 <Text>›</Text></Action>
      <Action kind="menu" onClick={() => setSheet("battle")}>双方骰子与特性 <Text>›</Text></Action>
      {own && <Action kind="menu" onClick={() => { patchProfile({ exchangeSetting: { enabled: !exchangeEnabled, ownSpiritId: profile.spiritId } }); close(); }}>恶念交换录入 <Text>{exchangeEnabled ? "已开 ✓" : "关闭"}</Text></Action>}
      {own && <Action kind="menu" onClick={clearDirection}>清空「{labels[state.direction]}」读数</Action>}
      {target && <Action kind="menu" onClick={startNext}>开始测下一只{target.name}</Action>}
    </Sheet>}
    {sheet === "manage" && <Sheet title="我方配置" onClose={close}>
      {state.profiles.map(p => <Action key={p.id} kind="menu" active={p.id === profile.id} onClick={() => { patchState({ activeId: p.id, outSlot: 0, inSlot: 0 }); close(); }}>{p.name}<Text>{p.id === profile.id ? "当前 ✓" : "切换"}</Text></Action>)}
      <Action kind="wide" onClick={() => { setNameMode("new"); setProfileName(""); setSheet("name"); }}>＋ 新建配置</Action>
      <View className="enc-chips"><Action onClick={() => { setNameMode("rename"); setProfileName(profile.name); setSheet("name"); }}>重命名当前配置</Action>
        {state.profiles.length > 1 && <Action onClick={async () => { if (await confirmClear("删除当前配置？", "将删除「" + profile.name + "」及其读数。")) {
          setState(s => { const profiles = s.profiles.filter(p => p.id !== s.activeId); return { ...s, profiles, activeId: profiles[0].id, inSlot: 0, outSlot: 0 }; }); close(); } }}>删除当前配置</Action>}</View></Sheet>}
    {sheet === "name" && <Sheet title={nameMode === "new" ? "新建配置" : "重命名配置"} onClose={close} footer={<Action kind="primary" onClick={saveName}>保存</Action>}>
      <NameField value={profileName} onChange={setProfileName}/></Sheet>}
    {sheet === "results" && <Sheet title="性格判断" onClose={close}>
      <Text className="enc-result-title">{verdict.title}</Text>
      {!verdict.evidence.length && <Text className="enc-help">录入一条伤害、已知总血量或破盾回血，即可筛选性格。</Text>}
      {verdict.evidence.length > 0 && <>
        <View className="enc-axis-grid">{verdict.axes.map(a => <View key={a.key}><Text className="enc-muted">{a.label}</Text><Text className={a.value === "冲突" ? "enc-error" : ""}>{a.value === "—" ? "待定" : a.value}</Text></View>)}</View>
        {state.level === "all" && verdict.ready && <Text className="enc-help">吻合等级 {verdict.levels.join(" / ")}</Text>}
        {verdict.matches.length > 0 && <><Text className="enc-subtitle">候选性格</Text><View className="enc-natures">{verdict.matches.map(n =>
          <View key={n.id}><Text>{n.name}</Text><Text className="enc-muted">+{STATS[n.upStat]} / −{STATS[n.downStat]}</Text></View>)}</View></>}
        <Text className="enc-subtitle">本轮读数</Text>{verdict.evidence.map((e, i) => <Action key={i} kind="evidence" onClick={() => moveTo(e.direction, e.index)}>
          <View><Text>{e.label}{["incoming","outgoing"].includes(e.direction) ? " · " + labels[e.direction] : ""}</Text>
            <Text className={e.tone === "bad" || e.tone === "mixed" ? "enc-error" : "enc-muted"}>{e.text}</Text></View><Text>›</Text></Action>)}</>}
      {row?.status === "estimated" && <Text className="enc-help">{skillPreviewNotices(row, skill)[0]}。</Text>}
    </Sheet>}
  </View>;
}
export default function EncounterPage() {
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => { try { setData(loadEncounterData()); } catch { setFailed(true); } }, 0);
    return () => clearTimeout(timer);
  }, [attempt]);
  if (data) return <Workspace data={data}/>;
  return <View className="page enc-page page--season-s5"><SeasonBackdrop/><View className="app-header-shell"><CalculatorHeader mode="encounter"/></View>
    <View className="enc-card"><Text className="enc-section">{failed ? "奇遇数据加载失败" : "正在打开奇遇计算…"}</Text>
      {failed && <Action onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>重新加载</Action>}</View></View>;
}
