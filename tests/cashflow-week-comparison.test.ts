import { describe, expect, it } from "vitest";
import { filterCashflowCharges, readCashflowChargeFilter } from "@/lib/cashflow-charge-filter";
import { buildCashflowRange } from "@/lib/services/cashflow";
import { buildCashflowChartData } from "@/lib/services/cashflow-chart";
import { snapshotCashflowTables } from "@/lib/snapshots/cashflow-projection.mjs";

const range = { fromYear: 2026, fromMonth: 11, toYear: 2026, toMonth: 12 };
const before = new Date("2026-11-25T21:01:00Z");
const after = new Date("2026-12-06T21:00:00Z");
const week49 = "2026-12-03T08:00:00Z";
const week50 = "2026-12-07T08:00:00Z";

function fixture() {
  return {
    Project: [
      { id: "active", name: "Клиентский", type: "client", status: "active", cashflowInitial: 15 },
      { id: "internal", name: "Бухгалтерия", type: "internal", status: "active" },
      { id: "archived", name: "Архивный", type: "client", status: "archived" },
    ],
    Order: [
      { id: "order", projectId: "active" },
      { id: "internal-order", projectId: "internal" },
      { id: "archived-order", projectId: "archived" },
    ],
    Charge: [
      { id: "paid", orderId: "order", paidAt: week49, paidPlanAt: week50, status: "paid", amount: 100 },
      { id: "plan", orderId: "order", paidAt: null, paidPlanAt: week49, status: "planned", amount: 30 },
      { id: "other", orderId: "internal-order", paidAt: null, paidPlanAt: week49, status: "issued", amount: 20 },
      { id: "archive", orderId: "archived-order", paidAt: week49, paidPlanAt: null, status: "paid", amount: 99 },
    ],
    Work: [
      { projectId: "active", workStatus: "paid", paidAt: week49, plannedPayAt: null, amount: 40 },
      { projectId: "active", workStatus: "submitted", paidAt: null, plannedPayAt: week49, amount: 11 },
      { projectId: "archived", workStatus: "paid", paidAt: week49, plannedPayAt: null, amount: 12 },
    ],
    OtherExpense: [{ projectId: "internal", workStatus: "paid", paidAt: week49, plannedPayAt: null, amount: 6 }],
    SpendingPlanLine: [
      { projectId: "active", year: 2026, week: 49, amount: 70 },
      { projectId: "internal", year: 2026, week: 49, amount: 20 },
      { projectId: "archived", year: 2026, week: 49, amount: 999 },
    ],
    CashflowOpeningBalance: [{ year: 2026, amount: 300 }],
    CashflowManualBalance: [{ year: 2026, week: 48, amount: 200 }],
  };
}

describe("KD-401 — сравнение недели кэшфлоу", () => {
  it("keeps the company cash balance but compares all estimates before the source's Moscow week", () => {
    const tables = fixture();
    const comparisonA = buildCashflowChartData(tables, range, before, true);
    const comparisonB = buildCashflowChartData(tables, range, after, true);
    const index49 = comparisonA.weeks.findIndex(({ week }) => week === 49);
    expect(comparisonA.comparison?.summary.expenseDP[index49]).toBe(90);
    expect(comparisonB.comparison?.summary.expenseDP[index49]).toBe(69);
    expect(comparisonB.comparison?.summary.balanceStartDP[index49]).toBe(200);
    expect(comparisonB.comparison?.summary.balanceEndDP[index49]).toBe(292);
    expect(comparisonB.comparison?.projects.find(({ id }) => id === "active")).toMatchObject({
      balanceStartDP: expect.arrayContaining([15]),
      balanceEndDP: expect.arrayContaining([94]),
    });
    expect(comparisonB.comparison?.projects.find(({ id }) => id === "archived")?.expenseDP[index49]).toBe(12);

    for (const [asOf, chart] of [[before, comparisonA], [after, comparisonB]] as const) {
      const { summary, projects } = chart.comparison!;
      const table = buildCashflowRange(snapshotCashflowTables(tables), range, asOf);
      for (const week of [48, 49, 50]) {
        const i = chart.weeks.findIndex((item) => item.week === week);
        const j = table.weeks.findIndex((item) => item.week === week);
        expect([summary.balanceStartDP[i], summary.balanceEndDP[i], summary.income[i]]).toEqual([
          table.summary.balanceStart[j], table.summary.balanceEndDP[j], table.summary.incomePlanFact[j],
        ]);
        const unpaid = asOf === after && week === 49 ? 11 : 0;
        expect(summary.expenseDP[i]).toBe(table.summary.expensePlanDP[j] + unpaid);
        expect(projects.reduce((sum, project) => sum + project.expenseDP[i], 0)).toBe(summary.expenseDP[i]);
      }
    }
  });

  it("filters charge rows per source using the cashflow payment week and includes all statuses", () => {
    const tables = fixture();
    const filter = readCashflowChargeFilter(new URLSearchParams("week=2026-49"))!;
    const chart = buildCashflowChartData(tables, range, before, true);
    const index = chart.weeks.findIndex(({ week }) => week === 49);
    const amount = (rows: typeof tables) =>
      filterCashflowCharges(rows, filter).reduce((total, charge) => total + Number(charge.amount), 0);
    expect(amount(tables)).toBe(chart.comparison!.summary.income[index]);
    expect(filterCashflowCharges(tables, { ...filter, projectId: "active" }).map(({ id }) => id)).toEqual(["paid", "plan"]);
    expect(filterCashflowCharges(tables, { ...filter, projectId: "archived" })).toEqual([]);
    const changed = { ...tables, Charge: tables.Charge.map(charge =>
      charge.id === "paid" ? { ...charge, paidAt: week50 } : charge
    ) };
    expect(amount(changed)).toBe(50);
    expect(readCashflowChargeFilter(new URLSearchParams("week=2027-53"))).toBeNull();
  });
});
