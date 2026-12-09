import type { CashflowLedgerYear, CashflowWeekAmounts } from "@/lib/cashflow-balance";
import { buildCashflowLedgers } from "@/lib/cashflow-ledger.mjs";
import { isWeekInRange, rangeYears, type CashflowRange } from "@/lib/cashflow-range";
import { projectionWeeks, snapshotCashflowTables } from "@/lib/snapshots/cashflow-projection.mjs";
import type { SnapshotRecord } from "@/lib/snapshots/schema";

export function buildCashflowChartData(
  tables: Record<string, SnapshotRecord[]>,
  range: CashflowRange,
  asOf: Date,
  withComparison: boolean,
) {
  const projects = withComparison ? (tables.Project ?? []).map((project) => ({
    id: String(project.id),
    name: String(project.name),
    cashflowInitial: Number(project.cashflowInitial ?? 0),
  })) : [];
  const ledgers = buildCashflowLedgers(snapshotCashflowTables(tables), rangeYears(range), asOf, projects);
  const parts = Array.from(ledgers, ([year, ledger]) => {
    const weeks = projectionWeeks(year, ledger.income.length);
    const indices = weeks.flatMap(({ week }, index) => isWeekInRange(year, week, range) ? [index] : []);
    return { year, ledger, weeks, indices };
  }).filter(({ indices }) => indices.length > 0);

  const concat = <T,>(select: (ledger: CashflowLedgerYear) => T[]) => parts.flatMap(({ ledger, indices }) => {
    const values = select(ledger);
    return indices.map((index) => values[index]);
  });
  const amounts = (select: (ledger: CashflowLedgerYear) => CashflowWeekAmounts): CashflowWeekAmounts => ({
    balanceStartDP: concat((ledger) => select(ledger).balanceStartDP),
    balanceEndDP: concat((ledger) => select(ledger).balanceEndDP),
    income: concat((ledger) => select(ledger).income),
    expenseDP: concat((ledger) => select(ledger).expenseDP),
  });

  return {
    weeks: parts.flatMap(({ year, weeks, indices }) => indices.map((index) => ({ ...weeks[index], year }))),
    manualBalance: concat((ledger) => ledger.manualBalance),
    balanceEndDP: concat((ledger) => ledger.balanceEndDP),
    balanceEndBudget: concat((ledger) => ledger.balanceEndBudget),
    // The project order is fixed by the source's project list across every ledger year.
    projects: (parts[0]?.ledger.projects ?? []).map(({ id, name, type }, index) => ({
      id, name, type,
      charges: concat((ledger) => ledger.projects[index].charges),
      plan: concat((ledger) => ledger.projects[index].plan),
      iw: concat((ledger) => ledger.projects[index].iw),
      cashflow: concat((ledger) => ledger.projects[index].cashflow),
      budgetCashflow: concat((ledger) => ledger.projects[index].budgetCashflow),
    })),
    comparison: withComparison ? {
      summary: amounts((ledger) => ledger),
      projects: projects.map(({ id, name }, index) => ({
        id, name,
        ...amounts((ledger) => ledger.comparisonProjects[index]),
        ...(parts[0]?.ledger.comparisonProjects[index].standaloneExpenseDP && {
          standaloneExpenseDP: concat((ledger) => ledger.comparisonProjects[index].standaloneExpenseDP!),
        }),
      })),
    } : null,
  };
}
