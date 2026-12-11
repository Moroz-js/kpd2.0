import { isoWeekStart, isoWeeksOfYear } from "@/lib/iso-weeks";
import { buildProjectCashflow, projectChargeWeek } from "@/lib/project-cashflow";
import { compareExecutorNames } from "@/lib/executor-names";
import { firstEditableSpendingPlanWeek } from "@/lib/spending-plan";
import { cashflowPaymentWeek } from "@/lib/cashflow-weeks.mjs";
import type { DashboardCommonExpense } from "@/lib/common-expenses.mjs";

type PlanArticle = {
  executorId: string;
  executorName?: string;
  executorCanOpenEstimate?: boolean;
  workTypeId: string;
  workTypeName: string;
};

export type ProjectDashboardExpense = PlanArticle & {
  amount: number;
  workStatus: string;
  paymentStatus?: string | null;
  plannedPayAt: Date | string | null;
  paidAt: Date | string | null;
};

export type ProjectDashboardCharge = {
  amount: number;
  status: string;
  paidPlanAt: Date | string | null;
  paidAt: Date | string | null;
};

export type ProjectDashboardPlanLine = PlanArticle & {
  id: string;
  week: number;
  amount: number;
  comment?: string | null;
  sourceType?: string | null;
};

type PlanRow = Required<PlanArticle> & {
  id: string;
  sourceType: string | null;
  weeks: (string | null)[];
  lineIds: (string | null)[];
  comments: (string | null)[];
};

type ExecutorExpense = { id: string; name: string; canOpenEstimate: boolean; weeks: number[] };
type WorkTypeExpense = {
  id: string;
  name: string;
  weeks: number[];
  factWeeks: number[];
  executorMap: Map<string, ExecutorExpense>;
};

const monthName = new Intl.DateTimeFormat("ru-RU", { month: "short" });

/** One projection for the project dashboard and its Excel sheet. Never writes back to the spending plan. */
export function buildProjectDashboard({
  year, asOf, openingBalance, expenses, charges, planLines, commonExpenses = [],
}: {
  year: number;
  asOf: Date;
  openingBalance: number;
  expenses: ProjectDashboardExpense[];
  charges: ProjectDashboardCharge[];
  planLines: ProjectDashboardPlanLine[];
  commonExpenses?: DashboardCommonExpense[];
}) {
  const weeks = isoWeeksOfYear(year);
  const zeroes = () => weeks.map(() => 0);
  const empty = () => weeks.map(() => null);
  const firstEditableWeek = firstEditableSpendingPlanWeek(year, asOf);
  const isPast = (week: number) => firstEditableWeek === null || week < firstEditableWeek;
  const planGroupMap = new Map<string, PlanRow>();

  function planGroup(article: PlanArticle, sourceType: string | null = null) {
    const { executorId, executorName, executorCanOpenEstimate, workTypeId, workTypeName } = article;
    const key = `${executorId}:${workTypeId}`;
    let group = planGroupMap.get(key);
    if (!group) {
      group = {
        id: key, executorId, executorName: executorName ?? executorId,
        executorCanOpenEstimate: executorCanOpenEstimate ?? false, workTypeId, workTypeName, sourceType,
        weeks: empty(), lineIds: empty(), comments: empty(),
      };
      planGroupMap.set(key, group);
    }
    return group;
  }

  const manualPlan = zeroes();
  for (const line of planLines) {
    const index = line.week - 1;
    if (index < 0 || index >= weeks.length) continue;
    const group = planGroup(line, line.sourceType);
    group.comments[index] = line.comment ?? null;
    if (isPast(line.week)) {
      // Сохранённые суммы остаются в БД, но в расчёте их заменяют расходы из смет.
      group.weeks[index] = "0";
    } else {
      group.weeks[index] = String(Number(group.weeks[index] ?? 0) + line.amount);
      group.lineIds[index] = line.id;
      manualPlan[index] += line.amount;
    }
  }

  const expenseTotals = zeroes();
  const paidWorks = zeroes();
  const workTypeMap = new Map<string, WorkTypeExpense>();
  for (const item of expenses) {
    const period = cashflowPaymentWeek(item.paidAt, item.plannedPayAt);
    if (period?.year !== year) continue;
    const index = period.week - 1;
    expenseTotals[index] += item.amount;
    if (item.workStatus === "paid") paidWorks[index] += item.amount;

    let group = workTypeMap.get(item.workTypeId);
    if (!group) {
      group = {
        id: item.workTypeId, name: item.workTypeName, weeks: zeroes(), factWeeks: zeroes(), executorMap: new Map(),
      };
      workTypeMap.set(item.workTypeId, group);
    }
    group.weeks[index] += item.amount;
    let executor = group.executorMap.get(item.executorId);
    if (!executor) {
      executor = {
        id: item.executorId, name: item.executorName ?? item.executorId,
        canOpenEstimate: item.executorCanOpenEstimate ?? false, weeks: zeroes(),
      };
      group.executorMap.set(item.executorId, executor);
    }
    executor.weeks[index] += item.amount;
    if (item.paidAt && (item.workStatus === "paid" || item.paymentStatus === "paid")) {
      group.factWeeks[index] += item.amount;
    }
    if (isPast(period.week)) {
      const plan = planGroup(item);
      plan.weeks[index] = String(Number(plan.weeks[index] ?? 0) + item.amount);
    }
  }

  const incomePlanFact = zeroes();
  const incomeFact = zeroes();
  for (const charge of charges) {
    const period = projectChargeWeek(charge.paidPlanAt, charge.paidAt);
    if (period?.year !== year) continue;
    const index = period.week - 1;
    incomePlanFact[index] += charge.amount;
    if (charge.status === "paid") incomeFact[index] += charge.amount;
  }

  const expensePlan = weeks.map((week, index) => isPast(week) ? expenseTotals[index] : manualPlan[index]);
  for (const row of commonExpenses) {
    weeks.forEach((_, index) => {
      expenseTotals[index] += row.estimate[index];
      paidWorks[index] += row.paid[index];
      expensePlan[index] += row.plan[index];
    });
  }
  const cashflow = buildProjectCashflow(weeks, openingBalance, (w) => incomePlanFact[w - 1], (w) => expensePlan[w - 1]);
  let cumulative = 0;
  const incomeCumulative = incomePlanFact.map((value) => cumulative += value);

  return {
    firstEditableWeek,
    weeks: weeks.map((week) => {
      const start = isoWeekStart(year, week);
      return { week, month: start.getMonth() + 1, monthName: monthName.format(start) };
    }),
    summary: {
      cashflow, incomePlanFact, incomeFact, incomePlan: incomePlanFact.map((amount, i) => amount - incomeFact[i]),
      incomeCumulative, marginPct: cashflow.map((balance, i) => incomeCumulative[i] ? balance / incomeCumulative[i] : 0),
      expenses: expenseTotals, expensePlan, overspend: expenseTotals.map((amount, i) => amount - expensePlan[i]),
      paidWorks,
    },
    workTypes: Array.from(workTypeMap.values(), ({ executorMap, ...group }) => ({
      ...group,
      executors: [...executorMap.values()].sort((a, b) => compareExecutorNames(a.name, b.name)),
    })),
    planLines: [...planGroupMap.values()],
    commonExpenses,
  };
}
