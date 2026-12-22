// 只在正式数据为 S5 时开放，手选主题和开季日期不参与判断。
export function supportsS5Encounter(seasonId) {
  return seasonId === "S5";
}
