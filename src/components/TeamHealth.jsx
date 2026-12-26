import { useMemo, useRef, useState } from "react";
import { ArrowLeft, CaretRight, CheckCircle, MagnifyingGlass, PencilSimple, Plus, Shield, Star, Sword } from "@phosphor-icons/react";
import { canRecommendSpirit } from "../domain/spirit-discovery.js";
import { useToolLocale } from "../i18n/useToolLocale.js";
import { analyzeTeamHealth } from "../features/team-ability/domain/team-health.js";
import { TeamCandidateCompare } from "./TeamCandidateCompare.jsx";
import { TeamSpiritDex } from "./TeamSpiritDex.jsx";
import { isCandidate } from "../hooks/useTeamCandidates.js";
import { ElementIcon } from "./ElementIcon.jsx";
import { SpiritImage } from "./SpiritImage.jsx";
import "../styles/team-health.css";

function SwitchIns({ risks, onFind }) {
  const { t, typeName } = useToolLocale();
  return <section>
    <h3><Shield aria-hidden="true" size={19} />{t("联防缺口")}<small>{risks.length}</small></h3>
    {!risks.length && <p className="team-health__clear"><CheckCircle size={18} weight="fill" />{t("暂无联防缺口")}</p>}
    {risks.map(({ type, weak, answer, resistTypes }) => {
      const label = t("抗{type}候选", { type:typeName(type) });
      return <div key={type} className="team-health__risk" data-uncovered={!answer}
        role="group" aria-label={t("{type}系攻击 · {count} 位被克制", {type:typeName(type), count:weak.length})}>
        <div>
          <ElementIcon size={24} type={type} />
          <strong>{typeName(type)}</strong>
          <span>{t("{count} 弱", { count: weak.length })}</span>
          <b>{answer ? t("仅{name} ×{value}", { name:t(answer.name), value:answer.multiplier }) : t("无人抵抗")}</b>
        </div>
        <small>{weak.map(member => t(member.name)).join(" · ")}</small>
        {onFind && <button type="button" className="team-health__find" onClick={() => onFind(type)}
          title={resistTypes.map(typeName).join(" / ")}>
          <MagnifyingGlass size={15} aria-hidden="true" />{label}<CaretRight size={13} aria-hidden="true" />
        </button>}
      </div>;
    })}
  </section>;
}

function Attacks({ offense, hasAttacks }) {
  const { t, typeName } = useToolLocale();
  const blind = hasAttacks && offense?.blindSpots;
  return <section>
    <h3><Sword aria-hidden="true" size={19} />{t("进攻盲区")}{blind && <small>{blind.length}</small>}</h3>
    {!offense ? <p>{t("先核对标记的配招。")}</p> : !hasAttacks ? <p>{t("全队未带攻击技。")}</p> :
      blind.length ? blind.map(({ type, counters }) => (
        <div className="team-health__blind" key={type}>
          <ElementIcon type={type} size={21} /><b>{typeName(type)}</b>
          <span>{t("可补{types}系攻击", {types:counters.map(typeName).join(" / ")})}</span>
        </div>
      )) : <p className="team-health__clear"><CheckCircle size={18} weight="fill" />{t("暂无单系盲区")}</p>}
  </section>;
}

function EditRow({ slot, onEditMember }) {
  const { t } = useToolLocale();
  const { index, spirit, problem } = slot;
  const name = spirit?.fullName ?? spirit?.name;
  const label = name ? t("{index}号位 · {name}", { index: index + 1, name:t(name) }) : t("{index}号位", { index: index + 1 });
  const message = {
    empty: t("空位 {index}", { index: index + 1 }),
    moves: problem === "moves" && t("技能 {count}/{total}", { count: slot.equipped, total: slot.capacity }),
    repair: t("需修复"),
    bloodline: problem === "bloodline" && t("血脉冲突 · {name}", { name:t(slot.conflict.name) }),
    banned: problem === "banned" && t("排位禁用 · {name}", { name:t(slot.banned.name) }),
    unknown: t("技能资料待确认"),
  }[problem];
  return <button type="button" className="team-health__edit" onClick={() => onEditMember(index)}
    aria-label={t("编辑{name}", { name:label })}>
    <b>{index + 1}</b>
    {spirit?.asset?.localUrl && <SpiritImage name={name} alt="" src={spirit.asset.localUrl} />}
    <span>{name ? t(name) : message}
      {name && message && <small>{message}</small>}
      {slot.duplicateOf != null && <small>{t("与{index}号位重复", {index:slot.duplicateOf+1})}</small>}
      {!problem && !slot.hasThree && <small>{t("个体待核")}</small>}
      {slot.roleConflict && <small>{t("缺少对应攻击技")}</small>}
    </span>
    {problem === "empty" ? <Plus size={18} /> : <PencilSimple size={16} />}
  </button>;
}

export function TeamHealth({ members, snapshot, onEditMember, onUpdateMember, spiritChoices, candidates, getConfiguration, initialIndex = 0 }) {
  const { t } = useToolLocale();
  const [filters, setFilters] = useState(null);
  const [target, setTarget] = useState(initialIndex);
  const [selected, setSelected] = useState("");
  const browseTitle = useRef(null);
  const comparison = useRef(null);
  const report = useMemo(() => analyzeTeamHealth(snapshot, members), [members, snapshot]);
  const { ready, risks, slots, offense } = report;
  const { preferences } = candidates ?? {};
  const options = useMemo(() => {
    if (!preferences || ready < 6) return [];
    const inTeam = new Set(members.map(member => member?.spiritId));
    const catalog = new Map(snapshot.spirits.map(spirit => [spirit.id, spirit]));
    return Object.keys(preferences).reverse().filter(id => isCandidate(preferences[id]) && !inTeam.has(id))
      .map(id => catalog.get(id)).filter(spirit => spirit && canRecommendSpirit(spirit));
  }, [preferences, members, snapshot, ready]);
  const needsCheck = slots.filter(s => s.problem || s.duplicateOf != null || !s.hasThree || s.roleConflict);
  function browse(resist = "") {
    setFilters({ group:"all", type:"", resist, page:1 });
    requestAnimationFrame(() => {
      browseTitle.current?.focus({preventScroll:true});
      browseTitle.current?.scrollIntoView?.({block:"start"});
    });
  }
  function back() {
    setFilters(null);
    requestAnimationFrame(() => {
      comparison.current?.focus({preventScroll:true});
      comparison.current?.scrollIntoView?.({block:"nearest"});
    });
  }
  return <section className="team-check" aria-label={t("队伍体检")}>
    {filters ? <div className="team-shortlist">
      <div className="team-shortlist__bar" tabIndex={-1} ref={browseTitle}>
        <button type="button" onClick={back}><ArrowLeft size={16} />{t("返回体检")}</button>
        <strong><Star size={17} weight="fill" />{t("队外候选 {count}", {count:options.length})}</strong>
        <span>{t("点星标加入对比")}</span>
      </div>
      <TeamSpiritDex shortlistOnly spirits={spiritChoices ?? snapshot.spirits} snapshot={snapshot} members={members}
        filters={filters} setFilters={setFilters} getConfiguration={getConfiguration}
        candidates={{...candidates, change(id, choice) {
          candidates.change(id, choice);
          if (isCandidate(choice)) setSelected(id);
        }}} />
    </div> : ready < 6 ? <div className="team-health team-health--incomplete">
      <h3>{t("已就位 {count}/6", { count:ready })}</h3>
      <p>{t("组满 6 位后体检。")}</p>
      <div>{slots.map(slot => <EditRow key={slot.index} {...{slot, onEditMember}} />)}</div>
    </div> : <div className="team-health">
      <aside className="team-health__findings">
        <SwitchIns risks={risks} onFind={candidates && browse} />
        <Attacks offense={offense} hasAttacks={slots.some(slot => slot.attacks.length)} />
        {!!needsCheck.length && <section className="team-health__issues">
          <h3>{t("待核对")}</h3>
          {needsCheck.map(slot => <EditRow key={slot.index} {...{slot, onEditMember}} />)}
        </section>}
        <details className="team-health__basis">
          <summary>{t("体检依据")}</summary>
          <p>{t("至少 2 弱无抗，或至少 3 弱仅 1 抗。抵抗含免疫。")}</p>
          <p>{t("盲区指单一属性能抵抗全队所有攻击技。")}</p>
          <p>{t("未计特性与临场变化")}</p>
        </details>
      </aside>
      {candidates && <TeamCandidateCompare onBrowse={browse} focusRef={comparison} temporary={candidates.temporary}
        {...{snapshot, members, options, report, getConfiguration, onUpdateMember, target, setTarget, selected, setSelected}} />}
    </div>}
  </section>;
}
