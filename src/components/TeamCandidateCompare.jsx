import { useMemo, useState } from "react";
import { ArrowCounterClockwise, ArrowRight, ArrowsLeftRight, Books, CaretLeft, CaretRight, Check, Plus, Star } from "@phosphor-icons/react";
import { compareTeamHealth } from "../features/team-ability/domain/team-health.js";
import { useToolLocale } from "../i18n/useToolLocale.js";
import { useRuntime } from "../runtime/RuntimeContext.jsx";
import { teamMemberForPick } from "../state/team-presets.js";
import { ElementIcon } from "./ElementIcon.jsx";
import { SpiritImage } from "./SpiritImage.jsx";
import { StatIcon } from "./StatIcon.jsx";

const PAGE_SIZE = 4;

function Portrait({ spirit }) {
  const src = spirit.assetUrl ?? spirit.asset?.localUrl;
  return src && <SpiritImage src={src} name={spirit.fullName} alt="" />;
}

function Types({ types }) {
  const { typeName } = useToolLocale();
  if (!types.length) return "—";
  return types.map(type => <span className="team-compare__type" key={type}>
    <ElementIcon type={type} size={18} />{typeName(type)}
  </span>);
}

function Coverage({ change }) {
  const { t } = useToolLocale();
  if (!change?.gained) return t("待核对");
  if (!change.gained.length && !change.lost.length) return "—";
  return <>
    {!!change.gained.length && <span data-delta="gain">{t("消除")} <Types types={change.gained} /></span>}
    {!!change.lost.length && <span data-delta="loss">{t("新增")} <Types types={change.lost} /></span>}
  </>;
}

function CandidateRow({ row, active, showAttack, onChoose }) {
  const { t } = useToolLocale();
  const { spirit, change } = row;
  const speed = change?.proposed.speed;
  const diff = speed != null && change.previous.speed != null ? speed - change.previous.speed : null;
  return <button type="button" className="team-compare__row" aria-pressed={active}
    aria-label={t("对比{name}", { name:t(spirit.fullName) })} onClick={onChoose}>
    <span className="team-compare__identity">
      <span className="team-compare__indicator" aria-hidden="true">{active && <Check size={14} />}</span>
      <Portrait spirit={spirit} />
      <span><strong>{t(spirit.fullName)}</strong>
        <small>{change?.proposed.problem || !change ? t("待核对") : <Types types={spirit.types} />}</small>
      </span>
    </span>
    <span className="team-compare__speed">
      <span>{t("速度")}</span>
      <b>{speed ?? "—"}</b>
      {diff != null && <small>{diff === 0 ? t("同速") : (diff > 0 ? "+" : "") + diff}</small>}
    </span>
    <span className="team-compare__cell" data-delta="gain">
      <small>{t("联防改善")}</small>{change ? <Types types={change.improved} /> : "—"}
    </span>
    <span className="team-compare__cell" data-delta="loss">
      <small>{t("联防变弱")}</small>
      {change?.worsened.length ? change.changes.filter(row => row.worsened).map(({type, after}) =>
        <span className="team-compare__warning" key={type}>
          <Types types={[type]} /><b>{t("{weak}弱{resist}抗", after)}</b>
        </span>) : "—"}
    </span>
    {showAttack && <span className="team-compare__cell team-compare__offense">
      <small>{t("进攻盲区")}</small><Coverage change={change} />
    </span>}
  </button>;
}

function Breakdown({ change }) {
  const { t, typeName } = useToolLocale();
  const counts = value => t("{weak} 弱 {resist} 抗", value);
  if (!change) return <p>{t("候选资料待确认")}</p>;
  return <>
    {!!change.changes.length && <div className="team-compare__breakdown">
      {change.changes.map(({ type, before, after, worsened }) =>
        <div key={type} role="group" aria-label={typeName(type)} data-delta={worsened ? "loss" : "gain"}>
          <ElementIcon type={type} size={20} /><b>{typeName(type)}</b>
          <span>{counts(before)}</span><ArrowRight size={17} aria-hidden="true" /><strong>{counts(after)}</strong>
        </div>)}
    </div>}
    {change.proposed.problem ? <p>{t("请先核对候选配招。")}</p> :
      !change.gained ? <p>{t("配招不全或无攻击技，跳过进攻对比。")}</p> :
      !change.changes.length && !change.gained.length && !change.lost.length && <p>{t("联防缺口和进攻盲区不变")}</p>}
  </>;
}

export function TeamCandidateCompare({ snapshot, members, report, options, temporary, getConfiguration, onBrowse, onUpdateMember,
  focusRef, selected, setSelected, target, setTarget }) {
  const { t } = useToolLocale();
  const { serverId } = useRuntime();
  const [confirm, setConfirm] = useState(null);
  const [status, setStatus] = useState(null);
  const index = Math.max(0, options.findIndex(spirit => spirit.id === selected));
  const page = Math.floor(index / PAGE_SIZE);
  const pages = Math.ceil(options.length / PAGE_SIZE);
  // Only materialize the visible choices. All are compared to the same saved team.
  const rows = useMemo(() => options.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(spirit => {
    const member = teamMemberForPick(snapshot, spirit.id, getConfiguration?.(spirit.id), serverId);
    return { spirit, member, change:compareTeamHealth(snapshot, members, target, member, report) };
  }), [snapshot, members, target, report, options, getConfiguration, serverId, page]);
  const outgoing = report.slots[target];
  const active = rows[index % PAGE_SIZE];
  const pending = active && confirm === active;
  const showAttack = rows.some(({change}) => !change?.gained || change.gained.length || change.lost.length);
  function choose(id, slot = target) {
    setStatus(null);
    setConfirm(null);
    setSelected(id);
    setTarget(slot);
  }
  function apply() {
    if (!pending || !active.change || active.change.proposed.problem) return;
    const saved = onUpdateMember(target, active.member) !== false;
    setConfirm(null);
    if (!saved) return setStatus({message:t("替换失败，队伍未变。")});
    setStatus({
      message:t("{index}号位已换为{name}", {index:target+1,name:t(active.spirit.fullName)}),
      previous:members[target], nextId:active.spirit.id,
    });
    setSelected("");
  }
  function undo() {
    if (!status?.previous || members[target]?.spiritId !== status.nextId) return;
    setConfirm(null);
    if (onUpdateMember(target, status.previous) !== false) {
      setSelected(status.nextId);
      setStatus({message:t("已撤销换人")});
    } else setStatus({message:t("撤销失败，队伍未变。")});
  }
  return <section className="team-compare" aria-label={t("换人对比")} ref={focusRef} tabIndex={-1}>
    <div className="team-compare__heading">
      <h3><ArrowsLeftRight size={21} aria-hidden="true" />{t("换人对比")}</h3>
      {status && <span role="status">{status.message}
        {status.previous && members[target]?.spiritId === status.nextId &&
          <button type="button" onClick={undo}><ArrowCounterClockwise size={16} />{t("撤销换人")}</button>}
      </span>}
      {temporary && <small>{t("候选仅在本页有效")}</small>}
      {pages > 1 && <div className="team-compare__pages">
        <button type="button" aria-label={t("上一页")} disabled={!page} onClick={() => choose(options[(page-1)*PAGE_SIZE].id)}>
          <CaretLeft size={16} />
        </button>
        {page+1} / {pages}
        <button type="button" aria-label={t("下一页")} disabled={page+1 === pages} onClick={() => choose(options[(page+1)*PAGE_SIZE].id)}>
          <CaretRight size={16} />
        </button>
      </div>}
      {active && <button type="button" className="team-compare__add" onClick={() => onBrowse()}>
        <Plus size={16} weight="bold" />{t("选择候选")}
      </button>}
    </div>
    <div className="team-compare__slots" role="group" aria-label={t("换出位置")}>
      {report.slots.map(({ spirit, index, speed }) => <button type="button" key={index}
        aria-label={t("换出{index}号位 · {name}", {index:index+1, name:t(spirit.fullName)})}
        aria-pressed={target === index} onClick={() => choose(selected, index)}>
        <Portrait spirit={spirit} />
        <span><strong>{t(spirit.fullName)}</strong>
          <small>{t("{index}号位", { index:index+1 })}
            <span title={t("速度")}><StatIcon stat="speed" size={16} />{speed ?? "—"}</span>
          </small>
        </span>
        {target === index && <span className="team-compare__out">{t("换出")}</span>}
      </button>)}
    </div>
    {!active ? <div className="team-compare__empty">
      <Star size={31} weight="fill" aria-hidden="true" />
      <strong>{t("在图鉴点星标，添加候选。")}</strong>
      <button type="button" className="team-compare__primary" onClick={() => onBrowse()}>
        <Books size={19} />{t("图鉴选宠")}
      </button>
    </div> : <>
      <div className="team-compare__table" data-offense={showAttack}>
        <div className="team-compare__head">
          <span><Star weight="fill" size={15} />{t("星标候选")} {options.length}
            <small>{t("与{name}比", {name:t(outgoing.spirit.fullName)})}</small>
          </span>
          <span>{t("速度")}</span>
          <span>{t("联防改善")}</span>
          <span>{t("联防变弱")}</span>
          {showAttack && <span>{t("进攻盲区")}</span>}
        </div>
        {rows.map(row => <CandidateRow key={row.spirit.id} row={row} active={active === row} showAttack={showAttack}
          onChoose={() => choose(row.spirit.id)} />)}
      </div>
      <div className="team-compare__detail" aria-live="polite">
        <div className="team-compare__decision">
          {pending ? <strong>{t("确认用{name}换下{old}？", {
            name:t(active.spirit.fullName), old:t(outgoing.spirit.fullName),
          })}</strong> : <strong>{t(outgoing.spirit.fullName)}<ArrowRight size={19} />{t(active.spirit.fullName)}</strong>}
          <div>
            {pending ? <>
              <button type="button" className="team-compare__primary" onClick={apply}>{t("确认替换")}</button>
              <button type="button" onClick={() => setConfirm(null)}>{t("取消")}</button>
            </> : <button type="button" className="team-compare__primary"
              disabled={!onUpdateMember || !active.change || !!active.change.proposed.problem}
              onClick={() => {setStatus(null);setConfirm(active);}}>
              <ArrowsLeftRight size={17} />{t("替换{index}号位", {index:target+1})}
            </button>}
          </div>
        </div>
        <Breakdown change={active.change} />
      </div>
    </>}
  </section>;
}
