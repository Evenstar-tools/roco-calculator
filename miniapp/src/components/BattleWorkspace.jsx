import { DAMAGE_COMPARISON_IMPORT_NOTICE } from "../shared/domain/skill-damage-ranking.js";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Taro from "@tarojs/taro";
import { Button, Text, View } from "@tarojs/components";
import { collapseStages, restoreResultContext, revealAboveResultBar } from "../platform/result-interaction.js";
import { encodeSharePayloadWithMeta } from "../share/payload.js";
import {
  applyBattleActivation,
  applyBalanceTraitTrigger,
} from "../shared/state/battle-activation.js";
import { isPureStatusSkill } from "../shared/domain/skill-status-effects.js";
import { getSkillEffectInputs } from "../shared/domain/skill-effects.js";
import { starfallStacksFromMarkSlot } from "../shared/domain/marks.js";
import { createInitialState } from "../shared/state/defaults.js";
import { calculatorReducer } from "../shared/state/reducer.js";
import {
  rememberSingleSkill,
  selectSingleSkill,
  selectSpirit,
  switchBattleForm,
  updateGlobalWeather,
  updateMirroredTraitContext,
} from "../shared/state/calculator-session.js";
import { applyS5PreviewStatTurnEnd, updateS5PreviewTurnEndCounter } from "../shared/features/s5-preview/turn-end.js";
import { applyS5PreviewDreamTurnEnd, synchronizeS5PreviewSkillUse, synchronizeS5PreviewConfirmationFromUse } from "../shared/features/s5-preview/settlement.js";
import { prepareS5EnergyUse, applyS5EnergyUse } from "../shared/features/s5-preview/energy-use.js";
import { prepareS5DiscountUse, applyS5DiscountUse } from "../shared/features/s5-preview/cost-discount-use.js";
import { applyMiniappS5Interaction } from "../state/s5-interaction.js";
import { withMiniappBattleLevelDefaults } from "../state/battle-level-defaults.js";
import { buildCombatState } from "../shared/build-combat-state.js";
import { resolveBattleSpirit, withS6BossSkills } from "../shared/domain/battle-form.js";
import { supportsS5PreviewBattleLevel } from "../shared/domain/battle-level.js";
import { getEffectiveTraits } from "../shared/domain/effective-traits.js";
import { getMoonMemoryTraitControls } from "../shared/domain/moon-memory-trait-options.js";
import { linkedNegativeStatusContext } from "../shared/domain/negative-status-context.js";
import {
  createResultActionRecord,
  hasPersistedStatusAction,
  persistStatusAction,
  restorePersistedStatusAction,
  restoreResultAction,
} from "../state/result-action-history.js";
import { createUndoHistory, undoLabel } from "../state/undo-history.js";
import { createCalculationView } from "../view-models/calculation.js";
import { createConditionSummary, linkedChargeControl } from "../view-models/condition-summary.js";
import { createDirectionTraitViews } from "../view-models/traits.js";
import { isEnemyStarfallTraitControl } from "../shared/domain/trait-runtime.js";
import { createResultActions } from "../view-models/result-actions.js";
import { createShareSummary } from "../view-models/share-summary.js";
import { createSkillPresentation } from "../view-models/skill-presentation.js";
import { getSkill, getSkillChoices } from "../view-models/skills.js";
import { createCombatantView } from "../view-models/combatant.js";
import CombatantCard, { showsMoeTrait } from "./CombatantCard.jsx";
import BattleAdvancedEditor from "./BattleAdvancedEditor.jsx";
import { openAbility } from "../services/ability-bridge.js";
import BattleExtras, { activateTurnSkill } from "./BattleExtras.jsx";
import BattleConditionStrip from "./BattleConditionStrip.jsx";
import BattleEnvironmentEditor from "./BattleEnvironmentEditor.jsx";
import BattleMarksEditor from "./BattleMarksEditor.jsx";
import ActiveAbilityStageBar from "./ActiveAbilityStageBar.jsx";
import CombatantParameterSheet, { SIDE_LABELS } from "./CombatantParameterSheet.jsx";
import DirectionSwitch from "./DirectionSwitch.jsx";
import ModeSwitch from "./ModeSwitch.jsx";
import MoonMemoryTraitEditor from "./MoonMemoryTraitEditor.jsx";
import NegativeStatusEditor from "./NegativeStatusEditor.jsx";
import QuickCombatantControls from "./QuickCombatantControls.jsx";
import ResultBar from "./ResultBar.jsx";
import ResultSheet from "./ResultSheet.jsx";
import SingleSkillResultRow from "./SingleSkillResultRow.jsx";
import SkillConditionEditor from "./SkillConditionEditor.jsx";
import SkillSlots from "./SkillSlots.jsx";
import TraitConditionEditor from "./TraitConditionEditor.jsx";
import TeamTypeAnalysisSheet from "./TeamTypeAnalysisSheet.jsx";
import DamageComparisonSheet from "./DamageComparisonSheet.jsx";
import { captureDamageComparison, damageComparisonSourceKey, importDamageComparisonCandidate } from "../shared/state/damage-comparison.js";

const REVERSED_LABELS = { attacker: "目标方", defender: "出招方" };

const SIDE_DIRECTIONS = Object.freeze({
  attacker: "forward",
  defender: "reverse",
});

function nestedKeys(value, prefix = "") {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return prefix ? [prefix] : [];
  }
  return Object.keys(value).sort().flatMap((key) => {
    const path = prefix ? `${prefix}.${key}` : key;
    const nested = nestedKeys(value[key], path);
    return nested.length ? nested : [path];
  });
}

function actionUndoGroup(action) {
  if (!action || ["mode/set", "direction/activate", "state/replace"].includes(action.type)) {
    return null;
  }
  const scope = [
    action.type,
    action.side,
    action.direction,
    action.index,
    action.key,
    action.polarity,
    action.traitId,
    ...nestedKeys(action.value),
  ].filter((value) => value !== undefined && value !== null && value !== "");
  return scope.join(":");
}

function getSpiritImageUrl(petImages, spirit) {
  if (!spirit) return null;
  const imageUrl = petImages?.[spirit.id] ?? null;
  return typeof imageUrl === "string" && imageUrl.trim()
    ? imageUrl
    : null;
}

function selectedSlot(configuration, directionState, mode) {
  return mode === "four"
    ? configuration.skills.four[directionState.selectedSkillIndex]
    : configuration.skills.single;
}

function skillForResultAction(snapshot, state, action) {
  if (action?.kind !== "skill") return null;
  const skills = state?.sides?.[action.side]?.skills;
  const entry = action.mode === "single"
    ? skills?.single
    : skills?.four?.[action.slotIndex];
  return getSkill(snapshot, entry);
}

function presentationForSide({
  calculation,
  configuration,
  directionState,
  mode,
  side,
  snapshot,
  state,
  traitViews,
}) {
  const currentIndex = mode === "four"
    ? directionState.selectedSkillIndex
    : 0;
  const entry = selectedSlot(configuration, directionState, mode);
  const details = entry && typeof entry === "object" ? entry : {};
  const selectedSkill = getSkill(snapshot, entry);
  const configuredSkills = (configuration.skills.four ?? [])
    .map((candidate) => getSkill(snapshot, candidate));
  const carriedSkills = mode === "single"
    ? [selectedSkill, ...configuredSkills]
    : configuredSkills;
  const positiveMark = state.marks?.[side]?.positive;
  const targetNegativeMark = state.marks?.[side === "attacker" ? "defender" : "attacker"]?.negative;
  return createSkillPresentation({
    enemyEnergy: snapshot.meta?.seasonId === "S6"
      ? state.sides[side === "attacker" ? "defender" : "attacker"].s6Turn?.energy
      : undefined,
    baselineStatuses: state.negativeStatuses?.[side === "attacker" ? "defender" : "attacker"],
    carriedSkills,
    context: mode === "four" ? details.context ?? {} : directionState.context,
    currentIndex,
    includeGaleTurbineCompanion: mode === "four",
    negativeStatusEnabled: state.calculationOptions?.includeNegativeStatusSettlement === true,
    negativeStatusContext: linkedNegativeStatusContext(state, side, {
      targetPoisonMarkStacks: targetNegativeMark?.id === "poison" ? targetNegativeMark.stacks : 0,
      ...directionState.context,
      ...(mode === "four" ? details.context ?? {} : {}),
    }),
    result: calculation?.rows?.[currentIndex],
    skill: selectedSkill,
    sproutStacks: positiveMark?.id === "sprout" ? positiveMark.stacks : 0,
    traitName: traitViews?.attacker?.name,
    traits: getEffectiveTraits(snapshot, {
      ...configuration,
      spirit: resolveBattleSpirit(snapshot, configuration),
    }),
  });
}

export default function BattleWorkspace({
  compactDemo = true,
  foldQuick = false,
  damageComparisonEnabled = false,
  configPresetsBySpirit = {},
  favoriteIds = [],
  onFavoriteToggle,
  onPresetAllocationChange,
  initialDirection = "forward",
  onShareChange,
  onResultBarHeightChange,
  negativeStatusEnabled = false,
  petImages,
  quickUndoEnabled = false,
  showSkillIcons = true,
  showTypeAnalysis = false,
  snapshot,
  store,
  teamAnalysisEnabled = false,
  teamAnalysisMembers = [],
  onTeamAnalysisMembersChange,
}) {
  const [activeLayer, setActiveLayer] = useState(null);
  const [comparisonSource, setComparisonSource] = useState(null);
  const [comparisonPreferences, setComparisonPreferences] = useState(null);
  const [comparisonUndo, setComparisonUndo] = useState(null);
  const [actionFeedback, setActionFeedback] = useState(null);
  const [skillDraft, setSkillDraft] = useState(null);
  const [openRail, setOpenRail] = useState(null);
  const stagesOpen = openRail === "stages";
  const quickOpen = openRail === "quick";
  const stageScroll = useRef(null);
  const [editing, setEditing] = useState(null);
  const [quickUndoDepth, setQuickUndoDepth] = useState(0);
  const quickUndoHistoryRef = useRef(createUndoHistory({
    coalesceMs: 400,
    limit: 50,
  }));
  const resultActionHistoryRef = useRef(new Map());
  const statusAutoTriggerOptOutRef = useRef(new Set());
  const resultTriggerRef = useRef(null);
  const state = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState,
  );
  const direction = state.activeDirection ?? initialDirection;
  const attacker = resolveBattleSpirit(snapshot, state.sides.attacker);
  const defender = resolveBattleSpirit(snapshot, state.sides.defender);
  const calculations = {
    forward: createCalculationView(snapshot, state, "forward"),
    reverse: createCalculationView(snapshot, state, "reverse"),
  };
  const calculation = calculations[direction];
  const panelsBySide = compactDemo ? {
    attacker: attacker && createCombatantView(snapshot, state.sides.attacker),
    defender: defender && createCombatantView(snapshot, state.sides.defender),
  } : {};
  const sharePayloadMeta = encodeSharePayloadWithMeta(state, {
    direction,
  });
  const activeSide = direction === "forward" ? "attacker" : "defender";
  const editSide = editing ?? activeSide;
  const labels = direction === "forward" ? SIDE_LABELS : REVERSED_LABELS;
  const combatSides = withS6BossSkills(snapshot, state).sides;
  const activeConfiguration = combatSides[activeSide];
  const activeDirectionState = state.directions[direction];
  const editingSkills = skillDraft?.base === state && skillDraft.direction === direction && !activeLayer;
  const activeSelectedEntry = selectedSlot(
    activeConfiguration,
    activeDirectionState,
    state.mode,
  );
  const selectedSkill = getSkill(snapshot, activeSelectedEntry);
  const selectedSlotDetails =
    activeSelectedEntry && typeof activeSelectedEntry === "object"
      ? activeSelectedEntry
      : {};
  const rawConditionContext = state.mode === "four"
    ? selectedSlotDetails.context ?? {}
    : activeDirectionState.context;
  const targetSide = activeSide === "attacker" ? "defender" : "attacker";
  const ownerHealthDirection = direction === "forward" ? "reverse" : "forward";
  const ownerHealth = calculations[ownerHealthDirection];
  const ownerHpPercent = state.directions[ownerHealthDirection].context?.currentHpPercent ?? ownerHealth.defenderHpPercent ?? 100;
  const ownerHpInput = getSkillEffectInputs(selectedSkill).find(input => input.contextKey === "attackerHpPercent");
  const healthLinkedContext = ownerHpInput
    ? { ...rawConditionContext, attackerHpPercent: ownerHpPercent }
    : rawConditionContext;
  // HP belongs to the combatant, not a saved skill-slot trigger snapshot.
  if (ownerHpInput) {
    delete healthLinkedContext[ownerHpInput.id];
    delete healthLinkedContext["skill.attackerHpPercent"];
  }
  const starfallLinkedConditionContext = selectedSkill?.name === "多维击打"
    ? {
        ...healthLinkedContext,
        enemyStarfallMarks: starfallStacksFromMarkSlot(
          state.marks?.[targetSide]?.negative,
        ),
      }
    : healthLinkedContext;
  const hasChargeBurstSource = getSkillEffectInputs(selectedSkill).some(
    (input) => input.contextKey === "burstSourceChargeMark",
  );
  const sourcePositiveMark = state.marks?.[activeSide]?.positive;
  const conditionContext = hasChargeBurstSource
    ? {
        ...starfallLinkedConditionContext,
        burstSourceChargeMark:
          sourcePositiveMark?.id === "charge" &&
          Number(sourcePositiveMark.stacks) > 0,
      }
    : starfallLinkedConditionContext;
  const conditionDirection = state.mode === "four"
    ? {
        hitCount: selectedSlotDetails.hitCount,
        statusTriggerCount: selectedSlotDetails.statusTriggerCount,
        overrides: selectedSlotDetails.overrides ?? {},
      }
    : activeDirectionState;
  const traitViews = createDirectionTraitViews(
    snapshot,
    state,
    direction,
  );
  const linkedCharge = linkedChargeControl(state, traitViews.attacker, setTraitValue);
  const chargePanel = Boolean(linkedCharge && selectedSkill?.name === "过充电");
  const undoAction = quickUndoHistoryRef.current.peekLabel();
  const shortUndo = state.mode === "single" && !chargePanel;
  function homeLevelControl(side) {
    if (!supportsS5PreviewBattleLevel(snapshot, state.sides[side])) return null;
    const view = Object.values(traitViews).find(entry => entry?.ownerSide === side);
    const control = view?.controls.find(input => input.contextKey?.endsWith("S5BattleLevel"));
    if (!control) return null;
    return { control, value: state.sides[side].traitValues?.[control.canonicalKey] ?? control.defaultValue };
  }
  function setHomeLevel(side, value) {
    const { control } = homeLevelControl(side);
    setTraitValue(side, control.canonicalKey, value, control);
  }
  const resultActions = createResultActions({
    calculation,
    direction,
    snapshot,
    state,
    traitViews,
  });
  const selectedStatusAction = isPureStatusSkill(selectedSkill)
    ? [
        ...(resultActions.defense ?? []),
        ...(resultActions.modifiers ?? []),
      ].find((action) =>
        action.kind === "skill" &&
        action.mode === state.mode &&
        action.side === activeSide &&
        action.slotIndex === (state.mode === "four"
          ? activeDirectionState.selectedSkillIndex
          : 0)
      ) ?? null
    : null;
  const restoredStatusAction = selectedStatusAction
    ? restorePersistedStatusAction(state, selectedStatusAction)
    : null;
  const persistedStatusAction = selectedStatusAction
    ? hasPersistedStatusAction(state, selectedStatusAction)
    : false;
  const activeActionKeys = [...resultActionHistoryRef.current.keys()];
  if (state.calculationOptions?.includeNegativeStatusSettlement === true) {
    for (const action of [...resultActions.defense, ...resultActions.modifiers]) {
      if (!action.negativeStatusToggle || action.kind !== "skill") continue;
      const actionDirection = SIDE_DIRECTIONS[action.side];
      const key = action.mode === "single" ? "single" : String(action.slotIndex + 1);
      if (Number(state.directions[actionDirection].context?.negativeStatusUseCountsBySlot?.[key]) > 0 &&
          !activeActionKeys.includes(action.key)) activeActionKeys.push(action.key);
    }
  }
  if (
    selectedStatusAction &&
    (restoredStatusAction || persistedStatusAction) &&
    !activeActionKeys.includes(selectedStatusAction.key)
  ) {
    activeActionKeys.push(selectedStatusAction.key);
  }
  const selectedStatusActionActive = selectedStatusAction
    ? activeActionKeys.includes(selectedStatusAction.key)
    : false;
  const selectedStatusActionKey = selectedStatusAction?.key ?? null;
  const shareSummary = createShareSummary({
    actions: resultActions,
    activeActionKeys,
    direction,
    snapshot,
    state,
  });
  const conditionSummary = createConditionSummary({
    view: calculation,
    includeHealth: !compactDemo,
    direction,
    skill: selectedSkill,
    state,
    traitViews,
  });
  const conditionsOpen = activeLayer === "conditions";
  const resultOpen = activeLayer === "result";
  const pickerSide = activeLayer?.startsWith("spirit-")
    ? activeLayer.slice("spirit-".length)
    : null;
  const parameterSide = activeLayer?.startsWith("parameter-")
    ? activeLayer.slice("parameter-".length)
    : null;

  const panels = ["attacker", "defender"].map((side) => {
    const panelDirection = SIDE_DIRECTIONS[side];
    const configuration = combatSides[side];
    const panelTraitViews = createDirectionTraitViews(
      snapshot,
      state,
      panelDirection,
    );
    return {
      calculation: calculations[panelDirection],
      edit: editingSkills && panelDirection === direction,
      slots: editingSkills && panelDirection === direction ? skillDraft.four : configuration.skills.four,
      choices: getSkillChoices(snapshot, configuration.spiritId),
      configuration,
      direction: panelDirection,
      directionState: state.directions[panelDirection],
      label: labels[side],
      presentation: presentationForSide({
        calculation: calculations[panelDirection],
        configuration,
        directionState: state.directions[panelDirection],
        mode: state.mode,
        side,
        snapshot,
        state,
        traitViews: panelTraitViews,
      }),
      side,
    };
  });
  const activePresentation = panels.find(
    (panel) => panel.direction === direction,
  )?.presentation;

  useEffect(() => {
    onShareChange?.(calculation, state, direction);
  }, [calculation, direction, onShareChange, state]);

  useEffect(() => {
    if (!quickUndoEnabled) {
      quickUndoHistoryRef.current.clear();
      setQuickUndoDepth(0);
    }
  }, [quickUndoEnabled, store]);

  useEffect(() => {
    if (!quickUndoEnabled) return;
    return store.subscribeApplication?.(event => {
      setQuickUndoDepth(quickUndoHistoryRef.current.syncApplication(event));
    });
  }, [store, quickUndoEnabled]);

  // 同一格重复手填都撤回该招自动威力。聚能、连击、HP 和其他格的配置不变。
  function automaticPowerState(current) {
    const reset = { powerOverride: null, displayedPower: null, basePower: null, powerMode: "base" };
    const side = activeSide;
    if (current.mode === "single") {
      const base = calculatorReducer(current, { type: "direction/update", direction, value: { overrides: reset } });
      return rememberSingleSkill(base, { direction, side, snapshot }).state;
    }
    const index = current.directions[direction].selectedSkillIndex;
    const entry = current.sides[side].skills.four[index];
    if (!entry || typeof entry === "string") return current;
    return calculatorReducer(current, { type: "side/set-four-skill", side, index,
      value: { ...entry, powerMode: "base", displayedPower: null, basePowerOverride: null,
        overrides: { ...entry.overrides, ...reset } } });
  }

  function recordQuickUndo(options = {}) {
    if (quickUndoEnabled) {
      const current = store.getState();
      quickUndoHistoryRef.current.record(options.batchToken ? automaticPowerState(current) : current, options);
      setQuickUndoDepth(quickUndoHistoryRef.current.size());
    }
  }

  function dispatchWithUndo(action, options = {}) {
    recordQuickUndo({
      groupKey: actionUndoGroup(action),
      label: undoLabel(action),
      ...options,
    });
    store.dispatch(action);
  }

  function setDirection(value) {
    if ((store.getState().activeDirection ?? initialDirection) !== value) {
      dispatchWithUndo({ type: "direction/activate", value });
    }
  }

  function undoLastChange() {
    const previous = quickUndoHistoryRef.current.undo();
    if (!previous) return;
    store.dispatch({ type: "state/replace", value: { ...previous.state, mode: store.getState().mode } });
    setQuickUndoDepth(quickUndoHistoryRef.current.size());
  }

  function setSpirit(side, value) {
    setEditing(side);
    const initialState = createInitialState(snapshot);
    const preset = configPresetsBySpirit[value];
    const result = selectSpirit(store.getState(), {
      initialState,
      personalConfiguration: preset ?? null,
      side,
      snapshot,
      spiritId: value,
    });
    // selectSpirit materializes shared direction defaults. Seed only the chosen
    // configuration here, before those generated defaults can look like a save.
    const selected = withMiniappBattleLevelDefaults(snapshot, {
      sides: { [side]: result.state.sides[side] },
    });
    dispatchWithUndo({
      type: "state/replace",
      value: {
        ...result.state,
        sides: { ...result.state.sides, [side]: selected.sides[side] },
        negativeStatuses: initialState.negativeStatuses,
      },
    }, { label: "换宠" });
  }

  function setForm(side, spiritId) {
    const current = store.getState();
    setEditing(side);
    const result = switchBattleForm(current, { side, spiritId, snapshot });
    if (result.state !== current) dispatchWithUndo({ type: "state/replace", value: result.state }, { label: "萌化" });
  }

  function resetBattleState(nextState = store.getState()) {
    const initialState = createInitialState(snapshot);
    return {
      ...nextState,
      directions: initialState.directions,
      marks: initialState.marks,
      negativeStatuses: initialState.negativeStatuses,
    };
  }

  function setNature(side, value) {
    dispatchWithUndo({ type: "side/set-nature", side, value });
  }

  function setIv(side, stat, value) {
    dispatchWithUndo({ type: "side/set-iv", side, stat, value });
  }

  function setTraitValue(side, key, value, control) {
    if (control?.contextKey?.includes("TraitS5")) {
      const current = store.getState();
      const next = applyMiniappS5Interaction(current, snapshot, (base) => {
        if (control.action === "s5-stat-turn-end") return applyS5PreviewStatTurnEnd(base, { side, snapshot }).state;
        if (control.action === "s5-dream-turn-end") return applyS5PreviewDreamTurnEnd(base, { side, snapshot }).state;
        let updated = updateS5PreviewTurnEndCounter(base, { side, snapshot, control, value }) ??
          updateMirroredTraitContext(base, { direction, key: control.id, value }).state;
        if (control.selectionToggleKey) {
          const ownerView = Object.values(traitViews).find(view => view?.ownerSide === side);
          const toggle = ownerView?.controls.find(input => input.contextKey === control.selectionToggleKey);
          if (toggle) updated = updateMirroredTraitContext(updated, { direction, key: toggle.id, value: true }).state;
        }
        return synchronizeS5PreviewSkillUse(updated, { side, control, value, snapshot });
      });
      if (next !== current) dispatchWithUndo({ type: "state/replace", value: next }, {
        label: control.contextKey === "attackerTraitS5ChargeCount" ? "聚能" : "特性",
      });
      return;
    }
    if (control?.contextKey === "enemyTotalSkillCost") {
      const ownerView = Object.values(traitViews).find((view) => view?.ownerSide === side && view.controls.some((input) => input.contextKey === "enemyTotalSkillCostAuto"));
      const autoControl = ownerView?.controls.find((input) => input.contextKey === "enemyTotalSkillCostAuto");
      if (autoControl) dispatchWithUndo({ key: autoControl.canonicalKey, side, type: "side/set-trait-value", value: false });
    }
    if (isEnemyStarfallTraitControl(control)) {
      setMark(side === "attacker" ? "defender" : "attacker", "negative", {
        id: "starfall", stacks: Math.min(99, Math.max(0, Math.floor(Number(value) || 0))),
      });
      return;
    }
    if (control?.scope === "battle") {
      const previousValue = state.directions[direction].context?.[control.id];
      recordQuickUndo({ label: "特性" });
      store.dispatch({
        direction,
        key: control.id,
        type: "battle/set-trait-control",
        value,
      });
      if (
        control.contextKey === "balanceTriggered" &&
        value === true &&
        previousValue !== true
      ) {
        store.dispatch({
          type: "state/replace",
          value: applyBalanceTraitTrigger({
            side,
            state: store.getState(),
          }),
        });
      }
      return;
    }
    dispatchWithUndo({ key, side, type: "side/set-trait-value", value });
  }

  function setGlobalRain(value) {
    dispatchWithUndo({ type: "battle/set-rain", value });
  }

  function setAcquiredTraitValue(side, traitId, key, value, control) {
    const current = store.getState();
    if (control?.contextKey?.includes("TraitS5")) {
      const next = applyMiniappS5Interaction(current, snapshot, base => {
        if (control.action === "s5-stat-turn-end") return applyS5PreviewStatTurnEnd(base, { side, snapshot }).state;
        if (control.action === "s5-dream-turn-end") return applyS5PreviewDreamTurnEnd(base, { side, snapshot }).state;
        const counter = updateS5PreviewTurnEndCounter(base, { side, snapshot, traitId, control, value });
        if (counter) return counter;
        const owner = base.sides[side];
        const values = { ...owner.acquiredTraitValues?.[traitId], [key]: value };
        if (control.selectionToggleKey) {
          const trait = snapshot.traits.find(item => item.id === traitId);
          const toggle = getMoonMemoryTraitControls(trait).find(input => input.contextKey === control.selectionToggleKey);
          if (toggle) values[toggle.canonicalKey] = true;
        }
        return { ...base, sides: { ...base.sides, [side]: { ...owner,
          acquiredTraitValues: { ...owner.acquiredTraitValues, [traitId]: values },
        } } };
      });
      if (next !== current) dispatchWithUndo({ type: "state/replace", value: next });
      return;
    }
    dispatchWithUndo({ key, side, traitId, type: "side/set-acquired-trait-value", value });
  }

  function setGlobalWeather(value) {
    dispatchWithUndo({
      type: "state/replace",
      value: updateGlobalWeather(store.getState(), value).state,
    }, { label: "天气" });
  }

  function setMark(side, polarity, value) {
    dispatchWithUndo({ polarity, side, type: "mark/update", value });
  }

  function updateDirection(targetDirection, value, batchToken) {
    // 打开选项、确认技能和查看结果可能指向同一格，空操作不占撤回。
    const current = store.getState().directions[targetDirection];
    if (Object.keys(value).every(key => current[key] === value[key])) return;
    const action = { direction: targetDirection, type: "direction/update", value };
    const undo = { groupKey: batchToken ? null : actionUndoGroup(action), label: undoLabel(action), batchToken };
    const before = store.getState();
    const side = targetDirection === "forward" ? "attacker" : "defender";
    // 单招槽内的快照优先于方向参数。编辑后同步二者，避免连击和威力晚一招才更新。
    if (before.mode === "single" && before.sides[side].skills.single?.skillId &&
        (value.context || value.overrides || value.hitCount != null || value.statusTriggerCount != null)) {
      const next = rememberSingleSkill(calculatorReducer(before, action), {
        direction: targetDirection, side, snapshot,
      });
      dispatchWithUndo({ type: "state/replace", value: next.state }, undo);
      return;
    }
    dispatchWithUndo(action, undo);
  }

  function updateNegativeStatusRepeat(value) {
    if (!selectedSkill?.id) return;
    const key = state.mode === "single" ? "single" : String(activeDirectionState.selectedSkillIndex + 1);
    const repeatSkills = { ...(activeDirectionState.context?.negativeStatusRepeatSkillsBySlot ?? {}) };
    if (value) repeatSkills[key] = selectedSkill.id;
    else delete repeatSkills[key];
    updateDirection(direction, { context: { negativeStatusRepeatSkillsBySlot: repeatSkills } });
  }

  function clearReplacedSkillAction(side, mode, slotIndex, current, next) {
    if (getSkill(snapshot, current)?.id === getSkill(snapshot, next)?.id) return;
    // Action records belong to the old skill, while its settled battle gains stay in state.
    const key = `skill:${side}:${mode}:${slotIndex}`;
    resultActionHistoryRef.current.delete(key);
    statusAutoTriggerOptOutRef.current.delete(key);
    setActionFeedback((feedback) => feedback?.actionKey === key ? null : feedback);
  }

  function setSingleSkill(side, value) {
    const current = state.sides[side].skills.single;
    if (typeof value === "string" && getSkill(snapshot, current)?.id === value) return;
    clearReplacedSkillAction(side, "single", 0, current, value);
    const next = selectSingleSkill(store.getState(), {
      direction: SIDE_DIRECTIONS[side], side, skillId: value, snapshot,
    });
    dispatchWithUndo({ type: "state/replace", value: { ...next.state, activeDirection: SIDE_DIRECTIONS[side] } }, { label: "换招" });
  }

  function setFourSkill(side, index, value, undo = { label: "换招" }) {
    const current = state.sides[side].skills.four[index];
    if (typeof value === "string" && getSkill(snapshot, current)?.id === value) return;
    clearReplacedSkillAction(side, "four", index, current, value);
    const action = { index, side, type: "side/set-four-skill", value };
    // Replacing a skill and selecting its slot are one reversible action.
    const next = calculatorReducer(store.getState(), action);
    const activeDirection = SIDE_DIRECTIONS[side];
    const focused = calculatorReducer(next, {
      type: "direction/update",
      direction: activeDirection,
      value: { selectedDamageSource: "skill", selectedSkillIndex: index },
    });
    dispatchWithUndo({ type: "state/replace", value: { ...focused, activeDirection } }, undo);
  }

  function startSkillEdit() {
    const four = activeConfiguration.skills.four;
    setSkillDraft({ base: state, direction, four, origins: four.map((_, i) => i),
      selected: activeDirectionState.selectedSkillIndex });
  }

  // Track the source slot, since duplicate skills can have different counters and overrides.
  function editSlot(index, value, from) {
    setSkillDraft(draft => {
      if (draft?.base !== state || draft.four[index]?.fixedSlotSource) return draft;
      const four = [...draft.four];
      const origins = [...draft.origins];
      let selected = draft.selected;
      if (from == null) {
        if (getSkill(snapshot, four[index])?.id === value) return draft;
        four[index] = value;
        origins[index] = null;
        selected = index;
      } else {
        if (from === index || four[from]?.fixedSlotSource) return draft;
        [four[index], four[from]] = [four[from], four[index]];
        [origins[index], origins[from]] = [origins[from], origins[index]];
        if (selected === from) selected = index;
        else if (selected === index) selected = from;
      }
      return { ...draft, four, origins, selected };
    });
  }

  function finishSkillEdit() {
    setSkillDraft(null);
    if (!editingSkills || skillDraft.base !== store.getState()) return;
    const side = state.sides[activeSide];
    // A forced boss skill only exists in battle. Keep the saved skill underneath it.
    const four = skillDraft.four.map((v, i) => v?.fixedSlotSource ? side.skills.four[i] : v);
    if (four.every((v, i) => v === side.skills.four[i])) return;
    four.forEach((v, i) => clearReplacedSkillAction(activeSide, "four", i, side.skills.four[i], v));
    const context = { ...activeDirectionState.context };
    for (const key of ["negativeStatusUseCountsBySlot", "negativeStatusRepeatSkillsBySlot"]) {
      const previous = context[key];
      if (!previous) continue;
      const next = { ...previous };
      skillDraft.origins.forEach((origin, i) => {
        if (origin == null || previous[origin + 1] == null) delete next[i + 1];
        else next[i + 1] = previous[origin + 1];
      });
      context[key] = next;
    }
    dispatchWithUndo({
      type: "state/replace",
      value: {
        ...state,
        sides: { ...state.sides, [activeSide]: { ...side, skills: { ...side.skills, four } } },
        directions: { ...state.directions, [direction]: { ...activeDirectionState, context,
          selectedSkillIndex: skillDraft.selected, selectedDamageSource: "skill" } },
      },
    }, { label: "编辑" });
  }

  useEffect(() => setSkillDraft(null), [direction, state, activeLayer]);
  const leftLevel = homeLevelControl("attacker");
  const rightLevel = homeLevelControl("defender");
  const levelRow = Boolean(leftLevel || rightLevel);
  const formRow = showsMoeTrait(state.sides.attacker, attacker) || showsMoeTrait(state.sides.defender, defender);
  useEffect(() => {
    if (compactDemo && (openRail || levelRow || formRow || editingSkills) && state.mode === "four") {
      return revealAboveResultBar(Taro, stageScroll);
    }
    stageScroll.current = null;
  }, [compactDemo, openRail, direction, state.mode, levelRow, formRow, editingSkills]);

  function toggleRail(section) {
    const change = () => setOpenRail(openRail === section ? null : section);
    if (openRail) collapseStages(Taro, stageScroll, change);
    else change();
  }

  function editCombatant(side) {
    setEditing(side);
    if (foldQuick && !quickOpen) toggleRail("quick");
  }

  function updateSelectedSlot(targetDirection, side, value, batchToken) {
    const index = state.directions[targetDirection].selectedSkillIndex;
    const current = state.sides[side].skills.four[index];
    const entry = current && typeof current === "object"
      ? current
      : { skillId: current };
    const next = { ...entry, ...value };
    if (value.context) {
      next.context = { ...(entry.context ?? {}), ...value.context };
    }
    if (value.overrides) {
      next.overrides = { ...(entry.overrides ?? {}), ...value.overrides };
      if (entry.powerMode === "displayed" && Object.hasOwn(value.overrides, "powerOverride")) {
        next.powerMode = "base";
        next.displayedPower = null;
      }
    }
    setFourSkill(side, index, next, { label: undoLabel({ type: "direction/update", value }), batchToken });
  }

  function reapplyActiveStatusContext(action, context) {
    if (!action || !selectedStatusActionActive) return false;
    const history = resultActionHistoryRef.current;
    let previousRecord = history.get(action.key);
    if (!previousRecord) {
      previousRecord = restorePersistedStatusAction(store.getState(), action);
      if (previousRecord) history.set(action.key, previousRecord);
    }
    if (!previousRecord) return false;

    const restored = restoreResultAction(store.getState(), previousRecord);
    if (!restored.restored) {
      setActionFeedback({
        actionKey: action.key,
        message: "状态已被其他条件修改，请重新触发后再调整",
      });
      return true;
    }

    const baseState = restored.state;
    const actionDirection = action.side === "attacker" ? "forward" : "reverse";
    if (action.mode === "single") {
      baseState.directions[actionDirection] = {
        ...baseState.directions[actionDirection],
        context: {
          ...(baseState.directions[actionDirection].context ?? {}),
          ...context,
        },
      };
    } else {
      const entry = baseState.sides[action.side].skills.four[action.slotIndex];
      baseState.sides[action.side].skills.four[action.slotIndex] = {
        ...(entry && typeof entry === "object" ? entry : { skillId: entry }),
        context: {
          ...(entry && typeof entry === "object" ? entry.context ?? {} : {}),
          ...context,
        },
      };
    }

    const updatedCalculation = createCalculationView(
      snapshot,
      baseState,
      actionDirection,
    );
    const reapplied = applyBattleActivation({
      calculation: {
        [actionDirection]: { results: updatedCalculation.rows },
      },
      side: action.side,
      skillIndex: action.slotIndex,
      skillMode: action.mode,
      snapshot,
      state: baseState,
    });
    if (!reapplied.applied) {
      dispatchWithUndo({ type: "state/replace", value: baseState });
      history.delete(action.key);
      setActionFeedback({
        actionKey: action.key,
        message: reapplied.reason ?? "当前状态无法重新触发",
      });
      return true;
    }

    const activatedState = persistStatusAction({
      action,
      afterState: reapplied.state,
      beforeState: baseState,
    });
    dispatchWithUndo({ type: "state/replace", value: activatedState });
    history.set(
      action.key,
      createResultActionRecord(action.key, baseState, activatedState),
    );
    setActionFeedback({
      actionKey: action.key,
      message: `${action.name}状态已按新条件更新`,
    });
    return true;
  }

  function updateSkillContext(context, changedKey) {
    const darkBetSelected = selectedSkill?.name === "下注" &&
      changedKey === "betMode" && context.betMode === "lowHp";
    const hpChanged = ownerHpInput && context.attackerHpPercent !== conditionContext.attackerHpPercent;
    const requestedHpPercent = darkBetSelected && ownerHpPercent >= 50 ? 49 : hpChanged ? Number(context.attackerHpPercent) : null;
    if (ownerHpInput) {
      const percent = requestedHpPercent !== null && Number.isFinite(requestedHpPercent)
        ? Math.min(100, Math.max(0, requestedHpPercent))
        : ownerHpPercent;
      const nextContext = { ...context, attackerHpPercent: percent };
      delete nextContext[ownerHpInput.id];
      delete nextContext["skill.attackerHpPercent"];
      const action = state.mode === "four"
        ? { type: "side/set-four-skill", side: activeSide, index: activeDirectionState.selectedSkillIndex,
            value: { ...selectedSlotDetails, skillId: selectedSkill.id, context: nextContext } }
        : { type: "direction/set-context", direction, value: nextContext };
      const next = calculatorReducer(store.getState(), action);
      const nextWithHealth = requestedHpPercent !== null ? calculatorReducer(next, {
        type: "direction/update", direction: ownerHealthDirection,
        value: {
          currentHp: Number.isFinite(ownerHealth.defenderMaxHp) && ownerHealth.defenderMaxHp > 0
            ? Math.round(ownerHealth.defenderMaxHp * percent / 100)
            : next.directions[ownerHealthDirection].currentHp,
          context: { currentHpPercent: percent },
        },
      }) : next;
      dispatchWithUndo({ type: "state/replace", value: nextWithHealth });
      return;
    }
    if (reapplyActiveStatusContext(selectedStatusAction, context)) return;
    if (
      selectedSkill?.name === "多维击打" &&
      Object.hasOwn(context, "enemyStarfallMarks")
    ) {
      setMark(targetSide, "negative", {
        id: "starfall",
        stacks: Math.min(
          99,
          Math.max(0, Math.floor(Number(context.enemyStarfallMarks) || 0)),
        ),
      });
      return;
    }
    if (
      hasChargeBurstSource &&
      context.burstSourceChargeMark !== conditionContext.burstSourceChargeMark
    ) {
      const currentMark = state.marks?.[activeSide]?.positive;
      if (context.burstSourceChargeMark === true) {
        setMark(activeSide, "positive", {
          id: "charge",
          stacks: currentMark?.id === "charge"
            ? Math.max(1, Math.floor(Number(currentMark.stacks) || 0))
            : 1,
        });
      } else if (currentMark?.id === "charge") {
        setMark(activeSide, "positive", { id: null, stacks: 0 });
      }
      return;
    }
    if (state.mode === "four") {
      updateSelectedSlot(direction, activeSide, { context });
      return;
    }
    updateDirection(direction, { context });
  }

  function updateSkillDirection(value) {
    const batchToken = Object.hasOwn(value.overrides ?? {}, "powerOverride")
      ? [direction, state.mode === "four" ? activeDirectionState.selectedSkillIndex : "single", selectedSkill?.id].join(":")
      : null;
    if (state.mode === "four") {
      updateSelectedSlot(direction, activeSide, value, batchToken);
      return;
    }
    updateDirection(direction, value, batchToken);
  }

  function updateResultActionControl(action, input, value) {
    const key = input.contextKey ?? input.key ?? input.id;
    if (action.kind === "trait") {
      const currentValue = action.values?.[input.canonicalKey] ?? action.value;
      const nextValue = input.type === "choice" && currentValue === value
        ? input.defaultValue
        : value;
      setTraitValue(action.side, input.canonicalKey, nextValue, input);
      return;
    }
    if (action.mode === "single") {
      updateDirection(direction, {
        context: {
          ...(state.directions[direction].context ?? {}),
          [key]: value,
        },
      });
      return;
    }
    const current = state.sides[action.side].skills.four[action.slotIndex];
    const entry = current && typeof current === "object"
      ? current
      : { skillId: current };
    setFourSkill(action.side, action.slotIndex, {
      ...entry,
      context: { ...(entry.context ?? {}), [key]: value },
    });
  }

  function applyResultAction(action, { automatic = false } = {}) {
    const before = store.getState();
    const turn = activateTurnSkill({ state: before, snapshot, action, automatic });
    if (turn) {
      if (turn.state !== before) dispatchWithUndo({ type: "state/replace", value: turn.state });
      if (turn.message) setActionFeedback({ actionKey: action.key, message: turn.message });
      return;
    }
    const history = resultActionHistoryRef.current;
    const repeatableUse = action.repeatableUse || (action.negativeStatusApplication && !action.negativeStatusToggle);
    let previousRecord = history.get(action.key);
    if (!repeatableUse && !previousRecord && action.kind === "skill") {
      previousRecord = restorePersistedStatusAction(store.getState(), action);
      if (previousRecord) {
        history.set(action.key, previousRecord);
      } else if (hasPersistedStatusAction(store.getState(), action)) {
        setActionFeedback({
          actionKey: action.key,
          message: "状态已被其他条件修改，请在战斗条件中调整后再触发",
        });
        return;
      }
    }
    if (previousRecord && !repeatableUse) {
      const restored = restoreResultAction(store.getState(), previousRecord);
      if (restored.restored) {
        dispatchWithUndo({ type: "state/replace", value: restored.state });
        history.delete(action.key);
        if (!automatic && action.kind === "skill") {
          statusAutoTriggerOptOutRef.current.add(action.key);
        }
        setActionFeedback({
          actionKey: action.key,
          message: `${action.name}触发已取消`,
        });
      } else {
        setActionFeedback({
          actionKey: action.key,
          message: restored.reason,
        });
      }
      return;
    }

    if (!automatic && action.kind === "skill") {
      statusAutoTriggerOptOutRef.current.delete(action.key);
    }

    const beforeState = store.getState();
    if (action.kind === "trait") {
      const control = action.control;
      if (control.type === "boolean" && action.value === true) {
        setTraitValue(
          action.side,
          control.canonicalKey,
          control.defaultValue,
          control,
        );
        setActionFeedback({
          actionKey: action.key,
          message: `${action.name}触发已取消`,
        });
        return;
      }
      const value = control.type === "boolean"
        ? action.value !== true
        : control.defaultValue;
      setTraitValue(action.side, control.canonicalKey, value, control);
      const afterState = store.getState();
      history.set(
        action.key,
        createResultActionRecord(action.key, beforeState, afterState),
      );
      setActionFeedback({
        actionKey: action.key,
        message: `${action.name}已触发`,
      });
      return;
    }

    const actionSkill = skillForResultAction(snapshot, beforeState, action);
    if (actionSkill?.s5StatusEffectPending) {
      setActionFeedback({ actionKey: action.key, message: actionSkill.s5StatusEffectPending });
      return;
    }
    const preparedState = buildCombatState(beforeState, snapshot);
    const actionResult = calculations[direction].rows[action.slotIndex ?? 0];
    const energyUse = prepareS5EnergyUse(preparedState, { snapshot, side: action.side, result: actionResult });
    const discountUse = prepareS5DiscountUse(preparedState, { snapshot, side: action.side, skill: actionSkill, result: actionResult });
    const result = applyBattleActivation({
      allowNoEffectUse: action.repeatableUse === true,
      calculation: {
        [direction]: { results: calculations[direction].rows },
      },
      side: action.side,
      skillIndex: action.slotIndex,
      skillMode: action.mode,
      snapshot,
      state: preparedState,
    });
    if (result.applied) {
      result.state = applyMiniappS5Interaction(result.state, snapshot, (base) => {
        const confirmed = synchronizeS5PreviewConfirmationFromUse(base, {
          side: action.side, snapshot, used: result.skillUsed === true, skillIndex: action.slotIndex,
        });
        return result.skillUsed ? applyS5DiscountUse(applyS5EnergyUse(confirmed, energyUse), discountUse) : confirmed;
      });
      const actionDirection = SIDE_DIRECTIONS[action.side];
      const slotKey = action.mode === "single" ? "single" : String(action.slotIndex + 1);
      if (action.negativeStatusToggle &&
          beforeState.calculationOptions?.includeNegativeStatusSettlement === true &&
          !(Number(result.state.directions[actionDirection].context?.negativeStatusUseCountsBySlot?.[slotKey]) > 0)) {
        dispatchWithUndo({ type: "state/replace", value: result.state });
        history.delete(action.key);
        setActionFeedback({ actionKey: action.key, message: `${action.name}触发已取消` });
        return;
      }
      const activatedState = isPureStatusSkill(
        skillForResultAction(snapshot, beforeState, action),
      )
        ? persistStatusAction({
            action,
            afterState: result.state,
            beforeState,
          })
        : result.state;
      dispatchWithUndo({ type: "state/replace", value: activatedState });
      history.set(
        action.key,
        createResultActionRecord(action.key, beforeState, activatedState),
      );
      setActionFeedback({
        actionKey: action.key,
        message: `${action.name}状态已应用`,
      });
    } else {
      if (result.stateChanged) {
        dispatchWithUndo({ type: "state/replace", value: result.state });
      }
      setActionFeedback({
        actionKey: action.key,
        message: result.reason ?? "当前没有可应用的状态",
      });
    }
  }

  function updateStatusParameter(action, parameter, value, label) {
    const count = Math.min(99, Math.max(1, Math.floor(Number(value) || 1)));
    const history = resultActionHistoryRef.current;
    let previousRecord = history.get(action?.key);
    if (!previousRecord && action) {
      previousRecord = restorePersistedStatusAction(store.getState(), action);
      if (previousRecord) history.set(action.key, previousRecord);
    }
    if (!action || !previousRecord) {
      if (action && hasPersistedStatusAction(store.getState(), action)) {
        setActionFeedback({
          actionKey: action.key,
          message: "状态已被其他条件修改，请在战斗条件中调整后再触发",
        });
        return;
      }
      updateSkillDirection({ [parameter]: count });
      return;
    }

    const restored = restoreResultAction(store.getState(), previousRecord);
    if (!restored.restored) {
      updateSkillDirection({ [parameter]: count });
      setActionFeedback({
        actionKey: action.key,
        message: `状态已变化，${label}已更新；请重新触发后查看累计效果`,
      });
      return;
    }

    const baseState = restored.state;
    if (action.mode === "single") {
      const actionDirection = action.side === "attacker" ? "forward" : "reverse";
      baseState.directions[actionDirection] = {
        ...baseState.directions[actionDirection],
        [parameter]: count,
      };
    } else {
      const entry = baseState.sides[action.side].skills.four[action.slotIndex];
      baseState.sides[action.side].skills.four[action.slotIndex] = {
        ...(entry && typeof entry === "object" ? entry : { skillId: entry }),
        [parameter]: count,
      };
    }

    const updatedCalculation = createCalculationView(snapshot, baseState, direction);
    const reapplied = applyBattleActivation({
      calculation: {
        [direction]: { results: updatedCalculation.rows },
      },
      side: action.side,
      skillIndex: action.slotIndex,
      skillMode: action.mode,
      snapshot,
      state: baseState,
    });
    if (!reapplied.applied) {
      dispatchWithUndo({ type: "state/replace", value: baseState });
      history.delete(action.key);
      setActionFeedback({
        actionKey: action.key,
        message: reapplied.reason ?? "当前状态无法重新触发",
      });
      return;
    }
    const activatedState = persistStatusAction({
      action,
      afterState: reapplied.state,
      beforeState: baseState,
    });
    dispatchWithUndo({ type: "state/replace", value: activatedState });
    history.set(
      action.key,
      createResultActionRecord(action.key, baseState, activatedState),
    );
    setActionFeedback({
      actionKey: action.key,
      message: parameter === "statusTriggerCount"
        ? `${action.name}已按 ${count} 次触发更新`
        : `${action.name}已按每次 ${count} 连击更新`,
    });
  }

  function updateStatusTriggerCount(action, value) {
    updateStatusParameter(action, "statusTriggerCount", value, "触发次数");
  }

  function updateStatusHitCount(action, value) {
    updateStatusParameter(action, "hitCount", value, "每次连击数");
  }

  useEffect(() => {
    if (
      activeLayer !== "result" ||
      !selectedStatusAction ||
      selectedStatusAction.negativeStatusApplication ||
      selectedStatusActionActive ||
      statusAutoTriggerOptOutRef.current.has(selectedStatusAction.key)
    ) return;
    applyResultAction(selectedStatusAction, { automatic: true });
  }, [
    activeLayer,
    selectedStatusActionKey,
    selectedStatusActionActive,
  ]);

  function closeResults() {
    setActiveLayer(null);
    restoreResultContext({
      platform: Taro,
      trigger: resultTriggerRef.current,
    });
  }

  function openConditions() {
    setActiveLayer("conditions");
  }

  function openResults() {
    setActiveLayer("result");
  }

  function setTargetHp(currentHp, healthDirection = direction) {
    setEditing(healthDirection === "forward" ? "defender" : "attacker");
    const maxHp = calculations[healthDirection].defenderMaxHp;
    const safeHp = Number.isFinite(maxHp)
      ? Math.min(maxHp, Math.max(0, Number(currentHp) || 0))
      : Math.max(0, Number(currentHp) || 0);
    updateDirection(healthDirection, {
      context: {
        currentHpPercent:
          Number.isFinite(maxHp) && maxHp > 0
            ? safeHp / maxHp * 100
            : 0,
      },
      currentHp: safeHp,
    });
  }

  return (
    <View
      className={compactDemo
        ? "battle-workspace battle-workspace--compact-demo" + (state.mode === "four" ? " workspace--four" : " workspace--one") + (stagesOpen ? " stages-open" : "")
        : "battle-workspace"}
    >
      <View className="workspace-layout">
        <View className="workspace-layout__main">
          <View aria-label="对战对象" className={"battle-workspace__duel" + (levelRow || formRow ? " duel-level" : "")}>
            <CombatantCard
              panel={panelsBySide.attacker}
              editing={compactDemo && editSide === "attacker"}
              onEdit={editCombatant}
              active={direction === "forward"}
              sideLabel={labels.attacker}
              configuration={state.sides.attacker}
              favorite={favoriteIds.includes(attacker?.id)}
              favoriteIds={favoriteIds}
              identityOnly
              imageUrl={getSpiritImageUrl(petImages, attacker)}
              imageUrls={petImages}
              levelControl={leftLevel}
              onLevelChange={(value) => setHomeLevel("attacker", value)}
              snapshot={snapshot}
              onParameters={compactDemo ? () => setActiveLayer("parameter-attacker") : undefined}
              health={calculations.reverse}
              onHealthChange={(value) => setTargetHp(value, "reverse")}
              onActivate={compactDemo ? undefined : () => setDirection("forward")}
              onChange={(value) => setSpirit("attacker", value)}
              onFormChange={(value) => setForm("attacker", value)}
              onFavoriteToggle={(id) => onFavoriteToggle?.(id, store.getState().sides.attacker)}
              onPickerOpenChange={(open) =>
                setActiveLayer(open ? "spirit-attacker" : null)
              }
              pickerOpen={pickerSide === "attacker"}
              side="attacker"
              spirit={attacker}
              spirits={snapshot.spirits ?? []}
            />
            <DirectionSwitch
              direction={direction}
              onSwap={() => {
                const next = direction === "forward" ? "reverse" : "forward";
                setDirection(next);
              }}
            />
            <CombatantCard
              panel={panelsBySide.defender}
              editing={compactDemo && editSide === "defender"}
              onEdit={editCombatant}
              active={direction === "reverse"}
              sideLabel={labels.defender}
              configuration={state.sides.defender}
              favorite={favoriteIds.includes(defender?.id)}
              favoriteIds={favoriteIds}
              identityOnly
              imageUrl={getSpiritImageUrl(petImages, defender)}
              imageUrls={petImages}
              levelControl={rightLevel}
              onLevelChange={(value) => setHomeLevel("defender", value)}
              snapshot={snapshot}
              onParameters={compactDemo ? () => setActiveLayer("parameter-defender") : undefined}
              health={calculations.forward}
              onHealthChange={(value) => setTargetHp(value, "forward")}
              onActivate={compactDemo ? undefined : () => setDirection("reverse")}
              onChange={(value) => setSpirit("defender", value)}
              onFormChange={(value) => setForm("defender", value)}
              onFavoriteToggle={(id) => onFavoriteToggle?.(id, store.getState().sides.defender)}
              onPickerOpenChange={(open) =>
                setActiveLayer(open ? "spirit-defender" : null)
              }
              pickerOpen={pickerSide === "defender"}
              side="defender"
              spirit={defender}
              spirits={snapshot.spirits ?? []}
            />
          </View>

          <View aria-label="双方快速配置" className={compactDemo ? "duel-traits" : "configuration-grid"}>
            {panels.map((panel) => (
              <View
                aria-label={`${panel.label}快速配置`}
                className={[
                  compactDemo ? "duel-traits__side" : `side-configuration side-configuration--${panel.side}`,
                  panel.direction === direction ? "side-configuration--active" : "",
                ].filter(Boolean).join(" ")}
                key={panel.side}
              >
                {!compactDemo ? <>
                <View
                  aria-label={`打开${panel.label}详细参数`}
                  className="side-configuration__heading"
                  hoverClass={activeLayer ? "none" : "pick-press"}
                  hoverStartTime={0}
                  hoverStayTime={60}
                  onClick={() => {
                    setDirection(SIDE_DIRECTIONS[panel.side]);
                    setActiveLayer(`parameter-${panel.side}`);
                  }}
                  role="button"
                  tabIndex={0}
                >
                  <Text>{panel.label}设置</Text>
                </View>
                <QuickCombatantControls
                  configuration={panel.configuration}
                  onIvChange={(stat, value) =>
                    setIv(panel.side, stat, value)
                  }
                  onNatureChange={(value) => setNature(panel.side, value)}
                  side={panel.side}
                />
                </> : null}
                <MoonMemoryTraitEditor
                  configuration={panel.configuration}
                  onAdd={(traitId) => dispatchWithUndo({
                    side: panel.side,
                    traitId,
                    type: "side/add-acquired-trait",
                  })}
                  onRemove={(traitId) => dispatchWithUndo({
                    side: panel.side,
                    traitId,
                    type: "side/remove-acquired-trait",
                  })}
                  onValueChange={(traitId, key, value, control) => setAcquiredTraitValue(panel.side, traitId, key, value, control)}
                  side={panel.side}
                  snapshot={snapshot}
                  spirit={resolveBattleSpirit(snapshot, panel.configuration)}
                />
              </View>
            ))}
          </View>

          {compactDemo ? <>
            <View className={quickOpen ? "home-adjust quick-edit is-open" : "home-adjust quick-edit"}>
              <QuickCombatantControls
                configuration={state.sides[editSide]}
                onSwitchSide={() => setEditing(editSide === "attacker" ? "defender" : "attacker")}
                side={editSide}
                sideLabel={"首页" + labels[editSide]}
                onIvChange={(stat, value) => setIv(editSide, stat, value)}
                onNatureChange={value => setNature(editSide, value)}
              />
            </View>
            <View className="duel-rail">
              <View className="rail-speeds">
                {["attacker", "defender"].map(side => (
                  <Button className={side === activeSide ? "rail-side is-source" : "rail-side"}
                    key={side} aria-label={`调整${labels[side]}速度和参数`} hoverClass="button-hover"
                    onClick={() => { setEditing(side); setActiveLayer("parameter-" + side); }}>
                    速 {panelsBySide[side]?.stats?.find(item => item.key === "speed")?.panel ?? "—"}
                  </Button>
                ))}
              </View>
              <Button className="rail-toggle" aria-label="性格和个体" aria-expanded={quickOpen}
                onClick={() => toggleRail("quick")} hoverClass="button-hover">
                {quickOpen ? "收起" : "配点"}
              </Button>
              <Button className="rail-stage" aria-label="调整攻防层数" aria-expanded={stagesOpen}
                onClick={() => toggleRail("stages")} hoverClass="button-hover">
                攻 {activeDirectionState.overrides?.attackLevelStage ?? 0} · 防 {activeDirectionState.overrides?.defenseLevelStage ?? 0}
                <Text aria-hidden="true" className={stagesOpen ? "fold-mark is-up" : "fold-mark"} />
              </Button>
              <Button className="rail-conditions" onClick={openConditions} aria-label="查看本场条件"
                hoverClass="button-hover">
                条件{conditionSummary.count > 0 ? " " + conditionSummary.count : ""} ›
              </Button>
            </View>
          </> : null}
          {compactDemo ? (
            <ActiveAbilityStageBar
              direction={direction}
              onChange={(role, value) => updateDirection(direction, {
                overrides: { [`${role}LevelStage`]: value },
              })}
              state={activeDirectionState}
              skillOverrides={selectedSlotDetails.overrides}
            />
          ) : null}

          <BattleConditionStrip
            hideHealth={compactDemo}
            currentHp={calculation.defenderHp}
            maxHp={calculation.defenderMaxHp}
            onCurrentHpChange={setTargetHp}
            onOpen={openConditions}
            open={conditionsOpen}
            summary={conditionSummary}
            targetKey={`${direction}:${state.sides[targetSide].spiritId}:${state.sides[targetSide].battleForm?.spiritId ?? ""}`}
          />

          {teamAnalysisEnabled ? (
            <Button
              aria-label="打开队伍防守面分析"
              className="team-analysis-entry"
              hoverClass="team-analysis-entry--pressed"
              onClick={() => setActiveLayer("team-analysis")}
            >
              <View className="team-analysis-entry__copy">
                <Text className="team-analysis-entry__title">队伍防守面</Text>
                <Text className="team-analysis-entry__summary">
                  已配置 {teamAnalysisMembers.filter(Boolean).length}/6
                </Text>
              </View>
              <Text aria-hidden="true" className="team-analysis-entry__chevron">
                ›
              </Text>
            </Button>
          ) : null}

          {editingSkills && <View aria-hidden="true" className="se-mask" />}
          <View className={"workspace-section workspace-section--skills" + (editingSkills ? " se-active" : "")}>
            {editingSkills ? (
              <View aria-label="编辑技能" className="skills-toolbar se-actions">
                <Button className="slot-exchange" hoverClass="button-hover" onClick={() => setSkillDraft(null)}>取消</Button>
                <Text>点选换招 · 拖动换位</Text>
                <Button className="slot-exchange se-done" hoverClass="button-hover" onClick={finishSkillEdit}>完成</Button>
              </View>
            ) : <View aria-label="技能操作" className="skills-toolbar">
              <ModeSwitch
                onChange={(value) => value !== state.mode && store.dispatch({ type: "mode/set", value })}
                value={state.mode}
              />
              {state.mode === "four" && activeConfiguration.spiritId ? (
                <Button className="slot-exchange" hoverClass="button-hover" onClick={startSkillEdit}>编辑技能</Button>
              ) : null}
              {teamAnalysisEnabled || quickUndoEnabled ? (
                <View aria-label="技能辅助操作" className="skills-toolbar__actions">
                  {teamAnalysisEnabled ? (
                    <Button
                      aria-label="手机打开队伍防守面分析"
                      className="team-analysis-quick"
                      hoverClass="team-analysis-entry--pressed"
                      onClick={() => setActiveLayer("team-analysis")}
                    >
                      <Text>队伍</Text>
                      <Text className="team-analysis-quick__count">
                        {teamAnalysisMembers.filter(Boolean).length}/6
                      </Text>
                    </Button>
                  ) : null}
                  {quickUndoEnabled ? (
                    <Button
                      aria-label="撤回上一步"
                      aria-description={undoAction || undefined}
                      className={quickUndoDepth ? "quick-undo" : "quick-undo quick-undo--disabled"}
                      disabled={quickUndoDepth === 0}
                      hoverClass="quick-undo--pressed"
                      onClick={undoLastChange}
                    >
                      <Text aria-hidden="true" className="quick-undo__icon">↶</Text>
                      <Text className="quick-undo__label">
                        {shortUndo ? "撤回" : (
                          <><Text className={quickUndoDepth && teamAnalysisEnabled ? "undo-prefix" : ""}>撤回</Text>{undoAction}</>
                        )}
                      </Text>
                    </Button>
                  ) : null}
                </View>
              ) : null}
            </View>}
            <View className="skills-grid">
              {panels.map((panel) => (
                <View
                  aria-label={`${panel.label}技能面板`}
                  className={[
                    `skill-panel skill-panel--${panel.side}`,
                    panel.direction === direction ? "skill-panel--active" : "",
                  ].filter(Boolean).join(" ")}
                  key={panel.side}
                >
                  <Text className="skill-panel__title">
                    {panel.configuration.spiritId
                      ? resolveBattleSpirit(snapshot, panel.configuration)?.fullName
                      : panel.label}
                  </Text>
                  {state.mode === "four" ? (
                    <SkillSlots
                      avoidFooter={compactDemo && panel.direction === direction}
                      onSwap={panel.edit ? (from, to) => editSlot(to, null, from) : undefined}
                      choices={panel.choices}
                      fallbackSkills={panel.slots.map(
                        (entry) => getSkill(snapshot, entry),
                      )}
                      label={panel.label}
                      onChange={panel.edit ? editSlot : (index, value) => setFourSkill(panel.side, index, value)}
                      onSelect={(selectedSkillIndex) => {
                        setDirection(panel.direction);
                        updateDirection(panel.direction, {
                          selectedDamageSource: "skill",
                          selectedSkillIndex,
                        });
                      }}
                      onOpenResult={(selectedSkillIndex) => {
                        setDirection(panel.direction);
                        updateDirection(panel.direction, {
                          selectedDamageSource: "skill",
                          selectedSkillIndex,
                        });
                        setActiveLayer("result");
                      }}
                      presentation={panel.presentation}
                      resultsHidden={resultOpen}
                      rows={panel.edit ? [] : panel.calculation.rows}
                      selectedIndex={panel.directionState.selectedSkillIndex}
                      showSkillIcons={showSkillIcons}
                      values={panel.slots}
                    />
                  ) : (
                    <SingleSkillResultRow
                      chargePanel={chargePanel && panel.direction === direction}
                      choices={panel.choices}
                      fallbackSkill={
                        getSkill(
                          snapshot,
                          panel.configuration.skills.single,
                        ) ?? panel.calculation.rows[0]
                      }
                      label={`${panel.label}单技能`}
                      onChange={(value) => {
                        setDirection(panel.direction);
                        setSingleSkill(panel.side, value);
                        updateDirection(panel.direction, {
                          selectedDamageSource: "skill",
                        });
                      }}
                      onOpen={() => {
                        setDirection(panel.direction);
                        updateDirection(panel.direction, {
                          selectedDamageSource: "skill",
                        });
                      }}
                      onOpenResult={() => {
                        setDirection(panel.direction);
                        setActiveLayer("result");
                      }}
                      resultsHidden={resultOpen}
                      row={panel.calculation.rows[0]}
                      selected={panel.direction === direction}
                      showSkillIcons={showSkillIcons}
                      value={panel.configuration.skills.single}
                    />
                  )}
                </View>
              ))}
            </View>
            {!editingSkills && <BattleExtras state={state} snapshot={snapshot} direction={direction} petImages={petImages}
              onReplace={(value) => dispatchWithUndo({ type: "state/replace", value })} />}
            {state.mode === "single" ? (
              <View className="active-skill-conditions">
                {!compactDemo ? <View className="active-skill-conditions__heading">
                  <Text className="active-skill-conditions__title">
                    当前技能参数
                  </Text>
                  <Text className="active-skill-conditions__context">
                    {labels[activeSide]} · {selectedSkill?.name ?? "未选择技能"}
                  </Text>
                </View> : null}
                <SkillConditionEditor
                  linkedCharge={linkedCharge}
                  collapsible={compactDemo}
                  context={conditionContext}
                  direction={conditionDirection}
                  onContextChange={updateSkillContext}
                  onDirectionChange={updateSkillDirection}
                  presentation={activePresentation}
                  result={calculation.rows[0]}
                  skill={selectedSkill}
                />
              </View>
            ) : null}
          </View>


        </View>

        <ResultBar
          onHeightChange={onResultBarHeightChange}
          targetKey={`${direction}:${state.sides[targetSide].spiritId}:${state.sides[targetSide].battleForm?.spiritId ?? ""}`}
          onOpenComparison={damageComparisonEnabled && selectedSkill ? () => {
            setComparisonSource(captureDamageComparison(store.getState(), direction, configPresetsBySpirit));
            setActiveLayer("damage-comparison");
          } : undefined}
          mode={state.mode}
          onCurrentHpChange={setTargetHp}
          onOpen={openResults}
          open={resultOpen}
          ref={resultTriggerRef}
          selectedSkillIndex={activeDirectionState.selectedSkillIndex}
          view={calculation}
        />
      </View>

      {conditionsOpen ? (
        <View
          className="conditions-sheet__overlay"
          onClick={() => setActiveLayer(null)}
        >
          <View
            aria-label="战斗条件"
            className="conditions-sheet"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
          >
            <View className="conditions-sheet__header">
              <View className="conditions-sheet__heading">
                <Text className="conditions-sheet__title">战斗条件</Text>
                <Text className="conditions-sheet__subtitle">
                  {labels[activeSide]} · {selectedSkill?.name ?? "未选择技能"}
                </Text>
              </View>
              <Button
                aria-label="关闭战斗条件"
                className="conditions-sheet__close"
                onClick={() => setActiveLayer(null)}
              >
                完成
              </Button>
            </View>
            <View className="conditions-sheet__content">
              <BattleEnvironmentEditor
                defenderMaxHp={calculation.defenderMaxHp}
                direction={activeDirectionState}
                onCurrentHpChange={setTargetHp}
                onRainChange={setGlobalRain}
                onWeatherChange={setGlobalWeather}
                negativeStatusEnabled={negativeStatusEnabled}
              />
              {!compactDemo ? (
                <ActiveAbilityStageBar
                  direction={direction}
                  onChange={(role, value) => updateDirection(direction, {
                    overrides: { [`${role}LevelStage`]: value },
                  })}
                  state={activeDirectionState}
                  skillOverrides={selectedSlotDetails.overrides}
                />
              ) : null}
              {negativeStatusEnabled ? (
                <NegativeStatusEditor
                  labels={labels}
                  onChange={(side, key, value) => dispatchWithUndo({
                    key,
                    side,
                    type: "negative-status/update",
                    value,
                  })}
                  statuses={state.negativeStatuses}
                />
              ) : null}
              <TraitConditionEditor
                battleContext={activeDirectionState.context}
                onChange={setTraitValue}
                values={{
                  attacker: state.sides.attacker.traitValues,
                  defender: state.sides.defender.traitValues,
                }}
                views={traitViews}
              />
              <BattleMarksEditor
                labels={labels}
                marks={state.marks}
                onChange={setMark}
              />
              <BattleAdvancedEditor
                direction={activeDirectionState}
                onChange={(value) => updateDirection(direction, value)}
              />
            </View>
          </View>
        </View>
      ) : null}

      {parameterSide ? (
        <CombatantParameterSheet
          showSkillIcons={showSkillIcons}
          sideLabel={labels[parameterSide]}
          calculation={calculation}
          imageUrl={getSpiritImageUrl(petImages, parameterSide === "attacker" ? attacker : defender)}
          onSavePreset={onPresetAllocationChange && !state.sides[parameterSide].battleForm
            ? () => onPresetAllocationChange(store.getState().sides[parameterSide])
            : undefined}
          configuration={state.sides[parameterSide]}
          onAnalyze={() => openAbility({
            snapshot,
            store,
            side: parameterSide,
            onApply: (next) => {
              if (store.getState() !== state) return false;
              dispatchWithUndo({ type: "state/replace", value: next }, { label: "培养" });
              return true;
            },
          })}
          onClose={() => setActiveLayer(null)}
          onIvChange={(stat, value) => setIv(parameterSide, stat, value)}
          onNatureChange={(value) => setNature(parameterSide, value)}
          open
          side={parameterSide}
          snapshot={snapshot}
        />
      ) : null}

      <TeamTypeAnalysisSheet
        store={store}
        members={teamAnalysisMembers}
        onClose={() => setActiveLayer(null)}
        onMembersChange={onTeamAnalysisMembersChange}
        open={activeLayer === "team-analysis"}
        petImages={petImages}
        snapshot={snapshot}
      />

      <ResultSheet
        linkedCharge={linkedCharge}
        actions={resultActions}
        activeActionKeys={activeActionKeys}
        actionFeedback={actionFeedback}
        hiddenActionKeys={selectedStatusAction ? [selectedStatusAction.key] : []}
        onActionControlChange={updateResultActionControl}
        onApplyAction={applyResultAction}
        onClose={closeResults}
        onNegativeStatusRepeatChange={updateNegativeStatusRepeat}
        onSkillConditionContextChange={updateSkillContext}
        onSkillConditionDirectionChange={updateSkillDirection}
        onSelectSkill={(selectedSkillIndex) => updateDirection(direction, {
          selectedDamageSource: "skill",
          selectedSkillIndex,
        })}
        onSelectBloodline={() => updateDirection(direction, {
          selectedDamageSource: "bloodline",
        })}
        onSelectTrait={() => updateDirection(direction, {
          selectedDamageSource: "trait",
        })}
        onTraitHitCountChange={(traitDamageHitCount) =>
          updateDirection(direction, { traitDamageHitCount })
        }
        open={resultOpen}
        selectedIndex={activeDirectionState.selectedSkillIndex}
        shareCompleteness={sharePayloadMeta.completeness}
        shareRequiresLatestClient={sharePayloadMeta.requiresLatestClient}
        shareSummary={shareSummary}
        showSkillConditions={Boolean(selectedSkill)}
        showTypeAnalysis={showTypeAnalysis}
        skillConditionContext={conditionContext}
        skillConditionDirection={conditionDirection}
        skillConditionPresentation={activePresentation}
        skillConditionSkill={selectedSkill}
        skillConditionStatusActivation={selectedStatusAction ? {
          active: selectedStatusActionActive,
          available: true,
          negativeStatus: selectedStatusAction.negativeStatusToggle,
          repeatableUse: selectedStatusAction.negativeStatusApplication && !selectedStatusAction.negativeStatusToggle,
          onToggle: () => applyResultAction(selectedStatusAction),
          onTriggerCountChange: (count) => updateStatusTriggerCount(
            selectedStatusAction,
            count,
          ),
          onHitCountChange: (count) => updateStatusHitCount(
            selectedStatusAction,
            count,
          ),
        } : null}
        traitDamageHitCount={activeDirectionState.traitDamageHitCount}
        view={calculation}
      />
      {damageComparisonEnabled && activeLayer === "damage-comparison" && comparisonSource ? <DamageComparisonSheet
        key={damageComparisonSourceKey(comparisonSource)} preferences={comparisonPreferences} onPreferencesChange={setComparisonPreferences}
        snapshot={snapshot} source={comparisonSource} petImages={petImages}
        onClose={() => setActiveLayer(null)}
        onImport={(spirit, templateId, selectedSkillIndex, inheritTargetStatuses) => {
          const before = store.getState();
          if (JSON.stringify(before) !== JSON.stringify(comparisonSource.state)) {
            Taro.showToast({ icon: "none", title: "主配置已变化，请重新打开承伤对比" });
            return;
          }
          const value = importDamageComparisonCandidate({ snapshot, ...comparisonSource, spirit, templateId, selectedSkillIndex, inheritTargetStatuses });
          dispatchWithUndo({ type: "state/replace", value: { ...value, activeDirection: comparisonSource.direction } }, { label: "代入" });
          setComparisonUndo({ before, after: store.getState() });
          setActiveLayer(null);
        }}
      /> : null}
      {comparisonUndo?.after === state ? (
        <View className="dc-notice" role="status">
          <Text>{DAMAGE_COMPARISON_IMPORT_NOTICE}</Text>
          <Button className="dc-button" onClick={() => {
            if (quickUndoEnabled) undoLastChange();
            else store.dispatch({ type: "state/replace", value: comparisonUndo.before });
            setComparisonUndo(null);
          }}>撤回代入</Button>
        </View>
      ) : null}
    </View>
  );
}
