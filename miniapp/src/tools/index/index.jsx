import "../../platform/runtime-compat.js";
import { useEffect, useState } from "react";
import { useNativeTitle } from "../../services/use-native-title.js";
import { toolConnection, closeTool, openTool } from "../../services/tool-bridge.js";
import Taro, { useRouter } from "@tarojs/taro";
import { ScrollView, Text, View } from "@tarojs/components";
import snapshot from "../../data/bundled-runtime.js";
import SeasonBackdrop from "../../components/SeasonBackdrop.jsx";
import { Action } from "./ui.jsx";
// A single importer keeps the compressed catalog out of Taro’s common chunk.
import { loadCatalog } from "../models/catalog.js";
import Types from "./Types.jsx";
import Balance from "./Balance.jsx";
import Skills from "./Skills.jsx";
import Transmission from "./Transmission.jsx";
import Deer from "./Deer.jsx";
import Trial from "../trial/index.jsx";
import StatusReference from "./StatusReference.jsx";
import "./index.css";

const pages = {
  types: ["属性查询", Types],
  skills: ["技能检索", Skills],
  balance: ["平衡调整回顾", Balance],
  transmission: ["传动计算器", Transmission],
  deer: ["电鹿斩杀线", Deer],
  trial: ["种族值试算", Trial],
  reference: ["异常与印记", StatusReference],
};
function leave(tool) {
  return Taro.navigateBack({ delta: 1 }).catch(() => tool === StatusReference
    ? Taro.showToast({ title: "请用系统返回", icon: "none" })
    : Taro.reLaunch({ url: "/pages/index/index" }));
}
export default function Tools() {
  const route = useRouter();
  const key = route.params?.tool;
  const [connection] = useState(() => toolConnection(key));
  useEffect(() => () => closeTool(connection), [connection]);
  const [title, Tool] = Object.hasOwn(pages, key) ? pages[key] : ["工具", null];
  const native = useNativeTitle(key === "balance" ? "平衡回顾" : title);
  // 技能检索使用自身的原生页面。系统返回和页内返回都只退一层，上一页保留筛选与位置。
  const inspect = (spirit, skill) => openTool("skills", { lookup: { spirit, skill }, from: key === "balance" ? "平衡回顾" : title })
    .catch(() => Taro.showToast({ title: "技能检索打开失败，请重试", icon: "none" }));
  return <View className={"page page--season-s6 rt-page" + (native ? " rt-native" : "")}>
    {!native && <>
    <SeasonBackdrop seasonId="s6" />
    <View className="rt-head">
      <Action kind="back" onClick={() => leave(Tool)}>‹ 返回{key === "skills" && connection?.state?.from}</Action>
      <Text>{title}</Text>
    </View>
    </>}
    {Tool === StatusReference ? <StatusReference connection={connection} /> :
    Tool === Skills ? <Skills initial={connection?.state?.lookup} loadCatalog={loadCatalog} /> :
    <ScrollView scrollY className="rt-scroll">
      <View className="rt-body">{Tool
        ? <Tool snapshot={snapshot} inspect={inspect} connection={connection} loadCatalog={loadCatalog} />
        : <View className="rt-empty">该工具暂不可用，请返回工具箱</View>}</View>
    </ScrollView>}
  </View>;
}
