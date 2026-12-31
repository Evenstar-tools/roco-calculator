import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Text, View } from "@tarojs/components";
import { copyText, exportFile, failureText, fileSupport, hostApi } from "./files.js";
import { buildDamageComparisonReport, damageComparisonMarkdown } from "./report.js";
import { damageComparisonXlsx } from "./xlsx.js";

export function ExportActions({ name, text, report }) {
  const support = useMemo(() => fileSupport(), []);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [manual, setManual] = useState(false);
  const cleanup = useRef(null);
  useEffect(() => () => { cleanup.current?.(); }, []);
  const format = report ? "Markdown" : "JSON";

  async function run(method, excel = false) {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      if (method === "copy") {
        await copyText(text);
        setManual(false);
        setMessage("已复制 " + format);
      } else {
        const data = excel ? damageComparisonXlsx(report) : text;
        const result = await exportFile(hostApi(), method, name + (excel ? ".xlsx" : report ? ".md" : ".json"), data);
        if (result.remove) {
          cleanup.current?.();
          cleanup.current = result.remove;
        }
        setMessage(result.message);
      }
    } catch (error) {
      if (method === "copy") setManual(true);
      setMessage(failureText(error, method === "copy" ? "复制失败，请长按下方文本" : "文件操作失败，请改用复制"));
    } finally {
      setBusy(false);
    }
  }

  return <View className="lib-stack">
    <View className="lib-row">
      <Button className="lib-btn lib-primary" disabled={busy} onClick={() => run("copy")}>复制 {format}</Button>
      {report && support.open ? <Button className="lib-btn" disabled={busy} onClick={() => run("open", true)}>打开 Excel</Button> : null}
      {["save", "share"].map(method => support[method] ?
        (report ? [true, false] : [false]).map(excel => <Button className="lib-btn" key={method + excel}
          disabled={busy} onClick={() => run(method, excel)}>
          {method === "save" ? "保存 " : "转发 "}{excel ? "Excel" : format}
        </Button>) : null)}
    </View>
    {!support.save && !support.share ? <Text className="lib-note">
      {report && support.open ? "文本请复制，表格可在预览菜单中操作。" : "当前设备不支持文件导出，请复制文本。"}
    </Text> : null}
    {busy || message ? <Text role="status">{busy ? "处理中…" : message}</Text> : null}
    {manual ? <Text className="lib-code" selectable userSelect>{text}</Text> : null}
  </View>;
}

export function DamageExport({ ctx, leave }) {
  const result = useMemo(() => {
    try {
      const report = buildDamageComparisonReport(ctx.snapshot, ctx.source, ctx.model);
      return { report, text: damageComparisonMarkdown(report) };
    } catch (error) { return { error: error.message }; }
  }, [ctx]);
  const { report, text, error } = result;
  return <View className="lib-stack">
    <View className="lib-row lib-between">
      <Text className="lib-title">导出承伤结论</Text><Button className="lib-btn" onClick={leave}>返回对比</Button>
    </View>
    {report ? <View className="lib-card lib-stack">
      <Text className="lib-name">{report.title}</Text>
      <Text>当前筛选共 {report.rows.length} 个形态</Text>
      <Text className="lib-note">{report.metadata.find(([key]) => key === "筛选")[1]}</Text>
      <ExportActions name={report.filename} report={report} text={text} />
      <Text className="lib-note">预览前 {Math.min(5, report.rows.length)} 项，导出全部筛选结果</Text>
      {report.rows.slice(0, 5).map(row => <View key={row[0]} className="lib-row lib-between lib-divider">
        <Text>{row[0]}　{row[1]}</Text>
        <Text>{(row[5] * 100).toFixed(1)}% · {row[7]}</Text>
      </View>)}
      <Text className="lib-note">{ctx.model.scopeDescription}</Text>
    </View> : <Text role="alert">{error}</Text>}
  </View>;
}
