import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { buildCommonExpenseAllocation, projectCommonExpenseRows, splitCommonExpense } from "@/lib/common-expenses.mjs";
import { buildProjectDashboard } from "@/lib/project-dashboard";
import { buildCashflowRange } from "@/lib/services/cashflow";
import { buildCashflowChartData } from "@/lib/services/cashflow-chart";
import { buildCashflowComparisonExport } from "@/lib/services/cashflow-comparison-export";
import { compareCashflowPeriod } from "@/lib/cashflow-period-comparison";
import { snapshotCashflowTables, projectCashflow } from "@/lib/snapshots/cashflow-projection.mjs";

const asOf = new Date("2026-12-06T21:00:00Z");
const range = { fromYear: 2026, fromMonth: 10, toYear: 2027, toMonth: 1 };
const p = (id: string, shortName: string, clientId = "clients", status = "active") => ({
  id, name: shortName, shortName, clientId, status, type: clientId === "clients" ? "client" : "internal",
});
const e = (projectId: string, date: string, amount: number, executorId = "e1", workStatus = "paid") => ({
  projectId, amount, executorId, workTypeId: "wt", workStatus,
  paidAt: workStatus === "paid" ? `${date}T11:00:00Z` : null, plannedPayAt: `${date}T11:00:00Z`,
});
const l = (projectId: string, week: number, amount: number, executorId = "core", year = 2026) => ({
  id: `${projectId}-${year}-${week}-${executorId}`, projectId, year, week, amount, executorId, workTypeId: "wt",
});
const tables = {
  Client: [
    { id: "common", company: "КПД", department: "Общепроектные расходы" },
    { id: "nonproject", company: "КПД", department: "Непроектные расходы" },
    { id: "same-dept", company: "Другая компания", department: "Общепроектные расходы" },
  ],
  Project: [
    p("a", "Проект А"), p("b", "Проект Б"), p("old-client", "Архивный клиентский", "clients", "archived"),
    p("book", "Бухгалтерия", "common"), p("unused", "Менеджмент", "common"),
    p("old", "Овердрафт", "common", "archived"), p("old-unused", "Перевод", "common", "archived"),
    p("sales", "Продажи", "nonproject"), p("not-common", "Чужой отдел", "same-dept"),
  ],
  Executor: [
    { id: "e1", companyStatus: "core, orbit" }, { id: "e2", companyStatus: "orbit" },
    { id: "e3", companyStatus: "orbit" }, { id: "core", companyStatus: "core" },
  ],
  Work: [
    e("a", "2026-11-05", 10), e("a", "2026-11-18", 12), e("a", "2026-12-04", 30),
    e("b", "2026-11-26", 25), e("b", "2026-12-04", 11, "core", "checked"),
    e("old-client", "2026-12-04", 5, "e2", "submitted"),
    e("book", "2026-10-29", 20, "core"), e("book", "2026-12-04", 300, "core"),
    e("book", "2026-12-04", 60, "core", "checked"), e("old", "2026-12-04", 90, "core"),
    e("sales", "2026-12-04", 40, "core"),
    e("b", "2026-12-08", 50, "e2", "submitted"), // current issued works don't affect weights
  ],
  OtherExpense: [e("a", "2026-11-24", 23, "e2", "submitted")], // counts as issued work
  SpendingPlanLine: [
    l("a", 50, 42, "e3"), l("b", 50, 50), l("b", 50, 0, "e3"), l("b", 49, 80, "e3"),
    l("book", 49, 1000), l("book", 50, 200), l("old", 50, 10), l("book", 3, 300, "core", 2027),
  ],
  WorkType: [{ id: "wt", name: "Дизайн" }],
  Order: [{ id: "book-order", projectId: "book" }],
  Charge: [{ id: "book-charge", orderId: "book-order", amount: 125, status: "planned", paidPlanAt: "2026-12-15T10:00:00Z" }],
};

const createAllocation = (date = asOf, source = tables) => buildCommonExpenseAllocation(snapshotCashflowTables(source), date);

describe("KD-404 — общепроектные расходы", () => {
  it("считает уникальные пары за шесть недель: прошлое из смет, начиная с понедельника из плана", () => {
    const allocation = createAllocation();
    expect(allocation.sources.map(({ id }) => id)).toEqual(["book", "unused", "old", "old-unused"]);
    const week49 = allocation.getWeek(2026, 49);
    expect(week49.window).toMatchObject({ start: { year: 2026, week: 44 }, end: { year: 2026, week: 49 }, total: 3 });
    expect(week49.window?.projects).toEqual([{ id: "a", name: "Проект А", count: 2 }, { id: "b", name: "Проект Б", count: 1 }]);
    expect(week49.distributions.find(({ id }) => id === "book")?.shares.get("a")).toEqual({ iw: 240, iwPaid: 200, plan: 240 });
    expect(week49.distributions.find(({ id }) => id === "old")?.shares.get("a")).toEqual({ iw: 60, iwPaid: 60, plan: 60 });
    expect(allocation.getWeek(2026, 50).window?.projects.map(({ id, count }) => [id, count])).toEqual([["a", 3], ["b", 1]]);
    const before = createAllocation(new Date(asOf.getTime() - 1));
    expect(before.getWeek(2026, 49).distributions.find(({ id }) => id === "book")?.amounts.plan).toBe(1000);
    expect(week49.distributions.find(({ id }) => id === "book")?.amounts.plan).toBe(360);
  });

  it("берёт ближайшее непустое окно через новый год; до первой активности не теряет расход", () => {
    const allocation = createAllocation();
    expect(allocation.getWeek(2026, 44).window).toBeNull();
    const future = allocation.getWeek(2027, 3);
    expect(future.window).toMatchObject({ start: { year: 2026, week: 50 }, end: { year: 2027, week: 2 }, total: 1 });
    expect(future.distributions[0].shares.get("a")?.plan).toBe(300);
    const table = buildCashflowRange(snapshotCashflowTables(tables), range, asOf);
    const i = table.weeks.findIndex(({ year, week }) => year === 2026 && week === 44);
    expect(table.commonExpenseWindows?.[i]).toBeNull();
    expect(table.commonExpenseProjects?.find(({ id }) => id === "book")?.plan[i]).toBe(20);
    expect(table.summary.expensePlanDP[i]).toBe(20);
    expect(table.aggregates.projectExpenses[i]).toBe(20);
    const chart = buildCashflowChartData(tables, range, asOf, true);
    expect(chart.comparison?.projects.find(({ id }) => id === "book")?.expenseDP[i]).toBe(20);
  });

  it("учитывает раннюю работу из Орбиты в справочном распределении", () => {
    const original = buildCashflowRange(snapshotCashflowTables(tables), range, asOf);
    const withHistory = { ...tables, Work: [...tables.Work, e("a", "2026-09-24", 0)] };
    const cashflow = buildCashflowRange(snapshotCashflowTables(withHistory), range, asOf);
    const i = cashflow.weeks.findIndex(({ year, week }) => year === 2026 && week === 44);
    expect(cashflow.commonExpenseWindows?.[i]).toMatchObject({ end: { year: 2026, week: 44 }, total: 1 });
    expect(projectCommonExpenseRows(createAllocation(asOf, withHistory), "a", 2026)
      .find(({ id }) => id === "book")?.plan[43]).toBe(20);
    expect(cashflow.externalProjects.find(({ id }) => id === "a")?.plan[i]).toBe(0);
    expect(cashflow.commonExpenseWindows?.slice(i + 1)).toEqual(original.commonExpenseWindows?.slice(i + 1));
    expect(cashflow.summary).toEqual(original.summary);
  });

  it("перераспределяет при изменении Орбиты и не теряет копейки/отрицательные расходы", () => {
    const window = createAllocation().getWeek(2026, 49).window;
    for (const amount of [0.01, -0.03, 200.99, -9123.456]) {
      expect(splitCommonExpense(amount, window).reduce((n, row) => n + row.amount, 0)).toBeCloseTo(amount, 10);
    }
    const updated = { ...tables, Executor: tables.Executor.map((executor) => ({ ...executor,
      companyStatus: executor.id === "e2" ? "core" : executor.companyStatus,
    })) };
    const changed = createAllocation(asOf, updated).getWeek(2026, 49);
    expect(changed.window?.total).toBe(2);
    expect(changed.distributions.find(({ id }) => id === "book")?.shares.get("a")?.iw).toBe(180);
  });

  it("показывает доли справочно в клиентском ДП", () => {
    const allocation = createAllocation();
    const commonExpenses = projectCommonExpenseRows(allocation, "a", 2026);
    expect(commonExpenses.map(({ id, archived }) => [id, archived])).toEqual([["book", false], ["unused", false], ["old", true]]);
    expect(projectCommonExpenseRows(allocation, "book", 2026)).toEqual([]);
    expect(projectCommonExpenseRows(allocation, "old-client", 2026)).toEqual([]);
    const article = <T extends object>(row: T) => ({ ...row, workTypeName: "Дизайн" });
    const dashboard = buildProjectDashboard({ year: 2026, asOf, openingBalance: 0, commonExpenses,
      expenses: [...tables.Work, ...tables.OtherExpense].filter((row) => row.projectId === "a").map(article),
      planLines: tables.SpendingPlanLine.filter((row) => row.projectId === "a").map(article),
      charges: [{ amount: 1000, status: "planned", paidPlanAt: "2026-12-03T08:00:00Z", paidAt: null }],
    });
    expect(dashboard.commonExpenses.find(({ id }) => id === "book")?.estimate[48]).toBe(240);
    expect(dashboard.summary.expenses[48]).toBe(30);
    expect(dashboard.summary.paidWorks[48]).toBe(30);
    expect(dashboard.summary.expensePlan.slice(48, 50)).toEqual([30, 42]);
    expect(dashboard.summary.overspend.slice(48, 50)).toEqual([0, -42]);
    expect(dashboard.summary.cashflow[48]).toBe(925);
    expect(dashboard.summary.marginPct[48]).toBe(0.925);
    expect(dashboard.planLines.every(({ workTypeId }) => workTypeId === "wt")).toBe(true);
  });

  it("не дублирует расходы в таблице, графике, сравнении и Excel", async () => {
    const chart = buildCashflowChartData(tables, range, asOf, true);
    const cf = buildCashflowRange(snapshotCashflowTables(tables), range, asOf);
    const i = cf.weeks.findIndex(({ year, week }) => year === 2026 && week === 49);
    expect(cf.summary.expensePlanDP[i]).toBe(460);
    expect(cf.internalProjects.map(({ id }) => id)).toEqual(["sales"]);
    expect(cf.commonExpenseProjects?.map(({ id }) => id)).toEqual(["book", "unused", "old"]);
    expect(cf.externalProjects.find(({ id }) => id === "a")?.iw[i]).toBe(30);
    expect(cf.externalProjects.find(({ id }) => id === "a")?.plan[i + 1]).toBe(42);
    expect(cf.summary.expensePlanDP[i + 1]).toBe(302);
    expect(cf.aggregates.projectExpenses[i + 1]).toBe(302);
    expect(chart.balanceEndDP).toEqual(cf.summary.balanceEndDP);
    const snapshot = projectCashflow(tables, 2026, asOf);
    expect(snapshot.balanceEndDP[48]).toBe(cf.summary.balanceEndDP[i]);
    expect(snapshot.projects.find(({ id }) => id === "a")?.iw[48]).toBe(30);
    const period = [{ year: 2026, week: 49 }];
    const comparing = compareCashflowPeriod(chart, chart, period);
    expect(Object.fromEntries(comparing.projects.map(({ id, expenseA }) => [id, expenseA])))
      .toEqual({ a: 30, b: 11, "old-client": 5, book: 360, old: 90, sales: 40 });
    expect(comparing.projects.reduce((n, row) => n + (row.expenseA ?? 0), 0)).toBe(536);
    expect(comparing.a.expenseDP).toBe(536);
    expect(compareCashflowPeriod(chart, chart, period, "book").a.expenseDP).toBe(360);

    const { buffer } = await buildCashflowComparisonExport(tables, range, asOf);
    const workbook = await new ExcelJS.Workbook().xlsx.load(buffer as unknown as ArrayBuffer);
    const cashflow = workbook.worksheets[0];
    const project = workbook.getWorksheet("Проект А")!;
    const read = (sheet: ExcelJS.Worksheet, label: string, column: number) => {
      const result: unknown[] = [];
      sheet.eachRow((row) => { if (row.getCell(1).value === label) result.push(row.getCell(column).value); });
      return result;
    };
    expect(read(cashflow, "Расход (план-факт) из ДП", i + 3)).toEqual([460]);
    expect(read(cashflow, "Общепроектные (не распределены)", 1)).toEqual([]);
    expect(read(cashflow, "Общепроектные расходы (входят в итоги)", 1)).toHaveLength(2);
    expect(read(cashflow, "Бухгалтерия", i + 3)).toEqual([360, 360, 0]);
    expect(read(project, "Расходы (факт+долг+план)", 49 + 2)).toEqual([30]);
    expect(read(project, "Общепроектные расходы (не входят в итоги проекта)", 49 + 2)).toEqual([300, 300]);
    expect(read(project, "Овердрафт (архивный)", 49 + 2)).toEqual([60, 60]);
  });

  it("показывает общепроектные доходы только при наличии суммы и помечает архивные расходы серым в Excel", async () => {
    const { buffer } = await buildCashflowComparisonExport(tables, range, asOf);
    const workbook = await new ExcelJS.Workbook().xlsx.load(buffer as unknown as ArrayBuffer);
    const cashflow = workbook.worksheets[0];
    const dashboard = workbook.getWorksheet("Проект А")!;
    const rows = (sheet: ExcelJS.Worksheet) => sheet.getRows(1, sheet.rowCount) ?? [];
    const label = (row: ExcelJS.Row) => row.getCell(1).text;
    const income = rows(cashflow).slice(rows(cashflow).findIndex((row) => label(row) === "План доходов") + 1);
    expect(income.map(label)).toContain("Бухгалтерия");
    expect(income.map(label)).not.toContain("Менеджмент");
    expect(income.map(label)).toContain("Продажи");
    for (const sheet of [cashflow, dashboard]) {
      const archived = rows(sheet).filter((row) => label(row) === "Овердрафт (архивный)");
      expect(archived).toHaveLength(2);
      for (const row of archived) {
        row.eachCell((cell) => expect(cell.font?.color?.argb).toBe("FF737373"));
      }
    }
  });
});
