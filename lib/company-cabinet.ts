import { moscowDateKey } from "@/lib/iso-weeks";

export type CabinetTab = "summary" | "invoices" | "projects" | "access";
export type CabinetQuery = { group?: string | string[]; project?: string | string[]; tab?: string | string[]; year?: string | string[]; view?: string | string[] };

export function cabinetTab(value: CabinetQuery["tab"], staff: boolean): CabinetTab {
  if (value === "invoices") return value;
  if (staff && (value === "projects" || value === "access")) return value;
  return "summary";
}

export type CabinetStatus = "paid" | "to_pay" | "planned";
export type CabinetCharge = {
  projectId: string;
  groupId: string | null;
  month: string | null;
  amount: number;
  status: CabinetStatus;
};

export type CabinetMonth = { plan: number; paid: number; count: number };
export const CABINET_MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
export function monthKey(year: number, month: number) {
  return `${year}-${String(month).padStart(2, "0")}`;
}
export function moscowMonth(now?: Date) {
  return moscowDateKey(now).slice(0, 7);
}

export function cabinetStatus(status: string): CabinetStatus {
  if (status === "paid") return "paid";
  if (["to_pay", "issued", "overdue"].includes(status)) return "to_pay";
  return "planned";
}

export function defaultChargeMonth(charge: { status: string; paidAt: Date | null; paidPlanAt: Date | null }) {
  if (charge.status === "paid") return charge.paidAt ? moscowMonth(charge.paidAt) : null;
  if (!charge.paidPlanAt) return null;
  // Четверг всегда лежит в месяце, содержащем ≥4 дней этой ISO-недели.
  const thursday = new Date(`${moscowDateKey(charge.paidPlanAt)}T00:00:00Z`);
  thursday.setUTCDate(thursday.getUTCDate() + 3 - ((thursday.getUTCDay() + 6) % 7));
  return thursday.toISOString().slice(0, 7);
}

export function resolveChargePlacement(
  defaultMonth: string | null,
  defaultGroupId: string | null,
  override?: { month: string | null; groupId: string | null },
) {
  return { month: override?.month ?? defaultMonth, groupId: override?.groupId ?? defaultGroupId };
}

export function emptyCabinetMonths(): CabinetMonth[] {
  return CABINET_MONTHS.map(() => ({ plan: 0, paid: 0, count: 0 }));
}

export function addCabinetCharge(months: CabinetMonth[], monthIndex: number, charge: CabinetCharge) {
  const month = months[monthIndex];
  month.plan += charge.amount;
  month.count++;
  if (charge.status === "paid") month.paid += charge.amount;
}

export function buildCabinetYear(year: number, groups: { id: string; included: boolean }[], charges: CabinetCharge[]) {
  const main = emptyCabinetMonths();
  const excluded = emptyCabinetMonths();
  const groupRows = new Map(groups.map(({ id, included }) => [id, { included, months: emptyCabinetMonths() }]));
  for (const charge of charges) {
    if (!charge.month?.startsWith(`${year}-`)) continue;
    const monthIndex = Number(charge.month.slice(-2)) - 1;
    if (charge.groupId === null) {
      addCabinetCharge(main, monthIndex, charge);
      continue;
    }
    const group = groupRows.get(charge.groupId);
    if (!group) continue;
    addCabinetCharge(group.months, monthIndex, charge);
    addCabinetCharge(group.included ? main : excluded, monthIndex, charge);
  }
  return { main, excluded, groupRows };
}

export function actualMonthCount(year: number, currentMonth: string) {
  const currentYear = Number(currentMonth.slice(0, 4));
  return year < currentYear ? 12 : year > currentYear ? 0 : Number(currentMonth.slice(-2));
}

export function cabinetTotals(months: CabinetMonth[], actualMonths: number) {
  const planH1 = months.slice(0, 6).reduce((sum, m) => sum + m.plan, 0);
  const planH2 = months.slice(6).reduce((sum, m) => sum + m.plan, 0);
  const factH1 = months.slice(0, Math.min(6, actualMonths)).reduce((sum, m) => sum + m.paid, 0);
  const factH2 = months.slice(6, Math.max(6, actualMonths)).reduce((sum, m) => sum + m.paid, 0);
  return { plan: planH1 + planH2, fact: factH1 + factH2, planH1, planH2, factH1, factH2 };
}

export function cabinetRunningTotal(months: CabinetMonth[], actualMonths: number) {
  let plan = 0;
  let paid = 0;
  return months.map((m, i) => {
    plan += m.plan;
    paid += m.paid;
    return i < actualMonths ? paid : plan;
  });
}

export function buildCabinetTrend(months: CabinetMonth[], actualMonths: number, clientPlan: number | null) {
  const totals = cabinetRunningTotal(months, 12);
  const start = Math.max(1, actualMonths);
  const initialAmount = actualMonths ? totals[actualMonths - 1] : 0;
  const finalAmount = cabinetTotals(months, actualMonths).plan;
  const points = CABINET_MONTHS.map((month, i) => ({
    month,
    paid: month <= actualMonths ? totals[i] : null,
    projection: actualMonths < 12 && month >= start
      ? initialAmount + (finalAmount - initialAmount) * (month - start) / (12 - start)
      : null,
  }));
  let intersection: number | null = null;
  if (clientPlan !== null) {
    for (let i = 0; i < actualMonths; i++) {
      if (totals[i] === clientPlan) {
        intersection = i + 1;
        break;
      }
      if (i > 0 && (totals[i - 1] - clientPlan) * (totals[i] - clientPlan) < 0) {
        intersection = i + (clientPlan - totals[i - 1]) / (totals[i] - totals[i - 1]);
        break;
      }
    }
  }
  return { points, intersection, finalAmount };
}
