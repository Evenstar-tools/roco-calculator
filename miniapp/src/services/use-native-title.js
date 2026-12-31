import { useEffect, useState } from "react";
import Taro from "@tarojs/taro";

export function useNativeTitle(title) {
  const [confirmed, setConfirmed] = useState("");
  useEffect(() => {
    const platform = typeof TARO_APP_TARGET === "undefined" ? "" : TARO_APP_TARGET;
    if (!["weapp", "qdmp"].includes(platform) || typeof Taro.setNavigationBarTitle !== "function") return;
    let current = true;
    function success(result) {
      if (current && result?.errMsg === "setNavigationBarTitle:ok") setConfirmed(title);
    }
    function fail() {
      if (current) setConfirmed("");
    }
    // The host can expose a stub. Preserve the page controls until it
    // explicitly acknowledges setting this page's native title.
    try {
      const request = Taro.setNavigationBarTitle({ title, success, fail });
      request?.then?.(success, fail);
    } catch { fail(); }
    return () => { current = false; };
  }, [title]);
  return confirmed === title;
}
