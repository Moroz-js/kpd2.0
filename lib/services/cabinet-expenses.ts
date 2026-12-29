import { isUnknownExecutorName } from "@/lib/executor-names";
import { prisma } from "@/lib/db";
import { cashflowPaymentWeek, weeksInYear } from "@/lib/cashflow-weeks.mjs";
import { buildCommonExpenseAllocation, projectCommonExpenseRows } from "@/lib/common-expenses.mjs";
import { moscowDateKey } from "@/lib/iso-weeks";
import { firstEditableSpendingPlanWeek } from "@/lib/spending-plan";
import { loadCashflowExpenseInputs } from "./cashflow";

type Inputs = Awaited<ReturnType<typeof loadCashflowExpenseInputs>>;
type WorkType = { id: string; name: string; showInCabinet: boolean };
type Segment = { id: string; name: string; amount: number; kind: "type" | "unknown" | "common" };

function breakdown(values: Map<string, number>, types: WorkType[], common: Segment[], plan: boolean) {
  const segments: Segment[] = [];
  const empty: string[] = [];
  let unknown = 0;
  for (const type of types) {
    const amount = values.get(type.id) ?? 0;
    if (isUnknownExecutorName(type.name)) {
      if (plan) unknown += amount;
    } else if (amount > 0) {
      segments.push({ id: type.id, name: type.name, amount, kind: "type" });
    } else if (type.showInCabinet) empty.push(type.name);
  }
  segments.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, "ru"));
  empty.sort((a, b) => a.localeCompare(b, "ru"));
  if (unknown > 0) segments.push({ id: "unknown", name: "Вид работ пока неизвестен", amount: unknown, kind: "unknown" });
  segments.push(...common.filter((item) => item.amount > 0));
  const total = segments.reduce((sum, s) => sum + s.amount, 0);
  // Group only the legend. Keep each sector and its tooltip independently accessible.
  const small = segments.filter((s) => s.kind === "type" && s.amount * 1000 < total);
  const smallIds = small.map((s) => s.id);
  const legend = small.length ? segments.flatMap((s) => {
    if (s === small[0]) return [{
      id: "small", kind: s.kind, name: "<0,1%: " + small.map((item) => item.name).join(", "),
      amount: small.reduce((sum, item) => sum + item.amount, 0),
    }];
    return small.includes(s) ? [] : [s];
  }) : null;
  return { empty, segments: roundShares(segments, total), legend: legend && roundShares(legend, total), smallIds };
}

function roundShares(segments: Segment[], total: number) {
  // Round to tenths while keeping the displayed sum exactly 100%.
  const parts = segments.map((s, index) => {
    const share = s.amount / total * 1000;
    return { index, units: Math.floor(share), remainder: share % 1 };
  });
  const missing = 1000 - parts.reduce((sum, p) => sum + p.units, 0);
  for (const part of [...parts].sort((a, b) => b.remainder - a.remainder).slice(0, missing)) part.units++;
  return segments.map((s, i) => ({ ...s, percent: parts[i].units / 10 }));
}

export function calculateCabinetExpenses(tables: Inputs, types: WorkType[], ids: Set<string>, year: number, now: Date, staff: boolean) {
  const fact = new Map<string, number>(), plan = new Map<string, number>();
  // A selected source contributes its own amount once, never as an ordinary work type.
  const direct = new Map(tables.commonExpenseSources.filter((s) => ids.has(s.id))
    .map((s) => [s.id, { name: s.shortName, fact: 0, plan: 0 }]));
  function add(mode: "fact" | "plan", row: { projectId: string; workTypeId: string; amount: number }) {
    const source = direct.get(row.projectId);
    if (source) {
      if (staff) source[mode] += row.amount;
      return;
    }
    const map = mode === "fact" ? fact : plan;
    map.set(row.workTypeId, (map.get(row.workTypeId) ?? 0) + row.amount);
  }
  const today = moscowDateKey(now);
  const firstPlan = firstEditableSpendingPlanWeek(year, now) ?? weeksInYear(year) + 1;
  const throughToday = (row: Inputs["works"][number]) => {
    const date = row.paidAt ?? row.plannedPayAt;
    return date != null && moscowDateKey(new Date(date)) <= today;
  };
  // Same weekly boundaries as ДП. Past weeks replace the saved plan with estimates.
  for (const rows of [tables.works, tables.otherExpenses]) {
    for (const row of rows) {
      if (!ids.has(row.projectId)) continue;
      const period = cashflowPaymentWeek(row.paidAt, row.plannedPayAt);
      if (period?.year !== year) continue;
      if (throughToday(row)) add("fact", row);
      if (period.week < firstPlan) add("plan", row);
    }
  }
  for (const row of tables.planLines) {
    if (row.year === year && row.week >= firstPlan && row.week <= weeksInYear(year) && ids.has(row.projectId)) {
      add("plan", row);
    }
  }

  const commonFact: Segment[] = [], commonPlan: Segment[] = [];
  if (staff && tables.commonExpenseSources.length) {
    // Allocate across all eligible projects before selecting this company's shares.
    const allocation = buildCommonExpenseAllocation({ ...tables, works: tables.works.filter(throughToday),
      otherExpenses: tables.otherExpenses.filter(throughToday) }, now);
    const sums = new Map(direct);
    for (const id of ids) {
      for (const source of projectCommonExpenseRows(allocation, id, year)) {
        if (direct.has(source.id)) continue;
        const sum = sums.get(source.id) ?? { name: source.name, fact: 0, plan: 0 };
        sum.fact += source.estimate.reduce((a, b) => a + b, 0);
        sum.plan += source.plan.reduce((a, b) => a + b, 0);
        sums.set(source.id, sum);
      }
    }
    for (const [id, row] of sums) {
      commonFact.push({ id, name: row.name, amount: row.fact, kind: "common" });
      commonPlan.push({ id, name: row.name, amount: row.plan, kind: "common" });
    }
  }
  return { fact: breakdown(fact, types, commonFact, false), plan: breakdown(plan, types, commonPlan, true) };
}

export async function cabinetExpenses(ids: Set<string>, year: number, now: Date, staff: boolean) {
  const [tables, types] = await Promise.all([
    loadCashflowExpenseInputs(prisma, staff ? undefined : [...ids]),
    prisma.workType.findMany({ select: { id: true, name: true, showInCabinet: true } }),
  ]);
  return calculateCabinetExpenses(tables, types, ids, year, now, staff);
}
