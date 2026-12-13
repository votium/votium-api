// Percentage of `part` over `total`, rounded to two decimals. 0 when total is 0.
export function rate(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 10000) / 100;
}
