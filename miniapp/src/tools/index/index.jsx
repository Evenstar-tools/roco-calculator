import "../../platform/runtime-compat.js";
import { useEffect, useState } from "react";
import { useNativeTitle } from "../../services/use-native-title.js";
import { toolConnection, closeTool } from "../../services/tool-bridge.js";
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
  const [detail, setDetail] = useState(null);
  const native = useNativeTitle(key === "balance" ? "平衡回顾" : title) && !detail;
  const inspect = (spirit, skill) => setDetail({ spirit, skill });
  return <View className={"page page--season-s6 rt-page" + (native ? " rt-native" : "")}>
    {!native && <>
    <SeasonBackdrop seasonId="s6" />
    <View className="rt-head">
      <Action kind="back" onClick={detail ? () => setDetail(null) : () => leave(Tool)}>‹ 返回</Action>
      <Text>{detail ? "技能检索" : title}</Text>
    </View>
    </>}
    {Tool === StatusReference ? <StatusReference connection={connection} /> :
    <ScrollView scrollY className={detail ? "rt-hidden" : "rt-scroll"}>
      <View className="rt-body">{Tool
        ? <Tool snapshot={snapshot} inspect={inspect} connection={connection} loadCatalog={loadCatalog} />
        : <View className="rt-empty">该工具暂不可用，请返回工具箱</View>}</View>
    </ScrollView>}
    {detail && <ScrollView scrollY className="rt-scroll"><View className="rt-body">
      <Skills initial={detail} loadCatalog={loadCatalog} />
    </View></ScrollView>}
  </View>;
}
