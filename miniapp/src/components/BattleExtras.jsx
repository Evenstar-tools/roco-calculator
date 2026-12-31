import { useMemo, useState } from "react";
import { Button, Text, View } from "@tarojs/components";
import { buildCombatState } from "../shared/build-combat-state.js";
import { getSpirit } from "../shared/domain/calculator-view-model.js";
import { starfallStacksFromMarkSlot } from "../shared/domain/marks.js";
import { hasCompleteRaceStats } from "../shared/domain/stat.js";
import { getCurrentStarfallStacks, STARFALL_TEMPLATES } from "../shared/domain/starfall-thresholds.js";
import { s6BlockedReason } from "../shared/domain/s6-turn.js";
import { applyYarnTransformation, matchesSkillActivationContext } from "../shared/state/battle-activation.js";
import { s6DefenseIssue } from "../shared/state/s6-defense-use.js";
import { s6TurnAction } from "../shared/state/s6-turn.js";
import { withMiniappBattleLevelDefaults } from "../state/battle-level-defaults.js";
import { applyMiniappS5Interaction } from "../state/s5-interaction.js";
import { activateTurnSkill, trackedSkill } from "../battle-extras/activation.js";
import { turnPanel } from "../battle-extras/turn.js";
import { TurnControls } from "../battle-extras/Controls.jsx";
import Starfall from "../battle-extras/Starfall.jsx";
import "../battle-extras/battle-extras.css";

export { activateTurnSkill };

function BattleActions({ state, snapshot, direction, petImages, onReplace }) {
  const [expanded, setExpanded] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [trial, setTrial] = useState(null);
  const side = direction === "forward" ? "attacker" : "defender";
  const target = direction === "forward" ? "defender" : "attacker";
  const owner = state.sides[side];
  const row = state.directions[direction];
  const index = state.mode === "single" ? 0 : row.selectedSkillIndex ?? 0;
  const base = useMemo(() => buildCombatState(state, snapshot), [state, snapshot]);
  const panel = useMemo(() => snapshot.meta?.seasonId === "S6" ? turnPanel(snapshot, base) : null, [snapshot, base]);
  const skill = trackedSkill(state, snapshot, side, index);
  const pending = row.overrides?.activeDefenseStatus;
  const context = state.mode === "single" ? base.directions[direction].context : owner.skills.four[index]?.context;
  const cancel = skill && pending?.skillId === skill.id && pending.slotIndex === index &&
    matchesSkillActivationContext(skill, pending.contextSignature, context);
  const blocked = skill && (s6BlockedReason({ ...owner, types: owner.types ?? getSpirit(snapshot, owner).types }, skill, state.sides[target]) ||
    s6DefenseIssue(state, { snapshot, side, skill, skillMode: state.mode, skillIndex: index }));
  const marked = Object.values(state.marks ?? {}).some(marks => starfallStacksFromMarkSlot(marks?.negative) > 0);
  const prefs = trial?.source === state && trial.direction === direction ? trial : null;
  const notice = feedback?.state === state && feedback.direction === direction ? feedback.message : "";
  const controls = Boolean(panel?.rows.length);
  if (!controls && !skill && !marked && !prefs?.open && !notice) return null;

  function commit(next, message) {
    if (next !== state) onReplace(next);
    setFeedback(message ? { state: next, direction, message } : null);
  }

  function activate() {
    const result = activateTurnSkill({ state, snapshot, action: { kind: "skill", side, slotIndex: index } });
    commit(result.state, result.message);
  }

  function update(key, action, value) {
    let message;
    const next = applyMiniappS5Interaction(state, snapshot, current => {
      if (action !== "yarn") return s6TurnAction(current, snapshot, key, action, value);
      const changed = applyYarnTransformation(current, { side: key, snapshot });
      message = changed.reason ?? "已变为" + changed.target;
      return changed.state;
    });
    commit(next, message);
  }

  function open() {
    setTrial({ source: state, direction, selectedSkillIndex: index, stacks: getCurrentStarfallStacks(state, direction),
      ...prefs, open: true });
  }

  function apply(next, { templateId, stacks }) {
    const value = withMiniappBattleLevelDefaults(snapshot, next);
    const applied = STARFALL_TEMPLATES.find(item => item.id === templateId)?.label;
    setTrial({ ...prefs, source: value, open: Boolean(applied), applied, expanded: null, compare: false, stacks: stacks ?? 0 });
    commit(value, applied ? null : "已填入 " + stacks + " 层星陨");
  }

  return <View className="bx">
    <View className="bx-line">
      {skill && !blocked ? <Button className="bx-btn bx-on" onClick={activate}>{cancel ? "解除" : "使用"}{skill.name}</Button> : null}
      {controls ? <Button className="bx-btn" aria-expanded={expanded} aria-label="回合联动"
        onClick={() => setExpanded(!expanded)}>回合联动 {expanded ? "▴" : "▾"}</Button> : null}
      {panel?.timed ? <Button className="bx-btn" onClick={() => update(null, "end")}>结束回合</Button> : null}
      {marked ? <Button className="bx-btn" onClick={open}>星陨斩杀线</Button> : null}
    </View>
    {blocked || notice ? <Text className="bx-note" role="status">{blocked || notice}</Text> : null}
    {expanded && controls ? <TurnControls panel={panel} onAction={update} /> : null}
    {prefs?.open ? <Starfall snapshot={snapshot} state={state} base={base} direction={direction} petImages={petImages}
      prefs={prefs} change={patch => setTrial(previous => ({ ...previous, ...patch }))}
      onApply={apply} onClose={() => setTrial({ ...prefs, open: false })} /> : null}
  </View>;
}

export default function BattleExtras({ state, snapshot, direction = "forward", petImages, onReplace }) {
  if (!state?.sides || !snapshot || ![state.sides.attacker, state.sides.defender].every(row =>
    hasCompleteRaceStats(getSpirit(snapshot, row)?.raceStats))) return null;
  return <BattleActions state={state} snapshot={snapshot} direction={direction} petImages={petImages} onReplace={onReplace} />;
}
