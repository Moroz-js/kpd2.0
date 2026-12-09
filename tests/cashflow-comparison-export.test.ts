import ExcelJS from "exceljs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/cashflow/export/route";

const { session, resolveSource, load } = vi.hoisted(() => ({ session: vi.fn(), resolveSource: vi.fn(), load: vi.fn() }));
vi.mock("@/lib/auth", () => ({ getSessionUser: session }));
vi.mock("@/lib/snapshots/data-source", () => ({
  resolveDataSource: resolveSource,
  SnapshotSourceError: class extends Error {},
}));

const sharedName = "Агентские услуги / длинное название проекта";
const archivedName = `${sharedName} — архив`;
const activeName = `${sharedName} — основной`;
const tables = {
  Project: [
    { id: "internal", name: "Общепроектные расходы", type: "internal", status: "active" },
    { id: "main", name: activeName, type: "client", status: "active", cashflowInitial: 1000 },
    { id: "archive", name: archivedName, type: "client", status: "archived" },
  ],
  Order: [{ id: "o", projectId: "main" }],
  Charge: [{ orderId: "o", amount: 250, status: "paid", paidAt: "2026-11-20T12:00:00Z", paidPlanAt: null }],
  Work: [
    { projectId: "main", workTypeId: "wt", executorId: "e", amount: 42.75, workStatus: "paid", paidAt: "2026-11-20T12:00:00Z", plannedPayAt: null },
    { projectId: "archive", workTypeId: "wt", executorId: "e", amount: 120, workStatus: "submitted", paidAt: null, plannedPayAt: "2026-11-20T12:00:00Z" },
  ],
  WorkType: [{ id: "wt", name: "Дизайн" }],
  SpendingPlanLine: [
    { projectId: "main", id: "past", executorId: "e", workTypeId: "wt", amount: 175, year: 2026, week: 47 },
    { projectId: "main", id: "current", executorId: "e", workTypeId: "wt", amount: 70, year: 2026, week: 48 },
  ],
  BankAccountReconciliation: [{ id: "r", isoWeekYear: 2026, isoWeek: 48 }],
  BankAccountReconciliationResult: [{ reconciliationId: "r", amount: 974.55 }],
};

function getExport(query: string) {
  return GET(new NextRequest(`http://localhost/api/cashflow/export?${query}`));
}

function labels(sheet: ExcelJS.Worksheet) {
  const result: string[] = [];
  sheet.eachRow((row) => result.push(row.getCell(1).text));
  return result;
}

describe("выгрузка Excel из сравнения кэшфлоу", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    session.mockResolvedValue({ id: "admin", role: "admin" });
    load.mockResolvedValue(tables);
  });

  it("читает только выбранный снимок и выгружает полный общий лист и ДП всех проектов", async () => {
    resolveSource.mockResolvedValue({ load, metadata: {
      businessDate: new Date("2026-11-25T00:00:00Z"), cutoffAt: new Date("2026-11-25T21:01:05Z"),
    } });
    const res = await getExport("source=snap-1&from=2025-12&to=2026-12&project=main");
    expect(resolveSource).toHaveBeenCalledExactlyOnceWith("snap-1");
    expect(load).toHaveBeenCalledExactlyOnceWith(expect.arrayContaining(["Project", "WorkType", "BankAccountReconciliationResult"]));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(decodeURIComponent(res.headers.get("content-disposition")!)).toContain("Кэшфлоу_и_ДП_2026-11-25.xlsx");

    const workbook = await new ExcelJS.Workbook().xlsx.load(await res.arrayBuffer());
    const [cashflow, archive, main, internal] = workbook.worksheets;
    expect(workbook.worksheets).toHaveLength(4);
    expect(cashflow.name).toBe("Кэшфлоу 25.11.2026");
    expect(cashflow.getCell("C2").value).toBe("49\n2025");
    expect(cashflow.getCell("BG2").value).toBe("53\n2026");
    const cfLabels = labels(cashflow);
    const reconciliationColumn = cashflow.getRow(2).values as unknown[];
    const column = reconciliationColumn.indexOf("48\n2026");
    expect(cashflow.getCell(cfLabels.indexOf("Баланс на счетах") + 1, column).value).toBe(974.55);
    expect(cfLabels).toContain("План расходов из дашбордов проектов");
    expect(cfLabels).toContain("План-факт расходов из работ");
    expect(cfLabels).toContain("План доходов");

    expect([archive, main, internal].map((sheet) => sheet.getCell("A1").value)).toEqual([
      archivedName, activeName, "Общепроектные расходы",
    ]);
    expect(archive.name.length).toBeLessThanOrEqual(31);
    expect(archive.name).not.toContain("/");
    expect(main.name).toMatch(/ 2$/);
    expect(main.getCell("A2").value).toBe("ДП по состоянию на 25.11.2026 · 26.11.2026, 00:01:05 МСК");
    expect(main.getCell("A4").value).toBe("Показатель / Статья");
    expect(main.getCell("C4").value).toBe(1);
    expect(main.getCell("BC4").value).toBe(53);
    const mainLabels = labels(main);
    const planTotalRow = mainLabels.lastIndexOf("Итого по статьям") + 1;
    expect(main.getCell(planTotalRow, 47 + 2).value).toBe(42.75);
    expect(main.getCell(planTotalRow, 48 + 2).value).toBe(70);
    expect(main.getCell(mainLabels.indexOf("Маржа в моменте %") + 1, 47 + 2).numFmt).toBe("0%");
    expect(mainLabels).not.toContain("Все работы по проекту");
    expect(archive.getCell(labels(archive).lastIndexOf("Итого по статьям") + 1, 47 + 2).value).toBe(120);
  });

  it("называет файл актуальных данных по московскому времени", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-25T21:01:00Z"));
    try {
      resolveSource.mockResolvedValue({ load, metadata: null });
      const res = await getExport("source=live&from=2026-11&to=2026-11");
      expect(res.status).toBe(200);
      expect(decodeURIComponent(res.headers.get("content-disposition")!)).toContain("Кэшфлоу_и_ДП_2026-11-26_00-01.xlsx");
    } finally {
      vi.useRealTimers();
    }
  });

  it("не отдаёт финансовые данные не-администратору", async () => {
    session.mockResolvedValue({ id: "rp", role: "responsible" });
    expect((await getExport("source=live")).status).toBe(403);
    expect(resolveSource).not.toHaveBeenCalled();
  });
});
