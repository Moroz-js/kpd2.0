import { prisma } from "@/lib/db";
import { COMPANY_GUEST_ROLE } from "@/lib/company-cabinet-constants.mjs";
import {
  actualMonthCount, addCabinetCharge, buildCabinetYear, cabinetStatus, cabinetTotals,
  defaultChargeMonth, emptyCabinetMonths, moscowMonth, resolveChargePlacement,
  type CabinetMonth,
} from "@/lib/company-cabinet";
import { companyChargeScope, companyProjectScope } from "@/lib/services/companies";
import { listIssuedWorkTypes } from "@/lib/views/issuedWorks";

export async function readCompanyCabinet(
  companyId: string,
  audience: "staff" | "guest" | "preview",
  requestedYear: number,
  now = new Date(),
) {
  const isStaff = audience === "staff";
  const company = await prisma.company.findUnique({
    where: { id: companyId, ...(audience === "guest" && { status: "active" }) },
    select: {
      id: true, name: true,
      clients: { select: { company: true, department: true } },
      plans: { select: { year: true, amount: true }, orderBy: { year: "asc" } },
    },
  });
  if (!company) return null;
  const projectScope = companyProjectScope(company);
  const chargeScope = companyChargeScope(company);
  const currentMonth = moscowMonth(now);
  const currentYear = Number(currentMonth.slice(0, 4));
  const latestPlan = company.plans.at(-1);
  const plan = company.plans.find((p) => p.year === requestedYear)
    ?? company.plans.find((p) => p.year === currentYear) ?? latestPlan;
  const year = plan?.year ?? null;
  const [groups, projects, charges, guests, workTypes] = await Promise.all([
    prisma.companyGroup.findMany({
      where: { companyId },
      orderBy: [{ fixed: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: { id: true, name: true, customer: true, department: true, included: true, fixed: true },
    }),
    prisma.project.findMany({
      where: projectScope,
      select: {
        id: true, name: true, number: true, shortName: true, status: true,
        companyGroups: { where: { companyId }, select: { groupId: true } },
      },
    }),
    prisma.charge.findMany({
      where: chargeScope,
      select: {
        id: true, chargeNumber: true, status: true, amount: true, paidAt: true, paidPlanAt: true, invoiceNumber: true,
        ...(isStaff && { paymentPurpose: true }),
        order: { select: { projectId: true, ...(isStaff && { orderNumber: true }) } },
        companyOverrides: { where: { companyId }, select: { month: true, groupId: true } },
      },
    }),
    isStaff ? prisma.companyGuest.findMany({
      where: { companyId, user: { role: COMPANY_GUEST_ROLE, isActive: true } },
      select: { lastLoginAt: true, user: { select: { id: true, email: true, fullName: true, createdAt: true } } },
      orderBy: { user: { createdAt: "asc" } },
    }) : [],
    year === null ? new Map<string, Set<string>>() : listIssuedWorkTypes(projectScope, year),
  ]);

  projects.sort((a, b) => Number(a.status === "archived") - Number(b.status === "archived") || a.name.localeCompare(b.name, "ru"));
  const projectIndex = new Map(projects.map((p) => [p.id, p]));
  const projectsByGroup = new Map(groups.map((g) => [g.id, new Map<string, CabinetMonth[]>()]));
  for (const p of projects) {
    const groupId = p.companyGroups[0]?.groupId;
    if (groupId) projectsByGroup.get(groupId)?.set(p.id, emptyCabinetMonths());
  }
  const normalizedCharges = charges.flatMap((charge) => {
    const project = charge.order && projectIndex.get(charge.order.projectId);
    if (!project) return [];
    const defaultMonth = defaultChargeMonth(charge);
    const defaultGroupId = project.companyGroups[0]?.groupId ?? null;
    const override = charge.companyOverrides[0];
    const placement = resolveChargePlacement(defaultMonth, defaultGroupId, override);
    return [{ charge, project, defaultMonth, defaultGroupId, override, ...placement,
      projectId: project.id, amount: charge.amount, status: cabinetStatus(charge.status) }];
  });
  const projectAmounts = new Map<string, number>();
  const overrideGroups = new Set(normalizedCharges.flatMap((c) => c.override?.groupId ? [c.override.groupId] : []));
  const invoices = normalizedCharges.flatMap((row) => {
    const { charge, project, month, amount, status } = row;
    if (month ? Number(month.slice(0, 4)) !== year : year !== latestPlan?.year) return [];
    if (month) {
      projectAmounts.set(project.id, (projectAmounts.get(project.id) ?? 0) + amount);
      const byProject = row.groupId ? projectsByGroup.get(row.groupId) : undefined;
      if (byProject) {
        if (!byProject.has(project.id)) byProject.set(project.id, emptyCabinetMonths());
        addCabinetCharge(byProject.get(project.id)!, Number(month.slice(-2)) - 1, row);
      }
    }
    return [{
      id: charge.id, number: charge.chargeNumber, status, amount,
      projectName: project.name,
      month, groupId: row.groupId,
      invoiceNumber: charge.invoiceNumber,
      paidAt: charge.paidAt?.toISOString() ?? null,
      paymentDate: (status === "paid" ? charge.paidAt : charge.paidPlanAt)?.toISOString() ?? null,
      workTypes: month ? [...(workTypes.get(`${project.id}:${Number(month.slice(-2))}`) ?? [])].sort((a, b) => a.localeCompare(b, "ru")) : [],
      ...(isStaff && { edit: {
        defaultMonth: row.defaultMonth, defaultGroupId: row.defaultGroupId,
        overrideMonth: row.override?.month ?? null, overrideGroupId: row.override?.groupId ?? null,
        paymentPurpose: charge.paymentPurpose ?? null, orderNumber: charge.order?.orderNumber ?? null,
      } }),
    }];
  }).sort((a, b) => (a.month ?? "9999-99").localeCompare(b.month ?? "9999-99") || a.number.localeCompare(b.number, "ru", { numeric: true }));

  const reports = company.plans.map(({ year }) => ({ year, ...buildCabinetYear(year, groups, normalizedCharges) }));
  const selected = reports.find((report) => report.year === year);
  const actualMonths = year === null ? 0 : actualMonthCount(year, currentMonth);

  return {
    name: company.name,
    departments: [...new Set(company.clients.filter((c) => c.company === company.name).map((c) => c.department))].sort((a, b) => a.localeCompare(b, "ru")),
    groups,
    plans: company.plans,
    year,
    currentMonth,
    actualMonths,
    invoices,
    selected: selected && plan ? {
      amount: plan.amount,
      main: selected.main,
      excluded: selected.excluded,
      groups: groups.map((g) => ({
        ...g,
        months: selected.groupRows.get(g.id)!.months,
        projects: [...projectsByGroup.get(g.id)!].map(([id, months]) => ({ id, name: projectIndex.get(id)!.name, months }))
          .sort((a, b) => a.name.localeCompare(b.name, "ru")),
      })),
    } : null,
    annual: reports.map((report) => {
      const cutoff = actualMonthCount(report.year, currentMonth);
      const annualTotals = (months: CabinetMonth[]) => {
        const { plan, fact } = cabinetTotals(months, cutoff);
        return { plan, fact };
      };
      return {
        year: report.year,
        main: annualTotals(report.main), excluded: annualTotals(report.excluded),
        groups: Object.fromEntries([...report.groupRows].map(([id, group]) => [id, annualTotals(group.months)])),
      };
    }),
    ...(isStaff && { settings: {
      projects: projects.map((p) => ({
        id: p.id, name: p.name, shortName: p.shortName, number: p.number, status: p.status,
        groupId: p.companyGroups[0]?.groupId ?? null, amount: projectAmounts.get(p.id) ?? 0,
      })),
      removableGroups: groups.filter((g) => !g.fixed && !overrideGroups.has(g.id) && !projects.some((p) => p.companyGroups[0]?.groupId === g.id))
        .map((g) => g.id),
      guests: guests.map(({ user, lastLoginAt }) => ({
        id: user.id, name: user.fullName, email: user.email, addedAt: user.createdAt.toISOString(),
        lastLoginAt: lastLoginAt?.toISOString() ?? null,
      })),
    } }),
  };
}

export type CompanyCabinetData = NonNullable<Awaited<ReturnType<typeof readCompanyCabinet>>>;
export type CabinetInvoice = CompanyCabinetData["invoices"][number];
export type CabinetSettings = NonNullable<CompanyCabinetData["settings"]>;
