import { cashflowPaymentWeek } from "@/lib/cashflow-weeks.mjs";
import { getISOWeeksInYear } from "@/lib/iso-weeks";
import type { SnapshotRecord } from "@/lib/snapshots/schema";

export type CashflowWeek = { year: number; week: number };
export type CashflowChargeFilter = CashflowWeek & { end?: CashflowWeek; projectId: string | null };

export function cashflowChargeWeekKey(year: number, week: number) {
  return `${year}-${String(week).padStart(2, "0")}`;
}

function parseWeek(key: string | null): CashflowWeek | null {
  const match = /^(\d{4})-(\d{2})$/.exec(key ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (year < 2000 || year > 2200 || week < 1 || week > getISOWeeksInYear(year)) return null;
  return { year, week };
}

export function readCashflowChargeFilter(params: Pick<URLSearchParams, "get">): CashflowChargeFilter | null {
  const projectId = params.get("project");
  if (projectId !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(projectId)) return null;
  const from = params.get("weekFrom");
  const to = params.get("weekTo");
  if (from !== null || to !== null) {
    const start = parseWeek(from);
    const end = parseWeek(to);
    if (!start || !end || compareCashflowWeeks(start, end) > 0) return null;
    return { ...start, end, projectId };
  }
  const week = parseWeek(params.get("week"));
  return week ? { ...week, projectId } : null;
}

export function compareCashflowWeeks(a: CashflowWeek, b: CashflowWeek) {
  return a.year - b.year || a.week - b.week;
}

export function filterCashflowCharges(tables: Record<string, SnapshotRecord[]>, filter: CashflowChargeFilter) {
  const projectIds = new Set(tables.Project.flatMap(({ id, status }) =>
    status === "active" && (filter.projectId === null || id === filter.projectId) ? [id] : []
  ));
  const orderIds = new Set(tables.Order.filter((order) => projectIds.has(order.projectId)).map((order) => order.id));
  return tables.Charge.filter((charge) => {
    if (!orderIds.has(charge.orderId)) return false;
    const period = cashflowPaymentWeek(charge.paidAt, charge.paidPlanAt);
    return period !== null && compareCashflowWeeks(period, filter) >= 0 &&
      compareCashflowWeeks(period, filter.end ?? filter) <= 0;
  });
}
