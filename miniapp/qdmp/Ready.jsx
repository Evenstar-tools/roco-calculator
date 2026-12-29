import Taro from "@tarojs/taro";
import "./qd-host.css";
import { useEffect, useState } from "react";
import LoadingState from "./components/LoadingState.jsx";
import { createQdStorage } from "./qdmp-storage.js";

// All pages share one async first load. Render inside the page so Taro's
// mount callback always finds its document node, even on cold startup.
let warned = false;
let ready = false;
let pending;
const storage = createQdStorage(typeof qd === "undefined" ? Taro : qd, {
  onError(title) {
    if (warned) return;
    warned = true;
    Taro.showToast({ title: title === "存档未能完整读取" ? "存档读取失败，本次不保存" : title, icon: "none" });
  },
});
Object.assign(Taro, storage.sync);

export default function QdReady({ children }) {
  const [loaded, setLoaded] = useState(ready);
  useEffect(() => {
    if (ready) { setLoaded(true); return; }
    pending ??= storage.hydrate().then(() => { ready = true; });
    let active = true;
    pending.then(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, []);
  return loaded ? children : <LoadingState />;
}
