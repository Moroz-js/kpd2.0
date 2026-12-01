import { getISOWeek, getISOWeekYear } from "@/lib/iso-weeks";

export function projectChargeWeek(paidPlanAt: Date | string | null, paidAt: Date | string | null) {
  const date = paidAt ?? paidPlanAt;
  if (!date) return null;
  return { week: getISOWeek(date), year: getISOWeekYear(date) };
}

/** The cumulative cashflow row in the project dashboard starts from its opening balance each year. */
export function buildProjectCashflow(
  weeks: number[],
  openingBalance: number,
  income: (week: number) => number,
  plan: (week: number) => number,
) {
  let balance = openingBalance;
  return weeks.map((week) => {
    balance = balance + income(week) - plan(week);
    return balance;
  });
}
