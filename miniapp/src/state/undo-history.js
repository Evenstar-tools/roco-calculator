import { NEGATIVE_STATUS_DEFINITIONS } from "../shared/domain/negative-status.js";

export function undoLabel({ type, value, key }) {
  if (type === "negative-status/update") return NEGATIVE_STATUS_DEFINITIONS[key]?.label || "异常";
  if (type === "battle/set-rain") return "天气";
  if (type === "direction/activate") return "换向";
  if (type === "side/set-iv") return "个体";
  if (type === "side/set-nature") return "性格";
  if (type === "direction/update") {
    if (value?.currentHp !== undefined) return "血量";
    if (value?.selectedSkillIndex !== undefined) return "选招";
    if (value?.hitCount !== undefined) return "连击";
    if (Object.keys(value?.overrides ?? {}).some(key => key.endsWith("LevelStage"))) return "层数";
    if (value?.overrides) return "威力";
  }
  if (type.includes("skill")) return "换招";
  if (type.includes("trait")) return "特性";
  if (type.startsWith("mark/")) return "印记";
  return "调整";
}

function normalizedRememberSides(value) {
  if (!value) return [];
  return Array.isArray(value) ? value.filter(Boolean) : [value];
}

export function createUndoHistory({ limit = 50, coalesceMs = 400 } = {}) {
  let entries = [];

  function record(state, {
    batchToken = null,
    groupKey = null,
    label = "调整",
    now = Date.now(),
    rememberSide = null,
  } = {}) {
    const last = entries.at(-1);
    const sameBatch = batchToken !== null && last?.batchToken === batchToken;
    const sameRapidControl = Boolean(
      groupKey && label !== "换向" &&
      last?.groupKey === groupKey &&
      now - last.timestamp <= coalesceMs,
    );
    if (sameBatch || sameRapidControl) {
      for (const side of normalizedRememberSides(rememberSide)) {
        last.rememberSides.add(side);
      }
      last.timestamp = now;
      if (batchToken !== null) last.batchToken = batchToken;
      return entries.length;
    }

    entries.push({
      batchToken,
      groupKey,
      label,
      rememberSides: new Set(normalizedRememberSides(rememberSide)),
      state,
      timestamp: now,
    });
    if (entries.length > limit) entries = entries.slice(-limit);
    return entries.length;
  }

  function undo() {
    const entry = entries.pop();
    if (!entry) return null;
    return {
      rememberSides: [...entry.rememberSides],
      state: entry.state,
    };
  }

  return {
    clear() {
      entries = [];
    },
    record,
    syncApplication({ kind, before }) {
      if (kind === "apply") return record(before, { label: "代入" });
      const last = entries.at(-1);
      if (kind === "restore" && last?.label === "代入" && last.state === before) entries.pop();
      return entries.length;
    },
    peekLabel() {
      return entries.at(-1)?.label ?? "";
    },
    size() {
      return entries.length;
    },
    undo,
  };
}
