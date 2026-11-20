import { useState } from "react";
import { Input, Picker, Text, View } from "@tarojs/components";
import { Action, NumberField, Sheet } from "./controls.jsx";
import { STATS, panelFor } from "./model.js";
import { calculableDiceRecords, defaultSkillHitCount, firstActionPowerBonus, traitControls, traitInfo } from "./generated/rules.js";

export function SelectLine({ label, options, value, onChange }) {
  const index = Math.max(0, options.findIndex(row => row.id === value));
  return <Picker mode="selector" range={options.map(o => o.name)} value={index}
    onChange={event => onChange(options[Number(event.detail.value)].id)}>
    <View className="enc-setting-row" role="button" aria-label={label}>
      <Text>{label}</Text><Text className="enc-setting-value">{options[index]?.name} ›</Text>
    </View>
  </Picker>;
}
export function ProfileSheet({ profile, data, change, onChoose, onClose }) {
  const own = data.spirits.get(profile.spiritId);
  const [draft, setDraft] = useState(() => ({ ...profile, panel: { ...panelFor(profile, data).panel, ...profile.panel } }));
  const [error, setError] = useState("");
  const update = patch => setDraft(previous => ({ ...previous, ...patch }));
  function save() {
    if (!Number.isInteger(Number(draft.level)) || draft.level < 1 || draft.level > 60) { setError("等级须为 1–60 的整数"); return; }
    const calculated = panelFor(draft, data);
    if (calculated.error) { setError(calculated.error); return; }
    change({ level: Number(draft.level), awakening: draft.awakening, natureId: draft.natureId, ivs: draft.ivs,
      manual: draft.manual, panel: draft.panel, panelIncludesDice: draft.manual && draft.panelIncludesDice });
    onClose();
  }
  return <Sheet title="我方配置" onClose={onClose} footer={<Action kind="primary" onClick={save}>保存配置</Action>}>
    <View className="enc-between"><Text className="enc-name">{own?.name ?? "选择精灵"}</Text><Action kind="link" onClick={onChoose}>更换精灵</Action></View>
    <View className="enc-two"><NumberField label="我方等级" value={draft.level} onChange={level => update({ level })} unit="级" maxLength={2}/>
      <SelectLine label="星级" value={draft.awakening} options={Array.from({ length: 6 }, (_, i) => ({ id: i, name: (i + 5) + " 星" }))} onChange={awakening => update({ awakening })} /></View>
    <SelectLine label="我方性格" value={draft.natureId} options={[{ id: "neutral", name: "普通" }, ...data.catalog.natures.map(n => ({ id: n.id, name: n.name + "（+" + STATS[n.upStat] + " / −" + STATS[n.downStat] + "）" }))]} onChange={natureId => update({ natureId })}/>
    <View className="enc-chips">{[[false, "按个体推算"], [true, "手填六维面板"]].map(([manual, name]) =>
      <Action key={name} active={draft.manual === manual} onClick={() => update({ manual, panel: manual && !draft.manual ? (panelFor(draft, data).panel || draft.panel) : draft.panel })}>{name}</Action>)}</View>
    <View className="enc-between"><Text className="enc-help">{draft.manual ? "照游戏面板录入实际数值" : "成长后个体值 · 每项 0–60"}</Text>
      {!draft.manual && <View className="enc-inline">{[0, 60].map(v => <Action key={v} kind="link" onClick={() => update({ ivs: Object.fromEntries(Object.keys(STATS).map(k => [k, v])) })}>全 {v}</Action>)}</View>}</View>
    <View className="enc-three">{Object.entries(STATS).map(([k, label]) => <NumberField key={k} label={label}
      value={(draft.manual ? draft.panel : draft.ivs)[k]} onChange={v => { const field = draft.manual ? "panel" : "ivs"; update({ [field]: { ...draft[field], [k]: v } }); }}/>)}</View>
    {draft.manual && <Action active={draft.panelIncludesDice} onClick={() => update({ panelIncludesDice: !draft.panelIncludesDice })}>面板已含骰子属性加成 {draft.panelIncludesDice ? "✓" : ""}</Action>}
    {error && <Text className="enc-error">{error}</Text>}
  </Sheet>;
}
const diceFields = [["skillPowerAdd", "技能威力增加", 0], ["hpMultiplier", "生命倍率", 1],
  ["physicalAttackMultiplier", "物攻倍率", 1], ["magicalAttackMultiplier", "魔攻倍率", 1],
  ["physicalDefenseMultiplier", "物防倍率", 1], ["magicalDefenseMultiplier", "魔防倍率", 1]];
export function BattleConditions({ data, profile, state, save, onClose }) {
  const [draft, setDraft] = useState(() => ({ own: profile.dice, target: state.targetDice, trait: profile.trait }));
  const [error, setError] = useState("");
  const own = data.spirits.get(profile.spiritId);
  const info = traitInfo(data.traitCatalog, own?.traitName);
  const controls = traitControls(info);
  function commit() {
    for (const dice of [draft.own, draft.target]) if (dice.id === "custom") {
      for (const [k, label] of diceFields) {
        if (dice.values[k] == null || dice.values[k] === "") continue;
        const v = Number(dice.values[k]);
        if (!Number.isFinite(v) || (k === "skillPowerAdd" ? !Number.isInteger(v) || v < 0 || v > 1000 : v <= 0 || v > 10)) {
          setError(label + (k === "skillPowerAdd" ? "须为 0–1000 的整数" : "须大于 0 且不超过 10")); return;
        }
      }
    }
    if (controls.stack && (!Number.isInteger(Number(draft.trait.stacks)) || Number(draft.trait.stacks) < (controls.stack.min ?? 0) || Number(draft.trait.stacks) > (controls.stack.max ?? 999))) { setError("请核对特性层数"); return; }
    save(draft); onClose();
  }
  const options = [{ id: "none", name: "无加成" }, ...calculableDiceRecords(data.diceCatalog), { id: "custom", name: "自填本场效果" }];
  return <Sheet title="战斗条件" onClose={onClose} footer={<Action kind="primary" onClick={commit}>应用条件</Action>}>
    {[["own", "我方骰子"], ["target", "野怪骰子"]].map(([side, label]) => <View key={side}>
      <SelectLine label={label} options={options} value={draft[side].id} onChange={id => setDraft({ ...draft, [side]: { ...draft[side], id } })}/>
      {draft[side].id === "custom" && <View className="enc-two">{diceFields.map(([k, name, fallback]) =>
        <NumberField key={k} label={name} placeholder={String(fallback)} value={draft[side].values[k]} decimal={k !== "skillPowerAdd"}
          onChange={v => setDraft({ ...draft, [side]: { ...draft[side], values: { ...draft[side].values, [k]: v } } })} />)}</View>}
    </View>)}
    {own && <View><Text className="enc-subtitle">我方特性 · {own.traitName || "无"}</Text>
      <Text className="enc-help">{own.traitDescription}</Text>
      {controls.stack && <NumberField label={controls.stack.label || "特性层数"} value={draft.trait.stacks} onChange={stacks => setDraft({ ...draft, trait: { ...draft.trait, stacks } })}/>}
      {controls.condition && <Action active={draft.trait.active} onClick={() => setDraft({ ...draft, trait: { ...draft.trait, active: !draft.trait.active } })}>{controls.condition.label || "特性条件已触发"} {draft.trait.active ? "✓" : ""}</Action>}
      {info.damage === "unsupported" && <Text className="enc-help">该特性的伤害影响尚未收录。</Text>}</View>}
    {error && <Text className="enc-error">{error}</Text>}
  </Sheet>;
}
export function SkillConditions({ skill, value = {}, save, onClose }) {
  const [draft, setDraft] = useState(value);
  const [mode, setMode] = useState(value.effectivePower != null ? "effectivePower" : value.displayedPower != null ? "displayedPower" : "auto");
  const [error, setError] = useState("");
  const update = (k, v) => setDraft(d => ({ ...d, [k]: v }));
  function commit() {
    const result = {};
    for (const k of [mode !== "auto" && mode, "powerMultiplier", "hitCount"].filter(Boolean)) {
      const value = draft[k];
      if (value == null || value === "") { if (k === mode) { setError("请输入本次威力"); return; } continue; }
      const n = Number(value);
      if (!Number.isFinite(n) || n < 0 || n > 100000 || (k === "hitCount" && (!Number.isInteger(n) || n < 1 || n > 100))) { setError(k === "hitCount" ? "段数须为 1–100 的整数" : "请核对威力或倍率"); return; }
      result[k] = n;
    }
    if (draft.firstAction && mode === "auto") result.firstAction = true;
    save(result); onClose();
  }
  return <Sheet title={(skill?.name || "当前技能") + " · 技能条件"} onClose={onClose} footer={<Action kind="primary" onClick={commit}>应用条件</Action>}>
    <View className="enc-chips">{[["auto", "自动威力"], ["displayedPower", "显示威力"], ["effectivePower", "最终威力"]].map(([k, name]) =>
      <Action key={k} active={k === mode} onClick={() => setMode(k)}>{name}</Action>)}</View>
    {mode !== "auto" && <NumberField label={mode === "displayedPower" ? "游戏技能栏威力（已含加成）" : "最终结算威力"} value={draft[mode]} decimal onChange={v => update(mode, v)}/>}
    <View className="enc-two"><NumberField label="命中段数" placeholder={String(defaultSkillHitCount(skill))} value={draft.hitCount} onChange={v => update("hitCount", v)}/>
      <NumberField label="额外威力倍率" placeholder="1" value={draft.powerMultiplier} decimal onChange={v => update("powerMultiplier", v)}/></View>
    {mode === "auto" && firstActionPowerBonus(skill) > 0 && <Action active={draft.firstAction} onClick={() => update("firstAction", !draft.firstAction)}>入场首次行动 {draft.firstAction ? "✓" : ""}</Action>}
    {error && <Text className="enc-error">{error}</Text>}
  </Sheet>;
}
export function NameField({ value, onChange }) {
  return <View className="enc-search"><Input aria-label="配置名称" placeholder="配置名称" value={value} maxlength={24} onInput={e => onChange(e.detail.value)} /></View>;
}
