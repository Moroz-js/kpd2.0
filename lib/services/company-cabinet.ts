import { isCommonExpenseClient } from "@/lib/common-expenses.mjs";
import { cabinetExpenses } from "./cabinet-expenses";
import { documentFields } from "@/lib/documents";
import { prisma } from "@/lib/db";
import { COMPANY_GUEST_ROLE } from "@/lib/company-cabinet-constants.mjs";
import {
  actualMonthCount, addCabinetCharge, buildCabinetYear, cabinetStatus, cabinetTotals,
  defaultChargeMonth, emptyCabinetMonths, moscowMonth, resolveChargePlacement,
  type CabinetQuery, type CabinetMonth, type CabinetTab,
} from "@/lib/company-cabinet";
import { companyChargeScope, companyProjectScope } from "@/lib/services/companies";
import { listIssuedWorkTypes } from "@/lib/views/issuedWorks";

export async function readCompanyCabinet(
  companyId: string,
  audience: "staff" | "guest" | "preview",
  requestedYear: number,
  { tab = "summary", query = {}, now = new Date() }: { tab?: CabinetTab; query?: CabinetQuery; now?: Date } = {},
) {
  const isStaff = audience === "staff";
  const company = await prisma.company.findUnique({
    where: { id: companyId, ...(audience === "guest" && { status: "active" }) },
    select: {
      id: true, name: true,
      clients: { select: { id: true, company: true, department: true } },
      plans: { select: { year: true, amount: true }, orderBy: { year: "asc" } },
    },
  });
  if (!company) return null;
  const projectScope = companyProjectScope(company);
  const chargeScope = companyChargeScope(company);
  const currentMonth = moscowMonth(now);
  const currentYear = Number(currentMonth.slice(0, 4));
  const attachments = {
    where: { ready: true, ...(!isStaff && { visible: true }) },
    select: documentFields,
    orderBy: { createdAt: "asc" as const },
  };
  const [groups, projects, charges, guests] = await Promise.all([
    prisma.companyGroup.findMany({
      where: { companyId },
      orderBy: [{ fixed: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: { id: true, name: true, customer: true, department: true, included: true, fixed: true },
    }),
    prisma.project.findMany({
      where: projectScope,
      select: {
        id: true, clientId: true, name: true, number: true, shortName: true, status: true,
        companyGroups: { where: { companyId }, select: { groupId: true } },
      },
    }),
    prisma.charge.findMany({
      where: chargeScope,
      select: {
        id: true, chargeNumber: true, status: true, amount: true, paidAt: true, paidPlanAt: true, invoiceNumber: true,
        paymentPurpose: true, attachments,
        order: { select: { projectId: true, attachments, ...(isStaff && { orderNumber: true }) } },
        companyOverrides: { where: { companyId }, select: { month: true, groupId: true } },
      },
    }),
    isStaff ? prisma.companyGuest.findMany({
      where: { companyId, user: { role: COMPANY_GUEST_ROLE, isActive: true } },
      select: { lastLoginAt: true, user: { select: { id: true, email: true, fullName: true, createdAt: true } } },
      orderBy: { user: { createdAt: "asc" } },
    }) : [],
  ]);

  projects.sort((a, b) => Number(a.status === "archived") - Number(b.status === "archived") || a.name.localeCompare(b.name, "ru"));
  const projectIndex = new Map(projects.map((p) => [p.id, p]));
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
  // A manually assigned invoice group must match its placement in the unfiltered summary.
  const memberships = new Map(projects.map((p) => [p.id, new Set(p.companyGroups.map((g) => g.groupId))]));
  for (const row of normalizedCharges) {
    if (row.groupId) memberships.get(row.projectId)?.add(row.groupId);
  }
  const groupFilter = groups.find((g) => g.id === query.group)?.id;
  const summaryProjects = projects.filter((p) => !groupFilter || memberships.get(p.id)?.has(groupFilter))
    .map(({ id, name }) => ({ id, name }));
  const projectFilter = summaryProjects.find((p) => p.id === query.project);
  const ids = new Set(projectFilter ? [projectFilter.id] : summaryProjects.map((p) => p.id));
  const selectedGroups = groups.filter((g) => (!groupFilter || g.id === groupFilter)
    && (!projectFilter || memberships.get(projectFilter.id)?.has(g.id)));
  // Empty ID keeps unassigned projects visible inside the main block.
  if (tab === "summary" && !groupFilter && projects.some((p) => ids.has(p.id) && !p.companyGroups.length)) {
    selectedGroups.push({ id: "", name: "Без группы", included: true, fixed: false, customer: null, department: null });
  }
  const projectsByGroup = new Map(selectedGroups.map((g) => [g.id, new Map<string, CabinetMonth[]>()]));
  for (const p of projects) {
    if (!ids.has(p.id)) continue;
    const groupId = p.companyGroups[0]?.groupId ?? "";
    projectsByGroup.get(groupId)?.set(p.id, emptyCabinetMonths());
  }
  const chargeYears = [...new Set(normalizedCharges.flatMap(({ month }) =>
    month ? [Number(month.slice(0, 4))] : []))].sort((a, b) => a - b);
  const invoiceYears = [...new Set([...company.plans.map((plan) => plan.year), ...chargeYears])].sort((a, b) => a - b);
  const latestPlan = company.plans.at(-1);
  const preferredPlan = company.plans.find((plan) => plan.year === requestedYear)
    ?? company.plans.find((plan) => plan.year === currentYear) ?? latestPlan;
  const yearWithCharges = chargeYears.includes(currentYear) ? currentYear : chargeYears.at(-1);
  const preferredInvoiceYear = invoiceYears.includes(requestedYear) ? requestedYear : yearWithCharges ?? preferredPlan?.year;
  const year = (tab === "invoices" ? preferredInvoiceYear : preferredPlan?.year ?? yearWithCharges) ?? null;
  const undatedYear = latestPlan?.year ?? yearWithCharges ?? null;
  // Guest expense queries are scoped to the selected projects and don't load the allocation catalog.
  const commonClients = new Set(company.clients.filter(isCommonExpenseClient).map((c) => c.id));
  const expenseIds = isStaff || !commonClients.size ? ids
    : new Set([...ids].filter((id) => !commonClients.has(projectIndex.get(id)!.clientId ?? "")));
  const [workTypes, expenses] = await Promise.all([
    year === null ? new Map<string, Set<string>>() : listIssuedWorkTypes(projectScope, year),
    year !== null && tab === "summary" ? cabinetExpenses(expenseIds, year, now, isStaff) : null,
  ]);
  const inSummary = (row: typeof normalizedCharges[number]) =>
    ids.has(row.projectId) && (!groupFilter || row.groupId === groupFilter);
  const filtered = normalizedCharges.filter(inSummary);

  const projectAmounts = new Map<string, number>();
  const overrideGroups = new Set(normalizedCharges.flatMap((c) => c.override?.groupId ? [c.override.groupId] : []));
  const invoices = normalizedCharges.flatMap((row) => {
    const { charge, project, month, amount, status } = row;
    if ((month ? Number(month.slice(0, 4)) : undatedYear) !== year) return [];
    if (month) projectAmounts.set(project.id, (projectAmounts.get(project.id) ?? 0) + amount);
    if (tab === "summary" && !inSummary(row)) return [];
    const groupId = row.groupId;
    if (month && inSummary(row)) {
      const byProject = projectsByGroup.get(groupId ?? "");
      if (byProject) {
        if (!byProject.has(project.id)) byProject.set(project.id, emptyCabinetMonths());
        addCabinetCharge(byProject.get(project.id)!, Number(month.slice(-2)) - 1, row);
      }
    }
    return [{
      id: charge.id, number: charge.chargeNumber, status, amount,
      projectId: project.id, projectName: project.name,
      month, groupId, paymentPurpose: charge.paymentPurpose,
      documents: [...(charge.attachments ?? []), ...(charge.order?.attachments ?? [])],
      invoiceNumber: charge.invoiceNumber,
      paidAt: charge.paidAt?.toISOString() ?? null,
      paymentDate: (status === "paid" ? charge.paidAt : charge.paidPlanAt)?.toISOString() ?? null,
      workTypes: month ? [...(workTypes.get(`${project.id}:${Number(month.slice(-2))}`) ?? [])].sort((a, b) => a.localeCompare(b, "ru")) : [],
      ...(isStaff && { edit: {
        defaultMonth: row.defaultMonth, defaultGroupId: row.defaultGroupId,
        overrideMonth: row.override?.month ?? null, overrideGroupId: row.override?.groupId ?? null,
        orderNumber: charge.order?.orderNumber ?? null,
      } }),
    }];
  }).sort((a, b) => (a.month ?? "9999-99").localeCompare(b.month ?? "9999-99") || a.number.localeCompare(b.number, "ru", { numeric: true }));

  const reports = company.plans.map(({ year }) => ({ year, ...buildCabinetYear(year, selectedGroups, filtered) }));
  const selected = year === null ? null
    : reports.find((report) => report.year === year) ?? buildCabinetYear(year, selectedGroups, filtered);
  const selectedPlan = company.plans.find((plan) => plan.year === year);
  const actualMonths = year === null ? 0 : actualMonthCount(year, currentMonth);

  return {
    name: company.name,
    filters: {
      group: groupFilter, project: projectFilter?.id, projects: summaryProjects,
      projectGroups: projectFilter ? [...(memberships.get(projectFilter.id) ?? [])] : [],
    },
    expenses,
    departments: [...new Set(company.clients.filter((c) => c.company === company.name).map((c) => c.department))].sort((a, b) => a.localeCompare(b, "ru")),
    groups,
    plans: company.plans,
    invoiceYears,
    year,
    currentMonth,
    actualMonths,
    invoices,
    selected: selected ? {
      amount: selectedPlan?.amount ?? null,
      main: selected.main,
      excluded: selected.excluded,
      groups: selectedGroups.map((g) => ({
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
