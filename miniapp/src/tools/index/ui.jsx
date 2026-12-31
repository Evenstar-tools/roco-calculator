import { useState, useMemo } from "react";
import { Button, Input, Picker, Text, View } from "@tarojs/components";
import { createSpiritSearchIndex } from "../models/search-index.js";
import { skillMatchesQuery } from "../models/query.js";
import { hasCompleteRaceStats } from "../../shared/domain/stat.js";
import { isSpiritDiscoveryHidden } from "../../shared/domain/spirit-discovery.js";
import ElementIcon from "../../components/ElementIcon.jsx";

export function Action({ children, active, onClick, disabled, kind = "", label }) {
  return <Button aria-label={label} aria-pressed={active} className={["rt-button", disabled && "rt-disabled", active && "rt-active", kind && "rt-" + kind].filter(Boolean).join(" ")}
    disabled={disabled} onClick={onClick}>{children}</Button>;
}
export function Tabs({ options, value, onChange, label }) {
  return <View className="rt-tabs" aria-label={label}>{options.map(([id, text]) =>
    <Action key={id} active={value === id} onClick={() => onChange(id)}>{text}</Action>
  )}</View>;
}
export function Select({ options, value, onChange, label }) {
  const index = options.findIndex(row => row[0] === value);
  return <Picker mode="selector" className="rt-picker" aria-label={label}
    range={options.map(row => row[1])} value={Math.max(index, 0)}
    onChange={e => onChange(options[Number(e.detail.value)][0])}>
    <View className="rt-select"><Text>{options[index]?.[1] || label}</Text><Text className="rt-chevron">⌄</Text></View>
  </Picker>;
}
export function Search({ value, onChange, placeholder }) {
  return <View className="rt-search">
    <Input className="rt-input" placeholderClass="rt-placeholder" aria-label={placeholder} placeholder={placeholder}
      confirmType="search" value={value} onInput={e => onChange(e.detail?.value ?? e.target.value)} />
    {value && <Action label="清空搜索" kind="clear" onClick={() => onChange("")}>×</Action>}
  </View>;
}
export function Field({ label, value, min = 0, max = 100, onChange }) {
  const [draft, setDraft] = useState(null);
  function commit(e) {
    const raw = e.detail.value;
    setDraft(null);
    if (!raw || !Number.isFinite(Number(raw))) return;
    const next = Math.max(min, Math.min(max, Math.round(Number(raw))));
    if (next !== value) onChange(next);
  }
  return <View className="rt-field"><Text>{label}</Text>
    <Input type="number" aria-label={label} value={draft ?? String(value)}
      onInput={e => setDraft(e.detail.value)} onBlur={commit} />
  </View>;
}
export function Pages({ rows, render, pageSize = 12, empty = "没有匹配结果", start = 1, onPage }) {
  const [step, setStep] = useState(start);
  if (!rows.length) return <View className="rt-hint rt-empty">{empty}</View>;
  return <>
    {rows.slice(0, step * pageSize).map(render)}
    {rows.length > step * pageSize && <Action kind="wide" onClick={() => { setStep(step + 1); onPage?.(step + 1); }}>再看 {Math.min(pageSize, rows.length - step * pageSize)} 项</Action>}
  </>;
}
export function SkillLabel({ skill }) {
  return <View className="rt-inline"><ElementIcon type={skill.type} /><Text>{skill.name}</Text></View>;
}
export function Finder({ snapshot, skills, onPick, onClose, placeholder, except = [] }) {
  const [q, set] = useState("");
  const index = useMemo(() => skills ? null : createSpiritSearchIndex(snapshot.spirits.filter(s =>
    !isSpiritDiscoveryHidden(s) && hasCompleteRaceStats(s.raceStats))), [snapshot, skills]);
  const rows = skills ? searchSkills(skills, q) : index.search(q, 800);
  return <View>
    <View className="rt-row"><Search placeholder={placeholder} value={q} onChange={set} />
      <Action kind="link" onClick={onClose}>取消</Action></View>
    <Pages rows={rows} key={q} render={item => <Action key={item.id} kind="list" disabled={except.includes(item.id)} onClick={() => onPick(item)}>
      {skills ? <SkillLabel skill={item} /> : <Text>{item.fullName}</Text>}
      <Text className="rt-hint">{skills ? (item.basePower ?? "—") + " 威力" : item.types.join(" / ")}</Text>
    </Action>} />
  </View>;
}
export function searchSkills(skills, query) {
  const q = query.trim();
  return skills.filter(skill => skillMatchesQuery(skill, q)).sort((a, b) =>
    Number(b.name === q) - Number(a.name === q) || Number(b.name.includes(q)) - Number(a.name.includes(q)));
}
export const stats = [["hp", "生命"], ["physicalAttack", "物攻"], ["physicalDefense", "物防"],
  ["magicalAttack", "魔攻"], ["magicalDefense", "魔防"], ["speed", "速度"]];
