// 仅指路。实际导入仍由各自的解析器校验格式、版本和内容。
export function importHint(text, target) {
  const input = String(text ?? "").trim();
  if (/^[{[]/.test(input)) {
    return target === "library" ? "" : "配置文本请到「配置库 → 导入」";
  }
  if (/^洛克对局码\/|#v\d+\.|[?&]share=|^eyJ2I/.test(input)) {
    return target === "battle" ? "" : "这是计算对局码，请在千岛工具箱选「导入对局码」";
  }
  if (/[?&]shareData=/.test(input) || /(?:^|\n)#?\s*[\w+/-]+~[\w~+/-]{6,}\s*(?:\n|$)/.test(input)) {
    return target === "squad" ? "" : "阵容码请到「队伍 → 阵容码」";
  }
  return "";
}
