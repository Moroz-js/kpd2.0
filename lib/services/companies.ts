import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { COMPANY_GUEST_ROLE, MISC_COMPANY_GROUP } from "@/lib/company-cabinet-constants.mjs";

export function clientName(department: string, company: string) {
  return `${department.trim()} – ${company}`;
}

export class CompanyError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export function companyErrorResponse(error: unknown, duplicateMessage = "Такое название уже используется") {
  if (error instanceof CompanyError) return Response.json({ error: error.message }, { status: error.status });
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return Response.json({ error: String(error.meta?.target).includes("slug") ? "Адрес кабинета уже занят" : duplicateMessage }, { status: 409 });
    if (error.code === "P2025") return Response.json({ error: "Запись не найдена" }, { status: 404 });
  }
  console.error("[companies] Не удалось сохранить изменения", error);
  return Response.json({ error: "Не удалось сохранить изменения" }, { status: 500 });
}

export type CompanyKey = { id: string; name: string };

/** Проверяем оба поля на период совместимости со старым импортом и развёртыванием. */
export function companyClientScope(company: CompanyKey) {
  return { companyId: company.id, company: company.name };
}

export function companyProjectScope(company: CompanyKey) {
  return { client: companyClientScope(company) };
}

export function companyChargeScope(company: CompanyKey) {
  return { order: { project: companyProjectScope(company) } };
}

export async function listCompanies() {
  const [companies, paid] = await Promise.all([
    prisma.company.findMany({
      select: {
        id: true, name: true, slug: true, status: true, createdAt: true,
        clients: { select: { id: true, company: true, name: true, department: true } },
        _count: { select: { guests: { where: { user: { isActive: true, role: COMPANY_GUEST_ROLE } } } } },
      },
      orderBy: { name: "asc" },
    }),
    prisma.charge.findMany({
      where: { status: "paid", order: { project: { client: { companyId: { not: null } } } } },
      select: { amount: true, order: { select: { project: { select: {
        client: { select: { companyId: true, company: true } },
      } } } } },
    }),
  ]);
  const byId = new Map(companies.map((company) => [company.id, company.name]));
  const revenues = new Map<string, number>();
  for (const charge of paid) {
    const client = charge.order?.project.client;
    if (client?.companyId && byId.get(client.companyId) === client.company) {
      revenues.set(client.companyId, (revenues.get(client.companyId) ?? 0) + charge.amount);
    }
  }
  return companies.map(({ id, name, slug, status, createdAt, clients, _count }) => {
    const linkedClients = clients.filter((client) => client.company === name)
      .sort((a, b) => a.department.localeCompare(b.department, "ru") || a.name.localeCompare(b.name, "ru"));
    return {
      id, name, slug, status, createdAt: createdAt.toISOString(),
      departments: linkedClients.map((client) => client.department),
      clients: linkedClients.map(({ id, name, department }) => ({ id, name, department })),
      guests: status === "active" ? _count.guests : 0,
      revenue: revenues.get(id) ?? 0,
    };
  });
}

export function createCompany(name: string, slug: string) {
  return prisma.company.create({
    data: { name, slug, groups: { create: { name: MISC_COMPANY_GROUP, included: false, fixed: true } } },
    select: { id: true, name: true },
  });
}

export async function updateCompany(id: string, patch: { name?: string; slug?: string; status?: "active" | "archived" }) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.company.findUniqueOrThrow({ where: { id } });
    const company = await tx.company.update({ where: { id }, data: patch });
    if (company.name !== before.name) {
      const clients = await tx.client.findMany({ where: companyClientScope(before), select: { id: true, department: true } });
      for (const client of clients) {
        await tx.client.update({
          where: { id: client.id },
          data: { company: company.name, name: clientName(client.department, company.name) },
        });
      }
    }
    if (before.status === "active" && company.status === "archived") {
      await tx.companyGuest.updateMany({ where: { companyId: id }, data: { credentialVersion: { increment: 1 } } });
    }
    return { id, name: company.name, status: company.status };
  });
}
