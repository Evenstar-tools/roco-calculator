import { useMemo } from "react";

// Dimina can shrink the page AND report the same keyboard height. Measure
// before focus. CSS follows the actual page resize even if events arrive late.
export function usePickerInset(open, keyboardHeight) {
  const fullHeight = useMemo(() => {
    if (!open || typeof TARO_APP_TARGET === "undefined" || TARO_APP_TARGET !== "qdmp") return null;
    try {
      // The embedded Dimina service exposes the wx compatibility API even
      // when qd only contains extension methods.
      const host = typeof wx !== "undefined" ? wx : qd;
      return Number(host.getWindowInfo?.().windowHeight) || 0;
    } catch {
      return 0;
    }
  }, [open]);
  if (!open || !Number.isFinite(keyboardHeight) || keyboardHeight <= 0) return "0px";
  if (fullHeight === null) return keyboardHeight + "px";
  if (fullHeight <= keyboardHeight) return "0px";
  return `clamp(0px, 100vh - ${fullHeight - keyboardHeight}px, ${keyboardHeight}px)`;
}
