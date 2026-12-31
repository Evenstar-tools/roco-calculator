import { useEffect, useRef, useState } from "react";

export function usePickerFocus(open, setKeyboardHeight) {
  // focus is an explicit request from Clear. Mirroring each native focus
  // back through the bridge can re-focus the input while choosing a row.
  const [focus, setFocus] = useState(false);
  const pending = useRef();
  const refocus = useRef();
  const cancel = () => clearTimeout(pending.current);
  function requestFocus(next) {
    clearTimeout(refocus.current);
    // Dimina can batch the Clear button's blur and tap into one render.
    // Deliver a fresh false -> true edge after the clear has been painted.
    if (next && open && typeof TARO_APP_TARGET !== "undefined" && TARO_APP_TARGET === "qdmp") {
      setFocus(false);
      refocus.current = setTimeout(() => setFocus(true), 40);
    } else setFocus(next);
  }
  useEffect(() => () => {
    cancel();
    clearTimeout(refocus.current);
  }, [open]);

  return [{
    focus,
    onFocus(event) {
      cancel();
      clearTimeout(refocus.current);
      // Some WeChat hosts only report the opening height on focus.
      const height = Number(event?.detail?.height);
      if (Number.isFinite(height) && height > 0) setKeyboardHeight(height);
    },
    onBlur() {
      setFocus(false);
      cancel();
      // Some hosts omit the closing height event. Let the pending tap land
      // before removing the inset so the row does not move under the finger.
      if (open) pending.current = setTimeout(() => setKeyboardHeight(0), 160);
    },
    onKeyboardHeightChange(event) {
      const height = Number(event?.detail?.height);
      if (!(height > 0)) cancel();
      setKeyboardHeight(Number.isFinite(height) && height > 0 ? height : 0);
    },
  }, requestFocus];
}
