import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CashflowComparisonCells } from "@/app/(dashboard)/admin/cashflow/CashflowWeekComparison";
import { describe, expect, it } from "vitest";
import { cashflowDifference, cashflowPeriodWeeks, compareCashflowPeriod } from "@/lib/cashflow-period-comparison";
import { filterCashflowCharges, readCashflowChargeFilter } from "@/lib/cashflow-charge-filter";
import { cashflowCurrentWeek } from "@/lib/cashflow-weeks.mjs";
import { buildCashflowChartData } from "@/lib/services/cashflow-chart";
import { buildCashflowRange } from "@/lib/services/cashflow";
import { snapshotCashflowTables } from "@/lib/snapshots/cashflow-projection.mjs";

const dates = ["2026-12-24T12:00:00Z", "2026-12-29T12:00:00Z", "2027-01-04T12:00:00Z"];
const range = { fromYear: 2026, fromMonth: 12, toYear: 2027, toMonth: 1 };
const asOfA = new Date("2026-12-28T20:59:59Z");
const asOfB = new Date("2027-01-03T21:00:00Z");
const period = [{ year: 2026, week: 52 }, { year: 2026, week: 53 }, { year: 2027, week: 1 }];
const tables = {
  Project: [
    { id: "p", name: "Проект", status: "active", type: "client" },
    { id: "old", name: "Архив", status: "archived", type: "client" },
  ],
  Order: [{ id: "o", projectId: "p" }],
  Charge: dates.map((date, i) => ({ id: `c${i}`, orderId: "o", paidAt: null, paidPlanAt: date, amount: 100 + i })),
  Work: [
    { projectId: "p", paidAt: dates[0], plannedPayAt: null, amount: 60, workStatus: "paid" },
    { projectId: "old", paidAt: dates[1], plannedPayAt: null, amount: 15, workStatus: "paid" },
  ],
  SpendingPlanLine: [{ projectId: "p", year: 2026, week: 53, amount: 50 }],
  CashflowOpeningBalance: [{ year: 2026, amount: 1000 }],
  CashflowManualBalance: [{ year: 2026, week: 51, amount: 500 }],
};

const charts = () => [asOfA, asOfB].map((date) => buildCashflowChartData(tables, range, date, true)) as [
  ReturnType<typeof buildCashflowChartData>, ReturnType<typeof buildCashflowChartData>,
];

describe("KD-405 — период кэшфлоу", () => {
  it.each([1, 3])("берёт недельные числа двух источников без пересчёта на сегодня (%i нед.)", (length) => {
    const [a, b] = charts();
    const weeks = period.slice(3 - length);
    const result = compareCashflowPeriod(a, b, weeks);
    for (const [totals, asOf] of [[result.a, asOfA], [result.b, asOfB]] as const) {
      const { weeks: tableWeeks, summary } = buildCashflowRange(snapshotCashflowTables(tables), range, asOf);
      const indices = weeks.map((week) => tableWeeks.findIndex((item) => item.year === week.year && item.week === week.week));
      expect(totals).toEqual({
        balanceStartDP: summary.balanceStart[indices[0]],
        balanceEndDP: summary.balanceEndDP[indices.at(-1)!],
        income: indices.reduce((n, i) => n + summary.incomePlanFact[i], 0),
        expenseDP: indices.reduce((n, i) => n + summary.expensePlanDP[i], 0),
      });
    }
    expect(result.projects.reduce((n, row) => n + (row.expenseA ?? 0), 0)).toBe(result.a.expenseDP);
    expect(result.projects.reduce((n, row) => n + (row.expenseB ?? 0), 0)).toBe(result.b.expenseDP);
    if (length === 3) {
      expect(result.a.expenseDP).toBe(110);
      expect(result.b.expenseDP).toBe(75);
      expect(result.projects.map(({ id, difference }) => [id, difference])).toEqual([["p", -50], ["old", 15]]);
    }
  });

  it("различает нулевые числа и недоступную неделю", () => {
    const [a, b] = charts();
    const missing = { ...b, weeks: b.weeks.filter(({ year, week }) => !(year === 2026 && week === 53)) };
    const result = compareCashflowPeriod(a, missing, period);
    expect(Object.values(result.b)).toEqual([null, null, null, null]);
    expect(result.projects[0].difference).toBeNull();
    const same = compareCashflowPeriod(a, a, period);
    expect(same.a).toEqual(same.b);
    expect(same.projects.every(({ difference }) => difference === 0)).toBe(true);
    expect(cashflowDifference(0, 0)).toBe(0);
    expect(cashflowDifference(0, null)).toBeNull();
  });

  it("использует проект и сквозной диапазон недель в начислениях", () => {
    const [a, b] = charts();
    const query = new URLSearchParams("weekFrom=2026-52&weekTo=2027-01&project=p");
    const filter = readCashflowChargeFilter(query)!;
    const result = compareCashflowPeriod(a, b, period, "p");
    expect(result.projects.map(({ id }) => id)).toEqual(["p"]);
    expect(result.b.expenseDP).toBe(60);
    expect(filterCashflowCharges(tables, filter).reduce((sum, row) => sum + Number(row.amount), 0)).toBe(result.b.income);
    expect(readCashflowChargeFilter(new URLSearchParams("weekFrom=2027-01&weekTo=2026-52"))).toBeNull();
    expect(readCashflowChargeFilter(new URLSearchParams("weekFrom=2026-52"))).toBeNull();
  });

  it("отбирает текущую и ранние недели по календарю, а не вычитанием номера недели", () => {
    const chart = buildCashflowChartData(tables, { ...range, fromMonth: 10 }, asOfB, true);
    const current = cashflowCurrentWeek(asOfB);
    const { defaultIndex, earlyCount } = cashflowPeriodWeeks(chart.weeks, current);
    expect(chart.weeks[defaultIndex]).toMatchObject({ year: 2027, week: 1 });
    expect(chart.weeks[earlyCount]).toMatchObject({ year: 2026, week: 44 });
    expect(cashflowCurrentWeek(new Date("2026-12-31T21:00:00Z"))).toEqual({ year: 2026, week: 53 });
  });
});

describe("KD-409 — расшифровка расходов по видам работ", () => {
  it("показывает расходы и разницу за период в целых рублях без знака у нулевой разницы", () => {
    const cells = (a: number, b: number) => renderToStaticMarkup(createElement(CashflowComparisonCells, {
      a, b, difference: b - a, expense: true, wholeRubles: true,
    })).replace(/<[^>]*>/g, " ").trim().split(/ +/);
    expect(cells(0, 100.49)).toEqual(["0", "100", "+100"]);
    expect(cells(0, 100.50)).toEqual(["0", "101", "+101"]);
    expect(cells(200.98, 100)).toEqual(["201", "100", "-101"]);
    expect(cells(100, 100.01)).toEqual(["100", "100", "0"]);
    expect(cells(100.01, 100)).toEqual(["100", "100", "0"]);
  });

  it("сохраняет копейки расходов и разницы в отдельном сравнении недели", () => {
    const cells = (a: number, b: number) => renderToStaticMarkup(createElement(CashflowComparisonCells, {
      a, b, difference: b - a, expense: true,
    })).replace(/<[^>]*>/g, " ").trim().split(/ +/);
    expect(cells(0, 100.49)).toEqual(["0", "100,49", "+100,49"]);
    expect(cells(0, 200.98)).toEqual(["0", "200,98", "+200,98"]);
    expect(cells(100, 100.01)).toEqual(["100", "100,01", "+0,01"]);
  });

  it("для нового проекта при фильтрации берёт ноль расходов только при доступном периоде", () => {
    const a = buildCashflowChartData({ Project: [] }, range, asOfA, true);
    const b = buildCashflowChartData({
      Project: [tables.Project[0]],
      Work: ["x", "y"].map((workTypeId) => ({ ...tables.Work[0], workTypeId, amount: 100.49 })),
    }, range, asOfB, true);
    for (const [left, right] of [[a, b], [b, a]]) {
      const all = compareCashflowPeriod(left, right, period);
      const filtered = compareCashflowPeriod(left, right, period, "p");
      expect(filtered.projects).toEqual(all.projects);
      expect(filtered.a.expenseDP).toBe(all.a.expenseDP);
      expect(filtered.b.expenseDP).toBe(all.b.expenseDP);
      const row = filtered.projects[0];
      expect(row.difference).toBe(left === a ? 200.98 : -200.98);
      expect(row.workTypes.reduce((total, t) => total + t.difference!, 0)).toBe(row.difference);
    }
    const missing = compareCashflowPeriod({ ...a, weeks: [] }, b, period, "p");
    expect(missing.a.expenseDP).toBeNull();
    expect(missing.projects[0].difference).toBeNull();
    expect(missing.projects[0].workTypes[0].difference).toBeNull();
  });

  it("за прошлые недели периода берёт только оплаченные работы во всех строках, сохраняя отдельное сравнение недели", () => {
    const plannedPayAt = "2026-06-03T08:00:00Z";
    const input = {
      Project: [tables.Project[0]],
      WorkType: [{ id: "v", name: "Видео" }, { id: "t", name: "Текст" }, { id: "o", name: "Прочие" }],
      Work: [
        { projectId: "p", workTypeId: "v", workStatus: "paid", paidAt: plannedPayAt, amount: 600 },
        { projectId: "p", workTypeId: "t", workStatus: "checked", plannedPayAt, amount: 400 },
      ],
      OtherExpense: [{ projectId: "p", workTypeId: "o", workStatus: "submitted", plannedPayAt, amount: 125 }],
      SpendingPlanLine: [
        { projectId: "p", workTypeId: "v", year: 2026, week: 23, amount: 950 },
        { projectId: "p", workTypeId: "v", year: 2026, week: 24, amount: 200 },
      ],
    };
    const june = { fromYear: 2026, fromMonth: 6, toYear: 2026, toMonth: 6 };
    const [a, b] = ["2026-06-03", "2026-06-12"].map((day) => buildCashflowChartData(input, june, new Date(day), true));
    const weeks = [{ year: 2026, week: 23 }, { year: 2026, week: 24 }];
    const result = compareCashflowPeriod(a, b, weeks);
    expect([result.a.expenseDP, result.b.expenseDP]).toEqual([1150, 800]);
    expect(result.projects[0]).toMatchObject({ expenseA: 1150, expenseB: 800, difference: -350 });
    expect(result.projects[0].workTypes.map(({ name, difference }) => [name, difference]))
      .toEqual([["Видео", -350]]);
    const project = compareCashflowPeriod(a, b, [weeks[0]], "p").b;
    expect(project.expenseDP).toBe(600);
    expect(project.balanceEndDP).toBe(-600);
    const i = b.weeks.findIndex(({ week }) => week === 23);
    expect(b.comparison?.summary.expenseDP[i]).toBe(1125);
    expect(b.periodComparison?.summary.expenseDP[i]).toBe(600);
    expect(b.balanceEndDP).toEqual(buildCashflowChartData(input, june, new Date("2026-06-12"), false).balanceEndDP);
  });

  it("сравнивает факт и план по датам снимков, включая смену года и отсутствующие виды", () => {
    const input = {
      ...tables,
      WorkType: [{ id: "video", name: "Видео" }, { id: "text", name: "Текст" }, { id: "unknown", name: "Пока не известен" }],
      Work: [{ ...tables.Work[0], workTypeId: "video", paidAt: dates[1], amount: 30 }],
      OtherExpense: [{ ...tables.Work[0], workTypeId: "text", amount: 15 }],
      SpendingPlanLine: [
        { ...tables.SpendingPlanLine[0], workTypeId: "unknown" },
        { ...tables.SpendingPlanLine[0], workTypeId: "video", year: 2027, week: 1, amount: 40 },
      ],
    };
    const [a, b] = [asOfA, asOfB].map((asOf) => buildCashflowChartData(input, range, asOf, true));
    const result = compareCashflowPeriod(a, b, period).projects[0];
    expect(result.workTypes.map((t) => [t.name, t.expenseA, t.expenseB, t.difference])).toEqual([
      ["Видео", 40, 70, 30], ["Текст", 15, 15, 0], ["Пока не известен", 50, 0, -50],
    ]);
    for (const key of ["expenseA", "expenseB"] as const) {
      expect(result.workTypes.reduce((sum, row) => sum + row[key]!, 0)).toBe(result[key]);
    }
    expect(compareCashflowPeriod(a, b, [period[1]]).projects[0].workTypes.map((x) => x.name))
      .toEqual(["Видео", "Пока не известен"]);
  });
});
