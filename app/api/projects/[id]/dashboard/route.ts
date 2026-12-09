import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { prisma } from "@/lib/db";
import { moscowDateKey } from "@/lib/iso-weeks";
import { buildProjectDashboard } from "@/lib/project-dashboard";
import { buildCommonExpenseAllocation, projectCommonExpenseRows } from "@/lib/common-expenses.mjs";
import { loadCashflowExpenseInputs } from "@/lib/services/cashflow";
import { hasPersonalSmeta } from "@/lib/executor-personal-estimate";
import { compareExecutorNames } from "@/lib/executor-names";
import {
  dataSourcePrismaAdapter,
  resolveDataSource,
  SnapshotSourceError,
} from "@/lib/snapshots/data-source";

type Ctx = { params: Promise<{ id: string }> };

const articleRelations = {
  executor: { select: { name: true, accessEmail: true, isResponsible: true } },
  workType: { select: { name: true } },
} as const;

function withArticleLabels<T extends {
  executor: { name: string; accessEmail: string | null; isResponsible: boolean };
  workType: { name: string };
}>(row: T) {
  return {
    ...row,
    executorName: row.executor.name,
    executorCanOpenEstimate: hasPersonalSmeta(row.executor) || row.executor.isResponsible,
    workTypeName: row.workType.name,
  };
}

export async function GET(req: NextRequest, { params }: Ctx) {
  const { id } = await params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let source;
  try {
    source = await resolveDataSource(
      req.nextUrl.searchParams.get("source") ?? req.nextUrl.searchParams.get("snapshot")
    );
  } catch (error) {
    if (error instanceof SnapshotSourceError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    throw error;
  }
  const db = dataSourcePrismaAdapter(source);
  const asOf = source.metadata?.cutoffAt ?? new Date();

  const project = await db.project.findUnique({
    where: { id },
    include: {
      client: { select: { name: true } },
      responsible: { select: { fullName: true } },
    },
  });
  if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Права всегда по live-проекту (ответственный мог смениться)
  if (!isAdmin(user)) {
    const liveProject = await prisma.project.findUnique({
      where: { id },
      select: { responsibleUserId: true },
    });
    if (!liveProject || liveProject.responsibleUserId !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  const yearParam = req.nextUrl.searchParams.get("year");
  const year = yearParam ? parseInt(yearParam, 10) : Number(moscowDateKey(asOf).slice(0, 4));
  if (!Number.isInteger(year) || year < 2000 || year > 2200) {
    return NextResponse.json({ error: "Некорректный год" }, { status: 400 });
  }
  const [works, otherExpenses, allCharges, planLines, executors, workTypes, commonExpenses] = await Promise.all([
    db.work.findMany({
      where: { projectId: id },
      include: { ...articleRelations, payment: { select: { paymentStatus: true } } },
      orderBy: { plannedPayAt: "desc" },
    }),
    db.otherExpense.findMany({
      where: { projectId: id },
      include: articleRelations,
      orderBy: { plannedPayAt: "desc" },
    }),
    db.charge.findMany({
      include: { order: { select: { projectId: true } } },
      orderBy: { paidPlanAt: "desc" },
    }),
    db.spendingPlanLine.findMany({ where: { projectId: id, year }, include: articleRelations }),
    db.executor.findMany({
      where: { status: "active" },
      select: { id: true, name: true, executorWorkTypes: { select: { workTypeId: true } } },
    }),
    db.workType.findMany({ where: { status: "active" }, select: { id: true, name: true } }),
    project.type === "client" && project.status === "active"
      ? loadCashflowExpenseInputs(db).then((inputs) => projectCommonExpenseRows(buildCommonExpenseAllocation(inputs, asOf), id, year))
      : [],
  ]);

  const openingBalance = project.cashflowInitial ?? 0;
  const dashboard = buildProjectDashboard({
    year, asOf, openingBalance,
    charges: allCharges.filter((charge) => charge.order?.projectId === id),
    expenses: [
      ...works.map((work) => ({ ...withArticleLabels(work), paymentStatus: work.payment?.paymentStatus })),
      ...otherExpenses.map(withArticleLabels),
    ],
    planLines: planLines.map(withArticleLabels),
    commonExpenses,
  });

  return NextResponse.json({
    project: {
      id: project.id,
      name: project.name,
      status: project.status,
      client: project.client?.name ?? null,
      responsible: project.responsible?.fullName ?? null,
      cashflowInitial: openingBalance,
    },
    year,
    ...dashboard,
    executors: executors
      .map((executor) => ({
        id: executor.id,
        name: executor.name,
        workTypeIds: executor.executorWorkTypes.map((assignment) => assignment.workTypeId),
      }))
      .sort((a, b) => compareExecutorNames(a.name, b.name)),
    availableWorkTypes: [...workTypes].sort((a, b) => a.name.localeCompare(b.name, "ru")),
  });
}
