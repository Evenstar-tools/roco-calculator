// 双攻、双防等通用层数只计一次，速度有正反两个镜像也只计一次。
// 预览和使用技能走同一份投影。印记、对手增益和自身减益不参与驱散。
export function projectS6Sting(outgoing = {}, incoming = {}, turn) {
  const attack = { ...outgoing }, defense = { ...incoming };
  let layers = 0;
  function clear(values, field, unit = 1) {
    if (!(values[field] > 0)) return;
    layers += Math.max(1, Math.round(values[field] / unit));
    values[field] = 0;
  }
  for (const field of ["attackLevelStage", "physicalAttackLevelStageAdd", "magicalAttackLevelStageAdd", "hitCountAdd"]) {
    clear(attack, field);
  }
  clear(attack, "attackerSpeedFlat", 10);
  if (defense.defenderSpeedFlat > 0) defense.defenderSpeedFlat = 0;
  clear(attack, "fixedPowerAdd", 10);
  clear(attack, "hitCountPercentAdd", 0.1);
  clear(attack, "lifestealPercent", 10);
  const physical = defense.defenseLevelStage ?? 0;
  const magical = physical + (defense.magicalDefenseLevelStageAdd ?? 0);
  layers += Math.max(0, physical, magical);
  if (physical > 0 || magical > 0) {
    defense.defenseLevelStage = Math.min(0, physical);
    defense.magicalDefenseLevelStageAdd = Math.min(0, magical) - defense.defenseLevelStage;
  }
  for (const field of ["fixedPowerAddsBySlot", "skillPowerPercentAddsBySlot", "skillPowerPercentAddsByType"]) {
    if (!attack[field]) continue;
    const values = { ...attack[field] };
    // 同一个全技能增益会落在多格，不能按四份重复计层。
    const largest = Math.max(0, ...Object.values(values));
    if (!largest) continue;
    layers += Math.max(1, Math.round(largest / (field === "fixedPowerAddsBySlot" ? 10 : 0.1)));
    for (const key of Object.keys(values)) if (values[key] > 0) values[key] = 0;
    attack[field] = values;
  }
  const remaining = turn && { ...turn };
  if (remaining) {
    clear(remaining, "discount");
    if (remaining.quench) {
      layers += 10;
      remaining.quench = false;
    }
  }
  return { attack, defense, turn: remaining, layers };
}

// 防御在方向上用公共层数和魔防偏移表示。先拆开本次获得的物防与魔防，
// 仅把新增物防交给转守为攻持有者，再由原有结算处理应对翻倍。
export function s6DefenseGain(skill, amount, ownShift, enemyShift) {
  let physical = amount, magical = amount;
  if (skill.name === "石肤术") {
    physical = amount > 0 ? 16 : 0;
    magical = amount - physical;
  } else if (skill.name === "沙石阵" && amount === 18) {
    physical = magical = 9;
  } else if (amount > 0) {
    const text = skill.description ?? "";
    if (text.includes("魔防") && !text.includes("物防")) physical = 0;
    if (text.includes("物防") && !text.includes("魔防")) magical = 0;
  }
  const converted = (ownShift || enemyShift) ? Math.max(0, physical) : 0;
  return {
    physical: physical - converted, magical,
    ownAttack: ownShift ? converted : 0,
    enemyAttack: ownShift ? 0 : converted,
  };
}
