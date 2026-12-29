import Taro from "@tarojs/taro";
import { useState } from "react";
import { Button, Text, Textarea, View } from "@tarojs/components";
import { battleText, copyBattleText } from "./qdmp-share.js";
import { useQdCode } from "../QdTransfer.jsx";

export default function ShareActions({ native, view, presentation }) {
  const { code } = useQdCode();
  const [fallback, showFallback] = useState("");
  const [busy, setBusy] = useState(false);
  async function copy(kind) {
    if (busy) return;
    const data = kind === "战果" ? battleText(view, presentation) : code();
    if (!data) {
      Taro.showToast({ title: "对局码暂不可用", icon: "none" });
      return;
    }
    setBusy(true);
    try {
      await copyBattleText(typeof qd === "undefined" ? Taro : qd, data);
      showFallback("");
      Taro.showToast({ title: "已复制" + kind, icon: "none" });
    } catch {
      showFallback(data);
    } finally {
      setBusy(false);
    }
  }
  return <>
    {fallback && <View className="qd-fallback">
      <Text className="qd-help">未能自动复制，请长按并全选。</Text>
      <Textarea className="qd-input" key={fallback} value={fallback} maxlength={1024} />
    </View>}
    <View className="share-preview__actions">
      <Button className="share-preview__secondary" disabled={busy} onClick={() => copy("战果")}>复制战果</Button>
      <Button className="share-preview__primary" disabled={busy} onClick={() => copy("对局码")}>复制对局码</Button>
    </View>
    {native && <Button className="qd-button" openType="share">分享配置</Button>}
  </>;
}
