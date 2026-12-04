export type PayoutPeriod = { year: number; month: number };

export function payoutWorkPeriods(
  works: readonly { executionYear: number; executionMonth: number }[],
  fallback: PayoutPeriod,
): PayoutPeriod[] {
  if (works.length === 0) return [fallback];
  const unique = new Map<number, PayoutPeriod>();
  for (const { executionYear: year, executionMonth: month } of works) {
    unique.set(year * 12 + month, { year, month });
  }
  return [...unique.values()].sort((a, b) => a.year - b.year || a.month - b.month);
}

export function matchesPayoutPeriod(
  periods: readonly PayoutPeriod[],
  years: readonly number[] = [],
  months: readonly number[] = [],
) {
  return periods.some(({ year, month }) =>
    (years.length === 0 || years.includes(year)) &&
    (months.length === 0 || months.includes(month))
  );
}
