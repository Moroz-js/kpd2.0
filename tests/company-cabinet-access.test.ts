import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCompanyGuestSession, getSessionUser } from "@/lib/auth";
import { readCompanyCabinet } from "@/lib/services/company-cabinet";
import { POST } from "@/app/api/companies/[id]/cabinet/route";

const { session, db } = vi.hoisted(() => ({
  session: vi.fn(),
  db: {
    user: { findFirst: vi.fn() },
    company: { findUnique: vi.fn() },
    companyGuest: { findFirst: vi.fn(), findMany: vi.fn() },
    companyGroup: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    project: { findMany: vi.fn() },
    charge: { findMany: vi.fn() },
    work: { findMany: vi.fn() },
    otherExpense: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock("@/lib/services/cabinet-expenses", () => ({ cabinetExpenses: () => null }));
vi.mock("next-auth", () => ({ default: () => ({ auth: session }) }));
vi.mock("@/lib/db", () => ({ prisma: db }));

const companyId = "tenant-a";
const now = new Date("2026-08-01T08:00:00Z");
const clientScope = { companyId, company: "Первая компания" };
const project = { id: "p1", name: "Проект компании", shortName: "Проект", status: "archived", number: "ПК.1", companyGroups: [{ groupId: "g1" }] };
const storedCharge = {
  id: "charge", chargeNumber: "Н001", amount: 30, status: "paid",
  invoiceNumber: "INV-001", paidAt: new Date("2026-07-31"), paidPlanAt: null, paymentPurpose: "Комментарий клиенту",
  order: { orderNumber: "Внутренний заказ", projectId: project.id }, companyOverrides: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  db.company.findUnique.mockResolvedValue({ id: companyId, name: clientScope.company, plans: [{ year: 2026, amount: 100 }],
    clients: [{ company: clientScope.company, department: "PR" }] });
  db.companyGroup.findMany.mockResolvedValue([{ id: "g1", name: "Группа", included: true, fixed: false }]);
  db.project.findMany.mockResolvedValue([project]);
  db.charge.findMany.mockResolvedValue([storedCharge]);
  db.work.findMany.mockResolvedValue([{ projectId: project.id, executionMonth: 7, workType: { name: "Видео" } }]);
  db.otherExpense.findMany.mockResolvedValue([
    { projectId: project.id, executionMonth: 7, workType: { name: "Видео" } },
    { projectId: project.id, executionMonth: 7, workType: { name: "Текст" } },
  ]);
  db.companyGuest.findMany.mockResolvedValue([{ user: { id: "guest", fullName: "Гость", email: "guest@example.test", createdAt: now }, lastLoginAt: null }]);
});

describe("гостевой доступ", () => {
  it("проверяет текущую версию пароля и компанию по стабильному ID, не по email из JWT", async () => {
    session.mockResolvedValue({ user: { role: "company_guest", id: "guest", email: "reused@example.test", credentialVersion: 2 } });
    db.companyGuest.findFirst.mockResolvedValueOnce({ companyId, userId: "guest" });
    expect(await getCompanyGuestSession()).toEqual({ companyId, userId: "guest" });
    expect(db.companyGuest.findFirst).toHaveBeenCalledWith({
      where: { userId: "guest", credentialVersion: 2, company: { status: "active" }, user: { role: "company_guest", isActive: true } },
      select: { companyId: true, userId: true },
    });
    db.companyGuest.findFirst.mockResolvedValueOnce(null);
    expect(await getCompanyGuestSession()).toBeNull();
    expect(await getSessionUser()).toBeNull();
    expect(db.user.findFirst).not.toHaveBeenCalled();
  });

  it("не открывает обычной сессии кабинет по email другого пользователя", async () => {
    session.mockResolvedValue({ user: { role: "executor", id: "guest", credentialVersion: 2 } });
    expect(await getCompanyGuestSession()).toBeNull();
    expect(db.companyGuest.findFirst).not.toHaveBeenCalled();
  });

  it.each([[undefined, 401], ["company_guest", 401], ["responsible", 403]])("не разрешает изменение настроек роли %s", async (role, status) => {
    session.mockResolvedValue(role ? { user: { id: "viewer", role } } : null);
    db.user.findFirst.mockResolvedValue({ id: "viewer", role, isActive: true });
    const response = await POST(new Request("http://localhost/api/companies/tenant-a/cabinet", {
      method: "POST", body: JSON.stringify({ op: "add-plan", year: 2029, amount: 90 }),
    }), { params: Promise.resolve({ id: companyId }) });
    expect(response.status).toBe(status);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("редактирование групп проектов", () => {
  beforeEach(() => {
    session.mockResolvedValue({ user: { id: "admin", role: "admin" } });
    db.user.findFirst.mockResolvedValue({ id: "admin", role: "admin", isActive: true });
    db.$transaction.mockImplementation((callback) => callback(db));
  });

  function renameGroup(name: string) {
    return POST(new Request(`http://localhost/api/companies/${companyId}/cabinet`, {
      method: "POST", body: JSON.stringify({ op: "edit-group", groupId: "g1", name }),
    }), { params: Promise.resolve({ id: companyId }) });
  }

  it("переименовывает группу по прежнему ID в пределах компании", async () => {
    db.companyGroup.findUnique.mockResolvedValue({ id: "g1", name: "Старое название", fixed: false });

    expect((await renameGroup("  Новое название  ")).status).toBe(200);
    expect(db.companyGroup.findUnique).toHaveBeenCalledWith({ where: { companyId_id: { companyId, id: "g1" } } });
    expect(db.companyGroup.update).toHaveBeenCalledWith({ where: { id: "g1" }, data: { name: "Новое название" } });
  });

  it.each([
    [null, 404],
    [{ id: "g1", name: "Не учитывается, разное", fixed: true }, 409],
  ])("не переименовывает чужую или системную группу (%j)", async (group, status) => {
    db.companyGroup.findUnique.mockResolvedValue(group);

    expect((await renameGroup("Новое название")).status).toBe(status);
    expect(db.companyGroup.update).not.toHaveBeenCalled();
  });
});

describe("DTO кабинета", () => {
  it.each(["guest", "preview"] as const)("фильтрует БД по компании и удаляет служебные данные для %s", async (view) => {
    const data = await readCompanyCabinet(companyId, view, 2026, { now });
    expect(db.company.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: {
      id: companyId, ...(view === "guest" && { status: "active" }),
    } }));
    expect(db.project.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { client: clientScope } }));
    expect(db.charge.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { order: { project: { client: clientScope } } } }));
    expect(db.charge.findMany.mock.calls[0][0].select).toMatchObject({ paymentPurpose: true, attachments: { where: { ready: true, visible: true } } });
    expect(data?.invoices[0].paymentPurpose).toBe(storedCharge.paymentPurpose);
    expect(db.work.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { project: { client: clientScope }, executionYear: 2026 } }));
    expect(db.otherExpense.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { project: { client: clientScope }, executionYear: 2026 } }));
    expect(db.companyGuest.findMany).not.toHaveBeenCalled();
    expect(data).not.toHaveProperty("settings");
    expect(data?.invoices[0]).not.toHaveProperty("edit");
    expect(data?.invoices[0]).toMatchObject({ invoiceNumber: "INV-001", workTypes: ["Видео", "Текст"] });
    expect(JSON.stringify(data)).not.toContain("Внутренн");
    expect(data?.annual[0].main).toEqual({ plan: 30, fact: 30 });
  });

  it("сохраняет те же суммы в виде сотрудника, добавляя только данные для настроек и деталей", async () => {
    const staff = await readCompanyCabinet(companyId, "staff", 2026, { now });
    expect(staff?.invoices[0].edit).toMatchObject({ orderNumber: storedCharge.order.orderNumber });
    expect(staff?.settings?.guests[0].email).toBe("guest@example.test");
    expect(staff?.settings?.projects[0]).toMatchObject({ status: "archived", amount: 30 });
    expect(staff?.annual[0].main).toEqual({ plan: 30, fact: 30 });
  });

  it("показывает фактические счета и суммы за последний год с начислениями без плана клиента", async () => {
    const ungrouped = { ...project, id: "p2", companyGroups: [] };
    db.company.findUnique.mockResolvedValue({ id: companyId, name: clientScope.company, plans: [], clients: [] });
    db.project.findMany.mockResolvedValue([project, ungrouped]);
    db.charge.findMany.mockResolvedValue([storedCharge, {
      ...storedCharge, id: "ungrouped", chargeNumber: "Н002", amount: 15, order: { projectId: ungrouped.id },
    }]);

    const data = await readCompanyCabinet(companyId, "staff", NaN, { now: new Date("2028-01-15") });

    expect(data).toMatchObject({ year: 2026, plans: [], annual: [], invoiceYears: [2026] });
    expect(data?.invoices.map(({ id, groupId }) => [id, groupId])).toEqual([["charge", "g1"], ["ungrouped", null]]);
    expect(data?.selected?.amount).toBeNull();
    expect(data?.selected?.main[6]).toEqual({ plan: 45, paid: 45, count: 2 });
    expect(data?.selected?.groups.map(({ id }) => id)).toEqual(["g1", ""]);
    expect(data?.selected?.groups[1]).toMatchObject({ name: "Без группы", projects: [{ id: "p2" }] });
    expect(data?.selected?.groups[1].months[6].paid).toBe(15);
    expect(data?.settings?.projects.find(({ id }) => id === ungrouped.id)?.amount).toBe(15);
  });

  it("даёт выбрать год счета без плана, сохраняя годы планов для сводки", async () => {
    db.company.findUnique.mockResolvedValue({
      id: companyId, name: clientScope.company, plans: [{ year: 2028, amount: 100 }], clients: [],
    });
    const laterCharge = {
      ...storedCharge, id: "later", chargeNumber: "Н002", companyOverrides: [{ month: "2027-01", groupId: null }],
    };
    db.charge.findMany.mockResolvedValue([storedCharge, laterCharge]);

    const invoices = await readCompanyCabinet(companyId, "guest", 2027, { tab: "invoices", now });
    const defaultInvoices = await readCompanyCabinet(companyId, "guest", NaN, { tab: "invoices", now });
    const summary = await readCompanyCabinet(companyId, "guest", 2027, { tab: "summary", now });

    expect(invoices).toMatchObject({ year: 2027, invoiceYears: [2026, 2027, 2028], invoices: [{ id: "later", month: "2027-01" }] });
    expect(defaultInvoices).toMatchObject({ year: 2026, invoices: [{ id: "charge" }] });
    expect(summary).toMatchObject({ year: 2028, selected: { amount: 100 }, annual: [{ year: 2028 }] });
  });

  it("показывает счета без даты, когда у компании ещё нет начислений с датой и планов", async () => {
    db.company.findUnique.mockResolvedValue({ id: companyId, name: clientScope.company, plans: [], clients: [] });
    db.charge.findMany.mockResolvedValue([{ ...storedCharge, paidAt: null }]);

    const data = await readCompanyCabinet(companyId, "guest", NaN, { tab: "invoices", now });

    expect(data).toMatchObject({ year: null, selected: null, invoices: [{ id: "charge", month: null }] });
  });
});

describe("KD-406 — фильтры сводки", () => {
  it("сохраняет выбор проекта в его группах и очищает в несовместимой группе", async () => {
    db.companyGroup.findMany.mockResolvedValue([
      { id: "g1", name: "Медиа", included: true }, { id: "g2", name: "Видео", included: true },
    ]);
    db.project.findMany.mockResolvedValue([project, { ...project, id: "p2", companyGroups: [{ groupId: "g2" }] }]);
    const same = await readCompanyCabinet(companyId, "guest", 2026, { now, query: { project: "p1", group: "g1" } });
    expect(same?.filters).toMatchObject({ project: "p1", projectGroups: ["g1"] });
    expect(same?.annual[0].groups).toEqual({ g1: { plan: 30, fact: 30 } });
    const other = await readCompanyCabinet(companyId, "guest", 2026, { now, query: { project: "p1", group: "g2" } });
    expect(other?.filters.project).toBeUndefined();
    expect(other?.filters.projects.map((p) => p.id)).toEqual(["p2"]);
    expect(other?.invoices).toEqual([]);
  });

  it("учитывает перенос счёта, пересчитывает год и не уменьшает план клиента или вкладку счетов", async () => {
    db.companyGroup.findMany.mockResolvedValue([
      { id: "g1", name: "Основной", included: true }, { id: "g2", name: "Прочее", included: false },
    ]);
    db.project.findMany.mockResolvedValue([project, { ...project, id: "p2" }]);
    db.charge.findMany.mockResolvedValue([
      storedCharge,
      { ...storedCharge, id: "moved", amount: 8, companyOverrides: [{ groupId: "g2", month: "2026-06" }] },
      { ...storedCharge, id: "another", amount: 50, order: { projectId: "p2" } },
    ]);
    const query = { group: "g2", project: "p1" };
    const data = await readCompanyCabinet(companyId, "guest", 2026, { now, query });
    expect(data?.filters.projects.map((p) => p.id)).toEqual(["p1"]);
    expect(data?.filters.projectGroups).toEqual(["g1", "g2"]);
    expect(data?.invoices[0].projectId).toBe("p1");
    expect(data?.selected?.amount).toBe(100);
    expect(data?.selected?.excluded[5].paid).toBe(8);
    expect(data?.annual[0]).toEqual({ year: 2026, main: { plan: 0, fact: 0 }, excluded: { plan: 8, fact: 8 },
      groups: { g2: { plan: 8, fact: 8 } } });
    expect(data?.invoices.map((i) => i.id)).toEqual(["moved"]);
    const invoices = await readCompanyCabinet(companyId, "guest", 2026, { now, query, tab: "invoices" });
    expect(invoices?.invoices).toHaveLength(3);
  });
});
