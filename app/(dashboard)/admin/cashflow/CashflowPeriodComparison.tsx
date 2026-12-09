"use client";

import { Fragment, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cashflowChargeWeekKey, compareCashflowWeeks, type CashflowWeek } from "@/lib/cashflow-charge-filter";
import { cashflowDifference, cashflowPeriodWeeks, compareCashflowPeriod } from "@/lib/cashflow-period-comparison";
import { moscowDateKey } from "@/lib/iso-weeks";
import { cn } from "@/lib/utils";
import { CashflowComparisonCells, type ChartSeries } from "./CashflowWeekComparison";

const METRICS = [
  { key: "balanceStartDP", label: "Баланс на начало" },
  { key: "balanceEndDP", label: "Баланс на конец" },
  { key: "income", label: "Начисления (факт + план)" },
  { key: "expenseDP", label: "Расходы (факт + план)" },
] as const;

const weekLabel = ({ year, week }: CashflowWeek) => `${week}/${String(year).slice(-2)}`;
const weekKey = ({ year, week }: CashflowWeek) => cashflowChargeWeekKey(year, week);
const linkClass = "underline underline-offset-2 hover:text-blue-700";

function periodDateHeading({ id, businessDate, cutoffAt }: ChartSeries["source"]) {
  const date = id !== "live" && businessDate ? businessDate.slice(0, 10) : moscowDateKey(new Date(cutoffAt));
  return `На ${date.split("-").reverse().join(".")}`;
}

function WeekPicker({ label, weeks, current, value, onChange, earlyCount, min = 0 }: {
  label: string;
  weeks: CashflowWeek[];
  current: CashflowWeek;
  value: number;
  onChange: (index: number) => void;
  earlyCount: number;
  min?: number;
}) {
  const [open, setOpen] = useState(false);
  const [showEarly, setShowEarly] = useState(false);
  const selected = useRef<HTMLButtonElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const Chevron = showEarly ? ChevronDown : ChevronRight;

  return (
    <Popover open={open} onOpenChange={(next) => {
      setOpen(next);
      if (next) setShowEarly(value < earlyCount);
    }} onOpenChangeComplete={(opened) => {
      if (opened) selected.current?.scrollIntoView({ block: "center" });
    }}>
      <PopoverTrigger render={<Button variant="outline" size="sm" className="h-7" />}
        aria-label={`${label}: ${weekLabel(weeks[value])}`}>
        {weekLabel(weeks[value])} <ChevronDown aria-hidden="true" className="size-3" />
      </PopoverTrigger>
      <PopoverContent align="start" className="max-h-[min(18rem,var(--available-height))] w-max min-w-40 gap-0 overflow-y-auto p-1"
        initialFocus={selected}>
        {earlyCount > 0 && (
          <Button ref={toggle} variant="ghost" size="sm" aria-expanded={showEarly}
            className="sticky top-0 z-10 w-full justify-start bg-popover"
            onClick={() => { setShowEarly(!showEarly); toggle.current?.scrollIntoView({ block: "start" }); }}>
            <Chevron aria-hidden="true" className="size-4" />
            {showEarly ? "Свернуть ранние недели" : `Ранние недели (${earlyCount})`}
          </Button>
        )}
        {weeks.map((week, index) => (showEarly || index >= earlyCount) && (
          <Button key={weekKey(week)} ref={index === value ? selected : undefined}
            variant="ghost" size="sm" aria-pressed={index === value} disabled={index < min}
            className={cn("w-full shrink-0 justify-start tabular-nums", index === value && "bg-blue-100 hover:bg-blue-100",
              compareCashflowWeeks(week, current) === 0 && "font-bold")}
            onClick={() => { onChange(index); setOpen(false); }}>
            {weekLabel(week)}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

export function CashflowPeriodComparison({ weeks, current, seriesA, seriesB, projectId, onClose }: {
  weeks: CashflowWeek[];
  current: CashflowWeek;
  seriesA: ChartSeries;
  seriesB: ChartSeries;
  projectId?: string;
  onClose: () => void;
}) {
  const { defaultIndex, earlyCount } = cashflowPeriodWeeks(weeks, current);
  const [start, setStart] = useState(defaultIndex);
  const [end, setEnd] = useState(defaultIndex);
  const [expanded, setExpanded] = useState(false);
  const { a, b, projects } = compareCashflowPeriod(seriesA.data, seriesB.data, weeks.slice(start, end + 1), projectId);
  const query = { compare: "1", snapshotA: seriesA.source.id, snapshotB: seriesB.source.id };
  const chargesHref = {
    pathname: "/admin/charges",
    query: { ...query, weekFrom: weekKey(weeks[start]), weekTo: weekKey(weeks[end]), ...(projectId && { project: projectId }) },
  };
  const Chevron = expanded ? ChevronDown : ChevronRight;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader><DialogTitle>Сравнение периода</DialogTitle></DialogHeader>
        <div className="max-h-[72dvh] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 z-10 bg-popover">
              <tr className="border-b">
                <th scope="col" aria-label="Показатель" />
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right">{periodDateHeading(seriesA.source)}</th>
                <th scope="col" className="whitespace-nowrap px-2 py-2 text-right">{periodDateHeading(seriesB.source)}</th>
                <th scope="col" className="px-2 py-2 text-right">Разница</th>
              </tr>
              {METRICS.map(({ key, label }) => (
                <Fragment key={key}>
                  {(key === "balanceStartDP" || key === "balanceEndDP") && (
                    <tr className="border-b">
                      <th scope="row" className="px-2 py-2 text-left font-medium" colSpan={4}>
                        <span className="inline-flex flex-wrap items-center gap-2">
                          {key === "balanceStartDP" ? "Неделя начала" : "Неделя конца"}
                          {key === "balanceStartDP" ? (
                            <WeekPicker label="Неделя начала" value={start} weeks={weeks} current={current} earlyCount={earlyCount}
                              onChange={(index) => { setStart(index); setEnd((previous) => Math.max(previous, index)); }} />
                          ) : (
                            <WeekPicker label="Неделя конца" value={end} weeks={weeks} current={current} earlyCount={earlyCount}
                              min={start} onChange={setEnd} />
                          )}
                        </span>
                      </th>
                    </tr>
                  )}
                  <tr className="border-b">
                    <th scope="row" className="px-2 py-2 text-left font-medium">
                      {key === "expenseDP" ? (
                        <button type="button" aria-expanded={expanded} className="flex items-center gap-1.5 text-left hover:underline"
                          onClick={() => setExpanded((previous) => !previous)}>
                          <Chevron aria-hidden="true" className="size-4 shrink-0" />{label}
                        </button>
                      ) : key === "income" ? (
                        <Link href={chargesHref} prefetch={false} onNavigate={onClose} className={linkClass}>{label}</Link>
                      ) : label}
                    </th>
                    <CashflowComparisonCells a={a[key]} b={b[key]} difference={cashflowDifference(a[key], b[key])} expense={key === "expenseDP"} />
                  </tr>
                </Fragment>
              ))}
            </thead>
            {expanded && (
              <tbody>
                {projects.map(({ id, name, expenseA, expenseB, difference }) => (
                  <tr key={id} className="border-b">
                    <th scope="row" className="py-2 pl-7 pr-2 text-left font-normal">
                      <Link href={{ pathname: `/admin/projects/${id}`, query }} prefetch={false} onNavigate={onClose} className={linkClass}>{name}</Link>
                    </th>
                    <CashflowComparisonCells a={expenseA} b={expenseB} difference={difference} expense />
                  </tr>
                ))}
                {projects.length === 0 && (
                  <tr><td colSpan={4} className="px-2 py-3 text-center text-muted-foreground">Нет расходов за выбранный период</td></tr>
                )}
              </tbody>
            )}
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
