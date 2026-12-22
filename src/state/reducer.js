import { getLegacySilverEnergyInput } from "../features/s5-preview/energy-input-migration.js";
import { getS5PreviewTraitInputs } from "../domain/s5-preview-traits.js";
import { S5_PREVIEW_MECHANICS } from "../features/s5-preview/mechanics.js";
import { getLegacyAbuLevelInputs, getLegacyMinggulongLevelInputs } from "../features/s5-preview/level-input-migration.js";
import { normalizeNatureId } from "../domain/natures.js";
import { getLegacyGoldChargeInputs } from "../features/s5-preview/charge-input-migration.js";
import { recordManualGainChanges } from "../domain/gain-provenance.js";
import { reconcileWeatherAction } from "./weather.js";
import { normalizeMarkSlot } from "../domain/marks.js";
import { MOON_MEMORY_TRAIT_LIMIT } from "../domain/moon-memory.js";
import { reconcileSkillLoadout } from "../domain/skill-loadout.js";
import {
  NEGATIVE_STATUS_KEYS,
  normalizeNegativeStatusSide,
} from "../domain/negative-status.js";

const PREVIEW_OWNER_CONTEXT_KEYS = [...new Set(["attacker", "defender"].flatMap(role => {
  const controls = Object.keys(S5_PREVIEW_MECHANICS).flatMap(mechanicKey =>
    getS5PreviewTraitInputs({ previewIdentity: { catalogId: "s5-controls", mechanicKey } }, role) ?? []);
  const sixFaceDice = getS5PreviewTraitInputs({ previewIdentity: {
    catalogId: "s5-controls", mechanicKey: "diliutun", key: "diliutun",
  } }, role) ?? [];
  return [...controls, ...sixFaceDice, ...getLegacyGoldChargeInputs(role), getLegacySilverEnergyInput(role),
    ...getLegacyAbuLevelInputs(role), ...getLegacyMinggulongLevelInputs(role)]
    .filter(control => control.scope !== "battle")
    .flatMap(control => [control.id, `${control.source}.${control.contextKey}`, control.contextKey]);
}))];

function swapPreviewTraitCounters(directions) {
  if (!directions?.forward?.context || !directions?.reverse?.context) return directions;
  // These inputs belong to a spirit, while existing formal direction settings
  // and battle-wide weather retain their original swap semantics.
  const keys = PREVIEW_OWNER_CONTEXT_KEYS;
  if (!keys.some(key => Object.hasOwn(directions.forward.context, key) || Object.hasOwn(directions.reverse.context, key))) return directions;
  return Object.fromEntries(Object.entries(directions).map(([direction, value]) => {
    if (!["forward", "reverse"].includes(direction)) return [direction, value];
    const context = { ...value.context };
    const other = directions[direction === "forward" ? "reverse" : "forward"].context;
    for (const key of keys) {
      delete context[key];
      if (Object.hasOwn(other, key)) context[key] = other[key];
    }
    return [direction, { ...value, context }];
  }));
}

const DIRECTIONS = new Set(["forward", "reverse"]);
const SIDES = new Set(["attacker", "defender"]);
const DIRECTION_INPUTS = new Set([
  "selectedSkillIndex",
  "selectedDamageSource",
  "reduction",
  "hitCount",
  "statusTriggerCount",
  "traitDamageHitCount",
  "starfallStacks",
  "finalDamageMultiplier",
  "currentHp",
  "context",
  "overrides",
]);

function requireDirection(action) {
  if (!DIRECTIONS.has(action.direction)) {
    throw new TypeError(`动作 ${action.type} 缺少有效方向`);
  }

  return action.direction;
}

function requireSide(action) {
  if (!SIDES.has(action.side)) {
    throw new TypeError(`动作 ${action.type} 缺少有效阵营`);
  }

  return action.side;
}

function requireNonEmptyString(value, message) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new TypeError(message);
  }
  return value;
}

function updateSide(state, action, updater) {
  const side = requireSide(action);
  return {
    ...state,
    sides: {
      ...state.sides,
      [side]: updater(state.sides[side]),
    },
  };
}

function cloneSkillEntry(entry) {
  if (!entry || typeof entry !== "object") return entry;
  if (typeof globalThis.structuredClone === "function") {
    return globalThis.structuredClone(entry);
  }
  return JSON.parse(JSON.stringify(entry));
}

export function calculatorReducer(state, action) {
  return reconcileWeatherAction(state, reduceCalculatorAction(state, action), action);
}

function reduceCalculatorAction(state, action) {
  switch (action.type) {
    case "calculation-option/set-negative-status":
      return {
        ...state,
        calculationOptions: {
          ...(state.calculationOptions ?? {}),
          includeNegativeStatusSettlement: Boolean(action.value),
        },
      };
    case "negative-status/update": {
      const side = requireSide(action);
      if (!NEGATIVE_STATUS_KEYS.includes(action.key)) {
        throw new TypeError(`未知负面状态 ${action.key}`);
      }
      const current = normalizeNegativeStatusSide(state.negativeStatuses?.[side]);
      return {
        ...state,
        negativeStatuses: {
          ...state.negativeStatuses,
          [side]: normalizeNegativeStatusSide({
            ...current,
            [action.key]: action.value,
          }),
        },
      };
    }
    case "battle/set-rain": {
      const weatherRainTurns = Math.min(
        8,
        Math.max(0, Math.floor(Number(action.value) || 0)),
      );
      return {
        ...state,
        directions: Object.fromEntries(
          Object.entries(state.directions).map(([direction, value]) => [
            direction,
            {
              ...value,
              context: {
                ...(value.context ?? {}),
                weatherRainTurns,
                weatherThunder: false,
                weatherSandstorm: false,
                weatherBlizzard: false,
                weatherDream: false,
                weatherTurns: weatherRainTurns,
              },
            },
          ]),
        ),
      };
    }
    case "battle/set-trait-control": {
      const direction = requireDirection(action);
      if (typeof action.key !== "string" || action.key.length === 0) {
        throw new TypeError("特性控件缺少稳定标识");
      }
      const source = action.key.startsWith("attackerTrait.")
        ? "attackerTrait"
        : action.key.startsWith("defenderTrait.")
          ? "defenderTrait"
          : null;
      const target = source === "attackerTrait"
        ? "defenderTrait"
        : source === "defenderTrait"
          ? "attackerTrait"
          : null;
      const mirroredKey = target
        ? `${target}.${action.key.slice(source.length + 1)}`
        : null;
      const otherDirection = direction === "forward" ? "reverse" : "forward";
      return {
        ...state,
        directions: {
          ...state.directions,
          [direction]: {
            ...state.directions[direction],
            context: {
              ...(state.directions[direction].context ?? {}),
              [action.key]: action.value,
            },
          },
          ...(mirroredKey
            ? {
                [otherDirection]: {
                  ...state.directions[otherDirection],
                  context: {
                    ...(state.directions[otherDirection].context ?? {}),
                    [mirroredKey]: action.value,
                  },
                },
              }
            : {}),
        },
      };
    }
    case "state/replace":
      if (
        action.value === null ||
        typeof action.value !== "object" ||
        Array.isArray(action.value)
      ) {
        throw new TypeError("替换状态必须是已校验的配置对象");
      }
      return action.value;
    case "mode/set":
      if (action.value !== "single" && action.value !== "four") {
        throw new TypeError("技能模式必须是 single 或 four");
      }
      return {
        ...state,
        mode: action.value,
      };
    case "mark/update": {
      const side = requireSide(action);
      if (action.polarity !== "positive" && action.polarity !== "negative") {
        throw new TypeError("印记类型必须是 positive 或 negative");
      }
      const slot = normalizeMarkSlot(action.value, action.polarity);
      const legacyDirection = side === "defender" ? "forward" : "reverse";
      return {
        ...state,
        marks: {
          ...state.marks,
          [side]: {
            ...state.marks[side],
            [action.polarity]: slot,
          },
        },
        directions:
          action.polarity === "negative"
            ? {
                ...state.directions,
                [legacyDirection]: {
                  ...state.directions[legacyDirection],
                  starfallStacks:
                    slot.id === "starfall" ? slot.stacks : 0,
                },
              }
            : state.directions,
      };
    }
    case "side/set-spirit":
      return updateSide(state, action, (side) => ({
        ...Object.fromEntries(Object.entries(side).filter(([key]) => key !== "battleForm" && key !== "s6Turn")),
        acquiredTraitIds: [],
        acquiredTraitValues: {},
        skills: Array.isArray(action.legalSkillIds)
          ? reconcileSkillLoadout(
              side.skills,
              action.legalSkillIds,
              action.capacity,
            )
          : side.skills,
        spiritId: action.value,
        traitValues: {},
      }));
    case "side/apply-preset": {
      const member = action.value;
      if (
        !member ||
        typeof member !== "object" ||
        typeof member.spiritId !== "string" ||
        !member.spiritId ||
        !member.displayIvs ||
        typeof member.displayIvs !== "object" ||
        !member.skills ||
        typeof member.skills !== "object"
      ) {
        throw new TypeError("队伍成员配置无效");
      }
      if (
        !Array.isArray(member.skills.four) ||
        (member.skills.four.length !== 4 && member.skills.four.length !== 7)
      ) {
        throw new TypeError("队伍成员技能槽数量无效");
      }
      const four = member.skills.four.map(cloneSkillEntry);
      const single = cloneSkillEntry(
        member.skills.single ?? four.find(Boolean) ?? null,
      );
      return updateSide(state, action, () => ({
        acquiredTraitIds: [],
        acquiredTraitValues: {},
        displayIvs: { ...member.displayIvs },
        nature: normalizeNatureId(member.natureId),
        skills: { four, single },
        spiritId: member.spiritId,
        traitValues: { ...(member.traitValues ?? {}) },
      }));
    }
    case "side/add-acquired-trait": {
      const traitId = requireNonEmptyString(
        action.traitId,
        "吞噬特性缺少有效标识",
      );
      return updateSide(state, action, (side) => {
        const acquiredTraitIds = side.acquiredTraitIds ?? [];
        if (
          acquiredTraitIds.includes(traitId) ||
          acquiredTraitIds.length >= MOON_MEMORY_TRAIT_LIMIT
        ) return side;
        return {
          ...side,
          acquiredTraitIds: [...acquiredTraitIds, traitId],
        };
      });
    }
    case "side/remove-acquired-trait": {
      const traitId = requireNonEmptyString(
        action.traitId,
        "吞噬特性缺少有效标识",
      );
      return updateSide(state, action, (side) => {
        const acquiredTraitValues = { ...(side.acquiredTraitValues ?? {}) };
        delete acquiredTraitValues[traitId];
        return {
          ...side,
          acquiredTraitIds: (side.acquiredTraitIds ?? []).filter(
            (id) => id !== traitId,
          ),
          acquiredTraitValues,
        };
      });
    }
    case "side/set-acquired-trait-value": {
      const traitId = requireNonEmptyString(
        action.traitId,
        "吞噬特性缺少有效标识",
      );
      const key = requireNonEmptyString(
        action.key,
        "吞噬特性控件缺少稳定标识",
      );
      return updateSide(state, action, (side) => {
        if (!(side.acquiredTraitIds ?? []).includes(traitId)) return side;
        return {
          ...side,
          acquiredTraitValues: {
            ...(side.acquiredTraitValues ?? {}),
            [traitId]: {
              ...(side.acquiredTraitValues?.[traitId] ?? {}),
              [key]: action.value,
            },
          },
        };
      });
    }
    case "side/set-trait-value":
      return updateSide(state, action, (side) => ({
        ...side,
        traitValues: {
          ...(side.traitValues ?? {}),
          [action.key]: action.value,
        },
      }));
    case "side/set-nature":
      return updateSide(state, action, (side) => ({
        ...side,
        nature: action.value,
      }));
    case "side/set-iv":
      return updateSide(state, action, (side) => {
        if (!Object.hasOwn(side.displayIvs, action.stat)) {
          throw new TypeError(`未知能力字段 ${action.stat}`);
        }

        return {
          ...side,
          displayIvs: {
            ...side.displayIvs,
            [action.stat]: action.value,
          },
        };
      });
    case "side/set-single-skill":
      return updateSide(state, action, (side) => ({
        ...side,
        skills: {
          ...side.skills,
          single: action.value,
        },
      }));
    case "side/set-four-skill":
      return updateSide(state, action, (side) => {
        if (
          !Number.isInteger(action.index) ||
          action.index < 0 ||
          action.index >= side.skills.four.length
        ) {
          throw new RangeError("技能槽位索引无效");
        }

        const four = [...side.skills.four];
        four[action.index] = action.value;
        return {
          ...side,
          skills: {
            ...side.skills,
            four,
          },
        };
      });
    case "direction/set-reduction": {
      const direction = requireDirection(action);
      return {
        ...state,
        directions: {
          ...state.directions,
          [direction]: {
            ...state.directions[direction],
            reduction: action.value,
          },
        },
      };
    }
    case "direction/set-context": {
      const direction = requireDirection(action);
      if (
        action.value === null ||
        typeof action.value !== "object" ||
        Array.isArray(action.value)
      ) {
        throw new TypeError("方向上下文必须是对象");
      }
      return {
        ...state,
        directions: {
          ...state.directions,
          [direction]: {
            ...state.directions[direction],
            context: { ...action.value },
          },
        },
      };
    }
    case "direction/update": {
      const direction = requireDirection(action);
      if (
        action.value === null ||
        typeof action.value !== "object" ||
        Array.isArray(action.value)
      ) {
        throw new TypeError("方向更新值必须是对象");
      }

      const unknownKey = Object.keys(action.value).find(
        (key) => !DIRECTION_INPUTS.has(key),
      );
      if (unknownKey) {
        throw new TypeError(`未知方向输入 ${unknownKey}`);
      }

      const current = state.directions[direction];
      const next = {
        ...current,
        ...action.value,
      };
      if (
        Object.hasOwn(action.value, "statusTriggerCount") &&
        action.value.statusTriggerCount === undefined
      ) {
        delete next.statusTriggerCount;
      }
      if (action.value.context) {
        next.context = {
          ...current.context,
          ...action.value.context,
        };
      }
      if (action.value.overrides) {
        next.overrides = {
          ...current.overrides,
          ...action.value.overrides,
        };
        if (!Object.hasOwn(action.value.overrides, "gainSources")) {
          next.overrides = recordManualGainChanges(current.overrides ?? {}, next.overrides);
        }
      }

      return {
        ...state,
        directions: {
          ...state.directions,
          [direction]: next,
        },
      };
    }
    case "sides/swap":
      return {
        ...state,
        directions: swapPreviewTraitCounters(state.directions),
        negativeStatuses: state.negativeStatuses
          ? {
              attacker: state.negativeStatuses.defender,
              defender: state.negativeStatuses.attacker,
            }
          : state.negativeStatuses,
        marks: state.marks
          ? {
              attacker: state.marks.defender,
              defender: state.marks.attacker,
            }
          : state.marks,
        sides: {
          attacker: state.sides.defender,
          defender: state.sides.attacker,
        },
      };
    default:
      return state;
  }
}
