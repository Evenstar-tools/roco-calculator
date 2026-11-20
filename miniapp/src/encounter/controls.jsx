import { useMemo, useState } from "react";
import { Button, Image, Input, ScrollView, Text, View } from "@tarojs/components";
import { PUBLIC_ASSET_ORIGIN } from "../data/public-asset-urls.js";
import { BANDS, range, wildForm } from "./model.js";

export function Action({ children, onClick, active = false, kind = "", label, id, disabled = false }) {
  return <Button id={id} aria-label={label} aria-pressed={active || undefined} disabled={disabled || undefined}
    className={["enc-action", kind && "enc-action--" + kind, active && "enc-action--active"].filter(Boolean).join(" ")}
    hoverClass="button-hover" onClick={onClick}>{children}</Button>;
}
export function NumberField({ label, value, onChange, id, placeholder = "输入", unit, decimal = false, focus, maxLength = 7 }) {
  return <View className="enc-field">
    <Text className="enc-field-label">{label}</Text>
    <View className="enc-input-wrap">
      <Input id={id} aria-label={label} type={decimal ? "digit" : "number"} value={String(value ?? "")}
        placeholder={placeholder} maxlength={maxLength} focus={focus} confirmType="done" adjustPosition cursorSpacing={82}
        onInput={event => onChange(event.detail.value)} />
      {unit && <Text className="enc-unit">{unit}</Text>}
    </View>
  </View>;
}
export function Sheet({ title, onClose, children, footer }) {
  return <View className="enc-overlay">
    <View className="enc-mask" aria-label="关闭弹层" onClick={onClose} catchMove />
    <View className="enc-sheet" role="dialog" aria-modal="true" aria-label={title}>
      <View className="enc-sheet-head"><Text className="enc-sheet-title">{title}</Text>
        <Action label="关闭弹层" kind="link" onClick={onClose}>{footer ? "取消" : "完成"}</Action></View>
      <ScrollView scrollY className="enc-sheet-scroll"><View className="enc-sheet-body">{children}</View></ScrollView>
      {footer && <View className="enc-sheet-foot">{footer}</View>}
    </View>
  </View>;
}
export function Avatar({ entity, small = false }) {
  const [failed, setFailed] = useState("");
  const image = entity?.imageUrl;
  const src = image?.startsWith("/") ? PUBLIC_ASSET_ORIGIN + image : image;
  return <View aria-hidden="true" className={"enc-avatar" + (small ? " enc-avatar--small" : "")}>
    {src && failed !== src ? <Image src={src} mode="aspectFit" lazyLoad onError={() => setFailed(src)} />
      : <Text>{entity?.name?.slice(0, 1) || "?"}</Text>}
  </View>;
}
export function Bands({ rows = [], label, getValue = (row, band) => row[band] }) {
  return <View className="enc-bands">
    {BANDS.map(([key, short]) => <View key={key} className={"enc-band enc-band--" + key}>
      <Text className="enc-band-label">{short === "平" ? label + "不变" : short + label}</Text>
      <Text className="enc-band-value">{range(rows.map(row => getValue(row, key)).filter(Number.isFinite))}</Text>
    </View>)}
  </View>;
}
function searchable(row) { return [row.name, row.pinyin, row.initials, row.dexNo, ...(row.aliases || []), ...(row.formerNames || [])].filter(Boolean).join(" ").toLowerCase(); }

export function EntitySheet({ kind, data, rows, current, onChoose, onClose }) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState(kind === "target" ? "S5" : "all");
  const [limit, setLimit] = useState(32);
  const search = query.trim().toLowerCase();
  const options = useMemo(() => {
    const season = kind === "target" && !search && data.catalog.targetGroups.find(g => g.id === group);
    const source = season ? season.spiritIds.map(id => data.spirits.get(id)).filter(Boolean) : rows;
    const seen = new Set(), list = [];
    for (const original of source) {
      if (search && !searchable(original).includes(search)) continue;
      const entity = kind === "target" ? wildForm(original.id, data) : original;
      if (!entity || seen.has(entity.id)) continue;
      seen.add(entity.id); list.push({ entity, original });
    }
    return list;
  }, [rows, data, group, search, kind]);
  const isSpirit = kind === "own" || kind === "target";
  const title = { target: "选择奇遇野怪", own: "选择我方精灵", skill: "选择技能" }[kind];
  return <Sheet title={title} onClose={onClose}>
    <View className="enc-search"><Input id="enc-search" aria-label={isSpirit ? "搜索精灵" : "搜索技能"}
      placeholder={isSpirit ? "搜索名称、拼音或编号" : "搜索技能名称"} value={query} confirmType="search" cursorSpacing={40}
      onInput={event => { setQuery(event.detail.value); setLimit(32); }} />
      {query && <Action kind="link" label="清空搜索" onClick={() => setQuery("")}>清空</Action>}</View>
    {kind === "target" && !search && <View className="enc-chips">
      {[["S5", "S5 奇遇"], ["S2", "S2"], ["battlepass", "通行证"], ["chess", "棋子"], ["all", "全部"]].map(([id, label]) =>
        <Action key={id} active={group === id} onClick={() => { setGroup(id); setLimit(32); }}>{label}</Action>)}
    </View>}
    {!options.length && <Text className="enc-help">没有找到匹配项，换个名称试试。</Text>}
    <View className="enc-options">{options.slice(0, limit).map(({ entity, original }) =>
      <Button id={"opt-" + entity.id} key={entity.id} className="enc-option" hoverClass="button-hover" onClick={() => onChoose(entity)}>
        {isSpirit && <Avatar entity={entity} small />}
        <View className="enc-option-copy"><Text>{entity.name}</Text>
          <Text className="enc-muted">{isSpirit ? [entity.types?.join(" / "), entity.id !== original.id ? original.name + "的初始形态" : entity.stage].filter(Boolean).join(" · ")
            : [entity.type, { physical: "物理", magical: "魔法", status: "变化" }[entity.category], entity.basePower > 1 ? "威力 " + entity.basePower : ""].filter(Boolean).join(" · ")}</Text></View>
        {current === entity.id && <Text className="enc-chosen">已选</Text>}
      </Button>)}</View>
    {options.length > limit && <Action kind="wide" onClick={() => setLimit(v => v + 32)}>显示更多</Action>}
  </Sheet>;
}
