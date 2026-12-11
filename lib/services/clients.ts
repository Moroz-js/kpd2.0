/**
 * ClientService (TDNB-21).
 *
 * Computed:
 *   A (name)         = `${department} – ${company}`
 *   D (projectNames) = список Project.name по этому клиенту
 *   E (projectStatus) = "active" | "all-archived" | "none"
 *   F (revenue)      = SUM(Charge.amount WHERE status=paid) через цепочку client → projects → orders → charges
 */

import { prisma } from "@/lib/db";
import { logActivity, diff } from "@/lib/audit/log";
import { clientName, CompanyError } from "@/lib/services/companies";

export type ClientListRow = {
  id: string;
  name: string;
  company: string;
  companyId: string | null;
  department: string;
  status: string;
  projects: { id: string; name: string }[];
  projectNames: string[];
  projectsStatus: "has_active" | "all_archived" | "none";
  revenue: number;
  createdAt: Date;
};

export type ClientProjectsStatus = ClientListRow["projectsStatus"];

export async function listClients(): Promise<ClientListRow[]> {
  const clients = await prisma.client.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      projects: {
        select: {
          id: true,
          name: true,
          status: true,
          orders: {
            select: {
              charges: { select: { amount: true, status: true } },
            },
          },
        },
      },
    },
  });

  return clients.map((c) => {
    const sortedProjects = [...c.projects].sort((a, b) => a.name.localeCompare(b.name, "ru"));
    const hasActive = c.projects.some((p) => p.status === "active");
    const hasArchived = c.projects.some((p) => p.status === "archived");
    const projectsStatus: ClientProjectsStatus =
      hasActive ? "has_active" : hasArchived ? "all_archived" : "none";

    let revenue = 0;
    for (const p of c.projects) {
      for (const o of p.orders) {
        for (const ch of o.charges) {
          if (ch.status === "paid") revenue += ch.amount;
        }
      }
    }

    return {
      id: c.id,
      name: c.name,
      company: c.company,
      companyId: c.companyId,
      department: c.department,
      status: c.status,
      projectNames: sortedProjects.map((p) => p.name),
      projects: sortedProjects.map((p) => ({ id: p.id, name: p.name })),
      projectsStatus,
      revenue,
      createdAt: c.createdAt,
    };
  });
}

export type CreateClientInput = {
  companyId: string;
  department: string;
};

export async function createClient(input: CreateClientInput, userId: string) {
  const created = await prisma.$transaction(async (tx) => {
    const company = await tx.company.findUnique({ where: { id: input.companyId } });
    if (company?.status !== "active") throw new CompanyError("Выберите активную компанию");
    return tx.client.create({
      data: {
        companyId: company.id,
        company: company.name,
        department: input.department,
        name: clientName(input.department, company.name),
      },
    });
  });
  await logActivity({
    userId,
    action: "create",
    entityType: "Client",
    entityId: created.id,
    entityLabel: created.name,
  });
  return created;
}

export type UpdateClientInput = Partial<CreateClientInput>;

export async function updateClient(id: string, patch: UpdateClientInput, userId: string) {
  const { before, updated } = await prisma.$transaction(async (tx) => {
    const before = await tx.client.findUniqueOrThrow({ where: { id } });
    const companyId = patch.companyId ?? before.companyId;
    const selected = companyId ? await tx.company.findUnique({ where: { id: companyId } }) : null;
    if (patch.companyId && (!selected || (selected.status !== "active" && selected.id !== before.companyId))) {
      throw new CompanyError("Выберите активную компанию");
    }
    const company = selected?.name ?? before.company;
    const department = patch.department ?? before.department;
    const updated = await tx.client.update({
      where: { id },
      data: { companyId, company, department, name: clientName(department, company) },
    });
    return { before, updated };
  });

  const changes = diff({ company: before.company, department: before.department, name: before.name }, {
    company: updated.company, department: updated.department, name: updated.name,
  });
  if (Object.keys(changes).length > 0) {
    await logActivity({
      userId,
      action: "update",
      entityType: "Client",
      entityId: id,
      entityLabel: updated.name,
      changes,
    });
  }

  return updated;
}

export async function archiveClient(id: string, userId: string) {
  const client = await prisma.client.findUnique({ where: { id } });
  if (!client) throw new Error("Client not found");
  const updated = await prisma.client.update({ where: { id }, data: { status: "archived" } });
  await logActivity({
    userId,
    action: "archive",
    entityType: "Client",
    entityId: id,
    entityLabel: updated.name,
  });
  return updated;
}

export async function unarchiveClient(id: string, userId: string) {
  const client = await prisma.client.findUnique({ where: { id } });
  if (!client) throw new Error("Client not found");
  const updated = await prisma.client.update({ where: { id }, data: { status: "active" } });
  await logActivity({
    userId,
    action: "unarchive",
    entityType: "Client",
    entityId: id,
    entityLabel: updated.name,
  });
  return updated;
}
