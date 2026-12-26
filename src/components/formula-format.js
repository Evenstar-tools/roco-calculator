export function displayNumber(value, digits = 4) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "—";
  return Number(numeric.toFixed(digits)).toString();
}

function greatestCommonDivisor(left, right) {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b !== 0) {
    [a, b] = [b, a % b];
  }
  return a || 1;
}

export function displayLevelCoefficient(coefficient, level = 60) {
  const numericCoefficient = Number(coefficient);
  const numericLevel = Number(level);
  if (!Number.isFinite(numericCoefficient)) return "—";
  if (!Number.isInteger(numericLevel)) {
    return displayNumber(numericCoefficient, 6);
  }

  const numerator = numericLevel * 9 + 200;
  const denominator = 820;
  if (Math.abs(numericCoefficient - numerator / denominator) > 0.0000005) {
    return displayNumber(numericCoefficient, 6);
  }

  const divisor = greatestCommonDivisor(numerator, denominator);
  return `${numerator / divisor}/${denominator / divisor}`;
}
