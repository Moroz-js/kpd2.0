import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { diff, type ActivityEntityType, type FieldDiff } from "@/lib/audit/log";
import { COMPANY_GUEST_ROLE } from "@/lib/company-cabinet-constants.mjs";
import { monthFullLabel } from "@/lib/format";
import { CompanyError, companyChargeScope, companyProjectScope } from "@/lib/services/companies";

const id = z.string().min(1).max(100);
const label = z.string().trim().min(1).max(200);
const text = z.string().trim().max(200).nullable();
const year = z.number().int().min(1900).max(9999);
const amount = z.number().min(0).max(Number.MAX_SAFE_INTEGER / 100);
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullable();

export const cabinetOperationSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add-plan"), year, amount }),
  z.object({ op: z.literal("edit-plan"), year, amount }),
  z.object({ op: z.literal("add-group"), name: label, customer: text, department: text, included: z.boolean() }),
  z.object({ op: z.literal("edit-group"), groupId: id, name: label.optional(), customer: text.optional(), department: text.optional(), included: z.boolean().optional() }),
  z.object({ op: z.literal("delete-group"), groupId: id }),
  z.object({ op: z.literal("project-group"), projectId: id, groupId: id.nullable() }),
  z.object({ op: z.literal("charge"), chargeId: id, groupId: id.nullable().optional(), month: month.optional() })
    .refine((operation) => operation.month !== undefined || operation.groupId !== undefined),
  z.object({ op: z.literal("add-guest"), name: label, email: z.string().trim().toLowerCase().max(254).email() }),
  z.object({ op: z.literal("reset-guest"), guestId: id }),
  z.object({ op: z.literal("delete-guest"), guestId: id }),
]);

export type CabinetOperation = z.infer<typeof cabinetOperationSchema>;

function monthLabel(value: string | null | undefined) {
  return value ? `${monthFullLabel(Number(value.slice(-2)))} ${value.slice(0, 4)}` : null;
}

export async function saveCabinetSetting(companyId: string, userId: string, operation: CabinetOperation) {
  const password = operation.op === "add-guest" || operation.op === "reset-guest" ? randomBytes(18).toString("base64url") : null;
  const passwordHash = password ? await bcrypt.hash(password, 10) : null;
  return prisma.$transaction(async (tx) => {
    const company = await tx.company.findUnique({ where: { id: companyId } });
    if (!company) throw new CompanyError("Компания не найдена", 404);

    async function requireGroup(groupId?: string | null) {
      if (!groupId) return null;
      const group = await tx.companyGroup.findUnique({ where: { companyId_id: { companyId, id: groupId } } });
      if (!group) throw new CompanyError("Группа не найдена", 404);
      return group;
    }

    async function audit(action: "create" | "update", entityType: ActivityEntityType, entityId: string, entityLabel: string, changes: FieldDiff) {
      if (!Object.keys(changes).length) return;
      await tx.activityLog.create({ data: { userId, action, entityType, entityId, entityLabel, changes: JSON.stringify(changes) } });
    }

    switch (operation.op) {
      case "add-plan":
      case "edit-plan": {
        const year = operation.year;
        const where = { companyId_year: { companyId, year } };
        const previous = await tx.companyPlan.findUnique({ where });
        if (operation.op === "add-plan") {
          if (previous) throw new CompanyError("План на этот год уже есть", 409);
          await tx.companyPlan.create({ data: { companyId, year, amount: operation.amount } });
        } else {
          await tx.companyPlan.update({ where, data: { amount: operation.amount } });
        }
        await audit(previous ? "update" : "create", "CompanyPlan", `${companyId}:${year}`, `${company.name} · ${year}`,
          diff({ amount: previous?.amount ?? null }, { amount: operation.amount }));
        break;
      }
      case "add-group": {
        const { name, customer, department, included } = operation;
        await tx.companyGroup.create({ data: { companyId, name, customer, department, included } });
        break;
      }
      case "edit-group": {
        const group = (await requireGroup(operation.groupId))!;
        const { name, customer, department, included } = operation;
        if (group.fixed && name !== undefined && name !== group.name) throw new CompanyError("Эту группу нельзя переименовать", 409);
        if (group.fixed && included) throw new CompanyError("Эту группу нельзя включить в план клиента", 409);
        await tx.companyGroup.update({ where: { id: group.id }, data: { name, customer, department, included } });
        break;
      }
      case "delete-group": {
        const group = (await requireGroup(operation.groupId))!;
        if (group.fixed) throw new CompanyError("Эту группу нельзя удалить", 409);
        const where = { companyId, groupId: group.id };
        // Проект/начисление могли перейти в другую компанию в СУП. Снимаем только устаревшие привязки.
        await tx.companyProjectGroup.deleteMany({ where: { ...where, project: { NOT: companyProjectScope(company) } } });
        await tx.companyChargeOverride.updateMany({ where: { ...where, charge: { NOT: companyChargeScope(company) } }, data: { groupId: null } });
        const [projects, charges] = await Promise.all([
          tx.companyProjectGroup.count({ where }), tx.companyChargeOverride.count({ where }),
        ]);
        if (projects || charges) throw new CompanyError("В группе есть проекты или начисления", 409);
        await tx.companyGroup.delete({ where: { id: group.id } });
        break;
      }
      case "project-group": {
        const project = await tx.project.findUnique({ where: { id: operation.projectId, ...companyProjectScope(company) }, select: { id: true } });
        if (!project) throw new CompanyError("Проект не найден", 404);
        const group = await requireGroup(operation.groupId);
        const key = { companyId, projectId: project.id };
        if (group) {
          await tx.companyProjectGroup.upsert({ where: { companyId_projectId: key },
            create: { ...key, groupId: group.id }, update: { groupId: group.id } });
        } else {
          await tx.companyProjectGroup.deleteMany({ where: key });
        }
        break;
      }
      case "charge": {
        const charge = await tx.charge.findUnique({ where: { id: operation.chargeId, ...companyChargeScope(company) }, select: { id: true, chargeNumber: true } });
        if (!charge) throw new CompanyError("Начисление не найдено", 404);
        const group = await requireGroup(operation.groupId);
        if (operation.month) {
          const year = Number(operation.month.slice(0, 4));
          if (!await tx.companyPlan.findUnique({ where: { companyId_year: { companyId, year } } })) {
            throw new CompanyError("На этот год нет плана клиента");
          }
        }
        const key = { companyId, chargeId: charge.id };
        const where = { companyId_chargeId: key };
        const before = await tx.companyChargeOverride.findUnique({ where, select: { month: true, group: { select: { name: true } } } });
        const changes = diff({ cabinetMonth: monthLabel(before?.month), cabinetGroup: before?.group?.name ?? null }, {
          ...(operation.month !== undefined && { cabinetMonth: monthLabel(operation.month) }),
          ...(operation.groupId !== undefined && { cabinetGroup: group?.name ?? null }),
        });
        if (!Object.keys(changes).length) break;
        const update = { month: operation.month, groupId: operation.groupId };
        await tx.companyChargeOverride.upsert({ where, create: { ...key, ...update }, update });
        await audit("update", "Charge", charge.id, charge.chargeNumber, changes);
        break;
      }
      case "add-guest": {
        if (company.status !== "active") throw new CompanyError("Компания в архиве", 409);
        const { name, email } = operation;
        await tx.user.create({ data: {
          email, fullName: name, password: passwordHash!, role: COMPANY_GUEST_ROLE,
          companyGuest: { create: { companyId } },
        }, select: { id: true } });
        return { name, password: password! };
      }
      case "delete-guest":
      case "reset-guest": {
        const guest = await tx.companyGuest.findUnique({
          where: { userId: operation.guestId, companyId, user: { role: COMPANY_GUEST_ROLE } },
          select: { userId: true, user: { select: { fullName: true } } },
        });
        if (!guest) throw new CompanyError("Гость не найден", 404);
        if (operation.op === "delete-guest") {
          await tx.user.delete({ where: { id: guest.userId, role: COMPANY_GUEST_ROLE, companyGuest: { companyId } } });
          break;
        }
        if (company.status !== "active") throw new CompanyError("Компания в архиве", 409);
        await tx.companyGuest.update({ where: { userId: guest.userId, companyId }, data: {
          credentialVersion: { increment: 1 }, user: { update: { password: passwordHash! } },
        } });
        return { name: guest.user.fullName, password: password! };
      }
    }
    return { ok: true } as const;
  });
}
