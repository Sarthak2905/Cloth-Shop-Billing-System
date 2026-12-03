// Exact whole-number money maths. Money is whole paise; rates are in "basis points of a
// percent" (hundredths of a percent): 12% = 1200, 10.25% = 1025.
// BigInt is used for the multiply-then-divide steps so nothing is lost to floating point.
export function mulDivRound(a, b, d) {
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    !Number.isInteger(d) ||
    d <= 0
  ) {
    throw new Error("mulDivRound needs whole numbers and a positive divisor");
  }
  const num = BigInt(a) * BigInt(b);
  const den = BigInt(d);
  const neg = num < 0n;
  const abs = neg ? -num : num;
  const q = (2n * abs + den) / (2n * den); // half up
  return Number(neg ? -q : q);
}

// 12.5 (percent) -> 1250. Accepts at most 2 decimals of a percent.
export function rateToBp(percent) {
  const n = Number(percent);
  if (!Number.isFinite(n) || n < 0 || n > 100)
    throw new Error("Interest rate must be between 0 and 100");
  const bp = Math.round(n * 100);
  if (Math.abs(bp - n * 100) > 1e-6)
    throw new Error("Interest rate can have at most 2 decimals");
  return bp;
}

export const bpToPercent = (bp) => bp / 100;
export const sum = (list) => list.reduce((s, x) => s + x, 0);
