import { Button, Image, Text, View } from "@tarojs/components";
import arrowsLeftRightIcon from "../assets/icons/arrows-left-right.png";

export default function DirectionSwitch({ direction, onSwap }) {
  return (
    <View className="direction-switch">
      <View className="direction-switch__copy">
        <Text className="direction-switch__label">当前计算方向</Text>
        <Text className="direction-switch__value">{direction === "reverse" ? "防守方对攻击方" : "攻击方对防守方"}</Text>
      </View>
      <Button
        aria-label="切换计算方向"
        className="direction-switch__button"
        hoverClass="button-hover"
        onClick={onSwap}
      >
        <Text className="skill-picker__a11y">切换计算方向</Text>
        <Image
          alt="交换攻守"
          aria-label="交换攻守"
          className="direction-switch__icon"
          mode="aspectFit"
          src={arrowsLeftRightIcon}
        />
      </Button>
    </View>
  );
}
