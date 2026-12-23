import { installPreviewStorage } from "../src/runtime/preview-storage.js";

function showError() {
  const message = document.createElement("p");
  message.setAttribute("role", "alert");
  message.textContent = "抢先体验加载失败，请刷新或返回正式版。";
  const link = document.createElement("a");
  link.href = "/cn/";
  link.textContent = "返回正式版";
  document.getElementById("root").replaceChildren(message, link);
}

try {
  // 入口别名复用同一份 HTML。原地规范地址，保留分享内容和浏览器后退路径。
  if (["/pre", "/pre/index.html", "/preview", "/preview/", "/preview/index.html"].includes(location.pathname)) {
    history.replaceState(history.state, "", "/pre/" + location.search + location.hash);
  }
  installPreviewStorage();
  void import("../src/main.jsx").catch(showError);
} catch {
  showError();
}
