import { useState } from "react";
import { Button, Input, Picker, Text, View } from "@tarojs/components";

export function NumberField({ label, text, max = 99, value, optional, onChange }) {
  const [empty, setEmpty] = useState(false);
  return <View className="bx-field">
    <Text>{text}</Text>
    <Input className="bx-num" type="number" aria-label={label} min={0} max={max}
      value={empty && !value ? "" : String(value ?? "")} placeholder={optional ? "≤" + max : "—"}
      onInput={event => {
        const raw = event.detail?.value ?? event.target?.value ?? "";
        setEmpty(raw === "");
        const next = raw === "" && optional ? null : Math.max(0, Math.min(max, Math.floor(Number(raw) || 0)));
        if (next !== value) onChange(next);
        if (raw !== "") return String(next);
      }}
      onBlur={() => setEmpty(false)} />
  </View>;
}

function TurnControl({ control, row, onAction }) {
  const { key, text, type, value, max } = control;
  const label = row.label + text;
  const change = next => onAction(row.side, key, next);
  if (type === "number") {
    const optional = key === "energy";
    return <NumberField label={label} text={text} max={max} optional={optional}
      value={value ?? (optional ? null : 0)} onChange={change} />;
  }
  if (type === "picker") {
    const options = ["未触发", ...row.flashes];
    const index = Math.max(0, options.indexOf(value));
    return <Picker mode="selector" range={options} value={index} aria-label={label}
      onChange={event => change(row.flashes[Number(event.detail.value) - 1] ?? "")}>
      <View className="bx-btn">{text} · {options[index]} ▾</View>
    </Picker>;
  }
  const toggle = type === "toggle";
  return <Button className={"bx-btn" + (toggle && value ? " bx-on" : "")}
    aria-label={label} aria-pressed={toggle ? Boolean(value) : undefined}
    onClick={() => change(toggle ? !value : value)}>
    {toggle && value ? "✓ " : ""}{text}
  </Button>;
}

export function TurnControls({ panel, onAction }) {
  return <View role="group" aria-label="回合参数">
    {panel.rows.map(row => <View className="bx-side" key={row.side}>
      <Text className={"bx-name bx-" + row.side}>{row.label} · {row.spirit.fullName}</Text>
      {row.flags.length ? <Text className="bx-flags">{row.flags.join(" / ")}</Text> : null}
      {row.controls.length ? <View className="bx-line">
        {row.controls.map(control => <TurnControl key={control.key} row={row} control={control} onAction={onAction} />)}
      </View> : null}
    </View>)}
    {panel.energy ? <Text className="bx-note">填写能量后按实际消耗扣除，留空只记变化。</Text> : null}
  </View>;
}
