import "../platform/runtime-compat.js";
import { useEffect, useState } from "react";
import Taro from "@tarojs/taro";
import { View } from "@tarojs/components";
import { currentRanking, closeRanking } from "../services/ranking-bridge.js";
import { openAbility } from "../services/ability-bridge.js";
import RankingSheet from "../components/RankingSheet.jsx";
import "./index.css";

function leave() {
  return Taro.navigateBack({ delta: 1 }).catch(() => Taro.reLaunch({ url: "/pages/index/index" }));
}

export default function RankingPage() {
  const [entry] = useState(currentRanking);
  useEffect(() => {
    if (!entry) leave();
    return () => closeRanking(entry);
  }, [entry]);
  const [trial] = useState(() => entry?.filters?.trial ?? {});
  if (!entry) return null;
  const { kind, snapshot, petImages, filters, season, classicCalculatorColorsEnabled } = entry;
  return (
    <View className={`page ranking-page page--season-${season}${classicCalculatorColorsEnabled ? " page--classic-calculator-colors" : ""}`}>
      <RankingSheet kind={kind} snapshot={snapshot} petImages={petImages} filters={filters} onClose={leave}
        onTrial={(onLocate, rankingData) => {
          if (filters) filters.trial = trial;
          return openAbility({ snapshot: rankingData, mode: "speed", onLocate, trial });
        }} />
    </View>
  );
}
