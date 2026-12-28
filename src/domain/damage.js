function finiteNumber(value, fallback) {
  if (value === null || value === undefined || value === "") return fallback;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

export const DAMAGE_ROUNDING_POLICY = Object.freeze({
  calculationPower: "preserve",
  damageNumerator: "round-half-up",
  displayedPower: "floor",
  effectiveSkillPower: "floor",
  finalOneHitDamage: "floor",
  hitCount: "floor-then-multiply",
  oneHitDamage: "floor",
});

// 60 × (1 + 30% + 75%) 可能得到 122.99999999999999。
// 只修正运算尾差。按数值大小限制容差，并给大数设上限，保留真实小数。
function snapBoundary(value, boundary) {
  const tolerance = Math.min(1e-9, 8 * Number.EPSILON * Math.max(1, Math.abs(value)));
  return Math.abs(value - boundary) <= tolerance ? boundary : value;
}

export function snapToInteger(value) {
  return snapBoundary(value, Math.round(value));
}

export function roundHalfUp(value) {
  return Math.round(snapBoundary(value, Math.floor(value) + 0.5));
}

function floorDamageValue(value) {
  return Math.floor(snapToInteger(finiteNumber(value, 0)));
}

export function floorEffectiveSkillPower(value) {
  return floorDamageValue(value);
}

export function roundDisplayedPower(value) {
  return floorDamageValue(value);
}

export function roundDamageNumerator(value) {
  return roundHalfUp(finiteNumber(value, 0));
}

export function floorOneHitDamage(value) {
  return floorDamageValue(value);
}

export function normalizeDamageHitCount(value) {
  return Math.max(1, Math.floor(finiteNumber(value, 1)));
}

export function damageLevelCoefficient(level = 60) {
  return (finiteNumber(level, 60) * 45 / 100 + 10) / 41;
}

export function calculateDamage(input) {
  const attackerStat = finiteNumber(input.attackerStat, 0);
  const displayedPower = finiteNumber(input.displayedPower, 0);
  const defenderDefense = finiteNumber(input.defenderDefense, 0);
  const reduction = Math.max(
    0,
    finiteNumber(input.damageReductionMultiplier, 1),
  );
  const hitCount = normalizeDamageHitCount(input.hitCount);
  const finalMultiplier = Math.max(
    0,
    finiteNumber(input.finalDamageMultiplier, 1),
  );
  const level = finiteNumber(input.level, 60);

  if (defenderDefense <= 0) {
    throw new RangeError("defenderDefense must be greater than zero");
  }

  const coefficient = damageLevelCoefficient(level);
  const unroundedNumerator = attackerStat * displayedPower * coefficient;
  const numerator = roundDamageNumerator(unroundedNumerator);
  const unroundedOneHit = numerator / defenderDefense * reduction;
  const oneHit = floorOneHitDamage(unroundedOneHit);
  const multiHit = oneHit * hitCount;
  const finalOneHit = floorOneHitDamage(oneHit * finalMultiplier);
  const total = finalOneHit * hitCount;

  return {
    coefficient,
    unroundedNumerator,
    numerator,
    unroundedOneHit,
    oneHit,
    finalOneHit,
    multiHit,
    total,
  };
}
