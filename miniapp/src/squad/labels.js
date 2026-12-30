// 保留原队名和原队序号。对手选择器会过滤空队，不能按过滤后的序号标注。
export function teamLabel(teams, team) {
  if (!teams.some(t => t !== team && t.name === team.name)) return team.name;
  return `#${teams.indexOf(team) + 1} · ${team.members.filter(Boolean).length}人 · ${team.name}`;
}

export function slotLabel(name, compact = false) {
  const chess = name.match(/（([白黑])棋棋(.+)分支）$/u);
  if (chess) return chess[1] + (compact ? "" : "棋·") + chess[2];
  return name.replace(/（陪伴阿布的样子）$/u, "·阿布").replace(/（([^（）]+?)(?:附近)?的样子）$/u, "·$1");
}
