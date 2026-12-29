import { describe, expect, it } from "vitest";
import { calculateCabinetExpenses } from "@/lib/services/cabinet-expenses";

const now = new Date("2026-06-10T12:00:00Z");
const types = [
  { id: "design", name: "Дизайн", showInCabinet: false },
  { id: "text", name: "Текст", showInCabinet: true },
  { id: "video", name: "Видео", showInCabinet: true },
  { id: "unknown", name: "Пока не известен", showInCabinet: false },
];
const work = (projectId: string, amount: number, date = "2026-05-27") => ({
  projectId, executorId: "e", workTypeId: "design", workStatus: "paid", amount, plannedPayAt: null, paidAt: new Date(date),
});
const tables = {
  activeProjects: [{ id: "a", name: "А", type: "client" }, { id: "b", name: "Б", type: "client" }],
  commonExpenseSources: [{ id: "office", name: "Офис", shortName: "Офис", archived: false }],
  orbitExecutorIds: ["e"],
  works: [work("a", 100), work("b", 100), work("office", 100), work("a", 500, "2026-06-11")],
  otherExpenses: [work("a", 25, "2026-06-10")],
  planLines: [
    { projectId: "a", executorId: "e", year: 2026, week: 22, amount: 400, workTypeId: "design" },
    { projectId: "a", executorId: "e", year: 2026, week: 24, amount: 100, workTypeId: "unknown" },
    { projectId: "a", executorId: "e", year: 2026, week: 25, amount: 100, workTypeId: "video" },
  ],
};

describe("KD-412 — расходы по проектам компании", () => {
  it("ограничивает факт сегодняшней датой, заменяет прошлый план сметами и учитывает флаг только при нуле", () => {
    const { fact, plan } = calculateCabinetExpenses(tables, types, new Set(["a"]), 2026, now, false);
    expect(fact.segments).toEqual([{ id: "design", kind: "type", name: "Дизайн", amount: 125, percent: 100 }]);
    expect(fact.empty).toEqual(["Видео", "Текст"]);
    expect(plan.segments.map((s) => s.amount)).toEqual([100, 100, 100]);
    expect(plan.segments.at(-1)?.name).toBe("Вид работ пока неизвестен");
    expect(plan.segments.reduce((sum, row) => sum + row.percent, 0)).toBeCloseTo(100);
    expect(plan.empty).toEqual(["Текст"]);
  });
  it("объединяет в списке только доли строго меньше 0,1% до округления", () => {
    const kinds = [...types, { id: "edge", name: "Граница", showInCabinet: false }];
    const input = { ...tables, otherExpenses: [], planLines: [], works: [
      work("a", 9973), { ...work("a", 10), workTypeId: "edge" },
      { ...work("a", 9), workTypeId: "video" }, { ...work("a", 8), workTypeId: "text" },
    ] };
    for (const mode of ["plan", "fact"] as const) {
      const data = calculateCabinetExpenses(input, kinds, new Set(["a"]), 2026, now, false)[mode];
      expect(data.segments).toHaveLength(4);
      expect(data.legend?.map((row) => row.name)).toEqual(["Дизайн", "Граница", "<0,1%: Видео, Текст"]);
      expect(data.legend?.at(-1)).toMatchObject({ amount: 17, percent: 0.2 });
      expect(data.legend?.reduce((sum, row) => sum + row.percent, 0)).toBeCloseTo(100);
    }
  });

  it("скрывает собственный источник общих расходов у гостя и показывает его сотруднику один раз", () => {
    const input = { ...tables, planLines: [...tables.planLines,
      { ...tables.planLines[1], projectId: "office", amount: 50 },
    ] };
    const selected = new Set(["office"]);
    const guest = calculateCabinetExpenses(input, types, selected, 2026, now, false);
    const staff = calculateCabinetExpenses(input, types, selected, 2026, now, true);
    for (const mode of ["fact", "plan"] as const) {
      expect(guest[mode].segments).toEqual([]);
      expect(staff[mode].segments).toEqual([{
        id: "office", name: "Офис", kind: "common", amount: mode === "fact" ? 100 : 150, percent: 100,
      }]);
      const mixed = calculateCabinetExpenses(input, types, new Set(["office", "a"]), 2026, now, true);
      expect(mixed[mode].segments.filter((s) => s.kind === "common").map((s) => s.amount))
        .toEqual([mode === "fact" ? 100 : 150]);
    }
  });

  it("распределяет общие суммы по всем получателям до фильтра, исключает из гостевых данных", () => {
    const staff = calculateCabinetExpenses(tables, types, new Set(["a"]), 2026, now, true);
    expect(staff.fact.segments.at(-1)).toMatchObject({ name: "Офис", kind: "common", amount: 50 });
    expect(staff.fact.segments[0].percent).toBeCloseTo(71.4);
    const guest = calculateCabinetExpenses(tables, types, new Set(["a", "b"]), 2026, now, false);
    expect(JSON.stringify(guest)).not.toContain("Офис");
    expect(guest.fact.segments[0]).toMatchObject({ amount: 225, percent: 100 });
  });
});
