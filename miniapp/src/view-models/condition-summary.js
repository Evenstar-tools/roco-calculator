import { NEGATIVE_STATUS_DEFINITIONS, normalizeNegativeStatusSide } from "../shared/domain/negative-status.js";
import { currentWeather } from "../shared/state/weather.js";

export const WEATHER_LABELS = {
  none: "无天气",
  rain: "雨天",
  thunder: "雷暴",
  sandstorm: "沙暴",
  blizzard: "暴风雪",
  dream: "霞光梦境",
};

function differs(value, defaultValue) {
  if (value === undefined || value === null || value === "") return false;
  return !Object.is(value, defaultValue);
}

function activeMarkCount(marks) {
  return Object.values(marks ?? {}).filter(
    (slot) => slot?.id && Number(slot.stacks) > 0,
  ).length;
}

// 过充电由储备金接管时只编辑特性的正式聚能次数，不能回写为当前技能的条件。
export function linkedChargeControl(state, attacker, onChange) {
  const owner = state.sides?.[attacker?.ownerSide];
  const control = attacker?.controls?.find(item => item.contextKey === "attackerTraitS5ChargeCount");
  if (!owner || owner.ignoreTraits || !control) return null;
  const values = owner.traitValues ?? {};
  return {
    control,
    value: values[control.canonicalKey] ?? values[control.id] ?? control.defaultValue ?? 0,
    onChange: value => onChange(attacker.ownerSide, control.canonicalKey, value, control),
  };
}

// 选招和记忆用稳定 ID，旧配置可能只存了带前缀或裸字段。实时联动值来自对局。
export function skillInputValue(context, input) {
  const key = input.contextKey ?? input.key ?? input.id;
  if (["attackerHpPercent", "enemyStarfallMarks", "burstSourceChargeMark"].includes(key)) {
    return context[key] ?? input.defaultValue;
  }
  return context[input.id] ?? context[`${input.source}.${key}`] ?? context[key] ?? input.defaultValue;
}

function targetConditions(state, direction, view) {
  if (!view || !state.calculationOptions?.includeNegativeStatusSettlement) return [];
  const settlement = view.selectedResult?.negativeStatusSettlement;
  if (!settlement || settlement.skipped) {
    // 直伤击倒时结算快照还包含技能及天气可能新增的层数，只读面板原有设置。
    const target = direction === "reverse" ? "attacker" : "defender";
    const configured = normalizeNegativeStatusSide(state.negativeStatuses?.[target]);
    return Object.entries(configured).filter(([, count]) => count > 0)
      .map(([key, count]) => `目标${NEGATIVE_STATUS_DEFINITIONS[key].label} ×${count}（未结算）`);
  }
  return [...(settlement.breakdown ?? []), { ...settlement.freeze, label: "冻结" }]
    .filter(item => item.stacks > 0)
    .sort((a, b) => Number(!!a.immune) - Number(!!b.immune))
    .map(item => item.immune ? item.label + "免疫" : `目标${item.label} ×${item.stacks}`);
}

export function createConditionSummary({
  direction,
  includeHealth = true,
  state,
  traitViews,
  view,
}) {
  const directionState = state.directions[direction] ?? {};
  const context = directionState.context ?? {};
  const labels = targetConditions(state, direction, view);
  const charge = linkedChargeControl(state, traitViews?.attacker);
  if (charge?.value > 0) labels.unshift(`储备金 · 聚能 ${charge.value} 次`);

  const weather = currentWeather(context);
  if (weather === "rain") labels.push(`雨天 ${Math.floor(context.weatherRainTurns)} 回合`);
  else if (weather === "thunder") labels.push("雷鸣");
  else if (weather !== "none") labels.push(WEATHER_LABELS[weather]);
  if (includeHealth && directionState.currentHp !== null && directionState.currentHp !== undefined) {
    labels.push(`目标 HP ${Math.max(0, Number(directionState.currentHp) || 0)}`);
  }
  const reduction = Number(directionState.reduction);
  if (Number.isFinite(reduction) && reduction !== 1) {
    labels.push(`减伤 ${Math.round((1 - reduction) * 100)}%`);
  }
  const finalMultiplier = Number(directionState.finalDamageMultiplier);
  if (Number.isFinite(finalMultiplier) && finalMultiplier !== 1) {
    labels.push(`终伤 ×${Number(finalMultiplier.toFixed(2))}`);
  }
  const activeTraits = Object.values(traitViews ?? {}).reduce((count, view) => {
    if (!view) return count;
    const values = state.sides[view.ownerSide]?.traitValues ?? {};
    return count + (view.controls ?? []).filter((control) => {
      if (control === charge?.control) return false;
      const value = control.scope === "battle"
        ? context[control.id]
        : values[control.canonicalKey];
      return differs(value, control.defaultValue);
    }).length;
  }, 0);
  if (activeTraits > 0) labels.push(`特性 ${activeTraits}`);

  const activeMarks = Object.values(state.marks ?? {}).reduce(
    (count, marks) => count + activeMarkCount(marks),
    0,
  );
  if (activeMarks > 0) labels.push(`印记 ${activeMarks}`);

  return {
    count: labels.length,
    labels,
  };
}
