import { useMemo, useRef, useState } from "react";
import { Button, Text, Textarea, View } from "@tarojs/components";
import { getSnapshotIndexes } from "../shared/domain/snapshot-indexes.js";
import { importHint } from "../state/import-hint.js";
import { mergePreview, previewLibrary } from "./model.js";
import { chooseJson, failureText, fileSupport, readClipboard } from "./files.js";

function Preview({ preview, snapshot, current, commit, cancel }) {
  const { added, unchanged, conflicts, issues, favoritesAdded } = preview;
  const [selected, setSelected] = useState(() => conflicts.filter(row => row.common).map(row => row.entry.spiritId));
  const [limit, setLimit] = useState(12);
  const [showIssues, setShowIssues] = useState(false);
  const { spirits } = getSnapshotIndexes(snapshot);
  const name = id => spirits[id].fullName;
  const changed = added.length + selected.length + favoritesAdded.length;
  const all = selected.length === conflicts.length;
  function submit() {
    const next = mergePreview(current, preview, selected);
    commit(next, "新增 " + added.length + " 条 · 更新 " + selected.length + " 条 · 新收藏 " + favoritesAdded.length + " 只");
  }
  return <View className="lib-stack">
    <View className="lib-card lib-stack">
      <Text className="lib-name">新增 {added.length} · 冲突 {conflicts.length} · 相同 {unchanged}</Text>
      <Text>更新 {selected.length} · 保留 {conflicts.length - selected.length} · 新收藏 {favoritesAdded.length}</Text>
      {added.length ? <Text className="lib-note">新增配置　{added.slice(0, 6).map(item => name(item.spiritId)).join("、")}{added.length > 6 ? " 等" : ""}</Text> : null}
      {favoritesAdded.length ? <Text className="lib-note">新增收藏　{favoritesAdded.slice(0, 6).map(name).join("、")}{favoritesAdded.length > 6 ? " 等" : ""}</Text> : null}
      {issues.length ? <>
        <Button className="lib-btn" aria-expanded={showIssues} onClick={() => setShowIssues(!showIssues)}>
          {showIssues ? "收起" : "查看"}校验提示 · {issues.length}
        </Button>
        {showIssues ? <Text className="lib-note">{issues.join("\n")}</Text> : null}
      </> : null}
      <View className="lib-row">
        <Button className="lib-btn" onClick={cancel}>重新选择</Button>
        {changed ? <Button className="lib-btn lib-primary" onClick={submit}>确认导入</Button> : <Text>没有待写入的变更</Text>}
      </View>
    </View>
    {conflicts.length ? <>
      <View className="lib-row lib-between">
        <Text className="lib-name">冲突处理</Text>
        <Button className="lib-btn" onClick={() => setSelected(all ? [] : conflicts.map(item => item.entry.spiritId))}>
          {all ? "全部保留本机" : "全部改用导入"}
        </Button>
      </View>
      <Text className="lib-note">本机 → 导入。默认保留个人修改，只更新未改动的常用配置。</Text>
      {conflicts.slice(0, limit).map(({ entry, changes, common }) => {
        const id = entry.spiritId;
        const replace = selected.includes(id);
        return <View className="lib-card" key={id}>
          <View className="lib-row lib-between">
            <Text className="lib-name">{name(id)} · {common ? "常用" : "个人"}</Text>
            <Button className={"lib-btn" + (replace ? " lib-on" : "")} aria-pressed={replace}
              aria-label={name(id) + "改用导入"} onClick={() => setSelected(replace ? selected.filter(key => key !== id) : [...selected, id])}>
              {replace ? "采用导入" : "保留本机"}
            </Button>
          </View>
          <Text className="lib-note">{changes.join("\n")}</Text>
        </View>;
      })}
      {limit < conflicts.length ? <Button className="lib-btn" onClick={() => setLimit(limit + 12)}>更多冲突</Button> : null}
    </> : null}
  </View>;
}

export default function ImportPane({ current, snapshot, commit }) {
  const input = useRef("");
  const [preview, setPreview] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const support = useMemo(() => fileSupport(), []);
  async function check(read) {
    setBusy(true);
    setError("");
    try {
      const text = read ? await read() : input.current;
      const hint = importHint(text, "library");
      if (hint) return setError(hint);
      setPreview(previewLibrary(snapshot, current, text));
    } catch (e) { setError(failureText(e, "读取失败，请手动粘贴配置库 JSON")); }
    finally { setBusy(false); }
  }
  if (preview) return <Preview preview={preview} current={current} snapshot={snapshot} commit={commit}
    cancel={() => { input.current = ""; setReady(false); setPreview(null); }} />;
  return <View className="lib-card lib-stack">
    <View className="lib-row lib-between">
      <Text className="lib-name">国服配置库 · JSON</Text>
      {support.pick ? <Button className="lib-btn" disabled={busy} onClick={() => check(chooseJson)}>选择文件</Button> : null}
      <Button className="lib-btn" disabled={busy} onClick={() => check(readClipboard)}>读取剪贴板</Button>
    </View>
    {!support.pick ? <Text className="lib-note">当前设备仅支持文本导入</Text> : null}
    <Textarea className="lib-paste" aria-label="配置库 JSON" placeholder="粘贴 Web 或小程序配置 JSON"
      maxlength={-1} onInput={event => {
        input.current = event.detail?.value ?? event.target?.value ?? "";
        const hint = importHint(input.current, "library");
        setReady(!hint && Boolean(input.current.trim()));
        setError(hint);
      }} />
    <Text className="lib-note">最多 5 MB · 2000 条 · 确认后写入</Text>
    <Button className="lib-btn lib-primary" disabled={busy || !ready} onClick={() => check()}>预览导入</Button>
    {busy || error ? <Text role="status">{busy ? "读取中…" : error}</Text> : null}
  </View>;
}
