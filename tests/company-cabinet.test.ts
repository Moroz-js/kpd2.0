import { describe, expect, it } from "vitest";
import {
  actualMonthCount, buildCabinetTrend, buildCabinetYear, cabinetMonthAmount, pastMonthCount, cabinetTab,
  cabinetRunningTotal, cabinetTotals, defaultChargeMonth, resolveChargePlacement, type CabinetCharge,
} from "@/lib/company-cabinet";

const groups = [{ id: "core", included: true }, { id: "excluded", included: false }];
const charge = (amount: number, month: string, status: CabinetCharge["status"] = "paid", groupId: string | null = "core"): CabinetCharge => ({
  amount, month, status, groupId, projectId: "p1",
});

describe("месяц начисления в кабинете", () => {
  it.each([
    ["2026-08-01T00:00:00.000Z", "2026-07"], // понедельник 27 июля — воскресенье 2 августа
    ["2026-07-31T22:30:00.000Z", "2026-07"], // в Москве уже август, четверг по-прежнему в июле
    ["2026-03-01T00:00:00.000Z", "2026-02"],
    ["2025-12-30T00:00:00.000Z", "2026-01"], // четверг 1 января
    ["2027-01-03T00:00:00.000Z", "2026-12"],
  ])("относит плановую дату %s к месяцу четверга (%s)", (date, month) => {
    expect(defaultChargeMonth({ status: "to_pay", paidAt: null, paidPlanAt: new Date(date) })).toBe(month);
  });

  it("использует фактическую дату в МСК, а не четверг недели и не план", () => {
    const paidPlanAt = new Date("2026-07-01T00:00:00.000Z");
    expect(defaultChargeMonth({ status: "paid", paidAt: new Date("2026-07-31T21:00:00.000Z"), paidPlanAt })).toBe("2026-08");
    expect(defaultChargeMonth({ status: "paid", paidAt: null, paidPlanAt })).toBeNull();
    expect(defaultChargeMonth({ status: "planned", paidAt: null, paidPlanAt: null })).toBeNull();
  });

  it("применяет ручные значения независимо друг от друга и возвращается к новому умолчанию после сброса", () => {
    const override = { month: "2027-01", groupId: null };
    expect(resolveChargePlacement("2026-12", "core", override)).toEqual({ month: "2027-01", groupId: "core" });
    expect(resolveChargePlacement("2026-12", "excluded", override)).toEqual({ month: "2027-01", groupId: "excluded" });
    expect(resolveChargePlacement("2026-12", "core", { month: null, groupId: "excluded" })).toEqual({ month: "2026-12", groupId: "excluded" });
  });
});

describe("сводка кабинета", () => {
  const charges = [
    charge(100, "2026-01"), charge(20, "2026-01", "to_pay"), charge(50, "2026-06", "planned"),
    charge(120, "2026-07"), charge(80, "2026-10"), charge(200, "2026-12", "planned"),
    charge(1000, "2026-07", "paid", "excluded"),
    charge(400, "2027-01"),
  ];
  const { main, excluded, groupRows } = buildCabinetYear(2026, groups, charges);

  it("считает все статусы в плане и только оплаченные по текущий месяц в факте", () => {
    const cutoff = actualMonthCount(2026, "2026-07");
    expect(cutoff).toBe(7);
    expect(actualMonthCount(2027, "2026-07")).toBe(0);
    expect(actualMonthCount(2025, "2026-07")).toBe(12);
    expect(cabinetTotals(main, cutoff)).toEqual({ plan: 570, fact: 220, planH1: 170, factH1: 100, planH2: 400, factH2: 120 });
    expect(excluded[6]).toEqual({ count: 1, plan: 1000, paid: 1000 });
    expect(groupRows.get("core")?.months[0]).toEqual({ count: 2, plan: 120, paid: 100 });
    expect(cabinetTotals(buildCabinetYear(2027, groups, charges).main, 0)).toMatchObject({ plan: 400, fact: 0 });
  });

  it("восстанавливает накопительный итог основного блока, включая месяцы без оплат", () => {
    const { main } = buildCabinetYear(2026, groups, [
      charge(10300000, "2026-01"), charge(6600000, "2026-02"), charge(12000, "2026-02", "paid", "excluded"),
      charge(5000, "2026-02", "planned"), charge(1000, "2026-04", "planned"),
    ]);
    expect(cabinetRunningTotal(main, 3).slice(0, 4)).toEqual([10300000, 16900000, 16900000, 16901000]);
  });

  it("сводит суммы группы, блока, накопительной строки и графика при неоплаченном счёте", () => {
    const { main, groupRows } = buildCabinetYear(2026, groups, [
      charge(100, "2026-05"), charge(20, "2026-05", "to_pay"),
      charge(50, "2026-06", "planned"), charge(30, "2026-07", "planned"),
    ]);
    const past = pastMonthCount(2026, "2026-06");
    for (const months of [main, groupRows.get("core")!.months]) {
      expect(months.map((m, i) => cabinetMonthAmount(m, i + 1, past)).slice(4, 7)).toEqual([100, 50, 30]);
    }
    const totals = cabinetRunningTotal(main, past);
    expect(totals.slice(4, 7)).toEqual([100, 150, 180]);
    expect(buildCabinetTrend(main, past).map((point) => point.paid ?? point.projection)).toEqual(totals);
  });

  it("включает начисления без группы в основной блок до назначения группы", () => {
    const paid = charge(200, "2026-07", "paid", null);
    const planned = charge(40, "2026-08", "planned", null);
    const unassigned = buildCabinetYear(2026, [], [paid, planned, { ...paid, month: null }]);

    expect(cabinetTotals(unassigned.main, 7)).toMatchObject({ plan: 240, fact: 200 });
    expect(unassigned.groupRows.size).toBe(0);

    const assigned = buildCabinetYear(2026, groups, [
      { ...paid, groupId: "core" }, { ...planned, groupId: "excluded" },
    ]);
    expect(cabinetTotals(assigned.main, 7)).toMatchObject({ plan: 200, fact: 200 });
    expect(cabinetTotals(assigned.excluded, 7)).toMatchObject({ plan: 40, fact: 0 });
  });

  it("показывает оплаты за прошедшие месяцы и весь план начиная с текущего", () => {
    const past = pastMonthCount(2026, "2026-06");
    expect(past).toBe(5);
    expect(main.map((m, i) => cabinetMonthAmount(m, i + 1, past))).toEqual([100, 0, 0, 0, 0, 50, 120, 0, 0, 80, 0, 200]);
    expect(buildCabinetTrend(main, past).map((p) => p.paid ?? p.projection))
      .toEqual([100, 100, 100, 100, 100, 150, 270, 270, 270, 350, 350, 550]);
  });

  it("прибавляет план июня к сумме оплат за январь–май без двойного учёта", () => {
    const { main } = buildCabinetYear(2026, groups, [
      charge(19173000, "2026-05"), charge(185000, "2026-05", "to_pay"),
      charge(157000, "2026-06"), charge(4000000, "2026-06", "planned"), charge(3613000, "2026-07", "planned"),
    ]);
    const points = buildCabinetTrend(main, pastMonthCount(2026, "2026-06"));
    expect(points[4]).toEqual({ month: 5, paid: 19173000, projection: 19173000 });
    expect(points[5]).toEqual({ month: 6, paid: null, projection: 23330000 });
    expect(points[6].projection).toBe(26943000);
    expect(cabinetTotals(main, 6).fact).toBe(19330000);
  });

  it("сохраняет точку января и корректно проводит границу в декабре, прошлом и будущем годах", () => {
    for (const date of ["2026-01", "2025-01"]) {
      const future = buildCabinetTrend(main, pastMonthCount(2026, date));
      expect(future.every((p) => p.paid === null)).toBe(true);
      expect(future[0].projection).toBe(120);
      expect(future.at(-1)?.projection).toBe(570);
    }
    const december = buildCabinetTrend(main, pastMonthCount(2026, "2026-12"));
    expect(december[10]).toMatchObject({ paid: 300, projection: 300 });
    expect(december[11]).toMatchObject({ paid: null, projection: 500 });
    const past = buildCabinetTrend(main, pastMonthCount(2026, "2027-01"));
    expect(past.every((p) => p.projection === null)).toBe(true);
    expect(past.at(-1)?.paid).toBe(300);
  });

  it("не открывает настройки через параметр вкладки у гостя и в предпросмотре", () => {
    expect(cabinetTab("access", false)).toBe("summary");
    expect(cabinetTab("projects", false)).toBe("summary");
    expect(cabinetTab("invoices", false)).toBe("invoices");
    expect(cabinetTab("access", true)).toBe("access");
  });
});
