// The percentage bar may include a freeze threshold which is NOT HP loss.
// Reuse the settled view instead of recomputing (or rounding) any damage.
export function battleText(view, result) {
  const hit = view?.selectedResult;
  const matchup = (view?.attackerName || "攻击方") + " → " + (view?.defenderName || "防守方");
  const name = hit?.skillName || view?.message || "计算结果";
  const points = Number.isFinite(result.damage);
  const hpPercent = Number.isFinite(result.percent) && !result.hasStatusImpact && !result.freezePercent;
  const loss = points
    ? result.damage + " 伤害" + (hpPercent ? "（" + result.percent.toFixed(1) + "% HP）" : "")
    : hit?.statusOnly ? "无扣血" : "暂不可计算";
  const outcome = result.outcome ||
    (Number.isFinite(result.remainingHp) ? "剩余 " + result.remainingHp + " HP" : "");
  return [matchup, name, loss, result.detail, outcome].filter(Boolean).join(" · ");
}

export function supportsNativeShare(host) {
  try {
    return host?.canIUse?.("button.open-type.share") === true;
  } catch { return false; }
}

export function copyBattleText(host, data, timeout = 2400) {
  let timer;
  return new Promise((resolve, reject) => {
    const fail = () => reject(new Error("未能自动复制"));
    const success = (response) => {
      if (response === false || response?.success === false || response?.errCode ||
          /fail|cancel/i.test(response?.errMsg ?? "")) fail();
      else resolve();
    };
    timer = setTimeout(fail, timeout);
    const pending = host.setClipboardData({ data, success, fail });
    if (typeof pending?.then === "function") pending.then(success, fail);
    else if (pending === false) fail();
  }).finally(() => clearTimeout(timer));
}
