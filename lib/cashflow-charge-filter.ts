import { cashflowPaymentWeek } from "@/lib/cashflow-ledger.mjs";
import { getISOWeeksInYear } from "@/lib/iso-weeks";
import type { SnapshotRecord } from "@/lib/snapshots/schema";

export type CashflowChargeFilter = { year: number; week: number; projectId: string | null };

export function cashflowChargeWeekKey(year: number, week: number) {
  return `${year}-${String(week).padStart(2, "0")}`;
}

export function readCashflowChargeFilter(params: Pick<URLSearchParams, "get">): CashflowChargeFilter | null {
  const match = /^(\d{4})-(\d{2})$/.exec(params.get("week") ?? "");
  const projectId = params.get("project");
  if (!match || (projectId !== null && !/^[a-zA-Z0-9_-]{1,128}$/.test(projectId))) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (year < 2000 || year > 2200 || week < 1 || week > getISOWeeksInYear(year)) return null;
  return { year, week, projectId };
}

export function filterCashflowCharges(tables: Record<string, SnapshotRecord[]>, filter: CashflowChargeFilter) {
  const projectIds = new Set(tables.Project.flatMap(({ id, status }) =>
    status === "active" && (filter.projectId === null || id === filter.projectId) ? [id] : []
  ));
  const orderIds = new Set(tables.Order.filter((order) => projectIds.has(order.projectId)).map((order) => order.id));
  return tables.Charge.filter((charge) => {
    if (!orderIds.has(charge.orderId)) return false;
    const period = cashflowPaymentWeek(charge.paidAt, charge.paidPlanAt);
    return period?.year === filter.year && period.week === filter.week;
  });
}
