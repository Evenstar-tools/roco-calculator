import "../platform/runtime-compat.js";
import { useEffect, useMemo, useRef, useState } from "react";
import Taro from "@tarojs/taro";
import { Button, Input, Picker, ScrollView, Text, View } from "@tarojs/components";
import { useNativeTitle } from "../services/use-native-title.js";
import { abilityConnection, closeAbility } from "../services/ability-bridge.js";
import {
  NATURES, STAT_LABELS, analyze, applyPlan, changes, configure, createBaseSpeedGroups, defaults, metrics,
  panelFor, profiles, selectBaseSpeedGroups, statKeys, targetsFor, targetMatches, transitionAbilityInvestment, zeroValues,
} from "./model.js";
import "../styles/tokens.css";
import "./index.css";

const modes = [["keep", "保持速度"], ["at-least", "达到目标"], ["unlocked", "只看耐久"]];
const reasons = {
  NO_INVESTMENT_SLOT: "速度未达标，个体已满三项",
  REQUIRES_SPEED_INVESTMENT: "速度个体升到 60 可达标",
  UNREACHABLE_WITH_SPEED_INVESTMENT: "当前性格下，速度个体 60 仍未达标",
  INVALID_INVESTMENT: "请修正个体分配",
};
const nature = id => NATURES.find(item => item.id === id)?.name ?? "普通";
const investment = values => statKeys.filter(key => values[key] === 60).map(key => STAT_LABELS[key]).join(" / ") || "无满个体";
const number = value => Math.round(value).toLocaleString("zh-CN");
const delta = value => (value > 0 ? "+" : "") + number(value);
const leave = () => Taro.navigateBack({ delta: 1 }).catch(() => Taro.reLaunch({ url: "/pages/index/index" }));

function Btn({ children, active, kind = "", onClick, disabled, label }) {
  return <Button aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}
    className={["ab-btn", kind && "ab-" + kind, active && "ab-on", disabled && "ab-off"].filter(Boolean).join(" ")}>
    {children}
  </Button>;
}

// 每层独立记住位置。首次进入速度表和方案时从顶部开始，取消时回到原控件。
function Pane({ children, position }) {
  const [start] = useState(() => position?.current ?? 0);
  return <ScrollView scrollY className="ab-scroll" scrollTop={start}
    onScroll={position ? event => { position.current = event.detail?.scrollTop ?? event.currentTarget.scrollTop; } : undefined}>
    <View className="ab-body">{children}</View>
  </ScrollView>;
}

function Search({ text, change, placeholder }) {
  return <View className="ab-search"><Input aria-label={placeholder} placeholderClass="ab-placeholder" value={text} placeholder={placeholder}
    onInput={e => change(e.detail?.value ?? e.target?.value ?? "")} confirmType="search" />
    {text && <Btn kind="clear" label="清空" onClick={() => change("")}>×</Btn>}</View>;
}

function TargetList({ snapshot, onPick, onClose, seed, filters, onFilters, speed, currentId }) {
  const [query, setQuery] = useState(filters?.query ?? (seed?.speed ? String(seed.speed) : ""));
  const [ids, setIds] = useState(filters?.ids ?? (seed ? [seed.profileId] : defaults));
  const [limit, setLimit] = useState(filters?.limit ?? 16);
  function finish(target) {
    onFilters?.({ query, ids, limit });
    if (target) onPick(target);
    else onClose();
  }
  const targets = useMemo(() => targetsFor(snapshot, ids), [snapshot, ids]);
  const rows = targets.filter(target => targetMatches(target, query));
  return <>
    <View className="ab-line"><Text className="ab-title">{onPick ? "选择速度目标" : "实速定位"}</Text><Btn kind="link" onClick={() => finish()}>{seed ? "返回档位" : "返回分析"}</Btn></View>
    <Search placeholder="名称、拼音或实际速度" text={query} change={value => { setQuery(value); setLimit(16); }} />
    <View className="ab-wrap">{profiles.map(profile => {
      const included = ids.includes(profile.id);
      return <Btn key={profile.id} active={included} onClick={() => {
        if (included && ids.length === 1) return;
        setIds(included ? ids.filter(id => id !== profile.id) : [...ids, profile.id]); setLimit(16);
      }}>{profile.label}</Btn>;
    })}</View>
    <View className="ab-line">
      <Text className="ab-sub">{rows.length ? rows.length + " 个配置" : "没有匹配的速度配置"}</Text>
      {Number.isFinite(speed) && <Text className="ab-name">本体 {speed}</Text>}
    </View>
    {rows.slice(0, limit).map(row => {
      const details = <><View><Text className="ab-name">{row.name}</Text><View className="ab-sub">{row.qualifier}</View></View>
        <View className="ab-gap">
          <Text className="ab-speed">{row.speed}</Text>
          {Number.isFinite(speed) && <Text className="ab-sub">{speedGap(speed, row.speed)}</Text>}
        </View></>;
      return onPick ? <Btn key={row.id} kind="list" active={row.id === currentId} onClick={() => finish(row)}>{details}</Btn>
        : <View className="ab-line ab-divider" key={row.id}>{details}</View>;
    })}
    {rows.length > limit && <Btn onClick={() => setLimit(limit + 16)}>显示更多</Btn>}
  </>;
}

function speedGap(speed, target) {
  return speed > target ? "快 " + (speed - target) : speed < target ? "慢 " + (target - speed) : "同速需拼速";
}

function SpeedGroups({ snapshot, onPick, onClose, onLocate, speed, trial }) {
  const [query, setQuery] = useState(trial?.query ?? "");
  const [limit, setLimit] = useState(trial?.limit ?? 7);
  const [detail, setDetail] = useState(trial?.detail ?? null);
  useEffect(() => {
    if (trial) Object.assign(trial, { query, limit, detail });
  }, [trial, query, limit, detail]);
  const [choice, setChoice] = useState(null);
  const position = useRef(0);
  function locate(target) {
    if (onLocate) {
      const reference = { speed: target.speed, profileId: target.profileId };
      if (trial) trial.reference = reference;
      onLocate(reference);
      return leave();
    }
    setChoice(target);
  }
  const groups = useMemo(() => createBaseSpeedGroups({ snapshot }), [snapshot]);
  const visible = selectBaseSpeedGroups(groups, query);
  if (choice) return <Pane key="targets"><TargetList snapshot={snapshot} onPick={onPick}
    onClose={() => setChoice(null)} seed={choice} speed={speed} /></Pane>;
  return <Pane key="groups" position={position}>
      <View className="ab-line"><Text className="ab-title">种族速度档位</Text>
        {onClose && <Btn kind="link" onClick={onClose}>返回分析</Btn>}</View>
      <Search placeholder="精灵、图鉴号或种族速度" text={query} change={text => { setQuery(text); setDetail(null); setLimit(7); }} />
      <View className="ab-sub">默认 60 级 · 不含条件特性</View>
      <View className="ab-four ab-table-head">{["种族", "无个体", "满个体", "极速"].map(label => <Text key={label}>{label}</Text>)}</View>
      {!visible.length && <View className="ab-sub">没有匹配的精灵或速度档位</View>}
      {visible.slice(0, limit).map(group => <View key={group.key} className="ab-divider">
        <View className="ab-four"><Text className="ab-speed">{group.base}</Text>
          {["neutral-zero", "neutral-max", "positive-max"].map((id, i) =>
            <Btn kind="value" key={id} active={trial?.reference?.profileId === id && trial.reference.speed === group.values[i]}
              onClick={() => locate(group.members[0].targets[id])}>{group.values[i]}</Btn>)}
        </View>
        <View className="ab-wrap">{group.members.map(member =>
          <Btn kind="link" key={member.id} active={detail === member.id}
            onClick={() => setDetail(detail === member.id ? null : member.id)}>{member.name}{member.level !== 60 ? " · " + member.level + "级" : ""}</Btn>)}</View>
        {group.members.filter(member => member.id === detail).map(member =>
          <View key={member.id} className="ab-detail">
            <View className="ab-name">{member.name} · {member.level} 级 · {onPick ? "设为目标" : "定位实速"}</View>
            <View className="ab-target-options">{Object.values(member.targets).map(target => <Btn key={target.profileId}
              onClick={() => onPick ? onPick({ ...target, id: target.profileId + ":" + target.id }) : locate(target)}>
              <Text>{target.profileLabel}</Text><Text className="ab-name">{target.speed}</Text></Btn>)}</View>
          </View>)}
      </View>)}
      {visible.length > limit && <Btn onClick={() => setLimit(limit + 7)}>显示更多档位</Btn>}
  </Pane>;
}

function Compare({ base, result, old, build, target, boosted }) {
  return <>
    <View className="ab-line"><Text className="ab-title">应用前核对</Text><Text className="ab-sub">原配置 → 新配置</Text></View>
    <View className="ab-line"><Text>性格</Text><Text>{nature(old.natureId)} → {nature(build.natureId)}</Text></View>
    <View className="ab-line"><Text>个体</Text><Text>{investment(old.displayIvs)} → {investment(build.values)}</Text></View>
    <View className="ab-line"><Text>速度</Text><Text>{base.panel.speed} → {result.panel.speed}</Text></View>
    {target && <View className="ab-detail">
      <View className="ab-line"><Text>目标 · {target.name}</Text><Text>{target.speed}</Text></View>
      <View className="ab-line"><Text>{boosted ? "含加成 " : "方案实速 "}{build.effectiveSpeed}</Text>
        <Text className={build.effectiveSpeed < target.speed ? "ab-warn" : "ab-name"}>{speedGap(build.effectiveSpeed, target.speed)}</Text></View>
    </View>}
    {statKeys.filter(key => key !== "speed" && base.panel[key] !== result.panel[key]).map(key =>
      <View key={key} className="ab-line"><Text>{STAT_LABELS[key]}</Text>
        <Text>{base.panel[key]} → {result.panel[key]}</Text></View>)}
    {metrics.map(([key, title]) => <View className="ab-line" key={key}>
      <Text>{title}耐久</Text><Text>{number(base.durability.display[key])} → {number(result.durability.display[key])}</Text>
    </View>)}
  </>;
}
function SpeedEffects({ modifiers, active, toggle }) {
  const groups = new Map();
  for (const item of modifiers) {
    const key = item.source === "trait" && item.stack != null ? item.groupId : item.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return [...groups].map(([key, items]) => {
    const layered = items.length > 1;
    return <View key={key}>
      {layered && <View className="ab-name">{items[0].label.replace(/（\d+层）$/u, "")}</View>}
      <View className={layered ? "ab-layers" : "ab-wrap"}>{items.map(item => <Btn key={item.id}
        active={active.includes(item.id)} label={item.label + " " + delta(item.amount)} onClick={() => toggle(item)}>
        {layered ? <><Text>{item.stack} 层</Text><Text>{delta(item.amount)}</Text></> : item.label + " " + delta(item.amount)}
      </Btn>)}</View>
    </View>;
  });
}
function Analysis({ ctx, original }) {
  const position = useRef(0);
  const [beforeEffect, setBeforeEffect] = useState(null);
  const { snapshot } = ctx;
  const label = ctx.member ? "当前队员" : ctx.side === "attacker" ? "攻击方" : "防御方";
  const [draft, setDraft] = useState(original);
  const [locks, setLocks] = useState(() => ["physicalAttack", "magicalAttack"].filter(key => original.displayIvs[key] === 60));
  const [mode, setMode] = useState("keep");
  const [lockedTarget, setTarget] = useState(null);
  const [active, setActive] = useState([]);
  const [view, setView] = useState("");
  const [filters, setFilters] = useState(null);
  const [groups, setGroups] = useState({});
  const [replace, setReplace] = useState("");
  const [pending, setPending] = useState(null);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const baseline = useMemo(() => panelFor(original), [original]);
  const targets = useMemo(() => lockedTarget ? [lockedTarget] : targetsFor(snapshot, defaults), [snapshot, lockedTarget]);
  const result = useMemo(() => analyze(snapshot, draft, { targets, targetId: lockedTarget?.id, active, locks, mode }),
    [snapshot, draft, targets, lockedTarget, active, locks, mode]);
  const { panel, validation, recommendation, target, speed, modifiers, speedResult } = result;
  const allMax = statKeys.every(key => draft.displayIvs[key] === 60);
  const excess = validation.activeCount - validation.maxActiveStats;
  const select = next => { setBeforeEffect(null); setTarget(next); setMode("at-least"); setView(""); };
  function update(values) {
    setBeforeEffect(null);
    setDraft({ ...draft, displayIvs: values }); setReplace("");
  }
  function toggle(stat) {
    const step = transitionAbilityInvestment({ values: draft.displayIvs, stat, selected: !draft.displayIvs[stat] });
    if (step.changed) {
      if (excess > 0) setLocks(locks.filter(key => key !== stat));
      update(step.values);
    } else if (step.reason && excess <= 0) setReplace(stat);
  }
  function reset() {
    setBeforeEffect(null); setDraft(original); setTarget(null); setMode("keep"); setActive([]); setReplace("");
    setFilters(null); setGroups({});
    setLocks(["physicalAttack", "magicalAttack"].filter(key => original.displayIvs[key] === 60));
  }
  async function commit() {
    if (busy.current) return;
    busy.current = true;
    let problem;
    try { problem = await applyPlan(ctx, draft, pending, locks, result.constraint); }
    catch { problem = "未能应用，请返回检查原配置"; }
    if (problem) { setError(problem); busy.current = false; return; }
    await leave();
  }
  if (view === "targets") return <Pane key="targets"><TargetList snapshot={snapshot} onPick={select} onClose={() => setView("")}
    speed={speed} currentId={target?.id} filters={filters} onFilters={setFilters} /></Pane>;
  if (view === "groups") return <SpeedGroups snapshot={snapshot} trial={groups} onClose={() => setView("")} speed={speed}
    onPick={target => { setFilters(null); select(target); }} />;
  if (pending) return <Pane key="review">
    <View className="ab-name">{label} · {draft.spirit.fullName} · {draft.level} 级</View>
    <Compare base={baseline} result={pending} old={original} build={pending} target={target} boosted={active.length > 0} />
    {!!active.length && <View className="ab-sub">速度加成仅用于筛选方案</View>}
    {error && <View className="ab-warn">{error}</View>}
    <View className="ab-line">
      <Btn onClick={() => { setPending(null); setError(""); }}>取消</Btn>
      <Btn kind="primary" onClick={commit}>确认应用到{label}</Btn>
    </View>
  </Pane>;
  return <Pane key="analysis" position={position}>
    <View className="ab-line"><Text className="ab-title">{draft.spirit.fullName}</Text>
      <Text className="ab-sub">{label} · {draft.level} 级</Text><Btn kind="link" onClick={reset}>重置</Btn></View>
    <View className="ab-line">
      <Picker mode="selector" range={NATURES.map(n => n.upStat ? n.name + "　＋" + STAT_LABELS[n.upStat] + "　－" + STAT_LABELS[n.downStat] : n.name)} value={Math.max(0, NATURES.findIndex(n => n.id === draft.natureId))}
        onChange={event => { setBeforeEffect(null); setDraft({ ...draft, natureId: NATURES[Number(event.detail.value)].id }); }}>
        <View className="ab-picker">性格　{nature(draft.natureId)}　⌄</View>
      </Picker>
      <Text className="ab-sub">{allMax ? "全满试算" : validation.valid ? "个体 60 · 已选 " + validation.activeCount + "/3" : "个体试算"}</Text>
    </View>
    {excess > 0 && <Text className="ab-warn" role="status">
      已选 {validation.activeCount} 项，培养最多 3 项。点亮项取消，还需减少 {excess} 项
    </Text>}
    <View className="ab-grid">{statKeys.map(key => {
      const value = draft.displayIvs[key];
      return <Btn kind="stat" key={key} active={value > 0} disabled={excess > 0 && !value}
        label={STAT_LABELS[key] + "个体 " + value} onClick={() => toggle(key)}>
        <Text>{STAT_LABELS[key]}</Text><Text className="ab-name">{panel[key]}</Text>
      </Btn>;
    })}</View>
    <View className="ab-grid ab-totals">
      {metrics.map(([key, name]) => <View key={key}>
        <View className="ab-sub">{name}耐久</View>
        <Text className="ab-name">{number(result.durability.display[key])}</Text>
      </View>)}
    </View>
    {replace && <View className="ab-detail">
      <Text>加入{STAT_LABELS[replace]}，替换哪一项？</Text><View className="ab-wrap">
        {validation.activeStats.map(key => <Btn key={key} onClick={() => update({ ...draft.displayIvs, [key]: 0, [replace]: 60 })}>{STAT_LABELS[key]}</Btn>)}
        <Btn kind="link" onClick={() => setReplace("")}>取消</Btn>
      </View>
    </View>}
    {!validation.valid && <View className="ab-line ab-detail">
      <Text>{excess > 0 ? "试算不改变原配置" : "个体仅支持 0 或 60，点选清除中间值"}</Text>
      <Btn kind="link" onClick={() => { update({ ...zeroValues }); setLocks([]); }}>
        {allMax ? "开始分配" : "清空重选"}
      </Btn>
    </View>}
    <View className="ab-line"><Text className="ab-title">速度目标</Text>
      <Btn kind="link" onClick={() => setView("groups")}>种族档位 ›</Btn></View>
    {target && <Btn kind="target" onClick={() => setView("targets")}>
      <View><Text className="ab-name">{target.name}　›</Text><View className="ab-sub">{target.qualifier}</View></View>
      <Text className="ab-speed">{target.speed}</Text>
    </Btn>}
    <View className="ab-line">
      <Text>本体 {speed}{panel.speed !== speed ? "（含加成）" : ""}</Text>
      {target && <Text className="ab-name">{speedGap(speed, target.speed)}</Text>}
    </View>
    {validation.valid && reasons[speedResult?.status] && <View className="ab-sub">{reasons[speedResult.status]}</View>}
    {modifiers.length > 0 && <SpeedEffects modifiers={modifiers} active={active} toggle={item => {
      setBeforeEffect(target);
      setActive(active.includes(item.id) ? active.filter(id => id !== item.id)
        : [...active.filter(id => modifiers.find(m => m.id === id)?.groupId !== item.groupId), item.id]);
    }} />}
    {beforeEffect && target && <Text className="ab-sub" role="status">
      {target.id === beforeEffect.id ? "目标未变 · " + target.name + " " + target.speed :
        "自动换目标 · " + beforeEffect.name + " " + beforeEffect.speed + " → " + target.speed}
    </Text>}
    {validation.valid && <>
    <View className="ab-title">耐久方案</View>
    <View className="ab-grid">{modes.map(([id, text]) => <Btn key={id} active={mode === id} onClick={() => {
      if (id === "at-least" && target) setTarget(target);
      setMode(id);
    }}>{text}</Btn>)}</View>
    <View className="ab-wrap"><Text className="ab-sub">锁定个体</Text>
      {["physicalAttack", "magicalAttack"].map(key => <Btn key={key} active={locks.includes(key)}
        onClick={() => setLocks(locks.includes(key) ? locks.filter(value => value !== key) : [...locks, key])}>
        {STAT_LABELS[key]} {draft.displayIvs[key]}</Btn>)}
    </View>
    {recommendation?.status === "ok" ? metrics.map(([key, text]) => {
      const build = recommendation.results[key];
      if (!build) return null;
      const changed = changes(original, build);
      return <View key={key} className="ab-divider">
        <View className="ab-line"><Text className="ab-name">{text}耐久　{number(build.durability.display[key])}</Text>
          <Text className="ab-sub">较原配置 {delta(build.durability.display[key] - baseline.durability.display[key])}</Text></View>
        <View className="ab-line">
          <View><View>{nature(build.natureId)} · 速度 {build.effectiveSpeed}</View>
            <View className="ab-sub">{investment(build.values)}</View></View>
          <Btn kind="link" disabled={!changed} onClick={() => setPending(build)}>{changed ? "核对方案 ›" : "当前配置"}</Btn>
        </View>
      </View>;
    }) : <View className="ab-warn">{recommendation?.conflicts?.[0]?.code === "SPEED_TARGET_UNREACHABLE" ?
        "速度个体 60 仍达不到目标，换一个目标再试" : "没有满足条件的方案，请调整目标或解除锁定"}</View>}
    </>}
  </Pane>;
}

export default function AbilityPage() {
  const [ctx] = useState(abilityConnection);
  useEffect(() => () => closeAbility(ctx), [ctx]);
  const [original] = useState(() => ctx && ctx.mode !== "speed" ? configure(ctx) : null);
  const title = ctx?.mode === "speed" ? "速度总览" : "能力分析";
  const native = useNativeTitle(title);
  return <View className={native ? "page ab-page ab-native" : "page ab-page"}>
    {!native && <View className="ab-head"><Btn kind="link" onClick={leave}>‹ 返回</Btn>
      <Text>{title}</Text></View>}
    {ctx?.mode === "speed" ? <SpeedGroups snapshot={ctx.snapshot} onLocate={ctx.onLocate} trial={ctx.trial} /> :
      original ? <Analysis ctx={ctx} original={original} /> :
      <Pane><View className="ab-sub">{ctx ? "请选择种族值完整的精灵" : "请从计算器或队伍进入"}</View></Pane>}
  </View>;
}
