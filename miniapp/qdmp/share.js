// The percentage bar may include a freeze threshold which is NOT HP loss.
// Reuse the settled view instead of recomputing (or rounding) any damage.
export function battleText(view, result) {
  const hit = view?.selectedResult;
  const matchup = (view?.attackerName || "攻击方") + " → " + (view?.defenderName || "防守方");
  const name = hit?.skillName || view?.message || "计算结果";
  const loss = Number.isFinite(result.damage)
    ? result.damage + " " + (result.fallen ? "理论伤害" : result.statusDamage > 0 ? "合计伤害" : "伤害")
    : hit?.statusOnly ? "无扣血" : "暂不可计算";
  return [matchup, name, loss, result.percentText && "满血 " + result.percentText,
    result.hpChange, result.split, result.freezeText, result.outcome].filter(Boolean).join(" · ");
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
