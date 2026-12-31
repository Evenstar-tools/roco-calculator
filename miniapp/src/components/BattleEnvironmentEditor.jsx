import { Button, Input, Text, View } from "@tarojs/components";
import { currentWeather } from "../shared/state/weather.js";
import { WEATHER_LABELS } from "../view-models/condition-summary.js";
import CurrentHpInput from "./CurrentHpInput.jsx";

function readNumber(event, fallback = 0) {
  const raw = event?.detail?.value ?? event?.target?.value ?? "";
  if (String(raw).trim() === "") return null;
  const numeric = Number(raw);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function NumericField({ label, max, min = 0, onChange, suffix, value }) {
  return (
    <View className="battle-environment__field">
      <Text className="battle-environment__label">{label}</Text>
      <View className="battle-environment__input-wrap">
        <Input
          aria-label={label}
          className="battle-environment__input"
          inputMode="decimal"
          max={max}
          min={min}
          onInput={(event) => {
            const next = readNumber(event, min);
            if (next !== null) onChange(next);
          }}
          type="number"
          value={value}
        />
        {suffix ? <Text className="battle-environment__suffix">{suffix}</Text> : null}
      </View>
    </View>
  );
}

export default function BattleEnvironmentEditor({
  defenderMaxHp,
  direction,
  onCurrentHpChange,
  onRainChange,
  onWeatherChange,
  negativeStatusEnabled = false,
}) {
  const rainTurns = Math.max(
    0,
    Math.floor(Number(direction.context?.weatherRainTurns) || 0),
  );
  const weather = currentWeather(direction.context);
  const selectWeather = (value) => {
    if (onWeatherChange) onWeatherChange(value);
    else if (value === "none" || value === "rain") onRainChange(value === "none" ? 0 : rainTurns || 8);
  };

  return (
    <View aria-label="常用条件" className="battle-environment">
      <View className="battle-environment__grid">
        <View className="battle-environment__field">
          <Text className="battle-environment__label">目标当前生命</Text>
          <View className="battle-environment__input-wrap">
            <CurrentHpInput label="目标当前生命" className="battle-environment__input"
              maxHp={defenderMaxHp} onChange={onCurrentHpChange}
              value={direction.currentHp ?? defenderMaxHp} />
            <Text className="battle-environment__suffix">{defenderMaxHp ? `/ ${defenderMaxHp}` : "HP"}</Text>
          </View>
        </View>
        <View className="battle-environment__weather">
          <Text className="battle-environment__label">天气</Text>
          <View className="battle-environment__weather-choices">
            {Object.entries(WEATHER_LABELS).map(([value, label]) => (
              <Button
                key={value}
                aria-label={label}
                aria-pressed={weather === value}
                className={weather === value
                  ? "battle-environment__weather-button battle-environment__weather-button--active"
                  : "battle-environment__weather-button"}
                onClick={() => selectWeather(value)}
              >
                {value === "none" ? "无" : label}
              </Button>
            ))}
          </View>
          {weather === "dream" ? (
            <View className="battle-environment__hint">
              <Text>持续 {direction.context.weatherTurns || 8} 回合</Text>
              <Text>先手度相同，慢者先动</Text>
            </View>
          ) : weather === "thunder" ? (
            <Text className="battle-environment__hint">
              {negativeStatusEnabled ? "结算时引电 +1 层" : "开启负面状态结算后，引电 +1 层"}
            </Text>
          ) : weather === "sandstorm" || weather === "blizzard" ? (
            <Text className="battle-environment__hint">仅作用于相关技能和特性，无通用伤害加成</Text>
          ) : weather === "rain" ? (
            <NumericField
              label="雨天回合"
              max={8}
              onChange={(value) => onRainChange(Math.min(
                8,
                Math.max(0, Math.floor(value)),
              ))}
              suffix="回合"
              value={rainTurns}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}
