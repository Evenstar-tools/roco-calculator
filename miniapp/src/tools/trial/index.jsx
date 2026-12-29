import { useMemo, useState } from "react";
import { Input, Text, View } from "@tarojs/components";
import { Action, Select, Tabs } from "../index/ui.jsx";
import { currentTrial, fields, historyOptions, resultRows, revisedTrial, roles } from "./model.js";
import "./index.css";

const labels = { attacker: "我方", defender: "对方" };
const directions = [["forward", "我方出招"], ["reverse", "对方出招"]];
const changed = (spirit, draft) => fields.some(([key]) =>
  draft?.[key] != null && String(draft[key]) !== String(spirit.raceStats[key]));

function Damage({ value, revised }) {
  if (!value || value.message) return <Text className="tr-sub">{value?.message || "—"}</Text>;
  return <View className="tr-value">
    {value.damage != null && <Text className={"tr-damage" + (revised ? " tr-change" : "")}>{value.damage}</Text>}
    <Text className={value.lethal ? "tr-ko" : "tr-sub"}>
      {value.freeze ? "冻结击倒" : value.lethal ? "可击倒" : "余 " + value.left + " HP"}
    </Text>
  </View>;
}

function Results({ rows, inspect }) {
  return <View className="tr-results">
    <View className="tr-line tr-header">
      <Text className="tr-left">技能</Text><Text>当前伤害</Text><Text>试算伤害</Text>
    </View>
    {rows.map(row => <View key={row.index} className={"tr-line" + (row.active ? " tr-chosen" : "")}>
      {row.known && inspect ? <Action kind="link" label={"查技能 " + row.name}
        onClick={() => inspect(undefined, row.id)}>{row.name}<Text className="tr-sub">›</Text></Action>
        : <Text className="tr-left">{row.name}</Text>}
      {row.before.message && row.before.message === row.after?.message
        ? <Text className="tr-sub tr-message">{row.before.message}</Text>
        : <><Damage value={row.before} /><Damage value={row.after} revised /></>}
    </View>)}
  </View>;
}

function Basis({ base, trial, rows }) {
  const [open, setOpen] = useState(false);
  return <View>
    <View className="rt-row">
      <Action kind="link" onClick={() => setOpen(!open)}>{open ? "收起依据 ↑" : "试算依据 ↓"}</Action>
      <Text className="rt-hint">仅本页生效</Text>
    </View>
    {open && <>
      <View className="tr-details">{roles.map(side => {
        const before = base.view.sides[side], after = trial.view?.sides[side];
        return <View key={side}>
          <Text className="rt-name">{labels[side]} · {base.spirits[side].fullName}</Text>
          <View>HP {before.health.currentHp}/{before.health.maxHp}
            {after && (before.health.maxHp !== after.health.maxHp || before.health.currentHp !== after.health.currentHp)
              ? " → " + after.health.currentHp + "/" + after.health.maxHp : ""}</View>
          {fields.slice(1).map(([key, label]) => <View key={key}>{label} {before.panelStats[key]}
            {after && before.panelStats[key] !== after.panelStats[key] ? " → " + after.panelStats[key] : ""}</View>)}
        </View>;
      })}</View>
      {rows.some(row => row.before.status || row.after?.status) && <View className="tr-reason rt-hint">伤害含异常扣血</View>}
      {rows.map(row => {
        const reason = row.before.reason || row.after?.reason;
        return reason && row.before.message !== "非伤害" ?
          <View key={row.index} className="tr-reason rt-hint">{row.name} · {reason}</View> : null;
      })}
      <View className="tr-reason rt-hint">沿用当前对战条件，仅替换种族值。历史值不回退技能和特性。</View>
    </>}
  </View>;
}

function readHistory(loadCatalog) {
  try { return loadCatalog?.().history({ category: "stats" }) ?? []; }
  catch { return []; }
}

export default function Trial({ snapshot, connection, inspect, loadCatalog }) {
  const state = connection?.state;
  const [side, setSide] = useState("attacker");
  const [direction, setDirection] = useState("forward");
  const [drafts, setDrafts] = useState({});
  const [modes, setModes] = useState({});
  const base = useMemo(() => currentTrial(snapshot, state, direction), [snapshot, state, direction]);
  const trial = useMemo(() => revisedTrial(base, drafts, modes), [base, drafts, modes]);
  const history = useMemo(() => base.error ? [] : readHistory(loadCatalog), [loadCatalog, base.error]);
  const spirit = base.spirits?.[side];
  const options = useMemo(() => historyOptions(spirit, history), [spirit, history]);
  if (base.error) return <View className="rt-hint rt-empty" role="alert">{base.error}</View>;
  const rows = resultRows(base, trial);
  const health = base.health[side];
  const mode = modes[side] ?? health.mode;
  const after = trial.view?.sides[side].health;
  const draft = drafts[side];
  const edits = roles.filter(key => changed(base.spirits[key], drafts[key]) || modes[key] != null);
  const placeholders = roles.filter(key => base.spirits[key].previewIdentity?.raceStatsPlaceholder);
  const invalid = Object.keys(trial.invalid ?? {})[0];
  const applied = options.find(entry => fields.every(([key]) => String(entry.stats[key]) === String(draft?.[key])));
  const replace = value => setDrafts({ ...drafts, [side]: value });
  function reset() {
    replace(undefined);
    setModes({ ...modes, [side]: undefined });
  }

  return <View className="tr-body">
    <View className="tr-sides">
      {roles.map(key => <Action key={key} active={side === key} onClick={() => setSide(key)}
        label={"编辑" + labels[key] + " " + base.spirits[key].fullName}>
        <View className="tr-label"><Text>{labels[key]}{edits.includes(key) ? " · 已改" : ""}</Text>
          <Text>{base.view.sides[key].combatLevel}级</Text></View>
        <Text className="tr-title">{base.spirits[key].fullName}</Text>
      </Action>)}
    </View>
    <View className="tr-actions">
      <Text className="rt-name">{labels[side]}种族值</Text>
      {options.length > 0 && <Select label="历史种族值" value={applied?.id}
        options={[["", "当前种族值"], ...options.map(entry => [entry.id, entry.date + " 前"])]}
        onChange={id => replace(options.find(entry => entry.id === id)?.stats)} />}
      <Action kind="link" disabled={!edits.includes(side)} onClick={reset}>还原</Action>
    </View>
    <View className="tr-stats">
      {fields.map(([key, label]) => {
        const original = spirit.raceStats[key];
        const value = String(draft?.[key] ?? original);
        const bad = trial.invalid?.[side]?.includes(key);
        return <View key={side + key} className="tr-field">
          <View className="tr-label"><Text>{label}</Text>
            {value !== String(original) && <Text>原 {original}</Text>}
          </View>
          <Input className={"tr-input" + (bad ? " tr-invalid" : value !== String(original) ? " tr-edited" : "")}
            aria-label={"试算" + label + "种族值"} aria-invalid={bad || undefined}
            type="number" confirmType="done" adjustPosition cursorSpacing={120} value={value}
            onInput={e => replace({ ...draft, [key]: e.detail?.value ?? e.target?.value ?? "" })} />
        </View>;
      })}
    </View>
    {trial.error && <View className="rt-warning" role="alert">
      {invalid ? labels[invalid] + fields.filter(([key]) => trial.invalid[invalid].includes(key)).map(([, label]) => label).join("、") + " · " : ""}
      {trial.error}
    </View>}
    {placeholders.length > 0 && <View className="rt-warning">{placeholders.map(key => labels[key]).join("、")}使用占位种族值</View>}
    {(mode !== "full" || (after && after.maxHp !== health.maxHp)) && <View className="tr-hp">
      <Text>HP {health.currentHp}/{health.maxHp}{after && after.maxHp !== health.maxHp
        ? " → " + after.currentHp + "/" + after.maxHp : ""}</Text>
      {mode === "full" ? <Text className="rt-hint">满血</Text> :
        <View className="rt-inline">{[["hp", "固定 HP"], ["percent", "按比例"]].map(([id, text]) =>
          <Action key={id} active={mode === id} onClick={() => setModes({ ...modes, [side]: id === health.mode ? undefined : id })}>{text}</Action>
        )}</View>}
    </View>}
    <Tabs label="出招方向" options={directions} value={direction} onChange={setDirection} />
    <Results rows={rows} inspect={inspect} />
    <Basis base={base} trial={trial} rows={rows} />
  </View>;
}
