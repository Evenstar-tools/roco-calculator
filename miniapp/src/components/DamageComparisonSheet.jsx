import SeasonAssetImage from "./SeasonAssetImage.jsx";
import SkillIcon from "./SkillIcon.jsx";
import { Button, Input, Picker, ScrollView, Slider, Text, View } from "@tarojs/components";
import { getNature } from "../shared/domain/natures.js";
import { resolveBattleSpirit } from "../shared/domain/battle-form.js";
import { NEGATIVE_STATUS_DEFINITIONS } from "../shared/domain/negative-status.js";
import { getDamageComparisonTargetStatuses } from "../shared/domain/skill-damage-ranking.js";
import { useDamageComparison } from "../shared/features/damage-comparison/useDamageComparison.js";
import { openDamageExport } from "../services/library-bridge.js";
import { useState } from "react";

function DamageRange({ value, onChange, open, onToggle }) {
  const legacy = { all: [0, 125], half: [0, 50], survive: [0, 100], ko: [100, 125] };
  const [min, max] = Array.isArray(value) ? [value[0], value[1] ?? 125] : legacy[value] ?? legacy.all;
  const commit = (lower, upper) => onChange(lower === 0 && upper === 125 ? "all" : [lower, upper === 125 ? null : upper]);
  const range = max === 125 ? min === 0 ? "全部" : `≥${min}%` : `${min}%–${max}%`;
  return <>
    <Button className="dc-button dc-range-button" aria-label={`承伤范围 ${range}`} aria-expanded={open} onClick={onToggle}>{range}<Arrow open={open} /></Button>
    {open ? <View className="dc-range-mini">
      <View className="dc-summary"><Text>承伤范围 {range}</Text><Button className="dc-button" onClick={() => commit(0, 125)}>全部</Button></View>
      <View className={`dc-filters${range === "全部" ? " dc-filters--all" : ""}`}>{[0, 25, 50, 75, 100].map((start) => <Button key={start} className={`dc-button${start >= min && start < max ? " is-selected" : ""}`} onClick={() => commit(start, start + 25)}>{start === 100 ? "≥100%" : `${start}–${start + 25}%`}</Button>)}</View>
    <View className="dc-range-mini-controls">
      <Text>下限 {min}%</Text><Slider aria-label="承伤范围下限" min={0} max={125} step={25} value={min} activeColor="#5546dc" onChange={(event) => commit(Math.min(Number(event.detail.value), max - 25), max)} />
      <Text>上限 {max === 125 ? "无上限" : `${max}%（不含）`}</Text><Slider aria-label="承伤范围上限" min={0} max={125} step={25} value={max} activeColor="#5546dc" onChange={(event) => commit(min, Math.max(Number(event.detail.value), min + 25))} />
    </View>
    </View> : null}
  </>;
}

function Arrow({ right, open }) {
  return <View aria-hidden="true" className={`dc-chevron${right ? " goes-right" : open ? " points-up" : ""}`} />;
}

function Choice({ label, value, options, onChange, title, icon }) {
  const index = Math.max(0, options.findIndex(([id]) => id === value));
  return <Picker aria-label={label} mode="selector" range={options.map(([, text]) => text)} value={index} onChange={(event) => onChange(options[Number(event.detail.value)][0])}>
    <View className="dc-choice">
      {icon ? <SkillIcon className="dc-skill-icon" skill={icon} /> : null}
      <Text>{title || (label === "技能" ? "" : label + "：") + (options[index]?.[1] || "选择技能")}</Text>
      <Arrow right={Boolean(title)} />
    </View>
  </Picker>;
}

function DamageDetail({ row, model, onImport, cleared }) {
  const [open, setOpen] = useState(false);
  const { panelStats: stats, remainingHp, spirit } = row;
  const description = model.templateDescription(row);
  const summary = row.template.id === "standard-hp-v1"
    ? `${row.template.level} 级 · ${getNature(row.template.natureId).name} · 生命及双防满个体` : description;
  return <View className="dc-detail">
    <View className="dc-vitals">
      <Text className="dc-remaining">剩 {remainingHp} <Text className="dc-max">/ {stats.hp} HP</Text></Text>
      <Text>物防 {stats.physicalDefense}　魔防 {stats.magicalDefense}</Text>
    </View>
    <View className="dc-hp" role="img" aria-label={`剩余 ${remainingHp} / ${stats.hp} HP`}>
      <View className="dc-hp-fill" style={{ width: `${remainingHp / stats.hp * 100}%` }} />
    </View>
    {row.damage > stats.hp ? <Text className="dc-note">伤害 {row.damage} HP · 实扣 {stats.hp} HP</Text> : null}
    {row.freezePercent > 0 ? <Text className="dc-note">冻结斩杀≤{row.freezeThresholdHp} HP · 伤害后{row.remainingAfterDirect} HP · 冻结不额外扣血</Text> : row.freezeImmune && row.freezeStacks > 0 ? <Text className="dc-note">冰系免疫冻结</Text> : null}
    <Button className="dc-button dc-template" aria-expanded={open} aria-label={`${spirit.fullName}配点与配招`} onClick={() => setOpen(!open)}>
      <Text>{summary}</Text><Arrow open={open} />
    </Button>
    {open ? <View className="dc-loadout">
      {summary !== description ? <Text className="dc-note">{description}</Text> : null}
      <Text className="dc-note">{model.loadoutDescription(row)}</Text>
    </View> : null}
    <Text className="dc-note">榜单未计防守特性，代入后按实战复算</Text>
    {!!cleared && <Text className="dc-note">{cleared}</Text>}
    <Button className="dc-button dc-primary" onClick={() => onImport(spirit, model.templateId, model.selectedSkillIndex, model.inheritTargetStatuses)}>代入{spirit.fullName}复算</Button>
  </View>;
}

export default function DamageComparisonSheet({ snapshot, source, petImages = {}, statusLoss, preferences, onPreferencesChange, onClose, onImport }) {
  const model = useDamageComparison(snapshot, source, preferences, onPreferencesChange);
  const [rangeOpen, setRangeOpen] = useState(false);
  const showFilters = () => {
    setRangeOpen(false);
    model.setFiltersOpen(!model.filtersOpen);
  };
  const expand = id => {
    setRangeOpen(false);
    model.setFiltersOpen(false);
    model.setExpanded(id);
  };
  const inherited = model.inheritTargetStatuses && !model.filtersOpen
    ? getDamageComparisonTargetStatuses(source.state, source.direction) : {};
  const templates = model.templates.map((item) => [item.id, item.label]);
  const templateTitle = model.templateId === "standard-hp-v1" ? "统一模板" : model.template.label;
  const { sourceSide } = model.selection;
  const caster = resolveBattleSpirit(snapshot, source.state.sides[sourceSide]);
  const sourcePortrait = petImages[caster?.id] ?? caster?.imageUrl;
  const target = sourceSide === "attacker" ? "defender" : "attacker";
  const removed = Object.entries(source.state.negativeStatuses?.[target] ?? {})
    .filter(([key, count]) => count > 0 && (key !== "freeze" || !model.inheritTargetStatuses))
    .map(([key]) => NEGATIVE_STATUS_DEFINITIONS[key]?.label);
  if (!model.inheritTargetStatuses && getDamageComparisonTargetStatuses(source.state, source.direction).starfall) removed.push("星陨");
  const cleared = removed.length ? (statusLoss > 0 ? `本局回合末扣 ${statusLoss} HP，榜单未计` : "榜单不计回合末扣血")
    + `。代入将清除目标的${removed.join("、")}` : "";
  const alternativeSkill = model.selection.options.find(({ index, skill }) => index !== model.selectedSkillIndex && ["physical", "magical", "dual"].includes(skill.category));
  return <View className="dc-sheet" role="dialog" aria-modal="true" aria-label="承伤对比">
    <View className="dc-heading"><Text className="dc-title">承伤对比</Text>
      {!model.loading && !model.error && model.ranking && !model.ranking.issue && model.rows.length > 0 ? (
        <Button className="dc-button dc-export" onClick={() => openDamageExport({ snapshot, source, model })}>
          导出
        </Button>
      ) : null}
      <Button className="dc-button dc-close" aria-label="关闭" onClick={onClose}><View className="dc-x" /></Button>
    </View>
    <View className="dc-source">
      {sourcePortrait ? <SeasonAssetImage src={sourcePortrait} className="dc-source-avatar" mode="aspectFit" aria-hidden="true" /> : null}
      <Text className="dc-source-name">{caster?.fullName}</Text>
      <View className="dc-skill"><Choice label="技能" icon={model.selection.selected?.skill} value={model.selection.index} options={model.selection.options.map(({ index, skill }) => [index, skill.name])} onChange={model.setSelectedSkillIndex} /></View>
      <Button className="dc-button dc-filter" aria-label="筛选" aria-expanded={model.filtersOpen} onClick={showFilters}>
        <View className="dc-sliders" aria-hidden="true"><View className="dc-knob" /><View className="dc-knob" /></View>筛选
      </Button>
    </View>
    <View className="dc-search">
      <View className="dc-search-field">
        <View className="dc-lens" aria-hidden="true" />
        <Input className="dc-search-input" aria-label="搜索承伤精灵" placeholder="精灵、别名或图鉴号" value={model.query}
        onInput={(event) => { model.setExpanded(null); model.setQuery(event.detail?.value ?? event.target?.value ?? ""); }} />
      </View>
      <DamageRange value={model.filter} open={rangeOpen} onChange={model.setFilter}
        onToggle={() => { model.setFiltersOpen(false); setRangeOpen(!rangeOpen); }} />
    </View>
    {model.filtersOpen ? <View className="dc-options">
      <Choice label="耐久模板" value={model.templateId} options={templates} onChange={model.setTemplateId} />
      <Choice label="形态范围" value={model.scope} options={[["final", "最终形态＋首领"], ["all", "全部完整种族值形态"]]} onChange={model.setScope} />
      <Choice label="排序" value={model.descending} options={[[false, "承伤从低到高"], [true, "承伤从高到低"]]} onChange={model.setDescending} />
      <Button className="dc-inherit" role="checkbox" aria-checked={model.inheritTargetStatuses} onClick={() => model.setInheritTargetStatuses(!model.inheritTargetStatuses)}><View className={`settings-sheet__switch${model.inheritTargetStatuses ? " settings-sheet__switch--on" : ""}`} aria-hidden="true"><View className="settings-sheet__switch-thumb" /></View><Text>沿用星陨／冻结</Text></Button>
      <Text className="dc-note">{model.scopeDescription}</Text>
      {model.gainSummary ? <Text className="dc-note">增益来源：{model.gainSummary}</Text> : null}
    </View> : null}
    <View className="dc-summary dc-count"><Text>{model.loading ? `正在计算 ${model.progress?.completed ?? 0}/${snapshot.spirits.length}` : `${model.rows.length} 只 · 目标满血`}
      {inherited.starfall > 0 ? ` · 星陨 ${inherited.starfall} 层` : ""}
      {inherited.freeze > 0 ? ` · 冻结 ${inherited.freeze} 层` : ""}</Text>
      {!model.filtersOpen ? <Choice label="切换耐久模板" title={templateTitle} value={model.templateId} options={templates} onChange={model.setTemplateId} /> : null}
    </View>
    <ScrollView className="dc-scroll" key={model.query}
      scrollY scrollIntoView={!model.loading && model.expanded ? `dc-row-${model.expanded}` : undefined} lowerThreshold={160} onScrollToLower={() => { if (!model.loading && model.rows.length > model.limit) model.showMore(); }}>
      {model.error || model.ranking?.issue ? <View className="dc-empty"><View role="status">{model.error || model.ranking.issue}</View>{model.ranking?.issueKind === "no-direct-damage" ? alternativeSkill
        ? <Button className="dc-button" onClick={() => model.setSelectedSkillIndex(alternativeSkill.index)}>切换到{alternativeSkill.skill.name}</Button>
        : <Button className="dc-button" onClick={onClose}>返回计算器选技能</Button>
        : null}</View> : null}
      {model.showExcluded ? <View className="dc-excluded">{model.ranking?.excluded.map(({ spirit, reason }) => <View key={spirit.id}><Text>{spirit.fullName}</Text><Text className="dc-note">{reason}</Text></View>)}</View> : null}
      {!model.loading && !model.error && !model.ranking?.issue && !model.rows.length ? <View className="dc-empty">没有符合当前筛选的结果<Button className="dc-button" onClick={() => { model.setQuery(""); model.setFilter("all"); }}>清除搜索与筛选</Button></View> : null}
      {model.rows.slice(0, model.limit).map((row) => {
        const expanded = model.expanded === row.spirit.id;
        const freezePercent = row.freezePercent ?? 0;
        const damagePercent = row.damagePercent ?? row.percent;
        const breakdown = `伤害${damagePercent.toFixed(1)}%＋冻结${freezePercent}%`;
        const outcome = row.freezeLethal ? "冻结击倒" : row.lethal ? "直接击倒" : `剩余 ${row.remainingHp} HP`;
        const imageUrl = petImages[row.spirit.id] ?? row.spirit.imageUrl;
        return <View key={row.spirit.id} id={`dc-row-${row.spirit.id}`} className={`dc-item${expanded ? " is-expanded" : ""}`}>
          <Button className="dc-row" aria-label={`查看${row.spirit.fullName}承伤详情`} aria-expanded={expanded} onClick={() => expand(expanded ? null : row.spirit.id)}>
            {!expanded ? <Text className="dc-rank">{row.rank}</Text> : null}
            {imageUrl ? <SeasonAssetImage src={imageUrl} className="dc-avatar" mode="aspectFit" aria-hidden="true" /> : null}
            <View className="dc-identity">
              <Text className="dc-name">{row.spirit.fullName}{row.template.presetFallback ? <Text className="dc-no-preset">无预设</Text> : null}</Text>
              <Text className="dc-note">{row.spirit.types?.join(" · ")}　× {row.result?.typeMultiplier ?? "—"}</Text>
              {!expanded ? <Text className="dc-note">伤害 {row.damage} HP</Text> : null}
            </View>
            <View className={`dc-score ${row.lethal ? "is-ko" : row.percent < 50 ? "is-low" : "is-mid"}`}>
              <Text>{row.percent.toFixed(1)}%</Text>
              {!expanded || freezePercent > 0 ? <View className="dc-track" role="img" aria-label={breakdown}>
                {freezePercent > 0 ? <View className="dc-track-freeze" style={{ width: `${freezePercent}%` }} /> : null}
                <View className="dc-track-damage" style={{ width: `${Math.min(100 - freezePercent, damagePercent)}%` }} />
              </View> : null}
              {freezePercent > 0 ? <Text className="dc-note">{breakdown}</Text> : null}
              <Text className="dc-note">{expanded && !row.lethal ? `承伤 ${row.damage} HP` : outcome}</Text>
            </View>
          </Button>
          {expanded ? <DamageDetail row={row} model={model} onImport={onImport} cleared={cleared} /> : null}
        </View>;
      })}
    </ScrollView>
  </View>;
}
