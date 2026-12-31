import { Fragment, useEffect, useRef, useState } from "react";
import { Text, View } from "@tarojs/components";
import { NATURES } from "../../shared/domain/natures.js";
import { getTraitView } from "../../shared/domain/calculator-view-model.js";
import { canonicalTraitControlKey } from "../../shared/state/trait-values.js";
import { ELEMENT_TYPES } from "../../shared/domain/type-chart.js";
import { DEER_NAMES, DEFENSE_TEMPLATES, createDeerSetup, deerVariantsFor, createDeerScanner, applyDeerPreset } from "../models/deer.js";
import { switchSpirit } from "../models/deer-config.js";
import { Action, Finder, Field, Select, Tabs, stats } from "./ui.jsx";

const weather = [["none", "无天气"], ["rain", "雨天"], ["thunder", "雷鸣"], ["sandstorm", "沙尘暴"], ["blizzard", "暴风雪"], ["dream", "霞光梦境"]];
const natures = NATURES.map(item => [item.id, item.name]);
const stages = Array.from({ length: 199 }, (_, i) => [i - 99, String(i - 99)]);
const line = count => count == null ? "—" : count + " 层";
function ThresholdCell({ row, combo }) {
  const { current: hit } = row;
  if (combo && row.id === "first") return <Text>—</Text>;
  const lethal = combo ? hit.comboLethal : hit.lethal;
  const remaining = !combo ? hit.remainingHp : !hit.lethalKnown || hit.comboDamage == null
    ? null : lethal ? 0 : Math.max(0, hit.targetHp - hit.comboDamage);
  return <View className="rt-threshold-cell">
    <Text className={lethal ? "rt-down" : "rt-name"}>{line(combo ? row.comboMinimum : row.minimum)}</Text>
    <Text className="rt-hint">{remaining == null ? "—" : "余 " + remaining}</Text>
  </View>;
}
function Thresholds({ setup, snapshot, target }) {
  const [result, setResult] = useState(null);
  const [expanded, setExpanded] = useState("");
  useEffect(() => {
    let timer;
    const queue = deerVariantsFor(snapshot, setup).filter(v => setup.showFollowup || v.id !== "stone-counter");
    const scan = createDeerScanner(snapshot, setup);
    const rows = [];
    function next() {
      try {
        rows.push(scan(queue.shift()));
        setResult({ setup, rows: [...rows], pending: !!queue.length });
        if (queue.length) timer = setTimeout(next, 16);
      } catch (error) {
        setResult({ setup, error: error.message });
      }
    }
    timer = setTimeout(next, 100);
    return () => clearTimeout(timer);
  }, [setup, snapshot]);
  if (result?.setup !== setup) return <View className="rt-hint">正在计算…</View>;
  if (result.error) return <View className="rt-warning">{result.error}</View>;
  const { speed, targetHp, maxHp, defenseLimitations } = result.rows[0].current;
  return <>
    {!!defenseLimitations.length && <View className="rt-warning">{defenseLimitations.join("、")}影响斩杀，本次仅列伤害</View>}
    <View className="rt-threshold-head">
      <View className="rt-row">
        <Text className="rt-name">{target.fullName} · HP {targetHp}/{maxHp}</Text>
        <Text className="rt-hint">{speed.label} {speed.attacker} / {speed.defender}</Text>
      </View>
      <View className={setup.showFollowup ? "rt-threshold rt-hint" : "rt-threshold rt-solo rt-hint"}>
        <Text className="rt-threshold-label">最低入场层数</Text><Text>伤害</Text>
        <Text>单招</Text>{setup.showFollowup && <Text>接先发</Text>}
      </View>
    </View>
    {result.rows.map(row => <View className="rt-entry" key={row.id}>
      <Action kind="list" onClick={() => setExpanded(expanded === row.id ? "" : row.id)}>
        <View className={setup.showFollowup ? "rt-threshold" : "rt-threshold rt-solo"}>
          <Text className="rt-threshold-label">{row.label}<Text className="rt-chevron">{expanded === row.id ? " ⌃" : " ⌄"}</Text></Text><Text>{row.current.damage ?? "—"}</Text>
          <ThresholdCell row={row} />
          {setup.showFollowup && <ThresholdCell row={row} combo />}
        </View>
      </Action>
      {expanded === row.id && <View className="rt-desc">
        {row.current.percent != null && <View>造成 {row.current.percent.toFixed(1)}% · 剩余 {row.current.remainingHp ?? "未知"} HP</View>}
        {setup.showFollowup && row.id !== "first" && <View>连招总伤害 {row.current.comboDamage ?? "—"} {row.current.followupReason}</View>}
        {row.condition} {row.note}
      </View>}
    </View>)}
    {result.pending && <View className="rt-hint">正在计算其余技能…</View>}
  </>;
}

export default function Deer({ snapshot, connection }) {
  const [setup, setSetup] = useState(() => {
    const state = connection?.state;
    const attack = snapshot.spirits.find(spirit => spirit.id === state?.sides?.attacker?.spiritId);
    const current = DEER_NAMES.includes(attack?.fullName) && state.sides.defender.spiritId;
    return createDeerSetup(snapshot, current ? state : null);
  });
  const [picking, setPicking] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const { state } = setup;
  const { attacker, defender } = state.sides;
  const find = (side) => snapshot.spirits.find(s => s.id === side.spiritId);
  const target = find(defender);
  const deer = find(attacker).fullName;
  // EMP 的失焦回调可能晚于重置或换精灵。整套替换时丢弃旧输入和在途回调。
  const form = useRef(0);
  const revision = form.current;
  function replace(next) {
    form.current++;
    setSetup(next);
  }
  function options(patch) {
    if (revision === form.current) setSetup(old => ({ ...old, ...patch }));
  }
  function side(key, patch, manual = false) {
    if (revision !== form.current) return;
    setSetup(old => ({ ...old, ...(manual && key === "defender" ? { defenseTemplate: "custom" } : {}),
      state: { ...old.state, sides: { ...old.state.sides, [key]: { ...old.state.sides[key], ...patch } } } }));
  }
  const overrides = state.directions.forward.overrides;
  function stage(key, value) {
    const forward = { ...state.directions.forward, overrides: { ...overrides, [key]: value } };
    options({ state: { ...state, directions: { ...state.directions, forward } } });
  }
  if (picking) return <Finder placeholder="目标精灵名或拼音" snapshot={snapshot} onClose={() => setPicking(false)}
    onPick={spirit => { replace(switchSpirit(snapshot, setup, "defender", spirit)); setPicking(false); }} />;
  return <Fragment key={revision}>
    <View className="rt-row">
      <Tabs options={DEER_NAMES.map(name => [name, name])} value={deer}
        onChange={name => replace(switchSpirit(snapshot, setup, "attacker", snapshot.spirits.find(s => s.fullName === name)))} />
      <Field label="入场层数" value={setup.stacks} max={99} onChange={stacks => options({ stacks })} />
    </View>
    <View className="rt-row">
      <Action kind="target" onClick={() => setPicking(true)}>{target.fullName}　›</Action>
      <Select options={DEFENSE_TEMPLATES.map(t => [t.id, t.label])} label={setup.defenseTemplate === "current" ? "当前耐久" : "自定义耐久"} value={setup.defenseTemplate}
        onChange={defenseTemplate => {
          const unit = applyDeerPreset(defender, DEFENSE_TEMPLATES.find(t => t.id === defenseTemplate));
          replace({ ...setup, defenseTemplate, state: { ...state, sides: { ...state.sides, defender: unit } } });
        }} />
    </View>
    <View className="rt-grid">
      <Field label="自身 HP %" min={1} value={setup.attackerHp} onChange={attackerHp => options({ attackerHp })} />
      <Field label="目标 HP %" min={1} value={setup.defenderHp} onChange={defenderHp => options({ defenderHp })} />
    </View>
    <View className="rt-row">
      <Action active={setup.showFollowup} onClick={() => options({ showFollowup: !setup.showFollowup })}>接先发补刀</Action>
      <Action kind="link" onClick={() => setAdvanced(!advanced)}>{advanced ? "收起条件" : "战斗条件"}</Action>
      <Action kind="link" onClick={() => replace(createDeerSetup(snapshot))}>重置</Action>
    </View>
    {advanced && <>
      <View className="rt-grid">
        <Select options={weather} label="天气" value={setup.weather} onChange={value => options({ weather: value })} />
        <Select options={[["电弧", "电弧"], ["离子火花", "离子火花"]]} label="电系普通技能" value={setup.normalElectric} onChange={normalElectric => options({ normalElectric })} />
        <Field label="技能减伤 %" value={setup.reduction} onChange={reduction => options({ reduction })} />
        <Field label="星陨" value={setup.starfall} max={99} onChange={starfall => options({ starfall })} />
        <Field label="冻结" value={setup.freeze} max={20} onChange={freeze => options({ freeze })} />
        <Action active={setup.dischargeElectrified} onClick={() => options({ dischargeElectrified: !setup.dischargeElectrified })}>通电含引电</Action>
        {deer === "爵士鹿" && <>
          <Select label="血脉" value={setup.wishPowerType} options={ELEMENT_TYPES.map(t => [t, t + "系血脉"])} onChange={wishPowerType => options({ wishPowerType })} />
          <Action active={setup.wishPowerResponse} onClick={() => options({ wishPowerResponse: !setup.wishPowerResponse })}>愿力应对</Action>
        </>}
      </View>
      {["attacker", "defender"].map(key => {
        const unit = state.sides[key];
        const isAttacker = key === "attacker";
        const level = isAttacker ? "attackLevelStage" : "defenseLevelStage";
        return <View key={key}>
          <View className="rt-row"><Text className="rt-name">{find(unit).fullName}</Text>
            <Action kind="link" active={!unit.ignoreTraits} onClick={() => side(key, { ignoreTraits: !unit.ignoreTraits })}>{unit.ignoreTraits ? "已关特性" : find(unit).traitName}</Action>
          </View>
          <View className="rt-grid">
            <Select label="性格" value={unit.nature} options={natures} onChange={nature => side(key, { nature }, true)} />
            <Select label="能力等级" value={overrides[level] ?? 0} options={stages.map(([n, text]) => [n, (isAttacker ? "攻击等级 " : "防御等级 ") + text])}
              onChange={value => stage(level, value)} />
            {stats.map(([id, label]) => <Field key={id} label={label + "个体"} max={60} value={unit.displayIvs[id] ?? 0}
              onChange={value => side(key, { displayIvs: { ...unit.displayIvs, [id]: value } }, true)} />)}
          </View>
          {!isAttacker && !unit.ignoreTraits && (getTraitView(snapshot, target, "defender")?.inputs ?? []).map(control => {
            const field = canonicalTraitControlKey(control);
            const value = unit.traitValues[field] ?? control.defaultValue;
            const change = next => side(key, { traitValues: { ...unit.traitValues, [field]: next } });
            if (control.type === "boolean") return <Action key={field} active={value} onClick={() => change(!value)}>{control.label}</Action>;
            if (control.type === "number") return <Field key={field} label={control.label} value={value} min={control.min ?? 0} max={control.max ?? 99} onChange={change} />;
            if (control.options?.length) return <Select key={field} label={control.label} value={value} options={control.options.map(o => [o.value, o.label])} onChange={change} />;
            return null;
          })}
        </View>;
      })}
    </>}
    <Thresholds setup={setup} snapshot={snapshot} target={target} />
  </Fragment>;
}
