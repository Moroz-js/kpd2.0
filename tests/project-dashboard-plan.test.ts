import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST, DELETE } from "@/app/api/projects/[id]/spending-plan/route";
import { buildProjectDashboard } from "@/lib/project-dashboard";
import { firstEditableSpendingPlanWeek } from "@/lib/spending-plan";

const sunday = new Date("2026-11-22T20:59:59Z");
const monday = new Date("2026-11-22T21:00:00Z");

const article = { executorId: "e", executorName: "Анна", workTypeId: "a", workTypeName: "Дизайн" };
const work = { ...article, amount: 40, workStatus: "submitted", paidAt: null, plannedPayAt: "2026-11-19T12:00:00Z" };
const input = {
  year: 2026, asOf: monday, openingBalance: 100, charges: [],
  expenses: [
    work,
    { ...work, amount: 15, workStatus: "paid", paidAt: "2026-11-20T12:00:00Z", plannedPayAt: "2026-11-24T12:00:00Z" },
    { ...work, amount: 10, workTypeId: "b", workTypeName: "Вёрстка" },
    { ...work, amount: 75, plannedPayAt: "2026-11-24T12:00:00Z" },
  ],
  planLines: [
    { ...article, id: "past", week: 47, amount: 500, comment: "Старый план" },
    { ...article, id: "unknown", executorId: "?", executorName: "Пока не известен", week: 47, amount: 999 },
    { ...article, id: "current", week: 48, amount: 200 },
    { ...article, id: "future", week: 49, amount: 300 },
  ],
};

describe("план расходов в ДП", () => {
  it("закрывает неделю ровно в понедельник 00:00 МСК, в том числе на стыке ISO-лет", () => {
    expect(firstEditableSpendingPlanWeek(2026, sunday)).toBe(47);
    expect(firstEditableSpendingPlanWeek(2026, monday)).toBe(48);
    expect(firstEditableSpendingPlanWeek(2026, new Date("2025-12-28T21:00:00Z"))).toBe(1);
    expect(firstEditableSpendingPlanWeek(2025, new Date("2025-12-28T21:00:00Z"))).toBeNull();
  });

  it("подставляет расходы всех статусов, добавляет недостающую статью и сохраняет ручной план текущей/будущей недели", () => {
    const data = buildProjectDashboard(input);
    expect(data.summary.expenses.slice(46, 49)).toEqual([65, 75, 0]);
    expect(data.summary.expensePlan.slice(46, 49)).toEqual([65, 200, 300]);
    expect(data.summary.cashflow.slice(46, 49)).toEqual([35, -165, -465]);
    expect(data.summary.overspend.slice(46, 49)).toEqual([0, -125, -300]);
    const lines = new Map(data.planLines.map((line) => [line.id, line]));
    expect(lines.get("e:a")?.weeks.slice(46, 49)).toEqual(["55", "200", "300"]);
    expect(lines.get("e:a")?.lineIds.slice(46, 49)).toEqual([null, "current", "future"]);
    expect(lines.get("e:a")?.comments[46]).toBe("Старый план");
    expect(lines.get("e:b")).toMatchObject({ workTypeName: "Вёрстка" });
    expect(lines.get("e:b")?.weeks[46]).toBe("10");
    expect(lines.get("?:a")?.weeks[46]).toBe("0");
    expect(input.planLines[0].amount).toBe(500);
  });

  it("вычисляет границу на дату источника и пересчитывается при изменении сметы", () => {
    expect(buildProjectDashboard({ ...input, asOf: sunday }).summary.expensePlan[46]).toBe(1499);
    const data = buildProjectDashboard({ ...input, expenses: input.expenses.slice(1) });
    expect(data.summary.expensePlan[46]).toBe(25);
  });
});

const { findPlanLine, deletePlanLine, tx, transaction } = vi.hoisted(() => ({
  findPlanLine: vi.fn(), deletePlanLine: vi.fn(), transaction: vi.fn(),
  tx: { spendingPlanLine: { findMany: vi.fn(), create: vi.fn(), update: vi.fn() } },
}));
vi.mock("@/lib/auth", () => ({ getSessionUser: async () => ({ id: "rp", role: "responsible" }) }));
vi.mock("@/lib/db", () => ({ prisma: {
  project: { findUnique: async () => ({ responsibleUserId: "rp" }) },
  spendingPlanLine: { findUnique: findPlanLine, delete: deletePlanLine },
} }));
vi.mock("@/lib/audit/log", () => ({ diff: () => ({}), logActivity: vi.fn() }));
vi.mock("@/lib/cashflow-comment-activity", () => ({ captureCashflowCommentValues: vi.fn(), logCashflowCommentValueChanges: vi.fn() }));
vi.mock("@/lib/services/entity-numbering", () => ({ withSerializableTransaction: transaction }));

function writePlan(method: "POST" | "DELETE", body: object) {
  const req = new NextRequest("http://localhost/api/projects/p/spending-plan", {
    method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" },
  });
  return (method === "POST" ? POST : DELETE)(req, { params: Promise.resolve({ id: "p" }) });
}

describe("защита записи плана в API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(monday);
    transaction.mockImplementation((run) => run(tx));
  });
  afterEach(() => vi.useRealTimers());

  it("отклоняет редактирование и удаление за закрытую неделю", async () => {
    const response = await writePlan("POST", { executorId: "e", workTypeId: "a", year: 2026, week: 47, amount: 1 });
    expect(response.status).toBe(409);
    expect(transaction).not.toHaveBeenCalled();

    findPlanLine.mockResolvedValue({ year: 2026, week: 47 });
    expect((await writePlan("DELETE", { id: "past" })).status).toBe(409);
    expect(findPlanLine).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "past", projectId: "p" } }));
    expect(deletePlanLine).not.toHaveBeenCalled();
  });

  it("даёт начать строку с текущей недели, не обнуляя существующий план", async () => {
    const row = { executorId: "e", workTypeId: "a", year: 2026, week: 48 };
    tx.spendingPlanLine.findMany.mockResolvedValueOnce([{ ...row, id: "current", amount: 200 }]);
    expect(await (await writePlan("POST", { ...row, createOnly: true })).json()).toMatchObject({ amount: 200 });
    expect(tx.spendingPlanLine.update).not.toHaveBeenCalled();
    tx.spendingPlanLine.findMany.mockResolvedValueOnce([]);
    tx.spendingPlanLine.create.mockResolvedValueOnce({ ...row, id: "new", amount: 0 });
    expect((await writePlan("POST", { ...row, createOnly: true })).status).toBe(200);
    expect(tx.spendingPlanLine.create).toHaveBeenCalledWith({ data: expect.objectContaining({ week: 48, amount: 0 }) });
  });
});
