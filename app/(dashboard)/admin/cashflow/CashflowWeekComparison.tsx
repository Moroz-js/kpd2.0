"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { CashflowWeekAmounts } from "@/lib/cashflow-balance";
import { compareWorkTypes } from "@/lib/cashflow-period-comparison";
import { cashflowChargeWeekKey } from "@/lib/cashflow-charge-filter";
import { formatMoney, formatMoneyWhole } from "@/lib/format";
import type { buildCashflowChartData } from "@/lib/services/cashflow-chart";
import { cn } from "@/lib/utils";

export type WeekHeader = { year: number; week: number };
export type ChartSeries = {
  source: { id: string; businessDate: string | null; cutoffAt: string };
  data: ReturnType<typeof buildCashflowChartData>;
};

const METRICS = [
  { key: "balanceStartDP", label: "Баланс на начало" },
  { key: "balanceEndDP", label: "Баланс на конец" },
  { key: "income", label: "Начисления (факт + план)" },
  { key: "expenseDP", label: "Расходы (факт + план)" },
] as const;

const comparisonExpenseHint = "До текущей недели каждого снимка учитываются все расходы из смет, с текущей недели — план ДП. В баланс компании за прошлые недели входят только оплаченные работы.";

function dateHeading({ id, businessDate, cutoffAt }: ChartSeries["source"]) {
  if (id === "live") return "от тек. даты";
  const [year, month, day] = businessDate?.slice(0, 10).split("-") ?? [];
  if (year && month && day) return `от ${day}.${month}.${year.slice(2)}`;
  return "от " + new Intl.DateTimeFormat("ru-RU", {
    dateStyle: "short", timeZone: "Europe/Moscow",
  }).format(new Date(cutoffAt));
}

function projectValues(series: ChartSeries, week: WeekHeader, projectId?: string) {
  const index = series.data.weeks.findIndex((item) => item.year === week.year && item.week === week.week);
  const projects = new Map(series.data.comparison?.projects.map((project) => [project.id, project]));
  const summary = projectId === undefined ? series.data.comparison?.summary : projects.get(projectId);
  return { index, projects, summary };
}

function readAmount(amounts: CashflowWeekAmounts | undefined, metric: keyof CashflowWeekAmounts, index: number) {
  const value = amounts?.[metric][index];
  return value != null && Number.isFinite(value) ? value : null;
}

export function CashflowComparisonCells({ a, b, difference, expense = false, wholeRubles = false }: {
  a: number | null;
  b: number | null;
  difference: number | null;
  expense?: boolean;
  wholeRubles?: boolean;
}) {
  const showKopecks = expense && !wholeRubles;
  const format = (amount: number | null) =>
    showKopecks && amount !== null && !Number.isInteger(amount) ? formatMoney(amount) : formatMoneyWhole(amount);
  const roundedToZero = difference !== null && Math.abs(difference) < (showKopecks ? 0.005 : 0.5);
  const worse = !roundedToZero && difference !== null && (expense ? difference > 0 : difference < 0);
  const sign = !roundedToZero && difference !== null && difference > 0 ? "+" : "";
  const cell = "whitespace-nowrap px-2 py-2 text-right tabular-nums";
  return (
    <>
      <td className={cell}>{format(a)}</td>
      <td className={cell}>{format(b)}</td>
      <td className={cn(cell, "font-medium", worse && "bg-red-50 text-red-700")}>
        {sign}{format(roundedToZero ? 0 : difference)}
      </td>
    </>
  );
}

export function ComparisonProjectRow({ project, query, onClose, wholeRubles }: {
  wholeRubles?: boolean;
  project: ReturnType<typeof compareWorkTypes>[number] & { workTypes: ReturnType<typeof compareWorkTypes> };
  query: Record<string, string>;
  onClose: () => void;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const { id, name, expenseA, expenseB, difference, workTypes } = project;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  return <>
    <tr className="border-b">
      <th scope="row" className="py-2 pl-6 pr-2 text-left font-normal">
        <div className="flex items-start gap-1">
          <button type="button" className="rounded p-0.5 hover:bg-neutral-100 disabled:invisible"
            aria-label={name} aria-expanded={expanded} disabled={!workTypes.length} onClick={() => setExpanded(!expanded)}>
            <Chevron className="size-4" />
          </button>
          <Link href={{ pathname: "/admin/projects/" + id, query }} prefetch={false} onNavigate={onClose}
            className="underline underline-offset-2 hover:text-blue-700">{name}</Link>
        </div>
      </th>
      <CashflowComparisonCells a={expenseA} b={expenseB} difference={difference} expense wholeRubles={wholeRubles} />
    </tr>
    {expanded && workTypes.map((type) => <tr key={type.id} className="border-b bg-neutral-50 text-xs">
      <th scope="row" className="py-1.5 pl-14 pr-2 text-left font-normal">{type.name}</th>
      <CashflowComparisonCells a={type.expenseA} b={type.expenseB} difference={type.difference} expense wholeRubles={wholeRubles} />
    </tr>)}
  </>;
}

export function CashflowWeekComparison({ week, seriesA, seriesB, projectId, onClose }: {
  week: WeekHeader;
  seriesA: ChartSeries;
  seriesB: ChartSeries;
  projectId?: string;
  onClose: () => void;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const left = projectValues(seriesA, week, projectId);
  const right = projectValues(seriesB, week, projectId);
  const projectIds = projectId === undefined
    ? [...new Set([...left.projects.keys(), ...right.projects.keys()])]
    : [projectId];
  const projects = projectIds.flatMap((id) => {
    const a = left.projects.get(id);
    const b = right.projects.get(id);
    const name = b?.name ?? a?.name;
    const expenseA = readAmount(projectId === undefined ? a : left.summary, "expenseDP", left.index);
    const expenseB = readAmount(projectId === undefined ? b : right.summary, "expenseDP", right.index);
    if (name === undefined || (projectId === undefined && !expenseA && !expenseB)) return [];
    const difference = left.index < 0 || right.index < 0 ? null : (expenseB ?? 0) - (expenseA ?? 0);
    return [{ id, name, expenseA, expenseB, difference, workTypes: compareWorkTypes(a, b, [left.index], [right.index]) }];
  }).sort((a, b) =>
    Math.abs(b.difference ?? 0) - Math.abs(a.difference ?? 0) || a.name.localeCompare(b.name, "ru")
  );

  const weekLabel = `Неделя ${week.week}/${String(week.year).slice(-2)}`;
  const query = { compare: "1", snapshotA: seriesA.source.id, snapshotB: seriesB.source.id };
  const chargesHref = {
    pathname: "/admin/charges",
    query: { ...query, week: cashflowChargeWeekKey(week.year, week.week), ...(projectId && { project: projectId }) },
  };
  const Chevron = expanded ? ChevronDown : ChevronRight;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-2xl pt-10">
        <DialogTitle className="sr-only">Сравнение кэшфлоу · {weekLabel}</DialogTitle>
        <div className="max-h-[72dvh] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-popover">
              <tr className="border-b">
                <th scope="col" className="px-2 py-2 text-left">{weekLabel}</th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right">{dateHeading(seriesA.source)}</th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right">{dateHeading(seriesB.source)}</th>
                <th scope="col" className="px-2 py-2 text-right">Разница</th>
              </tr>
              {METRICS.map(({ key, label }) => {
                const a = readAmount(left.summary, key, left.index);
                const b = readAmount(right.summary, key, right.index);
                const expense = key === "expenseDP";
                return (
                  <tr key={key} className={cn("border-b", expense && "cursor-pointer")}
                    onClick={expense ? () => setExpanded((open) => !open) : undefined}>
                    <th scope="row" className="px-2 py-2 text-left font-medium">
                      {expense ? (
                        <button type="button" aria-expanded={expanded} title={comparisonExpenseHint}
                          className="flex items-center gap-1.5 text-left hover:underline">
                          <Chevron aria-hidden="true" className="size-4 shrink-0" />{label}
                        </button>
                      ) : key === "income" ? (
                        <Link href={chargesHref} prefetch={false} onNavigate={onClose} className="underline underline-offset-2 hover:text-blue-700">
                          {label}
                        </Link>
                      ) : label}
                    </th>
                    <CashflowComparisonCells a={a} b={b} difference={a === null || b === null ? null : b - a} expense={expense} />
                  </tr>
                );
              })}
            </thead>
            {expanded && (
              <tbody>
                {projects.map((project) => <ComparisonProjectRow key={project.id} project={project} query={query} onClose={onClose} />)}
                {projects.length === 0 && (
                  <tr><td colSpan={4} className="px-2 py-3 text-center text-muted-foreground">Расходов на эту неделю нет</td></tr>
                )}
              </tbody>
            )}
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
