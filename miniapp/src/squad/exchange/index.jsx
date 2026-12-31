import { useEffect, useRef, useState } from "react";
import { Button, Text, Textarea, View } from "@tarojs/components";
import { readCode } from "../model.js";
import { importHint } from "../../state/import-hint.js";
import { clipboard, scanLabel, scanLineup, cancelled } from "./host.js";
import Preview from "./Preview.jsx";
import Share from "./Share.jsx";
import "./index.css";

export default function Exchange({ code, setCode, setError, team, snapshot, attempt, addTeam, onUpdateTeam }) {
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState("");
  const request = useRef(0);
  const scan = scanLabel();
  useEffect(() => () => { request.current++; }, []);

  function edit(value) {
    request.current++;
    setBusy("");
    setError(importHint(value, "squad"));
    setPreview(null);
    setCode(value);
  }

  function parse(value) {
    const hint = importHint(value, "squad");
    if (hint) return setError(hint);
    attempt(() => {
      const draft = readCode(value, snapshot);
      edit(value);
      setPreview(draft);
    });
  }

  async function receive(source) {
    const current = ++request.current;
    setBusy(source);
    try {
      const value = source === "scan" ? await scanLineup() : (await clipboard()).data;
      if (current !== request.current) return;
      if (!value?.trim()) {
        setError(source === "scan" ? "未识别到阵容码，请重新扫码或粘贴" : "剪贴板为空，请手动粘贴");
        return;
      }
      // Do not replace a hand-edited draft with an unrelated QR or a broken link.
      parse(value);
    } catch (e) {
      if (current === request.current && !cancelled(e)) {
        setError(source === "scan" ? "扫码失败，请重试或粘贴阵容码" : "无法读取剪贴板，请手动粘贴");
      }
    } finally {
      if (current === request.current) setBusy("");
    }
  }

  if (preview) return <Preview draft={preview} snapshot={snapshot}
    onEdit={() => edit(code)} onSave={next => attempt(() => addTeam(next))} />;

  return <View className="sq-card sq-ex">
    <View className="sq-row">
      <Text className="sq-strong sq-fit">导入新队伍</Text>
      <Text className="sq-secondary">阵容码或官方分享链接</Text>
    </View>
    <Textarea className="sq-ex-input" aria-label="阵容码或分享链接" maxlength={-1}
      placeholder="游戏或千岛阵容码、官方分享链接" value={code}
      onInput={event => edit(event.detail?.value ?? event.target?.value ?? "")} />
    <View className="sq-row">
      <Button className="sq-btn sq-fit" disabled={busy === "paste"} onClick={() => receive("paste")}>
        {busy === "paste" ? "读取中…" : "粘贴"}</Button>
      {scan && <Button className="sq-btn sq-fit" disabled={busy === "paste"}
        onClick={() => busy === "scan" ? edit(code) : receive("scan")}>
        {busy === "scan" ? "取消扫码" : scan}</Button>}
      <Button className="sq-btn sq-fit sq-primary" disabled={!code.trim() || !!busy || !!importHint(code, "squad")}
        onClick={() => parse(code)}>预览阵容</Button>
    </View>
    <View className="sq-rule" />
    <Share {...{ team, snapshot, onUpdateTeam, setError }} />
  </View>;
}
