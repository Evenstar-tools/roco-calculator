import Taro from "@tarojs/taro";
import { useState } from "react";
import { Button, Text, Textarea, View } from "@tarojs/components";
import { battleText, copyBattleText } from "./qdmp-share.js";

export default function ShareActions({ native, view, presentation }) {
  const [fallback, showFallback] = useState("");
  const [busy, setBusy] = useState(false);
  async function copy() {
    if (busy) return;
    const data = battleText(view, presentation);
    setBusy(true);
    try {
      await copyBattleText(typeof qd === "undefined" ? Taro : qd, data);
      showFallback("");
      Taro.showToast({ title: "已复制战果", icon: "none" });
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
    <View className="share-preview__actions" style={native ? undefined : { gridTemplateColumns: "1fr" }}>
      <Button className="share-preview__primary" disabled={busy} onClick={copy}>复制战果</Button>
      {native && <Button className="qd-button" openType="share">分享配置</Button>}
    </View>
  </>;
}
