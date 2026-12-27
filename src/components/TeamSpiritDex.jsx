import { CaretLeft, CaretRight, Info, MagnifyingGlass, Star, X } from "@phosphor-icons/react";
import { useMemo, useRef, useState } from "react";
import { getElementToneStyle } from "../domain/element-colors.js";
import { canRecommendSpirit } from "../domain/spirit-discovery.js";
import { getNature, QUICK_STATS, STAT_LABELS } from "../domain/natures.js";
import { getSnapshotIndexes } from "../domain/snapshot-indexes.js";
import { getRankedSkillIds } from "../domain/skill-loadout.js";
import { ELEMENT_TYPES, getTypeMultiplier } from "../domain/type-chart.js";
import { teamPanel } from "../features/team-ability/domain/team-roles.js";
import { resolveSpiritFormRole } from "../features/team-ability/domain/spirit-form-role.js";
import { useMediaQuery } from "../hooks/useMediaQuery.js";
import { useToolLocale } from "../i18n/useToolLocale.js";
import { localizeGlobalSkill, localizeGlobalSpirit } from "../runtime/global-entity-localization.js";
import { useRuntime } from "../runtime/RuntimeContext.jsx";
import { pvpSource } from "../state/pvp-defaults.js";
import { teamMemberForPick } from "../state/team-presets.js";
import { SpiritImage } from "./SpiritImage.jsx";
import { ElementIcon } from "./ElementIcon.jsx";
import { isCandidate } from "../hooks/useTeamCandidates.js";
import { TeamCandidateChoice } from "./TeamCandidateChoice.jsx";
import "./TeamSpiritDex.css";

const byNumber = new Intl.Collator("zh-CN", { numeric: true });
const sorts = { speed: "速度", physicalAttack: "物攻", magicalAttack: "魔攻", hp: "生命",
  physicalDefense: "物防", magicalDefense: "魔防", physical: "物理耐久", magical: "魔法耐久", combined: "综合耐久" };
const sources = { personal: "个人配置", preset: "常用配置", card: "图鉴预设", trial: "通用试配",
  variant: "同种试配", bossTrial: "首领试配" };
const emptyFilters = { type: "", secondary: "", group: "all", query: "", sort: "", page: 1, resist: "" };
const noConfiguration = () => null;

function buildModel(snapshot, spirit, personal, global) {
  const member = teamMemberForPick(snapshot, spirit.id, personal, global ? "global" : "cn");
  return { member, panel: teamPanel(spirit, member),
    source: personal ? "personal" : pvpSource(snapshot, spirit) };
}

function DexPreview({ row, model, onSelect, onClose, candidates, slot, previewRef, shortlistOnly }) {
  const { t, typeName } = useToolLocale();
  const { member, panel, source, skills } = model;
  const nature = member.natureId && getNature(member.natureId);
  const name = t(row.fullName);
  const src = row.assetUrl ?? row.asset?.localUrl;
  return <section ref={previewRef} tabIndex={-1} aria-label={t("{name}的配置预览", { name })} className="team-dex__detail"
    style={getElementToneStyle(row.types?.[0])}>
    <div className="team-dex__name">
      {src && <SpiritImage name={name} src={src} alt="" />}
      <div><strong>{name}</strong><small>{[t(row.stage), t(sources[source])].filter(Boolean).join(" · ")}</small></div>
      <button type="button" onClick={onClose} aria-label={t("关闭预览")}><X size={16} /></button>
    </div>
    {row.traitDescription ? <details className="team-dex__trait" key={row.id}>
      <summary>{t(row.traitName || "特性")}</summary>
      <p>{t(row.traitDescription)}</p>
    </details> : row.traitName && <b>{t(row.traitName)}</b>}
    {panel && <>
      <div className="team-dex__nature"><b>{t(nature?.name)}</b>
        {nature?.upStat && <span>{t(STAT_LABELS[nature.upStat])}↑ {t(STAT_LABELS[nature.downStat])}↓</span>}
        <small>{t("60 级面板")}</small>
      </div>
      <div className="team-dex__stats">
        {QUICK_STATS.map(key => <span key={key} data-max={member.displayIvs[key] === 60}>
          {t(STAT_LABELS[key])}<b>{panel[key]}</b>
        </span>)}
      </div>
    </>}
    <div className="team-dex__skills">{skills.map((skill,i) => <div key={i}
      title={skill ? t(skill.description) : undefined}>
      {skill?.type && <ElementIcon size={15} type={skill.type} />}
      <span>{skill ? t(skill.name) : "—"}</span>
      <small>{skill && [typeName(skill.type), Number.isFinite(skill.cost) && t("{cost}费", {cost:skill.cost})].filter(Boolean).join(" · ")}</small>
    </div>)}</div>
    <div className="team-dex__confirm">
      {slot < 0 && <TeamCandidateChoice candidates={candidates} spirit={row} />}
      {!shortlistOnly && <button type="button" onClick={onSelect} disabled={slot >= 0}>
        {slot >= 0 ? t("{index}号位 · 已在队", { index:slot+1 }) : t("选入队伍")}
      </button>}
    </div>
    {candidates?.temporary && <small role="status">{t("候选仅在本页有效")}</small>}
  </section>;
}

function dexOrder(a, b) {
  const left = String(a.dexNo ?? "").trim();
  const right = String(b.dexNo ?? "").trim();
  if (Boolean(left) !== Boolean(right)) return left ? -1 : 1;
  return byNumber.compare(left, right);
}

export function TeamSpiritDex({
  spirits, snapshot, index, members, getConfiguration = noConfiguration, filters, setFilters,
  onSelect, continuous, onContinuousChange, candidates, shortlistOnly = false,
}) {
  const { locale, t, typeName } = useToolLocale();
  const { serverId } = useRuntime();
  const compact = useMediaQuery("(max-width: 719px)");
  const short = useMediaQuery("(max-height: 980px), (max-width: 1130px)");
  const pageSize = compact ? 12 : short ? 18 : 24;
  const { group, type, secondary = "", query = "", sort = "", resist = "" } = filters;
  const [preview, setPreview] = useState(null);
  const previewRef = useRef(null);
  const lastInfo = useRef(null);
  const global = serverId === "global" || snapshot.meta?.serverId === "global";
  const prefs = candidates?.preferences;
  const indexes = useMemo(() => getSnapshotIndexes(snapshot), [snapshot]);
  const displaySkill = id => {
    const skill = indexes.skills[id];
    return global && skill ? localizeGlobalSkill(skill, locale) : skill;
  };
  // Lazily compute panels only for a sort or the currently opened preview.
  const needsPanels = Boolean(sort);
  const builds = useMemo(() => {
    const models = new Map();
    if (needsPanels) for (const spirit of snapshot.spirits.filter(canRecommendSpirit)) {
      models.set(spirit.id, buildModel(snapshot, spirit, getConfiguration(spirit.id), global));
    }
    return models;
  }, [getConfiguration, global, needsPanels, snapshot]);
  const { catalog, groups, types } = useMemo(() => {
    const catalog = spirits.filter(canRecommendSpirit)
      .map(row => global ? localizeGlobalSpirit(row, locale) : row).sort(dexOrder);
    const revision = { spiritFilterRevision: snapshot.meta?.revisions?.spiritFilter };
    const groups = [
      ["all", "全部", () => true],
      ["preset", "常用配置", row => getConfiguration(row.id) ||
        (!global && snapshot.pvpPresets?.[row.id]) || row.previewDefaults?.displayIvs],
      ["final", "终阶", row => resolveSpiritFormRole(row, revision).formRole === "final"],
      ["boss", "首领", row => row.stage === "首领"],
      ["new", "本季新增", row => snapshot.meta?.seasonId && (
        row.introducedSeason === snapshot.meta.seasonId ||
        row.previewIdentity?.catalogId === snapshot.meta.seasonId.toLowerCase() + "-announcement" ||
        (row.changeInfo?.isNew && row.changeInfo.patch?.seasonId === snapshot.meta.seasonId))],
      ["saved", "已收藏", row => row.favoriteState === "manual"],
      ["candidates", "我的候选", row => isCandidate(prefs?.[row.id])],
    ].filter(([key, , match]) => key === "all" || (key === "candidates" && prefs) || catalog.some(match));
    const present = new Set(catalog.flatMap(row => row.types ?? []));
    return { catalog, groups, types: ELEMENT_TYPES.filter(value => present.has(value)) };
  }, [spirits, snapshot, global, locale, getConfiguration, prefs]);
  const active = groups.find(([key]) => key === group) ?? groups[0];
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const searching = terms.length > 0;
  const searchableMoves = useMemo(() => {
    if (!searching) return null;
    const names = new Map(Object.values(indexes.skills).map(skill => [skill.id,
      (global ? localizeGlobalSkill(skill, locale) : skill).name?.toLowerCase()]));
    return new Map(snapshot.spirits.map(row => [row.id,
      getRankedSkillIds(snapshot, row.id).map(id => names.get(id)).join(" ")]));
  }, [global, indexes, locale, searching, snapshot]);
  const resistValue = row => getTypeMultiplier(resist, row.types, snapshot.typeChart);
  const results = catalog.filter(active[2]).filter(row =>
    (!shortlistOnly || !members.some(m => m?.spiritId === row.id)) &&
    (!resist || (row.types?.length && resistValue(row) < 1)) && (!type || row.types?.includes(type)) &&
    (!secondary || row.types?.includes(secondary)) && (!terms.length || terms.every(term =>
      [row.fullName,row.pinyin,row.initials,row.dexNo,row.traitName].join(" ").toLowerCase().includes(term) ||
      searchableMoves.get(row.id)?.includes(term))));
  if (sort) results.sort((a,b) => (builds.get(b.id)?.panel?.[sort] ?? -1) - (builds.get(a.id)?.panel?.[sort] ?? -1));
  const pageCount = Math.max(1, Math.ceil(results.length / pageSize));
  const page = Math.min(filters.page, pageCount);
  const visible = results.slice((page - 1) * pageSize, page * pageSize);
  const detail = visible.find(row => row.id === preview && indexes.spirits[row.id]);
  const model = detail && (builds.get(detail.id) ?? buildModel(snapshot, indexes.spirits[detail.id], getConfiguration(detail.id), global));
  const gridRef = useRef(null);
  const change = patch => {
    if (gridRef.current) gridRef.current.scrollTop = 0;
    setPreview(null);
    setFilters({ ...filters, page: 1, ...patch });
  };
  function closePreview() {
    setPreview(null);
    requestAnimationFrame(() => {
      lastInfo.current?.focus({preventScroll:true});
      lastInfo.current?.closest(".team-dex__card")?.scrollIntoView?.({block:"nearest"});
    });
  }

  return <section className="team-dex" aria-label={t("精灵图鉴")}>
    <div className="team-dex__bar">
      <div className="team-dex__groups" role="group" aria-label={t("按分类筛选")}>
        {groups.map(([key, label]) => <button key={key} type="button" aria-pressed={active[0] === key}
          onClick={() => change({ group: key })}>{t(label)}</button>)}
      </div>
      {onContinuousChange && <label className="team-dex__continuous">
        <input type="checkbox" checked={continuous} onChange={event => onContinuousChange(event.target.checked)} />
        {t("连续添加")}
      </label>}
      <div className="team-dex__pages">
        <span role="status">{t("{count} 只", { count: results.length })}</span>
        <button type="button" aria-label={t("上一页")} disabled={page === 1} onClick={() => change({ page: page - 1 })}>
          <CaretLeft size={16} aria-hidden="true" />
        </button>
        <select aria-label={t("图鉴页码")} value={page} disabled={pageCount === 1}
          onChange={event => change({ page: Number(event.target.value) })}>
          {Array.from({ length: pageCount }, (_, i) => <option key={i} value={i + 1}>{i + 1} / {pageCount}</option>)}
        </select>
        <button type="button" aria-label={t("下一页")} disabled={page === pageCount} onClick={() => change({ page: page + 1 })}>
          <CaretRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
    <div className="team-dex__types" role="group" aria-label={t("按属性筛选")}>
      <button type="button" aria-pressed={!type} onClick={() => change({ type: "", secondary: "" })}>{t("全部属性")}</button>
      {types.map(value => <button type="button" key={value} aria-label={typeName(value)} style={getElementToneStyle(value)}
        aria-pressed={type === value || secondary === value} onClick={() => change({ type: value === type ? "" : value, secondary: "" })}>
        <ElementIcon size={19} type={value} />{typeName(value)}
      </button>)}
    </div>
    <div className="team-dex__tools" data-shortlist={shortlistOnly}>
      <label className="team-dex__search">
        <MagnifyingGlass size={18} aria-hidden="true" />
        <input type="search" value={query} onChange={event => change({ query:event.target.value })}
          placeholder={t("名称、特性、可学技能")} aria-label={t("搜索图鉴")} />
      </label>
      {shortlistOnly && <select aria-label={t("抵抗筛选")} value={resist} onChange={e => change({resist:e.target.value})}>
        <option value="">{t("不限抵抗")}</option>
        {ELEMENT_TYPES.map(value => <option value={value} key={value}>{t("抗{type}系", {type:typeName(value)})}</option>)}
      </select>}
      <select aria-label={t("第二属性")} value={secondary} disabled={!type}
        title={!type ? t("先选一种属性") : t("同时满足两种属性")}
        onChange={e => change({ secondary:e.target.value })}>
        <option value="">{t("第二属性")}</option>
        {types.filter(value => value !== type).map(value => <option key={value} value={value}>{typeName(value)}</option>)}
      </select>
      <select aria-label={t("图鉴排序")} value={sort} onChange={e => change({ sort:e.target.value })}>
        <option value="">{t("图鉴顺序")}</option>
        {Object.entries(sorts).map(([key,label]) => <option key={key} value={key}>{t(label)} ↓</option>)}
      </select>
      <button type="button" onClick={() => change(emptyFilters)}
        disabled={!(query || sort || type || resist || active[0] !== "all")}>{t("清除筛选")}</button>
    </div>
    {visible.length ? <div className="team-dex__body" data-open={!!detail}>
    {detail && <DexPreview row={detail} previewRef={previewRef} candidates={candidates} shortlistOnly={shortlistOnly}
      onClose={closePreview} slot={members.findIndex(m => m?.spiritId === detail.id)}
      onSelect={() => onSelect(detail.id)} model={{ ...model,
        skills: model.member.skills.four.map(value => {
          const id = value?.skillId ?? value?.id ?? value;
          const skill = displaySkill(id);
          return skill && model.source === "bossTrial" && !indexes.learnsets[detail.id]?.skillIds?.includes(id)
            ? { ...skill, name: t(skill.name) + " · " + t("仅试配") } : skill;
        }) }} />}
    <div className="team-dex__grid" ref={gridRef}>
      {visible.map(row => {
        const slot = members.findIndex(member => member?.spiritId === row.id);
        const name = t(row.fullName);
        const variant = name.match(/^(.+?)(（[^（）]+）)$/u);
        const src = row.assetUrl ?? row.asset?.localUrl;
        const score = sort && (builds.get(row.id)?.panel?.[sort]?.toLocaleString(locale) ?? "—");
        const metric = sort && t(sorts[sort]) + " " + score;
        const choice = prefs?.[row.id];
        const toggle = () => candidates.change(row.id, isCandidate(choice) ? "" : "include");
        const candidateLabel = t(isCandidate(choice) ? "移出候选 · {name}" : "加入候选 · {name}",{name});
        return <div className="team-dex__card" key={row.id} data-preview={detail?.id === row.id}
          style={getElementToneStyle(row.types?.[0])}>
          <button type="button" className="team-dex__pick" disabled={slot >= 0} data-picked={shortlistOnly ? isCandidate(choice) : slot >= 0}
          title={[name, t(row.stage), t(row.traitName), metric].filter(Boolean).join(" · ")}
          aria-description={metric || undefined}
          aria-pressed={shortlistOnly ? isCandidate(choice) : undefined}
          aria-label={shortlistOnly ? candidateLabel : t("选入{index}号位 · {name}", { index: index + 1, name })}
          onClick={shortlistOnly ? toggle : () => onSelect(row.id)}>
          {shortlistOnly && <Star className="team-dex__mark" size={17} weight={isCandidate(choice) ? "fill" : "regular"} />}
          {slot >= 0 && <span className="team-dex__slot" aria-label={t("{index}号位 · 已在队", { index: slot + 1 })}>{slot + 1}</span>}
          {src ? <SpiritImage name={name} alt="" src={src} loading="lazy" /> :
            <span className="team-dex__fallback">{name.slice(0, 1)}</span>}
          <strong>{variant ? <>{variant[1]}<small>{variant[2]}</small></> : name}</strong>
          {sort && <span className="team-dex__score">{score}</span>}
          <span className="team-dex__badges">{row.types?.map(value =>
            <span key={value}><ElementIcon size={15} type={value} />{typeName(value)}</span>)}{resist && <b>×{resistValue(row)}</b>}</span>
        </button>
        {indexes.spirits[row.id] && <button type="button" className="team-dex__info"
          aria-label={t("查看{name}详情", { name })} title={t("配置预览")}
          aria-expanded={detail?.id === row.id} onClick={e => {
            if (preview === row.id) return closePreview();
            lastInfo.current = e.currentTarget;
            setPreview(row.id);
            requestAnimationFrame(() => {
              previewRef.current?.focus({preventScroll:true});
              if (previewRef.current) previewRef.current.scrollTop = 0;
              if (gridRef.current?.scrollHeight > gridRef.current?.clientHeight) {
                lastInfo.current?.closest(".team-dex__card")?.scrollIntoView?.({ block:"nearest" });
              }
              previewRef.current?.scrollIntoView?.({ block: compact ? "start" : "nearest" });
            });
          }}><Info size={18} aria-hidden="true" /></button>}
        {!shortlistOnly && slot < 0 && <TeamCandidateChoice candidates={candidates} spirit={row} compact />}
        </div>;
      })}
    </div></div> : <div className="team-dex__empty">
      <span>{t(group === "candidates" && !catalog.some(active[2]) ? "点星标添加候选。" : "没有符合筛选的精灵")}</span>
    </div>}
  </section>;
}
