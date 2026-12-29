import type { CashflowWeekAmounts, CashflowWeekProject } from "@/lib/cashflow-balance";
import { cashflowChargeWeekKey, type CashflowWeek } from "@/lib/cashflow-charge-filter";
import { isoWeekStart } from "@/lib/iso-weeks";

export type CashflowComparisonData = {
  weeks: CashflowWeek[];
  periodComparison: { summary: CashflowWeekAmounts; projects: CashflowWeekProject[] } | null;
};

type PeriodTotals = Record<keyof CashflowWeekAmounts, number | null>;

function amountAt(values: number[] | undefined, index: number) {
  const value = values?.[index];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function sum(values: number[] | undefined, indices: number[]) {
  let total = 0;
  for (const index of indices) {
    const value = amountAt(values, index);
    if (value === null) return null;
    total += value;
  }
  return total;
}

function summarize(data: CashflowComparisonData, period: CashflowWeek[], projectId?: string) {
  const key = ({ year, week }: CashflowWeek) => cashflowChargeWeekKey(year, week);
  const weekIndices = new Map(data.weeks.map((week, i) => [key(week), i]));
  const indices = period.map((week) => weekIndices.get(key(week)) ?? -1);
  const projects = new Map(data.periodComparison?.projects.map((row) => [row.id, row]));
  const summary = projectId ? projects.get(projectId) : data.periodComparison?.summary;
  const totals: PeriodTotals = { balanceStartDP: null, balanceEndDP: null, income: null, expenseDP: null };
  if (indices.length === 0 || indices.includes(-1) || !data.periodComparison) return { totals, projects, indices };
  if (!summary) {
    // The snapshot covers these weeks but the selected project did not exist yet.
    totals.expenseDP = 0;
    return { totals, projects, indices };
  }
  totals.balanceStartDP = amountAt(summary.balanceStartDP, indices[0]);
  totals.balanceEndDP = amountAt(summary.balanceEndDP, indices[indices.length - 1]);
  totals.income = sum(summary.income, indices);
  totals.expenseDP = sum(summary.expenseDP, indices);
  return { totals, projects, indices };
}

export function cashflowDifference(a: number | null, b: number | null) {
  return a === null || b === null ? null : b - a;
}

export function compareWorkTypes(left: CashflowWeekProject | undefined, right: CashflowWeekProject | undefined,
  indicesA: number[], indicesB: number[]) {
  const a = new Map(left?.workTypes?.map((row) => [row.id, row]));
  const b = new Map(right?.workTypes?.map((row) => [row.id, row]));
  return [...new Set([...a.keys(), ...b.keys()])].flatMap((id) => {
    const l = a.get(id), r = b.get(id);
    const expenseA = indicesA.includes(-1) ? null : l ? sum(l.expenseDP, indicesA) : 0;
    const expenseB = indicesB.includes(-1) ? null : r ? sum(r.expenseDP, indicesB) : 0;
    if (!expenseA && !expenseB) return [];
    return [{ id, name: r?.name ?? l?.name ?? "Пока не известен", expenseA, expenseB,
      difference: cashflowDifference(expenseA, expenseB) }];
  }).sort((x, y) => (y.difference ?? 0) - (x.difference ?? 0) || x.name.localeCompare(y.name, "ru"));
}

/** Compare canonical weekly cells, not date-dependent recalculations in the browser. */
export function compareCashflowPeriod(
  seriesA: CashflowComparisonData,
  seriesB: CashflowComparisonData,
  period: CashflowWeek[],
  projectId?: string,
) {
  const a = summarize(seriesA, period, projectId);
  const b = summarize(seriesB, period, projectId);
  const projectIds = projectId ? [projectId] : new Set([...a.projects.keys(), ...b.projects.keys()]);
  const projects = [...projectIds].flatMap((id) => {
    const left = a.projects.get(id);
    const right = b.projects.get(id);
    const name = right?.name ?? left?.name;
    const expenseA = projectId || a.totals.expenseDP === null ? a.totals.expenseDP : left ? sum(left.expenseDP, a.indices) : 0;
    const expenseB = projectId || b.totals.expenseDP === null ? b.totals.expenseDP : right ? sum(right.expenseDP, b.indices) : 0;
    if (name === undefined || (!expenseA && !expenseB)) return [];
    return [{ id, name, expenseA, expenseB, workTypes: compareWorkTypes(left, right, a.indices, b.indices), difference: cashflowDifference(expenseA, expenseB) }];
  }).sort((x, y) =>
    Math.abs(y.difference ?? 0) - Math.abs(x.difference ?? 0) || x.name.localeCompare(y.name, "ru")
  );
  return { a: a.totals, b: b.totals, projects };
}

/** Menu options are always chronological, even at the turn of the year. */
export function cashflowPeriodWeeks(weeks: CashflowWeek[], current: CashflowWeek) {
  if (weeks.length === 0) return { defaultIndex: 0, earlyCount: 0 };
  const currentStart = isoWeekStart(current.year, current.week);
  const cutoff = new Date(currentStart);
  cutoff.setDate(cutoff.getDate() - 10 * 7);
  const firstVisible = weeks.findIndex(({ year, week }) => isoWeekStart(year, week) >= cutoff);
  const currentOrLater = weeks.findIndex(({ year, week }) => isoWeekStart(year, week) >= currentStart);
  return {
    defaultIndex: currentOrLater < 0 ? weeks.length - 1 : currentOrLater,
    earlyCount: firstVisible < 0 ? weeks.length : firstVisible,
  };
}
