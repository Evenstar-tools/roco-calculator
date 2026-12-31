// 存档的 attacker / defender 永远指左、右，只有出招顺序会随换向改变。
export function battleSeats({ activeDirection }) {
  const left = { side: "attacker", position: "左侧" };
  const right = { side: "defender", position: "右侧" };
  return (activeDirection === "reverse" ? [right, left] : [left, right])
    .map((seat, i) => ({ ...seat, role: i ? "目标" : "出招" }));
}
