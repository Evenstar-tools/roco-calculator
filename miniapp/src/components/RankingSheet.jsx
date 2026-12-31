import SeasonAssetImage from "./SeasonAssetImage.jsx";
import { useEffect, useMemo, useState } from "react";
import { Button as NativeButton, Input, Picker, ScrollView, Text, View } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { ELEMENT_TYPES } from "../shared/domain/type-chart.js";
import { rankingSnapshot } from "../ranking/forms.js";
import { createDurabilityRanking, selectDurabilityRanking, getDurabilityMultipliers, STANDARD_DURABILITY_TEMPLATES } from "../shared/features/team-ability/domain/durability-ranking.js";
import { SPEED_TARGET_PROFILES } from "../shared/features/team-ability/domain/speed-targets.js";
import { createSpeedTargetCatalog, selectSpeedRanking, speedQuery, speedReference, speedBadge, RANKING_METRIC_LABELS, multiplierSummary, multiplierTone } from "../shared/features/team-ability/domain/ranking-tools.js";
// 速度线排行默认只看极速；玩家改过口径后记住，下次打开沿用（与网页同一规则）。
const SPEED_PROFILES_KEY = "rock-calculator.servers.cn.settings.speed-rank-profiles.v1";
const SPEED_DEFAULT_PROFILES = ["positive-max"];
const SPEED_PROFILE_LETTERS = { "positive-max": "极", "neutral-max": "满", "positive-zero": "性", "neutral-zero": "无", "negative-zero": "减", special: "特" };
function readSpeedProfiles() {
  try {
    const stored = JSON.parse(Taro.getStorageSync(SPEED_PROFILES_KEY) || "null");
    if (Array.isArray(stored) && stored.length && stored.every((id) => id in SPEED_PROFILE_LETTERS)) return [...new Set(stored)];
  } catch { /* 读不到就用默认口径 */ }
  return [...SPEED_DEFAULT_PROFILES];
}
function saveSpeedProfiles(profiles) {
  try { Taro.setStorageSync(SPEED_PROFILES_KEY, JSON.stringify(profiles)); } catch { /* 存不了不影响本次使用 */ }
}

function Button({ className = "", ...props }) {
  return <NativeButton className={`ranking-action ${className}`} {...props} />;
}

function Choice({ label, options, value, onChange }) {
  const index = Math.max(0, options.findIndex(([id]) => id === value));
  return <Picker aria-label={label} mode="selector" range={options.map(([, text]) => text)} value={index} onChange={(event) => onChange(options[Number(event.detail.value)][0])}>
    <View className="ranking-choice">{options[index][1]}</View>
  </Picker>;
}

function Check({ children, checked, onClick, tone = "normal", mixed = false }) {
  return <Button aria-checked={mixed ? "mixed" : checked} role="checkbox" className={`ranking-check ranking-check--${tone}${checked ? " is-checked" : ""}`} onClick={onClick}>
    <Text className="ranking-check__state">{mixed ? "−" : checked ? "✓" : ""}</Text>{children}
  </Button>;
}

// 陪伴形态与本体可能使用不同的资源地址，但头像看起来一样。只在同一档有歧义时标出形态。
function formHint(spirit, targets, portrait) {
  const name = spirit.fullName;
  const companion = "（陪伴阿布的样子）";
  const clash = targets.some(({ spirit: other }) => other.fullName !== name && (
    other.fullName === name + companion || name === other.fullName + companion ||
    (other.baseName === spirit.baseName && portrait(other) === portrait(spirit))
  ));
  if (!clash) return "";
  if (name.endsWith(companion)) return "阿布";
  const form = name.match(/（([^（）]+)）$/u)?.[1];
  return form ? form.replace(/(?:附近)?的样子$|分支$|口味$/u, "").replace(/^([黑白])棋棋/u, "$1") : "本体";
}

function SpeedTier({ group, baseline, preview, iconOnly, badges, portrait, lastOpened, inspect, showNames }) {
  const { speed, targets } = group;
  const count = targets.length;
  const diff = speed - baseline;
  const compared = baseline != null;
  const one = compared && count === 1 && iconOnly;
  const summary = compared && iconOnly && count > 0;
  const compact = summary && preview ? targets.slice(0, 8) : targets;
  const tone = !compared ? "" : !diff ? " is-reference" : diff > 0 ? " is-faster" : " is-slower";
  return <View id={"speed-tier-" + speed} className={"ranking-speed-group" + tone +
    (summary ? " has-count" : !count ? " is-blank" : "") + (summary && compact.length <= 8 ? " is-brief" : "")}>
    <View className="ranking-speed-number">
      <Text>{speed}</Text>
      {compared && <Text className="ranking-delta">{!diff ? "基准" : (diff > 0 ? "快 " : "慢 ") + Math.abs(diff)}</Text>}
      {!summary && count > 0 && <Text className="ranking-speed-count">{count} 个</Text>}
    </View>
    <View className={"ranking-speed-targets" + (iconOnly && !one && count ? " is-icon-only" : "")}>
      {!count && <Text className="ranking-gap">没有同速配置</Text>}
      {compact.map(target => {
        const label = target.name + "，速度 " + target.speed + "，" + target.qualifier;
        const image = portrait(target.spirit);
        const icon = iconOnly && !one && image;
        const hint = icon && formHint(target.spirit, compact, portrait);
        return <Button aria-label={label} key={target.id + ":" + target.profileId}
          className={"ranking-speed-target" + (one ? " is-named" : "") + (lastOpened === target ? " is-last-opened" : "")}
          onClick={() => inspect(target)}>
          {image && <SeasonAssetImage className="ranking-avatar" mode="aspectFit" src={image} />}
          {icon ? <Text className="ranking-a11y">{label}</Text> : <View><Text>{target.name}</Text>
            {badges && <Text className="ranking-note">{target.qualifier}</Text>}</View>}
          {hint && <Text className="ranking-form" aria-hidden="true">{hint}</Text>}
          {badges && <Text className={"ranking-speed-badge is-" + target.profileId}>{speedBadge(target)}</Text>}
        </Button>;
      })}
    </View>
    {summary && <Button className="ranking-count" aria-label={"速度 " + speed + "，查看 " + count + " 个配置"}
      onClick={() => one ? inspect(targets[0]) : showNames(speed)}>{count} 个 ›</Button>}
  </View>;
}

function Tune() {
  return <View className="ranking-tune" aria-hidden="true"><View className="ranking-slider" /><View className="ranking-slider ranking-slider--back" /></View>;
}

export default function RankingSheet({ kind, onClose, onTrial, snapshot: source, petImages = {}, filters }) {
  const snapshot = useMemo(() => rankingSnapshot(source), [source]);
  const [queryMode, setQueryMode] = useState(() => {
    if (filters?.queryMode && filters.queryMode !== "auto") return filters.queryMode;
    return filters?.query && speedQuery(filters.query).kind === "text" ? "text" : "actual";
  });
  const [queries, setQueries] = useState(() => filters?.queries ?? { [queryMode]: filters?.query ?? "" });
  const query = queries[queryMode] ?? "";
  const setQuery = (value, mode = queryMode) => setQueries(last => ({ ...last, [mode]: value }));
  const [iconOnly, setIconOnly] = useState(filters?.iconOnly ?? true);
  const [anchor, setAnchor] = useState("");
  const [jump, setJump] = useState(null);
  const [attackType, setAttackType] = useState(filters?.attackType ?? "");
  const bins = useMemo(() => getDurabilityMultipliers(snapshot.typeChart), [snapshot.typeChart]);
  const [multipliers, setMultipliers] = useState(filters?.multipliers ?? bins);
  const [metric, setMetric] = useState(filters?.metric ?? "combined");
  const [templateId, setTemplateId] = useState(filters?.templateId ?? "standard-hp-v1");
  const [role, setRole] = useState(filters?.role ?? "all");
  const [profiles, setProfiles] = useState(readSpeedProfiles);
  const pickProfiles = (next) => { setProfiles(next); saveSpeedProfiles(next); setJump(null); };
  const [pickOpen, setPickOpen] = useState(false);
  const [more, setMore] = useState(false);
  const [detail, setDetail] = useState(null);
  const [lastOpened, setLastOpened] = useState(null);
  const [limit, setLimit] = useState(filters?.limit ?? 60);
  useEffect(() => {
    if (filters) Object.assign(filters, { query, queries, queryMode, iconOnly, attackType, multipliers, metric, templateId, role, limit });
  }, [filters, query, queries, queryMode, iconOnly, attackType, multipliers, metric, templateId, role, limit]);
  function locateSpeed({ speed, profileId }) {
    setProfiles([profileId]);
    setQueryMode("actual");
    setQuery(String(speed), "actual");
    setLimit(60);
    setJump({});
  }
  const speed = kind === "speed";
  const searchHint = !speed ? "名称、图鉴号或别名"
    : queryMode === "base" ? "种族速度，如 120"
    : queryMode === "text" ? "名称、图鉴号或别名" : "基准实速，如 281";
  // 比较速度用完整配置集合。图鉴号查询单独匹配编号，不能拿它裁剪实速榜。
  const catalog = useMemo(() => speed ? createSpeedTargetCatalog({ snapshot, profiles }) : [], [speed, snapshot, profiles]);
  const search = speedQuery(query, queryMode);
  const groups = useMemo(() => {
    if (queryMode === "text" && search.value !== null) {
      return selectSpeedRanking(catalog.filter(t => Number(t.spirit.dexNo) === search.value));
    }
    return selectSpeedRanking(catalog, { query, queryMode });
  }, [catalog, query, queryMode, search.value]);
  const reference = speedReference(groups, speed && search.kind === "actual" ? search.value : null);
  const displayedGroups = reference?.groups ?? groups;
  const position = reference ? displayedGroups.findIndex(group => group.speed === reference.value) : -1;
  const prev = displayedGroups[position - 1];
  const next = displayedGroups[position + 1];
  const preview = reference && !jump?.all;
  const visibleGroups = preview ? displayedGroups.slice(Math.max(0, position - 1), position + 2)
    : displayedGroups.slice(0, reference ? undefined : limit);
  const focus = jump?.speed ?? (preview && position > 1 ? prev.speed : null);
  const profile = profiles.length === 1 && SPEED_TARGET_PROFILES[profiles[0]]?.label;
  const profileName = profile || (profiles.length === 1 ? "特殊" : profiles.length + " 种口径");
  const inputLabel = !speed || queryMode === "text" ? "搜索榜单精灵" : queryMode === "base" ? "种族速度" : "基准速度";
  const attributes = <Choice label="承受属性" options={[["", "不限属性"], ...(snapshot.typeChart?.types ?? ELEMENT_TYPES).map(type => [type, type + "系"])]} value={attackType} onChange={setAttackType} />;
  function adjacent(group, title) {
    return group && <Button className="ranking-nearby" onClick={() => setJump({ speed: group.speed, all: true })}>
      <Text>{title}　{group.speed}　· {group.targets.length} 个</Text><Text>{title === "上一档" ? "⌃" : "⌄"}</Text>
    </Button>;
  }
  const durability = useMemo(() => speed ? null : createDurabilityRanking({
    spirits: snapshot.spirits, spiritFilterRevision: snapshot.meta?.revisions?.spiritFilter,
    attackType, multipliers, typeChart: snapshot.typeChart, templateId,
    filter: role === "all" ? undefined : (row) => row.formRole === role,
  }), [speed, snapshot, attackType, multipliers, templateId, role]);
  const ranking = useMemo(() => durability && selectDurabilityRanking(durability, { query, sortBy: metric }), [durability, query, metric]);
  const rows = ranking ? [...ranking.immuneRows, ...ranking.rows] : [];
  const variants = rows.length > 1 && rows.every(row => row.spiritId === rows[0].spiritId);
  const basis = ranking && [
    !variants && ranking.template.label,
    attackType && multiplierSummary(attackType, multipliers, bins).replace(attackType + "系 · ", ""),
  ].filter(Boolean).join(" · ");
  const topScore = ranking?.rows[0]?.durability.display[metric];
  useEffect(() => {
    if (more) return;
    setAnchor("");
    const timer = setTimeout(() => {
      const id = focus != null ? "speed-tier-" + focus : "ranking-top";
      if (process.env.TARO_ENV === "h5") {
        const target = document.getElementById(id);
        const scroll = target?.closest(".ranking-sheet__scroll");
        if (target && scroll) scroll.scrollTop += target.getBoundingClientRect().top - scroll.getBoundingClientRect().top;
      } else setAnchor(id);
    }, 60);
    return () => clearTimeout(timer);
  }, [focus, query, queryMode, profiles, jump, more, attackType, multipliers, templateId, role, metric]);
  const toggle = (value, selected, setter) => setter(selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value]);
  const portrait = (spirit) => petImages[spirit.id] ?? spirit.imageUrl ?? spirit.asset?.localUrl;
  const total = speed ? groups.length : ranking.counts.visible;
  const reset = () => { setQueries({}); setQueryMode("actual"); setLimit(60); setJump(null); setAttackType(""); setMultipliers(bins); setRole("all"); setTemplateId("standard-hp-v1"); if (speed) pickProfiles([...SPEED_DEFAULT_PROFILES]); };

  function openDetail(row) {
    setLastOpened(row);
    setDetail(row);
  }
  return <View className="ranking-sheet" role="dialog" aria-modal="true" aria-label={speed ? "速度线排行" : "耐久排行"}>
    <View className="ranking-sheet__heading">
      <Text>{detail ? "榜单配置详情" : speed ? "速度线排行" : "耐久排行"}</Text>
      <View className="ranking-inline">
        {speed && !detail && !more && onTrial ? <Button onClick={() => onTrial(locateSpeed, snapshot)} aria-label="速度档位试算">查档位</Button> : null}
        <Button className={detail || more ? "" : "ranking-x"} aria-label={detail || more ? "返回" : "关闭"}
          onClick={() => detail ? setDetail(null) : more ? setMore(false) : onClose()}>{detail || more ? "返回" : "×"}</Button>
      </View>
    </View>
    <View className="ranking-panel">
    {detail && <ScrollView scrollY className="ranking-sheet__scroll ranking-inspect"><View className="ranking-detail">
      {portrait(detail.spirit) ? <SeasonAssetImage className="ranking-detail__image" src={portrait(detail.spirit)} /> : null}
      <Text className="ranking-detail__name">{detail.spirit.fullName} · {detail.level ?? 60} 级</Text><Text>{detail.spirit.types?.join(" · ")}</Text>
      {speed ? <Text>速度 {detail.speed} · {detail.qualifier}</Text> : <>
        <Text>{STANDARD_DURABILITY_TEMPLATES[templateId].label} · HP／双防个体 60</Text>
        <Text>HP {detail.panelStats.hp} · 物防 {detail.panelStats.physicalDefense} · 魔防 {detail.panelStats.magicalDefense}</Text>
        {Object.entries(RANKING_METRIC_LABELS).map(([key, label]) => <Text key={key}>{label}：{(detail.baseDurability ?? detail.durability).display[key].toLocaleString()} {attackType ? `→ ${detail.multiplier === 0 ? "属性免疫" : detail.durability.display[key].toLocaleString()}` : ""}</Text>)}
        {attackType ? <Text>{attackType}系 ×{detail.multiplier} · 基础耐久 ÷ 倍率</Text> : null}
      </>}
      <Text className="ranking-note">只读查看，不会覆盖计算参数或队伍配置。</Text>
    </View></ScrollView>}
    {more ? <ScrollView scrollY className="ranking-sheet__scroll"><View className="ranking-more">
      <Text className="ranking-detail__name">更多筛选</Text>
        <Text>承受属性</Text>{attributes}
        <Text>统一耐久模板</Text><Choice label="耐久榜模板" value={templateId} onChange={setTemplateId} options={Object.values(STANDARD_DURABILITY_TEMPLATES).map((template) => [template.id, template.label])} />
        <Text>形态范围</Text><Choice label="形态筛选" value={role} onChange={setRole} options={[["all", "最终形态 + 首领"], ["final", "仅最终形态"], ["boss", "仅首领"]]} />
        {attackType ? <View className="ranking-inline"><Button onClick={() => setMultipliers(bins.filter((value) => value < 1))}>选抵抗</Button><Button onClick={() => setMultipliers(bins.filter((value) => value > 1))}>选弱点</Button></View> : null}
      <Text className="ranking-note">按各自等级计算，不计特性、天气和技能效果</Text>
      <Button className="ranking-done" onClick={() => setMore(false)}>完成筛选 · {total} 项</Button>
    </View></ScrollView> : <View className={"ranking-list" + (variants ? " is-comparison" : "") + (detail ? " ranking-covered" : "")} aria-hidden={Boolean(detail)}>
      {speed && <View className="ranking-speed-guide">
        <View className="ranking-query-modes">{[["actual", "实战速度"], ["base", "种族速度"], ["text", "名称 / 图鉴"]].map(([id, label]) =>
          <Button key={id} aria-pressed={queryMode === id} className={queryMode === id ? "is-active" : ""}
            onClick={() => { setQueryMode(id); setLimit(60); setJump(null); }}>{label}</Button>)}</View>
      </View>}
      <View className="ranking-toolbar">
        <View className="ranking-search">
          {speed && queryMode !== "text" ? !!query && <Text className="ranking-prefix">{inputLabel}</Text>
            : <View aria-hidden="true" className="ranking-lens" />}
          <Input aria-label={inputLabel} placeholderClass="ranking-placeholder" placeholder={searchHint} value={query} onInput={event => {
            setQuery(event.detail?.value ?? event.target.value); setLimit(60); setJump(null);
          }} />
          {!!query && <Button aria-label="清空搜索" onClick={() => { setQuery(""); setLimit(60); setJump(null); }}>×</Button>}
        </View>
        {speed ? <Button className="ranking-filter is-speed" aria-label="速度口径" aria-expanded={pickOpen} onClick={() => setPickOpen(!pickOpen)}>
          <Tune />{profileName}</Button>
          : <Button className="ranking-filter" onClick={() => setMore(true)}><Tune />筛选</Button>}
      </View>
      {speed && <View className="ranking-summary">
        <Text>{search.invalid ? "请输入非负整数速度值" : search.kind === "base" && search.value !== null
          ? "种族速度 " + search.value + " · 按实速排列"
          : queryMode === "text" && search.value !== null ? "图鉴号 " + search.value + " · " + total + " 档"
          : profileName + " · " + (queryMode === "text" && query ? "匹配" : "全榜") + " " + groups.reduce((n, g) => n + g.targets.length, 0) + " 个配置"}</Text>
        <Button aria-label="重置" onClick={reset}>↺ 重置</Button>
      </View>}
      {reference && !pickOpen && <View className="ranking-reference" role="status"
        aria-label={"比 " + reference.value + " 快 " + reference.faster + " · 同速 " + reference.equal + " · 慢 " + reference.slower + " 个配置"}>
        {[["更快", reference.faster, prev], ["同速", reference.equal, null], ["更慢", reference.slower, next]].map(([label, n, neighbor], i) =>
          <Button key={label} className={i === 0 ? "is-faster" : ""} disabled={i !== 1 && !neighbor}
            aria-label={label + " " + n + "，" + (i === 1 ? "定位基准 " + reference.value : neighbor ? "定位速度 " + neighbor.speed : "无配置")}
            onClick={() => setJump(neighbor ? { speed: neighbor.speed } : {})}>
            <Text>{label}</Text><Text className="ranking-count-value">{n}</Text>
          </Button>)}
      </View>}
      {!speed && attackType ? <View className="ranking-multipliers"><Check mixed={multipliers.length > 0 && multipliers.length < bins.length} checked={multipliers.length === bins.length} onClick={() => setMultipliers(multipliers.length === bins.length ? [] : bins)}>全选</Check>{bins.map((value) => <Check key={value} tone={multiplierTone(value)} checked={multipliers.includes(value)} onClick={() => toggle(value, multipliers, setMultipliers)}>×{value}</Check>)}</View> : null}
      {!speed ? <View className="ranking-metrics">{Object.entries(RANKING_METRIC_LABELS).map(([id, label]) => <Button key={id} aria-pressed={metric === id} className={metric === id ? "is-active" : ""} onClick={() => setMetric(id)}>{label}</Button>)}</View> : null}
      {speed ? pickOpen && <View className="ranking-profile-pills" aria-label="速度口径">
        {Object.entries({ ...SPEED_TARGET_PROFILES, special: { label: "特殊口径" } }).map(([id, profile]) => {
          const checked = profiles.includes(id);
          return <Button key={id} role="checkbox" aria-checked={checked} disabled={checked && profiles.length === 1}
            className={`ranking-profile-pill is-${id}${checked ? " is-checked" : ""}`}
            onClick={() => {
              if (checked && profiles.length === 1) return;
              pickProfiles(checked ? profiles.filter((item) => item !== id) : [...profiles, id]);
            }}>
            <Text className="ranking-profile-pill__letter" aria-hidden="true">{SPEED_PROFILE_LETTERS[id]}</Text>
            {profile.label}
          </Button>;
        })}
      </View> : <View className="ranking-summary">
        <View className="ranking-condition">
          {basis && <Text>{basis} · </Text>}
          {attributes}
        </View>
        <Button aria-label="重置" onClick={reset}>↺ 重置</Button>
      </View>}
      {!speed && variants && <View className="ranking-identity">
        {portrait(rows[0].spirit) && <SeasonAssetImage className="ranking-avatar" src={portrait(rows[0].spirit)} mode="aspectFit" />}
        <View><Text>{rows[0].spirit.fullName}</Text><Text className="ranking-note">{rows[0].spirit.types?.join(" · ")} · {total} 个等级</Text></View>
        <Text className="ranking-template">{ranking.template.label} · HP / 双防 60</Text>
      </View>}
      {!speed && total > 0 && <View className={"ranking-columns" + (variants ? " ranking-variants" : "")}>
        <Text className="ranking-rank">{role === "all" && (!attackType || multipliers.length === bins.length) ? "全榜名次" : "筛选名次"}</Text>
        <Text>{variants ? "等级" : "精灵 / 等级"}</Text>
        <Text className="ranking-hp">HP</Text>
        <Text className="ranking-score">{attackType ? "有效" : ""}{RANKING_METRIC_LABELS[metric]} ↓</Text>
      </View>}
      {speed && <View className="ranking-section">
        <Text>{reference ? "相邻速度" : "速度档位"}</Text>
        <Button aria-label={iconOnly ? "显示精灵文字" : "隐藏精灵文字"} aria-pressed={iconOnly}
          onClick={() => setIconOnly(!iconOnly)}>{iconOnly ? "⊞  图标模式" : "☷  名单模式"}  ⌄</Button>
      </View>}
      <ScrollView scrollY scrollIntoView={anchor} className={"ranking-sheet__scroll" + (speed ? " ranking-speeds" : "")}>
        <View id="ranking-top" />
        {speed ? <>
          {preview && adjacent(displayedGroups[position - 2], "上一档")}
          <View className="ranking-tiers">
            {visibleGroups.map(group => <SpeedTier key={group.speed} group={group} baseline={reference?.value}
              preview={preview} iconOnly={iconOnly} badges={!profile} portrait={portrait} lastOpened={lastOpened}
              inspect={openDetail} showNames={speed => { setIconOnly(false); setJump({ speed, all: !preview }); }} />)}
          </View>
          {preview && adjacent(displayedGroups[position + 2], "下一档")}
        </> : rows.slice(0, limit).map(row => {
          const immune = row.multiplier === 0;
          const score = row.durability.display[metric];
          return <Button key={row.id} className={"ranking-row" + (variants ? " ranking-variants" : "") + (row === lastOpened ? " is-last-opened" : "")}
            onClick={() => openDetail(row)}>
            <Text className="ranking-row__rank">{immune ? "免疫" : row.filteredRank[metric]}</Text>
            {variants ? <Text className="ranking-level">{row.level} 级</Text> : <View className="ranking-pet">
              {portrait(row.spirit) && <SeasonAssetImage className="ranking-avatar" src={portrait(row.spirit)} mode="aspectFit" />}
              <View className="ranking-row__name">
                <Text>{row.spirit.fullName}</Text>
                <Text className="ranking-note">{row.level} 级 · {row.spirit.types?.join(" · ")}</Text>
              </View>
            </View>}
            <Text>{row.panelStats.hp}</Text>
            <View className="ranking-row__score">
              <Text>{immune ? "—" : score.toLocaleString()}</Text>
              {variants && !immune && topScore > 0 && <View className="ranking-track">
                <View className="ranking-fill" style={{ width: (100 * score / topScore).toFixed(1) + "%" }} />
              </View>}
              {attackType && <Text className={"ranking-note ranking-tone--" + multiplierTone(row.multiplier)}>{attackType} ×{row.multiplier}</Text>}
            </View>
            {variants && <Text className="ranking-chevron" aria-hidden="true">›</Text>}
          </Button>;
        })}
        {total === 0 ? <View className="ranking-empty"><Text>{attackType && multipliers.length === 0 ? "尚未勾选倍率" : "没有符合当前条件的结果"}</Text><Button onClick={reset}>重置筛选</Button></View> : null}
        {(!speed || !reference) && (speed ? groups.length : rows.length) > limit ? <Button className="ranking-load" onClick={() => setLimit(limit + 60)}>继续显示</Button> : null}
        {variants && <View className="ranking-footer">不计特性、天气和技能效果</View>}
      </ScrollView>
      {!speed && !variants && <View className="ranking-footer">搜索不改名次 · 不计特性、天气和技能效果</View>}
    </View>}
    </View>
  </View>;
}
