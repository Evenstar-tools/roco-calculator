import { useRef } from "react";
import Taro from "@tarojs/taro";
import { Button, Text, View } from "@tarojs/components";
import "../styles/calculator-header.css";

export default function CalculatorHeader({ mode = "pvp", seasonId = "s5", children }) {
  const switching = useRef(false);
  async function switchTo(next) {
    if (next === mode || switching.current) return;
    switching.current = true;
    try {
      if (next === "encounter") {
        await Taro.navigateTo({ url: "/encounter/pages/index/index?season=" + seasonId });
      } else {
        const pages = Taro.getCurrentPages();
        if (pages.length > 1 && pages[pages.length - 2]?.route?.endsWith("pages/index/index")) {
          await Taro.navigateBack({ delta: 1 });
        } else {
          await Taro.reLaunch({ url: "/pages/index/index" });
        }
      }
    } catch {
      Taro.showToast({ title: "页面加载失败，请再点一次", icon: "none" });
    } finally {
      switching.current = false;
    }
  }
  return <View className="app-header calc-heading">
    <View className="app-header__identity">
      <Text className="app-header__title">洛克计算器 · <Text className="app-header__season-title">S5</Text></Text>
    </View>
    <View className="app-header__actions calc-heading__actions">
      <View className="calc-modes" role="group" aria-label="计算模式">
        {[["pvp", "PVP"], ["encounter", "奇遇"]].map(([id, name]) =>
          <Button key={id} id={"mode-" + id} aria-label={name + "计算"} aria-pressed={id === mode}
            className={"calc-mode" + (id === mode ? " calc-mode--current" : "")} hoverClass="button-hover"
            onClick={() => switchTo(id)}><Text>{name}</Text></Button>)}
      </View>
      {children}
    </View>
  </View>;
}
