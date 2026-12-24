"use client";

import { Fragment, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SectionChevron } from "@/components/ui-custom/CollapsibleSection";
import { CABINET_MONTHS, cabinetRunningTotal, cabinetTotals, monthKey, type CabinetMonth } from "@/lib/company-cabinet";
import { monthFullLabel, monthLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CompanyCabinetData } from "@/lib/services/company-cabinet";
import { CabinetTrend } from "./CabinetTrend";
import { CabinetExpenses } from "./CabinetExpenses";
import { cabinetMoney, CabinetSection, InvoiceDate, InvoiceDetails, InvoiceStatus, WorkTypes, monthTitle } from "./ui";

const firstColumn = "w-56 min-w-56 max-w-56 whitespace-normal";
const numberCell = "px-1.5 py-1.5 text-right text-[11px] tabular-nums";
const halfEdge = "border-l-2 border-l-neutral-400";
const halfShade = "bg-neutral-100 text-neutral-800";
const tableBox = "rounded-md border border-neutral-200 bg-white";

type Annual = CompanyCabinetData["annual"][number];

function Tile({ title, value, muted, children }: { title: string; value: string; muted?: boolean; children?: ReactNode }) {
  return <div className={cn("space-y-1 rounded-md border bg-white px-4 py-3", muted && "bg-neutral-100 text-neutral-500")}>
    <h2 className="text-xs font-medium text-neutral-600">{title}</h2>
    <div className="text-lg font-semibold tabular-nums">{value}</div>
    {children}
  </div>;
}

function PeriodCells({ staff, months, actualMonths, classForMonth, renderMonth }: {
  staff: boolean;
  months: CabinetMonth[];
  actualMonths: number;
  classForMonth: (month: number) => string | undefined;
  renderMonth: (month: number) => ReactNode;
}) {
  const { money } = cabinetMoney(staff);
  const { plan, fact, planH1, factH1, planH2, factH2 } = cabinetTotals(months, actualMonths);
  return <>
    <TableCell className={cn(numberCell, halfShade)}>{money(plan)}</TableCell>
    <TableCell className={numberCell}>{money(fact)}</TableCell>
    {[0, 1].map((half) => <Fragment key={half}>
      <TableCell className={cn(numberCell, halfShade, halfEdge)}>{money(half === 0 ? planH1 : planH2)}</TableCell>
      <TableCell className={numberCell}>{money(half === 0 ? factH1 : factH2)}</TableCell>
      {CABINET_MONTHS.slice(half * 6, (half + 1) * 6).map((month) => (
        <TableCell key={month} className={cn(numberCell, classForMonth(month))}>{renderMonth(month)}</TableCell>
      ))}
    </Fragment>)}
  </>;
}

export function CabinetSummary({ data }: { data: CompanyCabinetData }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [detail, setDetail] = useState<{ groupId: string; month: number } | null>(null);
  const { selected, year, name, currentMonth, actualMonths } = data;
  const clientPlan = selected?.amount ?? null;
  const companyPlan = selected ? cabinetTotals(selected.main, actualMonths).plan : null;
  const diff = clientPlan !== null && companyPlan !== null ? companyPlan - clientPlan : null;
  const staff = !!data.settings;
  const { money, rub } = cabinetMoney(staff);
  const filtered = !!(data.filters.group || data.filters.project);
  const tiles = <div className="grid gap-3 sm:grid-cols-3">
    <Tile title="План на год" value={rub(clientPlan)} muted={filtered}>
      {filtered && <p className="text-xs">План на всю компанию, без фильтра по проектам</p>}
    </Tile>
    <Tile title="План КПД" value={rub(companyPlan)}>
      {!filtered && diff !== null && <p className={cn("text-xs", diff > 0 ? "text-green-700" : diff < 0 ? "text-red-700" : "text-neutral-500")}>
        {diff > 0 && "+"}{rub(diff)} к плану {name}
      </p>}
    </Tile>
    <Tile title="Оплачено по счетам" value={rub(selected?.main.reduce((total, month) => total + month.paid, 0) ?? null)}>
      <p className="text-xs text-neutral-500">Основной блок, статус «Оплачено»</p>
    </Tile>
  </div>;
  if (!selected || year === null) return tiles;
  const group = selected.groups.find((g) => g.id === detail?.groupId);
  const detailsMonth = detail ? monthKey(year, detail.month) : null;
  const invoices = detail ? data.invoices.filter((i) => i.groupId === detail.groupId && i.month === detailsMonth) : [];
  const detailWorkTypes = [...new Set(invoices.flatMap((invoice) => invoice.workTypes))].sort((a, b) => a.localeCompare(b, "ru"));
  const running = cabinetRunningTotal(selected.main, actualMonths);
  const classForMonth = (month: number) => {
    const key = monthKey(year, month);
    return key === currentMonth ? "bg-sky-100" : key > currentMonth ? halfShade : "bg-white";
  };
  function toggle(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  return <>
    {tiles}
    <CabinetTrend staff={staff} filtered={filtered} pastMonths={year < Number(currentMonth.slice(0, 4)) ? 12 : Math.max(0, actualMonths - 1)} name={name} months={selected.main} actualMonths={actualMonths} clientPlan={clientPlan} />
    <Table aria-label="Сводка по месяцам" className="min-w-[1110px]" containerClassName={tableBox}>
      <TableHeader>
        <TableRow>
          <TableHead rowSpan={2} className={cn(firstColumn, "normal-case")}>Проекты</TableHead>
          <TableHead rowSpan={2} className={cn(numberCell, "normal-case")}>План КПД</TableHead>
          <TableHead rowSpan={2} className={cn(numberCell, "normal-case bg-white")}>Факт</TableHead>
          {[1, 2].map((half) => <TableHead key={half} colSpan={8} className={cn(halfEdge, "text-center normal-case")}>{half} полугодие</TableHead>)}
        </TableRow>
        <TableRow>
          {[0, 1].map((half) => <Fragment key={half}>
            <TableHead className={cn(numberCell, halfEdge, halfShade, "normal-case")}>План {half + 1} пол.</TableHead>
            <TableHead className={cn(numberCell, "normal-case bg-white")}>Факт {half + 1} пол.</TableHead>
            {CABINET_MONTHS.slice(half * 6, (half + 1) * 6).map((month) => (
              <TableHead key={month} scope="col" title={monthFullLabel(month)} className={cn(numberCell, "normal-case", classForMonth(month))}>{monthLabel(month)}</TableHead>
            ))}
          </Fragment>)}
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow className="font-semibold">
          <TableCell className={firstColumn}>Итого накопленным</TableCell>
          <PeriodCells staff={staff} months={selected.main} actualMonths={actualMonths} classForMonth={classForMonth} renderMonth={(month) => money(running[month - 1])} />
        </TableRow>
        {[true, false].map((included) => {
          const months = included ? selected.main : selected.excluded;
          return <Fragment key={String(included)}>
            <TableRow className={cn("text-neutral-500", !included && "border-t-2 border-t-neutral-400")}>
              <TableCell className={cn(firstColumn, "font-semibold")}>{included ? "Основной блок" : "Не учитываются"}</TableCell>
              <PeriodCells staff={staff} months={months} actualMonths={actualMonths} classForMonth={classForMonth} renderMonth={(month) => months[month - 1].count ? money(months[month - 1].plan) : "—"} />
            </TableRow>
            {selected.groups.filter((g) => g.included === included).map((g) => <Fragment key={g.id}>
              <TableRow className="font-medium">
                <TableCell className={cn(firstColumn, "border-l-2 py-1.5", included ? "border-l-blue-500" : "border-l-neutral-400")}>
                  <div className="flex items-start gap-1">
                    <button type="button" aria-label={`${expanded.has(g.id) ? "Свернуть" : "Развернуть"}: ${g.name}`} aria-expanded={expanded.has(g.id)}
                      className="mt-0.5 rounded hover:bg-neutral-100" onClick={() => toggle(g.id)}><SectionChevron expanded={expanded.has(g.id)} /></button>
                    <div>{g.name}{(g.customer || g.department) && <div className="text-[11px] font-normal text-neutral-500">{[g.customer, g.department].filter(Boolean).join(", ")}</div>}</div>
                  </div>
                </TableCell>
                <PeriodCells staff={staff} months={g.months} actualMonths={actualMonths} classForMonth={classForMonth} renderMonth={(month) => {
                  const value = g.months[month - 1];
                  if (!value.count) return "—";
                  return <button type="button" className="text-blue-700 underline underline-offset-2" aria-haspopup="dialog"
                    aria-label={`${g.name}, ${monthFullLabel(month)}: ${money(value.plan)}`} onClick={() => setDetail({ groupId: g.id, month })}>{money(value.plan)}</button>;
                }} />
              </TableRow>
              {expanded.has(g.id) && g.projects.map((project) => <TableRow key={project.id} className="text-neutral-600">
                <TableCell className={cn(firstColumn, "pl-7 text-[11px]")}>{project.name}</TableCell>
                <PeriodCells staff={staff} months={project.months} actualMonths={actualMonths} classForMonth={classForMonth} renderMonth={(month) => project.months[month - 1].count ? money(project.months[month - 1].plan) : "—"} />
              </TableRow>)}
            </Fragment>)}
          </Fragment>;
        })}
      </TableBody>
    </Table>
    {data.annual.length > 0 && <CabinetYears data={data} />}
    {data.expenses && <CabinetExpenses expenses={data.expenses} staff={staff} />}
    {detail && group && <Dialog open onOpenChange={(open) => !open && setDetail(null)}>
      <DialogContent className="inset-y-0 right-0 left-auto h-dvh w-full max-w-xl translate-x-0 translate-y-0 auto-rows-min overflow-y-auto rounded-none p-5">
        <DialogHeader className="pr-8"><DialogTitle>{group.name} · {monthTitle(detailsMonth)}</DialogTitle></DialogHeader>
        <p className="font-medium">Итого за месяц: {rub(group.months[detail.month - 1].plan)}</p>
        <section className="space-y-1"><h3 className="text-xs font-medium text-neutral-500">Виды работ за месяц</h3><WorkTypes types={detailWorkTypes} /></section>
        <ul className="divide-y rounded-md border">
          {invoices.map((invoice) => <li key={invoice.id} className="space-y-1.5 p-3">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <strong>{invoice.number}</strong><strong>{rub(invoice.amount)}</strong><InvoiceStatus invoice={invoice} />
              <InvoiceDate invoice={invoice} short />
            </div>
            <p className="text-xs font-medium">{invoice.projectName}</p>
            <InvoiceDetails invoice={invoice} />
          </li>)}
        </ul>
      </DialogContent>
    </Dialog>}
  </>;
}

function CabinetYears({ data }: { data: CompanyCabinetData }) {
  const previous = data.annual.at(-2);
  const latest = data.annual.at(-1)!;
  const { money } = cabinetMoney(!!data.settings);
  function rows(label: string, select: (y: Annual) => { plan: number; fact: number }, total = false) {
    const delta = previous ? select(latest).plan - select(previous).plan : 0;
    const zero = money(Math.abs(delta)) === money(0);
    return (["plan", "fact"] as const).map((key) => {
      const plan = key === "plan";
      return <TableRow key={key} className={cn(plan && halfShade, total && "font-semibold")}>
        <TableCell className={cn(firstColumn, "py-1 text-xs")}>
          {plan && <div className="font-medium">{label}</div>}
          <span className="pl-3 text-neutral-500">{plan ? "План" : "Факт"}</span>
        </TableCell>
        {data.annual.map((y) => <TableCell key={y.year} className={numberCell}>{money(select(y)[key])}</TableCell>)}
        {previous && <TableCell className={cn(numberCell, plan && !zero && (delta < 0 ? "text-green-700" : "text-red-700"))}>
          {plan && (zero ? "0" : (delta < 0 ? "Экономия " : "Перерасход ") + money(Math.abs(delta)))}
        </TableCell>}
      </TableRow>;
    });
  }
  return <CabinetSection title="По годам">
    <Table className="w-max" containerClassName={cn(tableBox, "w-fit max-w-full")}>
      <TableHeader><TableRow>
        <TableHead className={cn(firstColumn, "normal-case")}>Группы проектов</TableHead>
        {data.annual.map((y) => <TableHead key={y.year} className={cn(numberCell, "px-3 normal-case")}>{y.year} год</TableHead>)}
        {previous && <TableHead className={cn(numberCell, "px-3 normal-case")}>{latest.year} − {previous.year}</TableHead>}
      </TableRow></TableHeader>
      <TableBody>
        {[true, false].map((included) => <Fragment key={String(included)}>
          {rows(included ? "Основной блок" : "Не учитываются", (y) => included ? y.main : y.excluded, true)}
          {data.selected?.groups.filter((g) => g.included === included).map((g) =>
            <Fragment key={g.id}>{rows(g.name, (y) => y.groups[g.id])}</Fragment>)}
        </Fragment>)}
      </TableBody>
    </Table>
  </CabinetSection>;
}
