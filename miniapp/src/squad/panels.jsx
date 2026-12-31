import { useMemo, useState } from "react";
import { Button, Input, Picker, Text, View } from "@tarojs/components";
import ElementIcon from "../components/ElementIcon.jsx";
import SeasonAssetImage from "../components/SeasonAssetImage.jsx";
import { getNature, NATURES, STAT_LABELS } from "../shared/domain/natures.js";
import { getBossBloodlineConflicts, getSkillChoices } from "../shared/domain/skill-loadout.js";
import { getSnapshotIndexes } from "../shared/domain/snapshot-indexes.js";
import { isSpiritSearchOnly } from "../shared/domain/spirit-discovery.js";
import { ELEMENT_TYPES } from "../shared/domain/type-chart.js";
import { compare, createDex, filterDex, idOf, report, setMove, toggleIv } from "./model.js";
import { BATTLE_ROLES, teamPanel, teamRole } from "./team-roles.js";

const stats = ["hp", "physicalAttack", "magicalAttack", "speed", "physicalDefense", "magicalDefense"];
const bloods = ["normal","grass","fire","water","light","ground","ice","dragon","electric",
  "poison","bug","martial","wing","moe","ghost","evil","machine","phantom","boss","exotic"];
const categories = { physical: "物攻", magical: "魔攻", dual: "双攻", status: "状态", defense: "防御" };
const natureName = n => n.upStat ? n.name + "　" + STAT_LABELS[n.upStat] + "↑ " + STAT_LABELS[n.downStat] + "↓" : n.name;
const list = values => values.join("、") || "—";
const pageSize = 12;

export function Portrait({ spirit, petImages }) {
  const src = petImages?.[spirit?.id] || spirit?.imageUrl || spirit?.asset?.localUrl;
  const [failed, setFailed] = useState("");
  return src && src !== failed
    ? <SeasonAssetImage src={src} mode="aspectFit" className="sq-image" onError={() => setFailed(src)} />
    : <View className="sq-image sq-fallback">{spirit?.types?.[0] || "?"}</View>;
}

function SortType({ type }) {
  return <View className="sq-type"><ElementIcon type={type} className="sq-icon" />{type}</View>;
}

function Choice({ label, options, index, onPick, children }) {
  return <Picker mode="selector" aria-label={label} range={options} value={Math.max(0, index)}
    onChange={e => onPick(Number(e.detail.value))}>
    <View className="sq-choice"><Text className="sq-cut">{children || options[index]}</Text><Text>⌄</Text></View>
  </Picker>;
}

const pools = ["全部", "首领", "终阶", "本季新增", "已配置"];
function TypeFilter({ label, empty, types = ELEMENT_TYPES, value, onPick }) {
  return <View className="sq-fit"><Choice label={label} options={[empty, ...types]} index={types.indexOf(value) + 1}
    onPick={i => onPick(types[i - 1] || "")}>
    {value ? (label === "抗性筛选" ? "抗" : "") + value : empty}
  </Choice></View>;
}

export function SearchList({ ctx, query, setQuery, team, onPick, shortlist, candidates = [], onStar }) {
  const { text, type, secondary, resist, page, pool = "全部" } = query;
  const dex = useMemo(() => createDex(ctx.snapshot), [ctx.snapshot]);
  const matches = useMemo(() => filterDex(ctx, dex, query, candidates), [ctx, dex, query, candidates]);
  const pages = Math.max(1, Math.ceil(matches.length / pageSize));
  const current = Math.min(page, pages - 1);
  const choose = patch => setQuery({ ...query, page: 0, ...patch });
  const showStars = pool === "候选";
  const filled = team.members.map(m => m?.spiritId);
  const pageRows = matches.slice(current * pageSize, (current + 1) * pageSize);
  return <>
    <View className="sq-row sq-search">
      <Input className="sq-field sq-fit" value={text} aria-label="搜索精灵" placeholder="精灵、特性、可学技能"
        confirmType="search" onInput={e => choose({ text: e.detail?.value ?? e.target?.value ?? "" })} />
      {!!text && <Button className="sq-btn" onClick={() => choose({ text: "" })}>清除</Button>}
      {onStar && <Button className={"sq-btn sq-favorites" + (showStars ? " sq-on" : "")} aria-label="我的候选"
        aria-pressed={showStars} onClick={() => choose({ pool: showStars ? "全部" : "候选" })}>
        ★ 候选 {candidates.length}
      </Button>}
    </View>
    <View className="sq-row sq-filters">
      <TypeFilter label="筛选属性" empty="属性" value={type}
        onPick={value => choose({ type: value, secondary: value && secondary !== value ? secondary : "" })} />
      {type ? <TypeFilter label="第二属性" empty="第二属性" types={ELEMENT_TYPES.filter(t => t !== type)}
        value={secondary} onPick={value => choose({ secondary: value })} /> : null}
      <TypeFilter label="抗性筛选" empty="抗性" value={resist} onPick={value => choose({ resist: value })} />
      <View className="sq-fit">
        <Choice label="图鉴分类" options={pools} index={pools.indexOf(pool)}
          onPick={i => choose({ pool: pools[i] })}>{showStars ? "候选" : pool}</Choice>
      </View>
    </View>
    {(shortlist?.readOnly || shortlist?.temporary) && <Text className="sq-bad" role="status">
      {shortlist.readOnly ? "原候选未覆盖，修改仅本页有效" : "候选未保存，仅本页有效"}
    </Text>}
    {pages > 1 ? <View className="sq-paging">
      <Button className="sq-btn" disabled={!current} onClick={() => choose({ page: current - 1 })}>上一页</Button>
      <Choice label="图鉴页码" options={Array.from({ length: pages }, (_, i) => i + 1 + " / " + pages)}
        index={current} onPick={i => choose({ page: i })}>{current + 1} / {pages} · {matches.length} 只</Choice>
      <Button className="sq-btn" disabled={current + 1 === pages} onClick={() => choose({ page: current + 1 })}>下一页</Button>
    </View> : matches.length > 0 && <Text className="sq-secondary sq-count">共 {matches.length} 只</Text>}
    <View className="sq-grid">
      {pageRows.map(({ spirit: s, matched, multiplier }) => {
        const slot = filled.indexOf(s.id);
        const picked = slot >= 0, starred = candidates.includes(s.id), pending = isSpiritSearchOnly(s);
        return <View key={s.id} className={"sq-dex-item" + (picked ? " sq-taken" : "") + (onStar ? " sq-markable" : "")}>
          <Button className="sq-pet" disabled={picked || pending} aria-label={"选择" + s.fullName}
            onClick={() => onPick(s.id)}>
            <Portrait spirit={s} petImages={ctx.petImages} />
            <Text className="sq-full-name">{s.fullName}</Text>
            <Text className="sq-secondary">{pending ? "数据待确认" : list(s.types ?? [])}
              {resist ? " ×" + multiplier : ""}</Text>
            {matched.map(name => <Text className="sq-found" key={name}>{name}</Text>)}
          </Button>
          {picked ? <Text className="sq-place">{slot + 1}位</Text> : !pending && onStar &&
            <Button className={"sq-star" + (starred ? " sq-starred" : "")}
              aria-label={(starred ? "移出候选 " : "加入候选 ") + s.fullName}
              aria-pressed={starred} onClick={() => onStar(s.id)}>{starred ? "★" : "☆"}</Button>}
        </View>;
      })}
    </View>
    {!matches.length && <View className="sq-empty">
      <Text>{showStars && !candidates.length ? "暂无队外候选" : "没有匹配的精灵"}</Text>
      <Button className="sq-btn" onClick={() => choose({ text: "", type: "", secondary: "", resist: "", pool: "全部" })}>
        {showStars && !candidates.length ? "去图鉴点星标" : "清除筛选"}</Button>
    </View>}
  </>;
}

export function Editor({ snapshot, member, spirit, change, attempt, browse, train }) {
  const panel = teamPanel(spirit, member);
  const n = getNature(member.natureId);
  const roles = Object.keys(BATTLE_ROLES);
  const choices = useMemo(() => getSkillChoices(snapshot, spirit.id)
    .filter(s => s.learnable || member.skills.four.some(entry => idOf(entry) === s.id)),
  [snapshot, spirit.id, member.skills.four]);
  const conflict = getBossBloodlineConflicts(snapshot, member);
  const equipped = choices.filter(s => member.skills.four.some(entry => idOf(entry) === s.id));
  const inferred = teamRole(member, equipped.filter(s => ["physical", "magical", "dual"].includes(s.category))).inferred;
  const moveLabel = skill => [skill.name, skill.type, categories[skill.category], skill.rankedBanned ? "排位禁用" : skill.bloodlineSkill ? "血脉" : ""].filter(Boolean).join(" · ");
  const count = stats.filter(k => member.displayIvs[k] > 0).length;
  return <View className="sq-card">
    <View className="sq-row">
      <View className="sq-fit">
        <Text className="sq-strong">{spirit.fullName}</Text>
        <View className="sq-types">{spirit.types?.map(t => <SortType type={t} key={t} />)}</View>
      </View>
      {train && <Button className="sq-btn" onClick={train}>培养</Button>}
      <Button className="sq-btn sq-on" onClick={browse}>换人</Button>
    </View>
    <View className="sq-settings">
      <Choice label="性格" options={NATURES.map(natureName)} index={NATURES.indexOf(n)}
        onPick={i => change({ ...member, natureId: NATURES[i].id })} />
      <Choice label="血脉" options={[...ELEMENT_TYPES, "首领", "奇异"].map(v => v + "血脉")} index={bloods.indexOf(member.bloodlineType)}
        onPick={i => change({ ...member, bloodlineType: bloods[i] })} />
    </View>
    <View className="sq-row">
      <View className="sq-fit">
        <Text className="sq-secondary">{member.ivsPending ? "请确认个体" :
          (count > 3 ? "试算个体 " : "个体已选 ") + count + " 项"} · 60 级</Text>
        {count > 3 && <View className="sq-limit">培养和阵容码最多 3 项</View>}
      </View>
      <Choice label="定位" options={[inferred ? "自动 · " + BATTLE_ROLES[inferred] : "自动定位", ...Object.values(BATTLE_ROLES)]} index={roles.indexOf(member.battleRole) + 1}
        onPick={i => change({ ...member, battleRole: roles[i - 1] })} />
    </View>
    <View className="sq-grid">
      {stats.map(k => <Button key={k} className={"sq-stat" + (member.displayIvs[k] ? " sq-on" : "")}
        aria-label={"个体" + STAT_LABELS[k]} aria-pressed={!!member.displayIvs[k]} onClick={() => attempt(() => change(toggleIv(member, k)))}>
        <Text>{STAT_LABELS[k]}{n.upStat === k ? "↑" : n.downStat === k ? "↓" : ""}</Text>
        <Text className="sq-value">{panel?.[k] ?? "—"}</Text>
      </Button>)}
    </View>
    <View className="sq-moves">
      {member.skills.four.map((entry, i) => {
        const skill = choices.find(s => s.id === idOf(entry));
        const known = skill && categories[skill.category];
        return <Choice key={i} label={"技能" + (i + 1)} index={choices.indexOf(skill) + 1}
          options={["清空技能", ...choices.map(moveLabel)]}
          onPick={pos => attempt(() => change(setMove(snapshot, member, i, choices[pos-1]?.id ?? null)))}>
          <Text className="sq-move">{skill?.name || (entry ? "技能待核" : "＋ 技能 " + (i + 1))}</Text>
          {skill && <Text className={"sq-sub" + (skill.rankedBanned ? " sq-bad" : "")}>
            {skill.rankedBanned ? "排位禁用" : [skill.type, known, skill.basePower || ""].filter(Boolean).join(" · ")}
          </Text>}
        </Choice>;
      })}
    </View>
    {!!conflict.length && <Text className="sq-bad">首领不能携带{list(conflict.map(s => s.name))}</Text>}
  </View>;
}

export function Candidate({ snapshot, team, next, petImages, wish, starred }) {
  const current = team.members[team.slot];
  const result = useMemo(() => compare(snapshot, team, next, wish), [snapshot, team, next, wish]);
  const { spirits, skills } = getSnapshotIndexes(snapshot);
  const panels = [current, next].map(m => teamPanel(spirits[m.spiritId], m));
  const zero = result.defense.filter(r => r.from[1] > 0 && !r.to[1]);
  const changes = rows => rows.map(r => r.type + " " + r.from[1] + "→" + r.to[1]).join("、") || "无";
  return <View className="sq-card">
    <View className="sq-pair">
      {[current, next].map((m, i) => {
        const s = spirits[m.spiritId];
        return <View className="sq-person" key={i}>
          <Text className="sq-secondary">{i ? (starred ? "★ 已收藏" : "☆ 未收藏") : "当前"}</Text>
          <Portrait spirit={s} petImages={petImages} />
          <Text className="sq-strong">{s?.fullName ?? "数据待更新"}</Text>
          <Text>{list(s?.types ?? [])} · {getNature(m.natureId).name}</Text>
          <View className="sq-move-list">{m.skills.four.map((entry, slot) => entry &&
            <Text className="sq-secondary" key={slot}>{skills[idOf(entry)]?.name ?? "技能待核"}</Text>)}</View>
        </View>;
      })}
    </View>
    {team.members.some((m, i) => i !== team.slot && m?.spiritId === next.spiritId) &&
      <Text className="sq-bad">队内已有相同形态</Text>}
    <View className="sq-compare-summary">
      <Text className="sq-strong">防守抗性 · 含免疫</Text>
      <Text className={zero.length ? "sq-bad" : "sq-secondary"}>归零　{changes(zero)}</Text>
      <Text>增加　{changes(result.defense.filter(r => r.from[1] < r.to[1]))}</Text>
      <Text>减少　{changes(result.defense.filter(r => r.to[1] > 0 && r.from[1] > r.to[1]))}</Text>
      <Text className="sq-strong">全队克制面{wish ? " · 含愿力冲击" : ""}</Text>
      <Text className={result.gained.length ? "sq-good" : ""}>进攻新增　{list(result.gained)}</Text>
      <Text className={result.lost.length ? "sq-bad" : ""}>进攻失去　{list(result.lost)}</Text>
    </View>
    <View className="sq-grid">
      {stats.map(k => <View className="sq-diff" key={k}><Text className="sq-secondary">{STAT_LABELS[k]}</Text>
        <Text>{panels[0]?.[k] ?? "—"} → {panels[1]?.[k] ?? "—"}</Text></View>)}
    </View>
    {result.health && <Text>集中弱点　缓解 {list(result.health.improved)}　加重 {list(result.health.worsened)}</Text>}
    <View className="sq-table sq-secondary"><Text className="sq-table-label">受击属性</Text><Text>弱点人数</Text><Text>抗性人数</Text></View>
    {result.defense.map(row => <View className="sq-table" key={row.type}>
      <SortType type={row.type} />
      {[0,1].map(k => <Text key={k} className={row.from[k] === row.to[k] ? "" :
        (row.to[k] > row.from[k]) === (k === 1) ? "sq-good" : "sq-bad"}>{row.from[k]} → {row.to[k]}</Text>)}
    </View>)}
    {!result.defense.length && <Text className="sq-secondary">防守面不变</Text>}
  </View>;
}

export function Analysis({ snapshot, team, onSelect, onBrowse, candidateCount, analysis, setAnalysis }) {
  const { mode, expanded, wish = false } = analysis;
  const { riskRows, rows, offense, health, configuredCount } = useMemo(
    () => report(snapshot, team.members, wish), [snapshot, team.members, wish]);
  const weak = mode === "弱点" ? riskRows : rows;
  const exposed = riskRows.filter(r => !r.resistanceCount && !r.immunityCount);
  const blind = offense.filter(r => !r.hits.length);
  const names = entries => list(entries.map(e => e.name));
  const speeds = health.slots.filter(s => s.speed != null).sort((a,b) => b.speed - a.speed);
  if (!configuredCount) return <Button className="sq-btn sq-primary" onClick={() => onSelect(0)}>＋ 添加队员</Button>;
  return <View className="sq-card">
    <View className="sq-row">
      {["弱点","防守","进攻","能力"].map(v => <Button className={"sq-btn sq-fit" + (v === mode ? " sq-on" : "")}
        key={v} onClick={() => setAnalysis({ mode: v, expanded: "", wish })}>{v}</Button>)}
    </View>
    <View className="sq-row">
      <Button className="sq-btn sq-fit" onClick={() => onBrowse()}>换人候选 · {candidateCount}</Button>
      {mode === "进攻" && <Button className={"sq-btn" + (wish ? " sq-on" : "")} aria-pressed={wish}
        aria-label="计入愿力冲击" onClick={() => setAnalysis({ ...analysis, wish: !wish })}>
        {wish ? "✓ " : "＋ "}愿力冲击
      </Button>}
    </View>
    {mode === "能力" ? <>
      <Text className="sq-strong">速度顺序 · 60 级</Text>
      {speeds.map(s => <Button className="sq-table sq-line" key={s.index} onClick={() => onSelect(s.index)}>
        <Text className="sq-table-label">{s.spirit.fullName}</Text>
        <Text className="sq-secondary">{BATTLE_ROLES[s.role] ?? "未定位"}</Text>
        <Text className="sq-value">{s.speed}</Text>
      </Button>)}
      {health.slots.filter(s => s.spirit && s.speed == null).map(s =>
        <Button key={s.index} className="sq-btn" onClick={() => onSelect(s.index)}>{s.spirit.fullName} · 面板待核</Button>)}
      {health.slots.filter(s => s.spirit && (s.problem || s.roleConflict || s.duplicateOf != null)).map(s =>
        <Button className="sq-warning" key={s.index} onClick={() => onSelect(s.index)}>
          {s.index + 1} 位　{s.spirit.fullName} · {s.duplicateOf != null ? "重复形态" : s.roleConflict ? "定位与配招不符" :
            ({ bloodline: "血脉冲突", moves: "配招未满", banned: "排位禁用", unknown: "技能待核" })[s.problem] || "待核对"}
        </Button>)}
    </> : mode === "进攻" ? <>
      <Text className="sq-strong">{wish ? "计入愿力后克制" : "已带技能克制"} {offense.length - blind.length}/{offense.length} 系</Text>
      <Text className="sq-secondary">盲区　{list(blind.map(e => e.type))}</Text>
      {offense.filter(r => r.hits.length).map(r => <View className="sq-attack" key={r.type}>
        <SortType type={r.type} /><View className="sq-fit">
          {r.hits.map(hit => <Button className="sq-hit" key={hit.slot} onClick={() => onSelect(hit.slot)}
            aria-label={"编辑" + hit.name + "的" + hit.skillName}>
            <Text className="sq-fit">{hit.name} · {hit.skillName}{hit.sourceKind === "wish-power" ? "（血脉）" : ""}</Text>
            <Text className="sq-good">×{hit.multiplier}</Text>
          </Button>)}
        </View>
      </View>)}
    </> : <>
      {mode === "弱点" && !!exposed.length && <View className="sq-uncovered">
        <Text className="sq-bad">无人抵抗</Text>
        {exposed.map(row => <Button key={row.type} className="sq-btn" aria-label={"抗" + row.type + "候选"}
          onClick={() => onBrowse(row.type, row.weakMembers[0].slotIndex)}><SortType type={row.type} />补抗</Button>)}
      </View>}
      {mode === "弱点" && health.risks?.filter(r => r.answer).map(r => <View className="sq-row" key={r.type}>
        <Text className="sq-fit sq-bad">{r.type}系 · {r.weak.length} 只被克制，仅{r.answer.name}可抵抗</Text>
        <Button className="sq-btn" onClick={() => onBrowse(r.type, r.weak[0].slotIndex)}>抗{r.type}候选</Button>
      </View>)}
      <View className="sq-table sq-secondary"><Text className="sq-table-label">受击属性</Text><Text>弱点人数</Text><Text>抗性人数</Text></View>
      {weak.map(row => <View key={row.type}>
        <Button className="sq-table sq-line" aria-label={row.type + "系详情"}
          onClick={() => setAnalysis({ ...analysis, expanded: expanded === row.type ? "" : row.type })}>
          <SortType type={row.type} />
          <Text className={row.weakCount ? "sq-bad" : ""}>{row.weakCount}</Text>
          <Text className={row.resistanceCount || row.immunityCount ? "sq-good" : row.weakCount ? "sq-bad" : "sq-secondary"}>{row.resistanceCount + row.immunityCount}
            <Text className="sq-expand">{row.type === expanded ? "⌃" : "⌄"}</Text></Text>
        </Button>
        {row.type === expanded && <View className="sq-details">
          <Text>弱点　{list(row.weakMembers.map(m => m.name + " ×" + m.multiplier))}</Text>
          <Text>抵抗　{names(row.resistantMembers)}</Text>
          {!!row.immuneMembers.length && <Text>免疫　{names(row.immuneMembers)}</Text>}
          {!!row.weakMembers.length && <Button className="sq-btn" onClick={() => onBrowse(row.type, row.weakMembers[0].slotIndex)}>
            查抵抗{row.type}系的精灵</Button>}
        </View>}
      </View>)}
      {!weak.length && <Text className="sq-secondary">当前成员无属性弱点</Text>}
    </>}
  </View>;
}
