import { ArrowCounterClockwise, ArrowsClockwise, DotsSixVertical, Pause } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SkillPicker } from "../../components/SkillPicker.jsx";
import { SkillIcon } from "../../components/SkillIcon.jsx";
import { SkillSlotSwapPreview } from "../../components/SkillSlotSwapPreview.jsx";
import { SpiritPicker } from "../../components/SpiritPicker.jsx";
import { chooseDefaultSkillIds, getSkillChoices } from "../../domain/skill-loadout.js";
import { prepareSpiritForView } from "../../data/search-index.js";
import { isSlotUsable, resolveAction, roundDriveTotal, slotDriveLayers, startRound, windStacksFromDrive } from "./engine.js";
import TransmissionMotion from "./TransmissionMotion.jsx";
import TransmissionTraitPicker from "./TransmissionTraitPicker.jsx";
import "./transmission.css";
import { useRuntime } from "../../runtime/RuntimeContext.jsx";
import { useToolLocale as useLocale } from "../../i18n/useToolLocale.js";
import { useModalFocus } from "../../hooks/useModalFocus.js";
import { useSkillSlotSwap } from "../../hooks/useSkillSlotSwap.js";
import { SpiritImage } from "../../components/SpiritImage.jsx";

const SELECTABLE_TRAITS = ["向心力", "向心加速度", "翼轴", "贪心算法", "盲拧", "机械变式", "风速仪", "正位宝剑", "宝剑王牌", "有求必应", "一意孤行"];
const STAGE_ORDER = { "一阶": 1, "二阶": 2, "三阶": 3, "首领": 4 };

const names = (slots) => slots.map((skill, i) => `${i + 1}. ${skill?.name ?? "未配置"}`).join(" → ");

export default function TransmissionPanel(props) {
  const { release } = useRuntime();
  const { t } = useLocale();
  const root = useRef(null);
  useModalFocus(!release.capabilities.calculate, root, props.onClose);
  if (release.capabilities.calculate) return <VerifiedTransmissionPanel {...props} />;
  return <div className="transmission-overlay"><section className="transmission-panel" role="dialog" aria-modal="true" aria-label={t("传动计算器")} ref={root} tabIndex={-1}>
    <header><h2>{t("传动计算器")}</h2><button type="button" aria-label={t("关闭传动计算器")} onClick={props.onClose}>{t("关闭")}</button></header>
    <div className="transmission-body" data-layout="grid"><p className="transmission-muted" role="status">{t("当前服务器暂不支持传动计算。")}</p></div>
  </section></div>;
}

function VerifiedTransmissionPanel({ snapshot, sides, getSpiritConfiguration, onClose }) {
  const { t } = useLocale();
  const spirits = useMemo(() => snapshot.spirits.map(prepareSpiritForView), [snapshot.spirits]);
  const [initial, setInitial] = useState([null, null, null, null]);
  const [slots, setSlots] = useState(initial);
  const [trait, setTrait] = useState("");
  const [round, setRound] = useState(0);
  const [history, setHistory] = useState([]);
  const [selected, setSelected] = useState(-1);
  const [branch, setBranch] = useState("power");
  const [issue, setIssue] = useState("");
  const [cooldown, setCooldown] = useState(null);
  const [layout, setLayout] = useState("grid");
  const [roundUndo, setRoundUndo] = useState([]);
  const [showInitial, setShowInitial] = useState(false);
  const [spirit, setSpirit] = useState(null);
  const [driveAccum, setDriveAccum] = useState(0);
  const [motionEnabled, setMotionEnabled] = useState(true);
  const [playback, setPlayback] = useState(null);
  const board = useRef(null);
  const completePlayback = useCallback((finished) => setPlayback((current) => current === finished ? null : current), []);
  const relevantTraits = useMemo(() => SELECTABLE_TRAITS.map((name) => {
    const entry = snapshot.traits.find((candidate) => candidate.name === name);
    if (!entry) return null;
    const owner = spirit?.traitIds?.includes(entry.id) ? spirit : spirits
      .filter((candidate) => candidate.traitIds?.includes(entry.id))
      .sort((left, right) => (STAGE_ORDER[right.stage] ?? 0) - (STAGE_ORDER[left.stage] ?? 0))[0];
    return { ...entry, owner, disabled: name === "盲拧", label: name + (name === "盲拧" ? "（不支持）" : name === "机械变式" ? "（仅顺序）" : "") };
  }).filter(Boolean), [snapshot.traits, spirit, spirits]);
  const skillChoices = spirit ? getSkillChoices(snapshot, spirit.id).filter(entry => entry.learnable || entry.pendingLearnset) : snapshot.skills;
  const effectiveTrait = trait || snapshot.traits.find((entry) => spirit?.traitIds?.includes(entry.id))?.name || "";
  const unsupported = trait === "盲拧" ? "盲拧随机重排计算，请更换精灵或特性。" : slots.every(Boolean) ? startRound(slots, effectiveTrait).issue ?? "" : "";
  const actionResults = slots.map((skill, index) => skill ? resolveAction(slots, index, effectiveTrait, "power") : null);
  const specialActions = slots.flatMap((skill, index) => skill?.name === "轮班" || /交换两侧技能位置/.test(skill?.description ?? "") ? [index] : []);
  const isCoolingDown = (index) => cooldown === slots[index]?.id && ["有求必应", "一意孤行"].includes(effectiveTrait);
  const selectedIssue = selected >= 0 ? isCoolingDown(selected) ? "该技能本回合冷却；请选择其他技能或待机。" : resolveAction(slots, selected, effectiveTrait, branch).issue ?? "" : "";
  const driveLayers = slotDriveLayers(slots, effectiveTrait);
  const windStacks = windStacksFromDrive(driveAccum);
  const dialog = useRef(null);
  const body = useRef(null);
  useEffect(() => {
    const closeOnEscape = (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);
  useEffect(() => {
    const trigger = document.activeElement, overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current.focus();
    return () => { document.body.style.overflow = overflow; trigger?.focus?.(); };
  }, []);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const overlay = dialog.current.parentElement;
    let frame;
    let previousHeight;
    const update = () => {
      overlay.style.setProperty("--transmission-viewport-top", viewport.offsetTop + "px");
      overlay.style.setProperty("--transmission-viewport-height", viewport.height + "px");
      const active = document.activeElement;
      if (previousHeight !== viewport.height && body.current?.contains(active) && active.matches("input,select")) {
        active.scrollIntoView?.({ block: "nearest" });
      }
      previousHeight = viewport.height;
    };
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(update); };
    update();
    viewport.addEventListener("resize", schedule);
    viewport.addEventListener("scroll", schedule);
    return () => { cancelAnimationFrame(frame); viewport.removeEventListener("resize", schedule); viewport.removeEventListener("scroll", schedule); };
  }, []);
  function reset(next = initial, nextTrait = trait) {
    setPlayback(null);
    setInitial(next); setSlots(next); setTrait(nextTrait); setRound(0);
    setHistory([]); setSelected(-1); setIssue(""); setCooldown(null); setBranch("power");
    setRoundUndo([]); setDriveAccum(0);
  }
  const { draggedIndex, listRef, handleProps, previewRef, slotProps } = useSkillSlotSwap({
    entries: initial,
    columns: layout === "grid" ? 2 : 1,
    onSwap(from, to) {
      if (round !== 0) return;
      const next = initial.slice();
      [next[from], next[to]] = [next[to], next[from]];
      reset(next);
    },
  });
  function roundDetails(result) {
    return [
      ...result.sources.map((source) => `${source.name}：自身 ${source.own}${source.extra ? ` + ${effectiveTrait} ${source.extra}` : ""}${source.bonus ? ` + 轮班额外 ${source.bonus}` : ""}${source.fixed ? "；位置固定" : ` = ${source.total} 层`}`),
      ...result.steps.map((step, i) => `第 ${i + 1} 层：${names(step.slots)}`),
      ...(result.steps.length ? [] : ["没有传动，槽位不变。"]),
    ];
  }
  function saveRound() {
    setRoundUndo((previous) => [...previous, { slots, round, history, selected, branch, cooldown, driveAccum }]);
  }
  function previousRound() {
    const previous = roundUndo.at(-1);
    if (!previous) return;
    setPlayback(null);
    setSlots(previous.slots); setRound(previous.round); setHistory(previous.history);
    setSelected(previous.selected); setBranch(previous.branch); setCooldown(previous.cooldown);
    setDriveAccum(previous.driveAccum ?? 0);
    setIssue(""); setRoundUndo((entries) => entries.slice(0, -1));
  }
  function calculateRound() {
    if (playback) return;
    if (unsupported) { setIssue(unsupported); return; }
    if (selectedIssue) { setIssue(selectedIssue); return; }
    const action = round ? resolveAction(slots, selected, effectiveTrait, branch) : null;
    if (action?.issue) { setIssue(action.issue); return; }
    const result = startRound(action?.slots ?? slots, effectiveTrait, action?.bonusLayers);
    if (result.issue) {
      setIssue(result.issue);
      return;
    }
    // Both traces use their own input identities; rebase the next round onto this operation.
    const actionKeys = action?.steps.at(-1)?.keys ?? slots.map((_, index) => index);
    const steps = [
      ...(action?.steps ?? []).map((step) => ({ ...step, label: action.label })),
      ...result.steps.map((step) => ({ ...step, keys: step.keys.map((key) => actionKeys[key]), label: `第 ${round + 1} 回合传动` })),
    ];
    playResult({ steps }, "回合传动");
    saveRound();
    const entries = [{ round: round + 1, title: `第 ${round + 1} 回合 · 开始`, slots: result.slots, details: roundDetails(result) }];
    if (action) entries.unshift({ title: `第 ${round} 回合 · ${action.label}${selected >= 0 ? " · 使用后" : ""}`, slots: action.slots,
      details: action.executions.map((execution, i) => `第 ${i + 1} 次效果：${execution.branch === "drive" ? "额外传动 +1（与回合传动合并）" : execution.branch === "power" ? "1号位加威" : "当前技能"}${i > 0 ? `（${effectiveTrait}）` : ""}`) });
    const roundDrive = roundDriveTotal(result.sources);
    const nextDrive = driveAccum + roundDrive;
    if (effectiveTrait === "风速仪") {
      const cumulativeDetail = (gained, total) => `累计传动 +${gained} → ${total}（风起印记 ×${windStacksFromDrive(total)}）`;
      if (roundDrive) entries.at(-1).details.push(cumulativeDetail(roundDrive, nextDrive));
    }
    setHistory((previous) => [...previous, ...entries]);
    setSlots(result.slots); setRound(round + 1); setSelected(-1); setBranch("power"); setIssue("");
    if (effectiveTrait === "风速仪") setDriveAccum(nextDrive);
    setCooldown(round && selected >= 0 ? slots[selected].id : null);
  }
  function playResult(result, label) {
    if (!motionEnabled || !Element.prototype.animate || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    // Identity keys belong to this operation, including duplicate copies of a skill.
    const moved = result.steps?.some((step) => step.keys.some((key, index) => key !== index));
    if (moved) setPlayback({ before: slots, steps: result.steps, label });
  }
  function importSide(key) {
    const side = sides?.[key];
    const owner = spirits.find((entry) => entry.id === side?.spiritId) ?? null;
    setSpirit(owner);
    const next = (side?.skills?.four ?? [null, null, null, null]).map((entry) => snapshot.skills.find((skill) => skill.id === (typeof entry === "string" ? entry : entry?.skillId ?? entry?.id)) ?? null);
    reset(next, relevantTraits.find((entry) => owner?.traitIds?.includes(entry.id))?.name ?? "");
  }
  function selectSpirit(id) {
    const next = spirits.find((entry) => entry.id === id) ?? null;
    setSpirit(next);
    reset(configuredSkills(id), relevantTraits.find((entry) => next?.traitIds?.includes(entry.id))?.name ?? "");
  }
  function configuredSkills(id) {
    const entries = getSpiritConfiguration?.(id)?.skills?.four ?? chooseDefaultSkillIds(snapshot, id);
    return Array.from({ length: 4 }, (_, index) => {
      const entry = entries[index];
      const skillId = typeof entry === "string" ? entry : entry?.skillId ?? entry?.id;
      return snapshot.skills.find((skill) => skill.id === skillId) ?? null;
    });
  }
  function selectTrait(name) {
    const selectedTrait = relevantTraits.find((entry) => entry.name === name);
    if (!selectedTrait || name === "盲拧") return;
    if (spirit?.traitIds?.includes(selectedTrait.id)) { reset(initial, name); return; }
    const owner = selectedTrait.owner;
    if (!owner) { setIssue("当前数据未找到该特性对应的精灵。"); return; }
    setSpirit(owner);
    reset(configuredSkills(owner.id), name);
  }
  function keydown(event) {
    if (event.key === "Escape") { event.stopPropagation(); onClose(); }
    if (event.key !== "Tab") return;
    const controls = [...dialog.current.querySelectorAll('button:not([disabled]),input,select,summary,a[href]')].filter((el) => el.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { event.preventDefault(); first?.focus(); }
  }
  return <div className="transmission-overlay">
    <section className="transmission-panel" role="dialog" aria-modal="true" aria-label={t("传动计算器")} ref={dialog} tabIndex={-1} onKeyDown={keydown}>
      <header><h2>{t("传动计算器")}</h2><button type="button" aria-label={t("关闭传动计算器")} onClick={onClose}>{t("关闭")}</button></header>
      <div className="transmission-body" data-layout={layout} ref={body}>
        <div className="transmission-spirit">
          <div className="transmission-spirit-picker" data-has-portrait={Boolean(spirit?.assetUrl)}>
            <SpiritPicker label={t("推演")} side="attack" spirits={spirits} selected={spirit} onSelect={selectSpirit} showFavorite={false} />
            {spirit?.assetUrl && <SpiritImage name={spirit.fullName} className="transmission-spirit-portrait" src={spirit.assetUrl} alt="" aria-hidden="true" width="32" height="32" />}
          </div>
          <div className="transmission-trait"><span>{t("特性")}</span><TransmissionTraitPicker options={relevantTraits} value={trait} placeholder={spirit ? t("无相关特性") : t("请选择特性")} onChange={selectTrait} /></div>
        </div>
        {trait && <details className="transmission-trait-description"><summary>{t("特性说明")}</summary><p className="transmission-muted">{t(snapshot.traits.find((entry) => entry.name === trait)?.description)}</p></details>}
        <div className="transmission-slot-heading">
          <h3 aria-live="polite">{round ? t("第 {v0} 回合 · {v1}", { v0: round, v1: playback ? "传动中" : "传动后顺序" }) : t("初始配置")}</h3>
          <div className="transmission-layout" role="group" aria-label={t("技能布局")}>
          <button type="button" aria-pressed={layout === "vertical"} onClick={() => { setPlayback(null); setLayout("vertical"); }}>{t("竖排")}</button>
          <button type="button" aria-pressed={layout === "grid"} onClick={() => { setPlayback(null); setLayout("grid"); }}>2×2</button>
          <button type="button" className="transmission-motion-toggle" aria-label={t("传动动效")} aria-pressed={motionEnabled} title={motionEnabled ? t("传动动效已开启 · 点击关闭") : t("传动动效已关闭 · 点击开启")} onClick={() => { setMotionEnabled(!motionEnabled); setPlayback(null); }}>
            <span className="transmission-motion-track" aria-hidden="true"><span className="transmission-motion-thumb">{motionEnabled ? <ArrowsClockwise size={15} weight="bold" /> : <Pause size={14} weight="fill" />}</span></span>
          </button>
          </div>
          <div className="transmission-config-actions">
          <div className="transmission-initial-peek" onMouseEnter={() => setShowInitial(true)} onMouseLeave={() => setShowInitial(false)} onFocus={() => setShowInitial(true)} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setShowInitial(false); }}>
            <button type="button" aria-label={t("查看初始配置")} aria-expanded={showInitial} aria-controls="transmission-initial-preview" onClick={() => setShowInitial(true)} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); setShowInitial(false); } }}><span className="transmission-initial-label">{t("初始配置")}</span><span className="transmission-initial-label-compact" aria-hidden="true">{t("初始")}</span></button>
            {showInitial && <ol id="transmission-initial-preview" className="transmission-initial-preview" aria-label={t("初始配置预览")}>{initial.map((skill, index) => <li key={index}><span>{index + 1}</span>{skill && <SkillIcon skill={skill} size={24} />}<strong>{t(skill?.name ?? t("未配置"))}</strong></li>)}</ol>}
          </div>
          <button type="button" aria-label={t("重置推演")} onClick={() => reset()}>{t("重置")}</button>
          </div>
        </div>
        {round === 0 ? <><div className="transmission-config" ref={listRef}>{initial.map((skill, index) => {
            const usable = isSlotUsable(effectiveTrait, index);
            return <div key={index} className={usable ? undefined : "is-unusable"} data-usable={usable ? "true" : "false"} {...slotProps(index)}>
              <div className="transmission-config-label">
                <span>{t("{slot} 号位-{layers}", { slot: index + 1, layers: driveLayers[index] })}{!usable ? t(" · 不可使用") : ""}</span>
                <button type="button" className="skill-slot-swap-handle" {...handleProps(index)}
                  aria-label={t("拖动技能{index}换位", { index: index + 1 })} title={t("拖动换位（Alt+方向键）")}>
                  <DotsSixVertical aria-hidden="true" size={16} />
                </button>
              </div>
              <SkillPicker readable menuBoundaryRef={body} ariaLabel={t("初始{v0}号位技能", { v0: index + 1 })} skills={skillChoices} selected={skill} onSelect={(next) => reset(initial.map((item, i) => i === index ? snapshot.skills.find((entry) => entry.id === next) ?? null : item))} />
            </div>;
          })}</div><SkillSlotSwapPreview skill={initial[draggedIndex]} name={initial[draggedIndex] ? t(initial[draggedIndex].name) : ""} previewRef={previewRef} /></> :
          <div className="transmission-board" data-playing={Boolean(playback)}><ol ref={board} className="transmission-slots" aria-label={t("当前技能槽位")} aria-live="polite" aria-busy={Boolean(playback)}>{slots.map((skill, index) => {
            const usable = isSlotUsable(effectiveTrait, index);
            return <li key={index} className={usable ? undefined : "is-unusable"} data-usable={usable ? "true" : "false"}>
              {skill ? <SkillIcon skill={skill} size={32} label /> : <span className="transmission-empty-icon" aria-hidden="true">—</span>}
              <div>
                <span className="transmission-slot-number">{t("{slot} 号位-{layers}", { slot: index + 1, layers: driveLayers[index] })}</span>
                <strong>{t(skill?.name ?? t("未配置"))}</strong>
                {!usable && skill ? <small className="transmission-slot-blocked">{t("不可使用")}</small> : null}
              </div>
            </li>;
          })}</ol>{playback && <TransmissionMotion playback={playback} boardRef={board} onComplete={completePlayback} />}</div>}
        {unsupported && <p role="status" className="transmission-issue">{t("不支持：")}{t(unsupported)}</p>}
        {trait === "机械变式" && <p className="transmission-muted">{t("仅支持技能顺序推演；能耗递减暂不支持。")}</p>}
        {trait === "风速仪" && <p className="transmission-wind" aria-live="polite">{t("已累计传动数")}{" "}{driveAccum}{t("，风起印记 ×")}{windStacks}</p>}
        <div className="transmission-round-controls" role="group" aria-label={t("回合控制")}>
          {round > 0 && specialActions.length > 0 && <label className="transmission-action">{t("本回合行动")}<select aria-label={t("本回合行动")} value={selected < 0 ? "idle" : `${selected}:${branch}`} disabled={Boolean(unsupported) || Boolean(playback)} onChange={(event) => {
              const [index, effect = "power"] = event.target.value.split(":");
              setSelected(index === "idle" ? -1 : Number(index));
              setBranch(effect);
              setIssue("");
            }}>
              <option value="idle">{t("待机")}</option>
              {specialActions.flatMap((index) => (slots[index].name === "轮班" ? ["power", "drive"] : ["power"]).map((effect) => <option key={`${index}:${effect}`} value={`${index}:${effect}`} disabled={Boolean(actionResults[index]?.issue) || isCoolingDown(index)}>
                {specialActions.length > 1 ? t("{v0}号位 · ", { v0: index + 1 }) : ""}{t(slots[index].name)}{slots[index].name === "轮班" ? effect === "drive" ? t(" · 额外传动") : t(" · 加威") : ""}{actionResults[index]?.issue ? (actionResults[index].issue.includes("当前槽位不可使用") ? t("（槽位不可用）") : t("（不可用）")) : ""}{isCoolingDown(index) ? t("（冷却）") : ""}
              </option>))}
            </select>
          </label>}
          <button className="transmission-primary" type="button" disabled={(round === 0 && slots.some((skill) => !skill)) || Boolean(unsupported) || Boolean(selectedIssue) || Boolean(playback)} onClick={calculateRound}>{round === 0 ? t("开始") : t("推演下一回合")}</button>
          {playback && <button type="button" onClick={() => setPlayback(null)}>{t("跳过动效")}</button>}
          <button className="transmission-round-undo" type="button" aria-label={t("回到上回合")} title={t("回到上回合")} disabled={!roundUndo.length} onClick={previousRound}><ArrowCounterClockwise size={20} aria-hidden="true" /></button>
        </div>
        {round > 0 && selected >= 0 && slots[selected]?.name === "轮班" && branch === "power" && <p className="transmission-muted">{t("加威仅记录顺序，不计算伤害与能耗。")}</p>}
        {issue && <p role="alert" className="transmission-issue">{t(issue)}</p>}
        {selectedIssue && <p role="status" className="transmission-issue">{t("不支持：")}{t(selectedIssue)}</p>}

        <details className="transmission-records"><summary>{t("逐步记录 ·")}{" "}{history.length}{" "}{t("条")}</summary>
        {!history.length && <p className="transmission-muted">{t("开始回合后，这里会记录每层传动及行动后的顺序。")}</p>}
        <ol className="transmission-history">{history.map((item, i) => <li key={i}><strong>{t(item.title)}</strong><p>{t(names(item.slots))}</p>{item.details.length > 0 && <details><summary>{t("查看变化来源")}</summary>{item.details.map((line, j) => <p key={j}>{t(line)}</p>)}</details>}</li>)}</ol></details>
        <details className="transmission-import"><summary>{t("载入已有配置")}</summary><div className="transmission-toolbar"><button type="button" onClick={() => importSide("attacker")}>{t("载入攻击方技能")}</button><button type="button" onClick={() => importSide("defender")}>{t("载入防御方技能")}</button></div></details>
      </div>
    </section>
  </div>;
}
