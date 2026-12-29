import { Button, Text, View } from "@tarojs/components";
import CurrentHpInput from "./CurrentHpInput.jsx";

export default function BattleConditionStrip({
  currentHp,
  hideHealth,
  maxHp,
  onCurrentHpChange,
  onOpen,
  open,
  summary,
  targetKey,
}) {
  const labels = summary?.labels ?? [];
  const count = Number(summary?.count) || 0;

  return (
    <View className={hideHealth ? "conditions-ribbon conditions-ribbon--inline" : "conditions-ribbon"}>
      <Button
        aria-expanded={open}
        aria-label="编辑战斗条件"
        className="conditions-ribbon__main"
        hoverClass="button-hover"
        onClick={onOpen}
      >
        <View className="conditions-ribbon__heading">
          <Text className="conditions-ribbon__title">战斗条件</Text>
          <Text className="condition-short">条件</Text>
          <Text
            className={count > 0
              ? "conditions-ribbon__count"
              : "conditions-ribbon__count conditions-ribbon__count--empty"}
          >
            {count > 0 ? `${count} 项` : "›"}
          </Text>
        </View>
        <Text className="conditions-ribbon__summary">
          {labels.length
            ? labels.slice(0, 3).join(" · ")
            : "特性 · 印记 · 环境"}
        </Text>
      </Button>
      {!hideHealth ? <View className="conditions-ribbon__health">
        <Text className="conditions-ribbon__health-label">目标 HP</Text>
        <CurrentHpInput
          label="目标当前生命"
          className="conditions-ribbon__health-input"
          maxHp={maxHp}
          onChange={onCurrentHpChange}
          resetKey={targetKey}
          value={currentHp}
        />
        <Text className="conditions-ribbon__health-max">
          {Number.isFinite(maxHp) ? `/ ${maxHp}` : "/ --"}
        </Text>
      </View> : null}
    </View>
  );
}
