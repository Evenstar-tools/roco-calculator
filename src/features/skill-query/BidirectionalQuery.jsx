import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, CaretDown, CaretRight, CheckCircle, Eye, EyeSlash, MagnifyingGlass, X } from "@phosphor-icons/react";
import { SkillIcon } from "../../components/SkillIcon.jsx";
import { ElementIcon } from "../../components/ElementIcon.jsx";
import { EntityChangeHint } from "../../components/EntityChangeHint.jsx";
import { categoryNames, skillCostLabel } from "./catalog.js";
import { skillForSpirit } from "../../domain/skill-loadout.js";
import { matchesSource, previewFinalForms, querySpiritFamilies, skillMatchesQuery, spiritSkills } from "./query-model.js";
import SkillQueryEffect from "./SkillQueryEffect.jsx";
import SpiritStatRadar from "./SpiritStatRadar.jsx";
import { useLocale } from "../../i18n/LocaleContext.jsx";
import { localizeAcquisitionMethods } from "./acquisition-text.js";
import { useRuntime } from "../../runtime/RuntimeContext.jsx";
import { publicResourceUrl } from "../../runtime/public-resource-url.js";
import { getTraitIconUrl } from "../../data/trait-icons.js";
import "./bidirectional-query.css";

const SOURCES = [["", "全部来源"], ["default", "自学"], ["技能石", "技能石"], ["血脉", "血脉"]];
const LIBRARY_BATCH_SIZE = 36;
const seasonNumber = skill => Number(skill.introducedSeason?.slice(1)) || 0;
const phoneQuery = "(max-width: 650px)";
const isPhone = () => window.matchMedia?.(phoneQuery).matches ?? false;
function subscribePhone(callback) {
  const media = window.matchMedia?.(phoneQuery);
  media?.addEventListener("change", callback);
  return () => media?.removeEventListener("change", callback);
}

function Portrait({ spirit }) {
  const { t } = useLocale();
  const [failed, setFailed] = useState(false);
  const sourceId = spirit.reference?.sourceId ?? (spirit.id?.startsWith("cn-placeholder:") ? null : spirit.id);
  const url = publicResourceUrl(spirit.asset?.localUrl ?? (sourceId ? `/assets/spirits/${sourceId}.png` : null));
  return failed || !url ? <span className="sq-portrait sq-portrait--empty">{t("暂无图片")}</span> : <img className="sq-portrait" src={url} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

// 家族只决定一起展示哪些形态。收录数和详情始终取当前形态自己的记录。
function FamilyForms({ members, counts, currentId, onOpen }) {
  const { t } = useLocale();
  const first = members.find(member => member.stage === "一阶") ?? members[0];
  const label = t("{name}家族", { name: first.baseName || first.fullName });
  const branches = new Map();
  for (const member of members) {
    const variant = member.variantName || "";
    if (!branches.has(variant)) branches.set(variant, []);
    branches.get(variant).push(member);
  }
  return <section className="sq-family-group" aria-label={label}>
    <h4>{label}<small>{t("{count} 个形态", { count: members.length })}</small></h4>
    <div className="sq-family-forms">
      {[...branches.values()].flat().map(member => {
        const count = counts.get(member.id);
        const split = member.variantName && member.fullName === `${member.baseName}（${member.variantName}）`;
        return <button type="button" key={member.id} className="sq-family-main" data-spirit-id={member.id}
          aria-label={t("{name} 查看技能", { name: member.fullName })} aria-current={member.id === currentId || undefined}
          onClick={() => onOpen(member.id)}>
          <Portrait spirit={member} />
          <span className="sq-form-info">
            <strong>{split ? member.baseName : member.fullName}</strong>
            {split && <span className="sq-variant">{member.variantName}</span>}
            <small>
              {member.stage && t(member.stage) + " · "}{count ? t("收录 {count} 招", { count }) : t("待补录")}
            </small>
          </span>
          <CaretRight size={16} />
        </button>;
      })}
    </div>
  </section>;
}

function NewSpiritList({ forms, counts, group, onGroup, onOpen }) {
  const { t, typeName } = useLocale();
  const groups = [...new Set(forms.map(form => form.sourceCategory).filter(Boolean))];
  const visible = group ? forms.filter(form => form.sourceCategory === group) : forms;
  return <section className="sq-new-list" aria-label={t("S6 新精灵")}>
    <div className="sq-new-heading">
      <h3>{t("S6 新精灵")}<small aria-live="polite">{t("{count} 个最终形态", { count: visible.length })}</small></h3>
      {groups.length > 1 && <select aria-label={t("新精灵来源")} value={group} onChange={event => onGroup(event.target.value)}>
        <option value="">{t("全部来源")}</option>
        {groups.map(name => <option key={name} value={name}>{name.replace(/^S6/, "")}</option>)}
      </select>}
    </div>
    <div className="sq-new-grid">
      {visible.map(form => {
        const count = counts.get(form.id);
        return <button type="button" key={form.id} className="sq-new-spirit" data-spirit-id={form.id}
          aria-label={t("{name} 查看技能", { name: form.fullName })} onClick={() => onOpen(form.id)}>
          <Portrait spirit={form} />
          <span className="sq-new-info">
            <strong>{form.baseName || form.fullName}</strong>
            {form.variantName && <span className="sq-variant">{form.variantName}</span>}
            <span className="sq-new-meta">
              {form.types.map(type => <span key={type}><ElementIcon type={type} size={15} />{typeName(type)}</span>)}
              <small>{count ? t("{count} 招", { count }) : t("待补录")}</small>
            </span>
          </span>
        </button>;
      })}
    </div>
  </section>;
}

function TraitDescription({ trait }) {
  const { t } = useLocale();
  const [failedUrl, setFailedUrl] = useState(null);
  const url = publicResourceUrl(getTraitIconUrl(trait));
  return <div className="sq-spirit-trait">
    {url && url !== failedUrl ? <img src={url} width={44} height={44} alt="" loading="lazy" decoding="async" onError={() => setFailedUrl(url)} />
      : <span className="sq-trait-icon-empty" aria-hidden="true">—</span>}
    <div><h4>{trait.name}</h4><p>{trait.description || t("特性描述待确认")}</p></div>
  </div>;
}

export default function BidirectionalQuery({ season, skills = [], spirits = [], initialSpiritId, initialSkillId, gains = [], hideEffects: sharedHideEffects, onHideEffectsChange, onBackToSource, placeholder = false }) {
  const { t, typeName, locale } = useLocale();
  const { serverId } = useRuntime();
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false);
  const [direction, setDirection] = useState(initialSpiritId ? "spirit" : "skill");
  const [query, setQuery] = useState(() => season.skills.find(skill => skill.id === initialSkillId)?.name ?? "");
  const [selected, setSelected] = useState(initialSkillId ? [initialSkillId] : []);
  const [spiritId, setSpiritId] = useState(initialSpiritId ?? null);
  const [localHideEffects, setHideEffects] = useState(null);
  const [source, setSource] = useState("");
  const [type, setType] = useState("");
  const [category, setCategory] = useState("");
  const [introduced, setIntroduced] = useState("");
  const [learnerQuery, setLearnerQuery] = useState("");
  const [learnerSource, setLearnerSource] = useState("");
  const [detailQuery, setDetailQuery] = useState("");
  const [detailType, setDetailType] = useState("");
  const [detailCategory, setDetailCategory] = useState("");
  const [expanded, setExpanded] = useState(null);
  const [returnState, setReturnState] = useState(null);
  // The full learners page belongs to the skill direction; changing direction closes it.
  const [learners, setLearners] = useState(false);
  const [libraryBatch, setLibraryBatch] = useState({ key: "", count: LIBRARY_BATCH_SIZE });
  const results = useRef(null);
  const rail = useRef(null);
  const library = useRef(null);
  const effectAnchor = useRef(null);
  const workspace = useRef(null);
  const resultScroll = useRef({ results: 0, workspace: 0 });
  const restoreScroll = useRef(null);
  const returnFamily = useRef(null);
  const searchInput = useRef(null);
  const detailTitle = useRef(null);
  const loadMore = useRef(null);
  const skillMap = useMemo(() => new Map(skills.map((skill) => [skill.id, skill])), [skills]);
  const iconSkill = (skill) => ({ ...skill, iconUrl: skillMap.get(skill.id)?.iconUrl });
  const chosen = season.skills.filter(({ id }) => selected.includes(id));
  const spirit = season.spirits.find(({ id }) => id === spiritId);
  const traitMap = useMemo(() => new Map((season.traits ?? []).map(trait => [trait.id, trait])), [season.traits]);
  const spiritTraits = spirit?.traitIds?.map(id => traitMap.get(id)).filter(Boolean) ?? spirit?.reference?.traits ?? [];
  const newestFirst = useMemo(() => [...season.skills].sort((a, b) => seasonNumber(b) - seasonNumber(a)), [season.skills]);
  const searching = Boolean(query.trim());
  const activeSeason = searching ? "" : introduced;
  const librarySkills = searching ? season.skills : newestFirst;
  const filtered = useMemo(() => librarySkills.filter((skill) =>
    skillMatchesQuery(skill, query) &&
    (!type || skill.type === type) && (!category || skill.category === category) &&
    (!activeSeason || skill.introducedSeason === activeSeason)), [librarySkills, query, type, category, activeSeason]);
  const libraryKey = JSON.stringify([query.trim().toLowerCase(), type, category, activeSeason]);
  const visibleCount = libraryBatch.key === libraryKey ? libraryBatch.count : LIBRARY_BATCH_SIZE;
  const visibleSkills = filtered.slice(0, visibleCount);
  const showMoreSkills = useCallback(() => setLibraryBatch((previous) => ({
    key: libraryKey,
    count: Math.min(filtered.length, (previous.key === libraryKey ? previous.count : LIBRARY_BATCH_SIZE) + LIBRARY_BATCH_SIZE),
  })), [libraryKey, filtered.length]);
  const resetLibraryBatch = () => setLibraryBatch({ key: null, count: LIBRARY_BATCH_SIZE });
  useEffect(() => {
    if (direction !== "skill" || spiritId || visibleCount >= filtered.length || !loadMore.current || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) showMoreSkills();
    }, { rootMargin: "480px 0px" });
    observer.observe(loadMore.current);
    return () => observer.disconnect();
  }, [direction, spiritId, visibleCount, filtered.length, showMoreSkills]);
  const shouldMatchFamilies = !spiritId && (direction === "skill" ? selected.length > 0 : Boolean(query.trim()));
  const families = useMemo(() => shouldMatchFamilies ? querySpiritFamilies(season, {
    skillIds: direction === "skill" ? selected : [], query: direction === "skill" ? learnerQuery : query,
    source: direction === "skill" ? learnerSource : "", metadata: spirits,
  }) : [], [season, selected, direction, learnerQuery, query, learnerSource, spirits, shouldMatchFamilies]);
  const pools = families.flatMap(family => family.pools);
  const learnset = useMemo(() => spiritSkills(season, spiritId), [season, spiritId]);
  const s6Catalog = season.id === "S6";
  // 未手动选择时仅精灵详情默认缩略。切换后，检索各入口沿用同一偏好。
  const hideEffects = sharedHideEffects ?? localHideEffects ?? (s6Catalog && Boolean(spirit));
  const showFamilyForms = s6Catalog && direction === "spirit";
  const [newGroup, setNewGroup] = useState("");
  const newForms = useMemo(() => showFamilyForms ? previewFinalForms(season) : [], [showFamilyForms, season]);
  const showNew = newForms.length > 0 && !query.trim();
  const skillCounts = useMemo(() => s6Catalog ? new Map(season.learnsets.map(entry =>
    [entry.spiritId, new Set(entry.skillIds).size])) : null, [s6Catalog, season]);
  const rows = learnset.filter((skill) => (!source || skill.methods.some((method) => matchesSource(method, source))) &&
    skillMatchesQuery(skill, detailQuery) &&
    (!detailType || skill.type === detailType) && (!detailCategory || skill.category === detailCategory));
  const related = spirit ? season.spirits.filter((item) => (item.familyId ?? item.id) === (spirit.familyId ?? spirit.id)) : [];
  const readScroll = () => ({ results: results.current?.scrollTop ?? 0, workspace: workspace.current?.scrollTop ?? 0, library: library.current?.scrollTop ?? 0, rail: rail.current?.scrollTop ?? 0 });
  useLayoutEffect(() => {
    if (restoreScroll.current !== null && results.current) {
      results.current.scrollTop = restoreScroll.current.results;
      workspace.current.scrollTop = restoreScroll.current.workspace;
      if (library.current) library.current.scrollTop = restoreScroll.current.library ?? 0;
      if (rail.current) rail.current.scrollTop = restoreScroll.current.rail ?? 0;
      restoreScroll.current = null;
    }
    if (effectAnchor.current) {
      const { container, element, offset } = effectAnchor.current;
      if (element.isConnected) container.scrollTop += element.getBoundingClientRect().top - container.getBoundingClientRect().top - offset;
      effectAnchor.current = null;
    }
  });
  const toggleEffects = () => {
    const desktop = window.matchMedia?.("(min-width: 901px)").matches;
    const container = desktop ? (spirit ? results.current : library.current) : workspace.current;
    const bounds = container?.getBoundingClientRect();
    const element = [...(container?.querySelectorAll("[data-skill-id]") ?? [])].find(node => node.getBoundingClientRect().bottom > bounds.top);
    if (element && (!spirit || container.scrollTop > 0)) effectAnchor.current = { container, element, offset: element.getBoundingClientRect().top - bounds.top };
    if (onHideEffectsChange) onHideEffectsChange(!hideEffects);
    else setHideEffects(!hideEffects);
  };
  const returnToLibrary = () => { setLearners(false); workspace.current?.scrollTo?.({ top: 0, behavior: "smooth" }); };
  const openSpirit = (id) => {
    if (!spiritId) { resultScroll.current = readScroll(); returnFamily.current = id; }
    setSpiritId(id); setSource(""); setDetailQuery(""); setDetailType(""); setDetailCategory(""); setExpanded(null);
    restoreScroll.current = { results: 0, workspace: 0 };
    requestAnimationFrame(() => detailTitle.current?.focus({ preventScroll: true }));
  };
  const back = () => {
    setSpiritId(null); restoreScroll.current = resultScroll.current;
    requestAnimationFrame(() => [...(results.current?.querySelectorAll("[data-spirit-id]") ?? [])]
      .find((button) => button.dataset.spiritId === returnFamily.current)?.focus({ preventScroll: true }));
  };
  const add = (id) => {
    if (selected.includes(id)) { setSelected(selected.filter(item => item !== id)); return; }
    if (selected.length >= 4) return;
    setSelected([...selected, id]);
  };
  const changeDirection = (value) => {
    setDirection(value); setQuery(""); setNewGroup(""); setSpiritId(null); setReturnState(null); setLearners(false); resetLibraryBatch();
  };
  const reverse = (id) => {
    setReturnState({ spiritId, direction, learners, selected, query, type, category, introduced, source, detailQuery, detailType, detailCategory, expanded, learnerQuery, learnerSource, libraryBatch, resultScroll: resultScroll.current, returnFamily: returnFamily.current, scroll: readScroll() });
    setDirection("skill"); setLearners(false); setSelected([id]); setQuery(season.skills.find(skill => skill.id === id)?.name ?? ""); setType(""); setCategory(""); setIntroduced(""); setLearnerQuery(""); setLearnerSource(""); setSpiritId(null); setExpanded(null); resetLibraryBatch(); restoreScroll.current = { results: 0, workspace: 0 };
  };
  const returnToSpirit = () => {
    const state = returnState;
    setSpiritId(state.spiritId); setDirection(state.direction); setLearners(state.learners); setSelected(state.selected); setQuery(state.query);
    setType(state.type); setCategory(state.category); setIntroduced(state.introduced);
    setSource(state.source); setDetailQuery(state.detailQuery); setDetailType(state.detailType); setDetailCategory(state.detailCategory);
    setExpanded(state.expanded); setLearnerQuery(state.learnerQuery); setLearnerSource(state.learnerSource); setLibraryBatch(state.libraryBatch);
    resultScroll.current = state.resultScroll; returnFamily.current = state.returnFamily;
    restoreScroll.current = state.scroll; setReturnState(null);
    requestAnimationFrame(() => detailTitle.current?.focus({ preventScroll: true }));
  };
  const clearQueryFilters = () => { setQuery(""); setType(""); setCategory(""); setIntroduced(""); resetLibraryBatch(); };
  const clearDetailFilters = () => { setSource(""); setDetailQuery(""); setDetailType(""); setDetailCategory(""); };
  const hasQueryFilters = Boolean(query || type || category || introduced);
  const hasDetailFilters = Boolean(source || detailQuery || detailType || detailCategory);
  const types = [...new Set(season.skills.map((skill) => skill.type))].filter(Boolean);
  const typeSelect = (value, update, label, options = types) => <select aria-label={t(label)} value={value} onChange={(event) => update(event.target.value)}><option value="">{t("全部属性")}</option>{options.filter(Boolean).map((item) => <option key={item} value={item}>{typeName(item)}</option>)}</select>;
  const categorySelect = (value, update, label) => <select aria-label={t(label)} value={value} onChange={(event) => update(event.target.value)}><option value="">{t("全部种类")}</option>{Object.entries(categoryNames).map(([id, name]) => <option key={id} value={id}>{t(name)}</option>)}</select>;
  const skillKind = skill => <><ElementIcon type={skill.type} size={16} />{skill.type ? typeName(skill.type) : t("系别待确认")} · {skill.category ? t(categoryNames[skill.category] ?? skill.category) : t("种类待确认")}</>;
  const spiritSkillCard = (row, index) => {
    const skill = skillForSpirit(row, spiritId);
    const isNew = !placeholder && gains.some(gain => gain.spiritId === spiritId && gain.skillIds.includes(skill.id));
    const icon = <SkillIcon skill={iconSkill(skill)} size={hideEffects ? 38 : 44} loading={index < 12 ? "eager" : "lazy"} />;
    const name = <strong>{skill.name}{isNew && <em>{t("新学")}</em>}</strong>;
    const hint = !placeholder && <EntityChangeHint changeInfo={skill.changeInfo} />;
    const methods = !placeholder && localizeAcquisitionMethods(skill.methods, locale, { summary: true });
    const lookup = t("查{name}的可学精灵", { name: skill.name });
    const showLearners = () => reverse(skill.id);
    if (hideEffects) {
      const values = !placeholder && t("威力 {power} · 能耗 {cost}", { power: skill.basePower ?? "—", cost: skill.cost ?? "—" });
      return <article key={skill.id} data-skill-id={skill.id}>
        <button type="button" className="sq-quick-skill" aria-label={lookup} title={[methods, values, lookup].filter(Boolean).join("\n")} onClick={showLearners}>
          {icon}<span>{name}<small>{skillKind(skill)}</small></span>
        </button>
        {hint}
      </article>;
    }
    return <article key={skill.id} data-skill-id={skill.id} className={expanded === skill.id ? "is-expanded" : ""}>
      <div className="sq-skill-row">
        <span className="sq-skill-name">{icon}{name}{hint}</span>
        <span className="sq-skill-type">{skillKind(skill)}</span>
        {!placeholder && <span className="sq-values"><span className="sq-cost"><small>{t("能耗")} </small>{skill.cost ?? "—"}</span><span className="sq-power"><small>{t("威力")} </small>{skill.basePower ?? "—"}</span></span>}
      </div>
      <SkillQueryEffect placeholder={placeholder} skill={skill} expanded={expanded === skill.id} onToggle={() => setExpanded(expanded === skill.id ? null : skill.id)} />
      <div className="sq-card-footer">
        {!placeholder && <span className="sq-method">{expanded !== skill.id && methods}</span>}
        <button className="sq-reverse" aria-label={lookup} onClick={showLearners}>{t("可学精灵")}<CaretRight size={14} /></button>
      </div>
    </article>;
  };
  const backLabel = t(onBackToSource ? "返回属性查询" : showNew ? "返回新精灵" : "返回匹配结果");
  const skillCard = (skill, index) => <button key={skill.id} data-skill-id={skill.id} aria-label={t(selected.includes(skill.id) ? "取消{name}" : "添加{name}", { name: skill.name })} aria-pressed={selected.includes(skill.id)} aria-disabled={!selected.includes(skill.id) && selected.length === 4} onClick={() => add(skill.id)}>
    <span className="sq-card-heading"><SkillIcon skill={iconSkill(skill)} size={48} loading={index < 12 ? "eager" : "lazy"} /><span><strong>{skill.name}</strong><small>{skillKind(skill)}</small></span>{selected.includes(skill.id) && <CheckCircle className="sq-card-check" size={18} weight="fill" />}</span>
    {!placeholder && <span className="sq-card-values"><span>{t("威力")} <b>{skill.basePower ?? "—"}</b></span><span>{t("能耗")} <b>{skillCostLabel(skill)}</b></span></span>}
    {!hideEffects && <span className="sq-card-description">{skill.description || t("技能效果待补充")}</span>}
  </button>;
  const effectToggle = <button className="sq-effect-toggle" aria-label={t(hideEffects ? "显示效果说明" : "隐藏效果说明")} title={t(hideEffects ? "显示效果说明" : "隐藏效果说明")} aria-pressed={hideEffects} onClick={toggleEffects}>{hideEffects ? <Eye size={20} /> : <EyeSlash size={20} />}</button>;

  return <><div ref={workspace} data-placeholder={placeholder || undefined} className={`sq-workspace${placeholder ? " sq-workspace--reference" : ""}${spirit || learners ? " sq-workspace--detail" : ""}${direction === "spirit" ? " sq-workspace--spirit" : ""}${hideEffects ? " sq-workspace--compact" : ""}`}>
    <aside className="sq-query">
      <div className="sq-directions" aria-label={t("查询方向")}>{[["skill", "找可学精灵"], ["spirit", "查精灵技能"]].map(([id, name]) => <button key={id} aria-pressed={direction === id} onClick={() => changeDirection(id)}>{t(name)}</button>)}</div>
      <div className="sq-query-editor">
        <label className="sq-search-label" htmlFor="sq-search">{t(direction === "skill" ? "搜索并添加技能" : "搜索精灵")}</label>
        <div className="sq-search"><MagnifyingGlass size={18} /><input ref={searchInput} data-search id="sq-search" aria-label={t("搜索技能或精灵")} placeholder={t(direction === "skill" ? "搜索技能名称或效果" : serverId === "global" ? "名称、图鉴号或别名" : "名称、图鉴号、拼音或别名")} value={query} onChange={(event) => { setQuery(event.target.value); resetLibraryBatch(); }} />{showFamilyForms && query && <button type="button" className="sq-clear-name" aria-label={t("清空精灵搜索")} onClick={() => { setQuery(""); searchInput.current?.focus(); }}><X size={16} /></button>}{phone && direction === "skill" && !spirit && effectToggle}</div>
        {direction === "skill" && <>
          <div className="sq-filter-fields" aria-label={t("技能筛选")}>{typeSelect(type, (value) => { setType(value); resetLibraryBatch(); }, "技能属性")}{categorySelect(category, (value) => { setCategory(value); resetLibraryBatch(); }, "技能种类")}{!placeholder && <select aria-label={t("技能所属赛季")} value={activeSeason} disabled={searching} title={searching ? t("搜索时匹配全部赛季，清空搜索后恢复筛选") : undefined} onChange={(event) => { setIntroduced(event.target.value); resetLibraryBatch(); }}><option value="">{t("全部赛季")}</option>{[...new Set(newestFirst.map((skill) => skill.introducedSeason))].filter(Boolean).map((id) => <option key={id} value={id}>{t("{id} 技能", { id })}</option>)}</select>}</div>
          {hasQueryFilters && <button className="sq-clear-filters" aria-label={t("清除技能筛选")} onClick={clearQueryFilters}>{t("清除筛选")}</button>}
        </>}
      </div>
    </aside>
    <div className="sq-body">
    {direction === "skill" && !spirit && !learners && <section className="sq-library" ref={library} aria-label={t("技能库")}>
      <div className="sq-library-heading"><h3>{t("技能库")} <small>{filtered.length}</small></h3><span>{t("点击添加或取消")}</span>{!phone && effectToggle}</div>
      {returnState && <button className="sq-back" onClick={returnToSpirit}><ArrowLeft size={18} />{t("返回{name}技能", { name: season.spirits.find((item) => item.id === returnState.spiritId)?.fullName })}</button>}
      <div className="sq-suggestions" aria-label={t("技能列表")}>{visibleSkills.map(skillCard)}</div>{visibleCount < filtered.length && <button ref={loadMore} className="sq-load-more" onClick={showMoreSkills}>{t("显示更多技能 · {count} / {total}", { count: Math.min(visibleCount, filtered.length), total: filtered.length })}</button>}{!filtered.length && <p className="sq-empty">{t("没有找到符合条件的技能。")}</p>}
    </section>}
    <div className="sq-rail" ref={rail}>
    <aside className={`sq-selection${selected.length === 0 ? " sq-selection--empty" : ""}`} hidden={direction !== "skill" || Boolean(spirit) || learners} aria-label={t("已选技能")}>
      <div className="sq-selected-heading"><strong>{t("已选 {count} / 4", { count: selected.length })}</strong>{selected.length > 0 && <button onClick={() => setSelected([])}>{t("清空")}</button>}</div>
      <div className="sq-selected">{chosen.map(skill => <div key={skill.id}><SkillIcon skill={iconSkill(skill)} size={32} /><span><strong title={skill.name}>{skill.name}</strong>{!placeholder && <small>{t("威力 {power} · 能耗 {cost}", { power: skill.basePower ?? "—", cost: skillCostLabel(skill) })}</small>}</span>{!placeholder && <EntityChangeHint className="sq-change-hint" changeInfo={skill.changeInfo} />}<button aria-label={t("移除{name}", { name: skill.name })} onClick={() => add(skill.id)}><X size={18} /></button></div>)}</div>
      {selected.length === 4 && <p className="sq-limit" role="status">{t("已选满 4 个技能，请先移除一个。")}</p>}
      {!phone && selected.length > 0 && <button className="sq-show-results" onClick={() => setLearners(true)}>{t("查看匹配家族（{count}）", { count: families.length })}</button>}
    </aside>
    <main className="sq-results" ref={results}>
      {spirit ? <>
        <div className="sq-spirit-heading">
          <button className="sq-back" title={backLabel} aria-label={backLabel} onClick={onBackToSource ?? back}>
            <ArrowLeft size={18} /><span>{backLabel}</span>
          </button>
          <div className="sq-spirit-identity">
            <Portrait key={spirit.id} spirit={spirit} />
            <div>
              <div className="sq-spirit-title">
                <div className="sq-form-switch">
                  <h3 ref={detailTitle} tabIndex={-1}>{spirit.fullName}</h3>
                  {related.length > 1 && <>
                    <CaretDown aria-hidden="true" size={16} />
                    <select aria-label={t("精灵形态")} value={spirit.id} onChange={event => openSpirit(event.target.value)}>
                      {related.map(item => <option key={item.id} value={item.id}>{item.fullName}</option>)}
                    </select>
                  </>}
                </div>
                {!placeholder && <EntityChangeHint changeInfo={spirit.changeInfo} />}
              </div>
              <p>{spirit.types?.map(type => <span key={type}><ElementIcon type={type} size={20} />{typeName(type)}</span>)}<span>{t(spirit.stage)}</span></p>
            </div>
          </div>
          {spiritTraits.length > 0 && <section className="sq-spirit-traits" aria-label={t("精灵特性")}>{spiritTraits.map(trait => <TraitDescription key={trait.id ?? trait.name} trait={trait} />)}</section>}
          {!phone && !placeholder && <SpiritStatRadar spirit={spirit} />}
        </div>
        {s6Catalog && !learnset.length ? <>
          <p className="sq-empty">{t("该形态的可学技能暂未收录。")}</p>
          {related.length > 1 && <FamilyForms members={related} counts={skillCounts} currentId={spirit.id} onOpen={openSpirit} />}
        </> : <>
        <div className="sq-detail-filters">{!placeholder && <div className="sq-sources" aria-label={t("技能学习来源")}>{SOURCES.map(([id, label]) => <button key={id} aria-label={t(label)} aria-pressed={source === id} onClick={() => setSource(id)}>{t(label)}<small>{learnset.filter(skill => !id || skill.methods.some(method => matchesSource(method, id))).length}</small></button>)}</div>}<input data-search aria-label={t("筛选精灵技能")} placeholder={t("技能名称或效果")} value={detailQuery} onChange={(event) => setDetailQuery(event.target.value)} />{typeSelect(detailType, setDetailType, "精灵技能属性", [...new Set(learnset.map(skill => skill.type))])}{categorySelect(detailCategory, setDetailCategory, "精灵技能种类")}{effectToggle}</div>
        <div className="sq-count-line"><p className="sq-count" role="status">{s6Catalog && !hasDetailFilters ? t("已收录 {count} 个技能", { count: learnset.length }) : t("{count} / {total} 个技能", { count: rows.length, total: learnset.length })}</p>{hasDetailFilters && <button className="sq-clear-filters" aria-label={t("清除精灵技能筛选")} onClick={clearDetailFilters}>{t("清除筛选")}</button>}</div>
        <div className="sq-skill-table">{rows.map(spiritSkillCard)}</div>{!rows.length && <p className="sq-empty">{t(placeholder ? "没有符合筛选条件的技能，可清除筛选。" : "没有符合筛选条件的技能；可切回全部来源或清除筛选。")}</p>}
        </>}
      </> : <>
        {learners && <><button className="sq-back" onClick={returnToLibrary}><ArrowLeft size={18} />{t("返回选技能 · {count}/4", { count: selected.length })}</button>
          <div className="sq-suggestions sq-learner-skills">{chosen.map(skillCard)}</div></>}
        {showNew ? <NewSpiritList forms={newForms} counts={skillCounts} group={newGroup} onGroup={setNewGroup} onOpen={openSpirit} />
          : direction === "skill" && selected.length === 0 ? <p className="sq-empty">{t(s6Catalog ? "添加技能，查找已确认可学的精灵。" : "添加技能，查找全部可学的精灵。")}</p> : direction === "spirit" && !query.trim() ? <p className="sq-empty">{t(s6Catalog ? "搜索精灵，查看该形态已收录的技能。" : "搜索精灵，查看当前形态的完整技能表。")}</p> : <>
          <h3 className="sq-result-title" aria-live="polite">{t("{count} 个匹配家族", { count: families.length })}{showFamilyForms
            ? t(" · {count} 个形态", { count: families.reduce((n, family) => n + family.members.length, 0) })
            : pools.length > families.length && t(" · {count} 个技能池", { count: pools.length })}</h3>
          {direction === "skill" && <div className="sq-learner-filters"><input data-search aria-label={t("筛选学习精灵")} placeholder={t("搜索家族")} value={learnerQuery} onChange={(event) => setLearnerQuery(event.target.value)} />{!placeholder && <select aria-label={t("学习途径")} value={learnerSource} onChange={(event) => setLearnerSource(event.target.value)}>{SOURCES.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}</select>}{(learnerQuery || learnerSource) && <button className="sq-clear-filters" aria-label={t("清除学习精灵筛选")} onClick={() => { setLearnerQuery(""); setLearnerSource(""); }}>{t("清除筛选")}</button>}</div>}
          {showFamilyForms ? families.map(family =>
            <FamilyForms key={family.id} members={family.members} counts={skillCounts} onOpen={openSpirit} />
          ) : <div className="sq-families">{pools.map(({ representative }) => <article key={representative.id}><button className="sq-family-main" aria-label={t("{name} 查看技能", { name: representative.fullName })} data-spirit-id={representative.id} onClick={() => openSpirit(representative.id)}><Portrait key={representative.id} spirit={representative} /><strong>{representative.fullName}</strong><CaretRight size={16} /></button>
            {learners && <div className="sq-learner-ways">{/* Pool members share their acquisition text, so the representative speaks for the card. */}
              {chosen.map(skill => <span key={skill.id}>{skill.name}<b>{localizeAcquisitionMethods(spiritSkills(season, representative.id).find(item => item.id === skill.id)?.methods, locale, { summary: true })}</b></span>)}</div>}</article>)}</div>}{!families.length && <p className="sq-empty">{t(s6Catalog && learners ? "暂无匹配记录。未收录的技能请以游戏内为准。" : "没有符合条件的精灵，可减少技能条件或清除筛选。")}</p>}
        </>}
      </>}
    </main>
    </div>
    </div>
  </div>{direction === "skill" && !spirit && !learners && selected.length > 0 && <nav className="sq-mobile-nav" aria-label={t("查询快捷导航")}><button onClick={returnToLibrary}>{t("返回选技能 · {count}/4", { count: selected.length })}</button><button onClick={() => setLearners(true)}>{t("匹配家族 {count}", { count: families.length })}</button></nav>}</>;
}
