import SeasonAssetImage from "./SeasonAssetImage.jsx";
import { Button, Input, Picker, ScrollView, Slider, Text, View } from "@tarojs/components";
import { useDamageComparison } from "../shared/features/damage-comparison/useDamageComparison.js";
import { openDamageExport } from "../services/library-bridge.js";
import { useRef } from "react";

function DamageRange({ value, onChange, expanded }) {
  const legacy = { all: [0, 125], half: [0, 50], survive: [0, 100], ko: [100, 125] };
  const [min, max] = Array.isArray(value) ? [value[0], value[1] ?? 125] : legacy[value] ?? legacy.all;
  const commit = (lower, upper) => onChange(lower === 0 && upper === 125 ? "all" : [lower, upper === 125 ? null : upper]);
  return <View className="dc-range-mini">
    <View className="dc-summary"><Text>承伤范围 {max === 125 ? min === 0 ? "全部" : `≥${min}%` : `${min}%–${max}%`}</Text><Button className="dc-button" onClick={() => commit(0, 125)}>全部</Button></View>
    {!expanded && <View className={`dc-filters${min === 0 && max === 125 ? " dc-filters--all" : ""}`}>{[0, 25, 50, 75, 100].map((start) => <Button key={start} className={`dc-button${start >= min && start < max ? " is-selected" : ""}`} onClick={() => commit(start, start + 25)}>{start === 100 ? "≥100%" : `${start}–${start + 25}%`}</Button>)}</View>}
    <View className="dc-range-mini-controls">
      <Text>下限 {min}%</Text><Slider aria-label="承伤范围下限" min={0} max={125} step={25} value={min} activeColor="#5546dc" onChange={(event) => commit(Math.min(Number(event.detail.value), max - 25), max)} />
      <Text>上限 {max === 125 ? "无上限" : `${max}%（不含）`}</Text><Slider aria-label="承伤范围上限" min={0} max={125} step={25} value={max} activeColor="#5546dc" onChange={(event) => commit(min, Math.max(Number(event.detail.value), min + 25))} />
    </View>
  </View>;
}

function Choice({ label, value, options, onChange }) {
  const index = Math.max(0, options.findIndex(([id]) => id === value));
  return <Picker aria-label={label} mode="selector" range={options.map(([, text]) => text)} value={index} onChange={(event) => onChange(options[Number(event.detail.value)][0])}>
    <View className="dc-choice">{label}：<Text>{options[index]?.[1]}</Text></View>
  </Picker>;
}

export default function DamageComparisonSheet({ snapshot, source, petImages = {}, preferences, onPreferencesChange, onClose, onImport }) {
  const model = useDamageComparison(snapshot, source, preferences, onPreferencesChange);
  const reopenTarget = useRef(model.expanded);
  const sourcePortrait = petImages[model.selection.spirit?.id] ?? model.selection.spirit?.imageUrl;
  const alternativeSkill = model.selection.options.find(({ index, skill }) => index !== model.selectedSkillIndex && ["physical", "magical", "dual"].includes(skill.category));
  return <View className="dc-sheet" role="dialog" aria-modal="true" aria-label="承伤对比">
    <View className="dc-heading"><Text>承伤对比</Text><Button className="dc-button" onClick={onClose}>关闭</Button></View>
    <View className="dc-source">
      {sourcePortrait ? <SeasonAssetImage src={sourcePortrait} className="dc-source-avatar" mode="aspectFit" aria-hidden="true" /> : null}
      <Text className="dc-source-name">{model.selection.spirit?.fullName}</Text>
      <Choice label="技能" value={model.selection.index} options={model.selection.options.map(({ index, skill }) => [index, skill.name])} onChange={model.setSelectedSkillIndex} />
      <Text className="dc-note">{model.scopeDescription}</Text>
      {model.gainSummary ? <Text className="dc-note">增益来源：{model.gainSummary}</Text> : null}
    </View>
    <View className="dc-search"><Input className="dc-search-input" aria-label="搜索承伤精灵" placeholder="搜索名称、别名或图鉴号" value={model.query} onInput={(event) => { reopenTarget.current = null; model.setQuery(event.detail?.value ?? event.target?.value ?? ""); }} /><Button className="dc-button" aria-label="筛选" aria-expanded={model.filtersOpen} onClick={() => model.setFiltersOpen(!model.filtersOpen)}>{model.filtersOpen ? "收起" : "筛选"}</Button></View>
    {model.filtersOpen ? <View className="dc-options">
      <Choice label="耐久模板" value={model.templateId} options={model.templates.map((item) => [item.id, item.label])} onChange={model.setTemplateId} />
      <Choice label="形态范围" value={model.scope} options={[["final", "最终形态＋首领"], ["all", "全部完整种族值形态"]]} onChange={model.setScope} />
      <Choice label="排序" value={model.descending} options={[[false, "承伤从低到高"], [true, "承伤从高到低"]]} onChange={model.setDescending} />
      <Button className="dc-inherit" role="checkbox" aria-checked={model.inheritTargetStatuses} onClick={() => model.setInheritTargetStatuses(!model.inheritTargetStatuses)}><View className={`settings-sheet__switch${model.inheritTargetStatuses ? " settings-sheet__switch--on" : ""}`} aria-hidden="true"><View className="settings-sheet__switch-thumb" /></View><Text>沿用星陨／冻结</Text></Button>
    </View> : null}
    <DamageRange expanded={model.filtersOpen} value={model.filter} onChange={model.setFilter} />
    <View className="dc-summary"><Text>{model.loading ? `正在计算 ${model.progress?.completed ?? 0}/${snapshot.spirits.length}` : `${model.rows.length} 只 · ${model.template.label}`}</Text>
      {!model.loading && !model.error && model.ranking && !model.ranking.issue && model.rows.length > 0 ? (
        <Button className="dc-button dc-export" onClick={() => openDamageExport({ snapshot, source, model })}>
          导出
        </Button>
      ) : null}
    </View>
    <ScrollView className="dc-scroll" key={model.query}
      scrollY scrollIntoView={!model.loading && reopenTarget.current ? `dc-row-${reopenTarget.current}` : undefined} lowerThreshold={160} onScrollToLower={() => { if (!model.loading && model.rows.length > model.limit) model.showMore(); }}>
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
        const imageUrl = petImages[row.spirit.id] ?? row.spirit.imageUrl;
        return <View key={row.spirit.id} id={`dc-row-${row.spirit.id}`} className={`dc-item${expanded ? " is-expanded" : ""}`}>
          <Button className="dc-row" aria-label={`查看${row.spirit.fullName}承伤详情`} aria-expanded={expanded} onClick={() => model.setExpanded(expanded ? null : row.spirit.id)}>
            <Text className="dc-rank">{row.rank}</Text>
            {imageUrl ? <SeasonAssetImage src={imageUrl} className="dc-avatar" mode="aspectFit" aria-hidden="true" /> : null}
            <View className="dc-identity"><Text className="dc-name">{row.spirit.fullName}{row.template.presetFallback ? <Text className="dc-no-preset">无预设</Text> : null}</Text><Text className="dc-note">{row.spirit.types?.join(" · ")} · 克制 {row.result?.typeMultiplier ?? "—"} · 伤害 {row.damage} HP</Text></View>
            <View className={`dc-score ${row.lethal ? "is-ko" : row.percent < 50 ? "is-low" : "is-mid"}`}><Text>{row.percent.toFixed(1)}%</Text><View className="dc-track" role="img" aria-label={breakdown}>{freezePercent > 0 ? <View className="dc-track-freeze" style={{ width: `${freezePercent}%` }} /> : null}<View className="dc-track-damage" style={{ width: `${Math.min(100 - freezePercent, damagePercent)}%` }} /></View>{freezePercent > 0 ? <Text className="dc-note dc-freeze-breakdown">{breakdown}</Text> : null}<Text className="dc-note">{row.freezeLethal ? "冻结击倒" : row.lethal ? "本次可击倒" : `剩余 ${row.remainingHp} HP`}</Text></View>
          </Button>
          {expanded ? <View className="dc-detail">
            <Text>生命 {row.panelStats.hp} · 物防 {row.panelStats.physicalDefense} · 魔防 {row.panelStats.magicalDefense}</Text>
            {freezePercent > 0 ? <Text className="dc-note">冻结斩杀≤{row.freezeThresholdHp} HP · 伤害后{row.remainingAfterDirect} HP · 冻结不额外扣血</Text> : row.freezeImmune && row.freezeStacks > 0 ? <Text className="dc-note">冰系免疫冻结</Text> : null}
            <Text className="dc-note">{model.templateDescription(row)}</Text>
            <Text className="dc-note">{model.loadoutDescription(row)}</Text>
            <Text className="dc-note">本榜不计防守方特性，代入后恢复特性及预设参数。</Text>
            <Button className="dc-button dc-primary" onClick={() => onImport(row.spirit, model.templateId, model.selectedSkillIndex, model.inheritTargetStatuses)}>代入防守方复算</Button>
          </View> : null}
        </View>;
      })}
    </ScrollView>
    <View className="dc-footer">点行只看详情 · 搜索不改名次 · 实际对局请代入复算</View>
  </View>;
}
