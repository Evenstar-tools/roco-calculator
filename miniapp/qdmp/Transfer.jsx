import Taro from "@tarojs/taro";
import { Button, Text, Textarea, View } from "@tarojs/components";
import { createContext, useContext, useState } from "react";
import { createCalculatorStore } from "./state/calculator-store.js";
import { decodeSharePayloadResult, fromBase64Url, toBase64Url } from "./share/payload.js";
import { importHint } from "./state/import-hint.js";
import { codeFromPath, parseCode } from "./qd-code.js";

const Context = createContext(null);
export const useQdCode = () => useContext(Context);

export function OpenCode({ close }) {
  const { open } = useQdCode();
  return <Button className="qd-button qd-import" onClick={() => {
    close();
    open();
  }}>导入对局码</Button>;
}

function CodeSheet({ onPreview, onCancel }) {
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const hint = importHint(input, "battle");
  const blocked = !input.trim() || !!hint;
  function preview() {
    if (blocked) return;
    try { onPreview(input); }
    catch (e) { setError(e.message); }
  }
  return <View className="qd-overlay">
    <View className="qd-sheet" role="dialog" aria-label="导入对局码" aria-modal="true">
      <View className="qd-row">
        <Text className="qd-title">导入对局码</Text>
        <Button className="qd-button" onClick={onCancel}>取消</Button>
      </View>
      <Text className="qd-help">S6 · 预览后再载入，不会直接覆盖当前对局。</Text>
      <Textarea className="qd-input" value={input} maxlength={1024}
        placeholder="在这里粘贴洛克对局码/S6/…"
        onInput={(event) => { setInput(event.detail.value); setError(""); }} />
      {(hint || error) && <Text className="qd-warning" role="alert">{hint || error}</Text>}
      <Button className={"qd-button qd-primary" + (blocked ? " qd-blocked" : "")} disabled={blocked}
        aria-disabled={blocked} onClick={preview}>预览对局</Button>
    </View>
  </View>;
}

export function QdCodeProvider({ children, pageState, setPageState, shareMessage, autosave }) {
  const [visible, setVisible] = useState(false);
  function open() {
    if (pageState.shareSession) {
      Taro.showToast({ title: "请先返回我的配置", icon: "none" });
      return;
    }
    setVisible(true);
  }
  function preview(input) {
    const { snapshot, store: current } = pageState;
    const codec = { decodeSharePayloadResult, fromBase64Url, toBase64Url };
    const result = parseCode(input, snapshot, codec);
    const enabled = result.state.calculationOptions?.includeNegativeStatusSettlement === true;
    const store = createCalculatorStore(snapshot, result.state);
    store.dispatch({ type: "calculation-option/set-negative-status", value: enabled });
    const session = {
      direction: result.direction,
      completeness: result.completeness,
      decodeStatus: result.status,
      sharedState: result.state,
      localState: current.getState(),
      localNegativeStatusEnabled: pageState.negativeStatusEnabled,
      status: "preview",
    };
    const outgoing = code();
    const localDirection = outgoing && JSON.parse(fromBase64Url(outgoing.split("/").pop())).y === "r"
      ? "reverse" : "forward";
    autosave.current?.cancel();
    setPageState({ ...pageState, store, localDirection, negativeStatusEnabled: enabled, shareSession: session });
  }
  const code = () => codeFromPath(shareMessage.current?.path);
  return <Context.Provider value={{ open, code }}>
    {children}
    {visible && <CodeSheet onPreview={preview} onCancel={() => setVisible(false)} />}
  </Context.Provider>;
}
