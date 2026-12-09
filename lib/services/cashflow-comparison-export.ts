import { buildCashflowRange, type CashflowTables } from "@/lib/services/cashflow";
import { buildCashflowComparisonWorkbook } from "@/lib/services/excel-export";
import { buildProjectDashboard, type ProjectDashboardExpense, type ProjectDashboardPlanLine } from "@/lib/project-dashboard";
import type { CashflowRange } from "@/lib/cashflow-range";
import { moscowDateKey } from "@/lib/iso-weeks";
import { buildCommonExpenseAllocation, projectCommonExpenseRows } from "@/lib/common-expenses.mjs";
import { snapshotCashflowTables } from "@/lib/snapshots/cashflow-projection.mjs";
import type { SnapshotRecord } from "@/lib/snapshots/schema";

const moscowTime = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

function russianDate(dateKey: string) {
  return dateKey.split("-").reverse().join(".");
}

function groupByProject<T>(rows: T[], projectId: (row: T) => string | null | undefined) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const id = projectId(row);
    if (!id) continue;
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

/** One data set per file, also for archived projects which aren't shown in the general table. */
export async function buildCashflowComparisonExport(
  tables: Record<string, SnapshotRecord[]>,
  range: CashflowRange,
  asOf: Date,
  snapshotBusinessDate?: Date,
) {
  const asOfDate = moscowDateKey(asOf);
  const businessDate = snapshotBusinessDate?.toISOString().slice(0, 10) ?? asOfDate;
  const year = Number(businessDate.slice(0, 4));
  const time = moscowTime.format(asOf);
  const timestamp = snapshotBusinessDate ? "" : `_${time.slice(0, 5).replace(":", "-")}`;
  const filename = `Кэшфлоу_и_ДП_${businessDate}${timestamp}.xlsx`;

  const cashflow: CashflowTables = snapshotCashflowTables(tables);
  const allocation = buildCommonExpenseAllocation(cashflow, asOf);
  const workTypes = new Map((tables.WorkType ?? []).map(({ id, name }) => [String(id), String(name)]));
  const withArticleName = <T extends { workTypeId: string }>(row: T) => ({
    ...row, workTypeName: workTypes.get(row.workTypeId) ?? "Не указан",
  });
  const expenses = [...cashflow.works, ...cashflow.otherExpenses] as (Omit<ProjectDashboardExpense, "workTypeName"> & { projectId: string })[];
  const manualPlan = cashflow.planLines as (Omit<ProjectDashboardPlanLine, "workTypeName"> & { projectId: string; year: number })[];
  const expensesByProject = groupByProject(expenses, (row) => row.projectId);
  const planByProject = groupByProject(manualPlan.filter((row) => row.year === year), (row) => row.projectId);
  const chargesByProject = groupByProject(cashflow.charges, (row) => row.order?.projectId);

  const projects = (tables.Project ?? []).map((project) => {
    const id = String(project.id);
    const openingBalance = Number(project.cashflowInitial ?? 0);
    return {
      id, name: String(project.name), openingBalance,
      dashboard: buildProjectDashboard({
        year, asOf, openingBalance,
        expenses: (expensesByProject.get(id) ?? []).map(withArticleName),
        planLines: (planByProject.get(id) ?? []).map(withArticleName),
        charges: chargesByProject.get(id) ?? [],
        commonExpenses: projectCommonExpenseRows(allocation, id, year),
      }),
    };
  });

  const buffer = await buildCashflowComparisonWorkbook(
    buildCashflowRange(cashflow, range, asOf), projects, russianDate(businessDate), `${russianDate(asOfDate)}, ${time}`, asOf,
  );
  return { buffer, filename };
}
