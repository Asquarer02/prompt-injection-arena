const Z = 1.959964; // 95%, two-sided

export type Interval = { low: number; high: number };

/** Wilson score interval. Unlike the usual ± formula, it stays sensible near 0% and 100% and with few cases. */
export function wilson(hits: number, n: number): Interval {
  const p = hits / n;
  const centre = p + Z ** 2 / (2 * n);
  const spread = Z * Math.sqrt((p * (1 - p)) / n + Z ** 2 / (4 * n ** 2));
  const scale = 1 + Z ** 2 / n;
  return { low: Math.max(0, (centre - spread) / scale), high: Math.min(1, (centre + spread) / scale) };
}

/** Mean with a t interval. Fewer than 5 values are too few for one. */
export function meanInterval(values: number[]): { mean: number; interval: Interval | undefined } {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  if (n < 5) return { mean, interval: undefined };
  const df = n - 1;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / df;
  // Cornish-Fisher approximation of the t value, within 2% from 4 degrees of freedom up.
  const t = Z + (Z ** 3 + Z) / (4 * df) + (5 * Z ** 5 + 16 * Z ** 3 + 3 * Z) / (96 * df ** 2);
  const spread = t * Math.sqrt(variance / n);
  return { mean, interval: { low: mean - spread, high: mean + spread } };
}

/**
 * Exact McNemar test for the same cases under two setups. Only cases whose result changed count.
 * Returns the chance of a split at least this uneven if changes were equally likely either way.
 */
export function mcnemar(changedOneWay: number, changedOtherWay: number): number {
  const n = changedOneWay + changedOtherWay;
  let ways = 1;
  let tail = 0;
  for (let k = 0; k <= Math.min(changedOneWay, changedOtherWay); k++) {
    tail += ways;
    ways = (ways * (n - k)) / (k + 1);
  }
  return Math.min(1, (2 * tail) / 2 ** n);
}
