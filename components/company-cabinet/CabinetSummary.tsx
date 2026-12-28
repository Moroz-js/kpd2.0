"use client";

import { Fragment, useState, type ReactNode } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SectionChevron } from "@/components/ui-custom/CollapsibleSection";
import { CABINET_MONTHS, cabinetMonthAmount, cabinetRunningTotal, cabinetTotals, monthKey, pastMonthCount, type CabinetMonth } from "@/lib/company-cabinet";
import { monthFullLabel, monthLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CompanyCabinetData } from "@/lib/services/company-cabinet";
import { CabinetTrend } from "./CabinetTrend";
import { CabinetExpenses } from "./CabinetExpenses";
import { cabinetMoney, CabinetSection, InvoiceDate, InvoiceDetails, InvoiceStatus, WorkTypes, monthTitle } from "./ui";

const firstColumn = "min-w-36 max-w-56 whitespace-normal wrap-anywhere";
const numberCell = "px-2 py-1.5 text-right text-xs tabular-nums";
const halfEdge = "border-l-2 border-l-neutral-400";
const halfShade = "bg-neutral-100 text-neutral-800";
const tableBox = "rounded-md border border-neutral-200 bg-white";

type Group = NonNullable<CompanyCabinetData["selected"]>["groups"][number];
type Project = Group["projects"][number];
type Detail = { groupId: string; projectId: string; month: number };

function Tile({ title, value, muted, children }: { title: string; value: string; muted?: boolean; children?: ReactNode }) {
  return <div className={cn("space-y-1 rounded-md border bg-white px-4 py-3", muted && "bg-neutral-100 text-neutral-500")}>
    <h2 className="text-xs font-medium text-neutral-600">{title}</h2>
    <div className="text-lg font-semibold tabular-nums">{value}</div>
    {children}
  </div>;
}

function PeriodCells({ staff, months, actualMonths, pastMonths, classForMonth, onDetail, project, monthValues }: {
  staff: boolean;
  months: CabinetMonth[];
  actualMonths: number;
  classForMonth: (month: number) => string | undefined;
  pastMonths: number;
  monthValues?: (number | null)[];
  project?: Project;
  onDetail?: (month: number) => void;
}) {
  const { money } = cabinetMoney(staff);
  const { plan, fact, planH1, factH1, planH2, factH2 } = cabinetTotals(months, actualMonths);
  return <>
    <TableCell className={cn(numberCell, halfShade)}>{money(plan)}</TableCell>
    <TableCell className={numberCell}>{money(fact)}</TableCell>
    {[0, 1].map((half) => <Fragment key={half}>
      <TableCell className={cn(numberCell, halfShade, halfEdge)}>{money(half === 0 ? planH1 : planH2)}</TableCell>
      <TableCell className={numberCell}>{money(half === 0 ? factH1 : factH2)}</TableCell>
      {CABINET_MONTHS.slice(half * 6, (half + 1) * 6).map((month) => {
        const amount = monthValues ? monthValues[month - 1] : cabinetMonthAmount(months[month - 1], month, pastMonths) || null;
        const label = amount === null ? "—" : money(amount);
        return <TableCell key={month} className={cn(numberCell, classForMonth(month))}>
          {amount !== null && month <= pastMonths && project && onDetail
            ? <button type="button" className="text-blue-700 underline underline-offset-2" aria-haspopup="dialog"
                aria-label={`${project.name}, ${monthFullLabel(month)}: ${label}`} onClick={() => onDetail(month)}>{label}</button>
            : label}
        </TableCell>;
      })}
    </Fragment>)}
  </>;
}

export function CabinetSummary({ data }: { data: CompanyCabinetData }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [detail, setDetail] = useState<Detail | null>(null);
  const { selected, year, currentMonth, actualMonths } = data;
  const clientPlan = selected?.amount ?? null;
  const totals = selected && cabinetTotals(selected.main, actualMonths);
  const diff = totals && clientPlan !== null ? totals.plan - clientPlan : null;
  const staff = !!data.settings;
  const { rub } = cabinetMoney(staff);
  const filtered = !!(data.filters.group || data.filters.project);
  const tiles = <div className="grid gap-3 sm:grid-cols-3">
    <Tile title="План на год" value={rub(clientPlan)} muted={filtered}>
      {filtered && <p className="text-xs">План на всю компанию, без фильтра по проектам</p>}
    </Tile>
    <Tile title="План КПД" value={rub(totals?.plan ?? null)}>
      {diff !== null && <p className={cn("text-xs", diff > 0 ? "text-green-700" : diff < 0 ? "text-red-700" : "text-neutral-500")}>
        {diff > 0 && "+"}{rub(diff)} к плану {data.name}
      </p>}
    </Tile>
    <Tile title="Оплачено по счетам" value={rub(totals?.fact ?? null)}>
      <p className="text-xs text-neutral-500">Основной блок, статус «Оплачено»</p>
    </Tile>
  </div>;
  if (!selected || year === null) return tiles;
  const groups = selected.groups.filter((g) => !g.fixed || g.projects.length || g.id === data.filters.group
    || data.annual.some((y) => y.groups[g.id].plan || y.groups[g.id].fact));
  const blocks = (["main", "excluded"] as const).map((key) => ({
    key, name: key === "main" ? "Основной блок" : "Не учитываются",
    groups: groups.filter((g) => g.included === (key === "main")),
  })).filter((block) => !filtered || block.groups.length);
  const group = groups.find((g) => g.id === detail?.groupId);
  const project = group?.projects.find((p) => p.id === detail?.projectId);
  const detailsMonth = detail ? monthKey(year, detail.month) : null;
  const invoices = detail ? data.invoices.filter((i) => i.projectId === detail.projectId && (i.groupId ?? "") === detail.groupId
    && i.month === detailsMonth && i.status === "paid") : [];
  const detailWorkTypes = [...new Set(invoices.flatMap((invoice) => invoice.workTypes))].sort((a, b) => a.localeCompare(b, "ru"));
  const pastMonths = pastMonthCount(year, currentMonth);
  const classForMonth = (month: number) => {
    const key = monthKey(year, month);
    return key === currentMonth ? "bg-sky-100" : key > currentMonth ? halfShade : "bg-white";
  };
  const period = { staff, actualMonths, pastMonths, classForMonth };
  function toggle(id: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  return <>
    {tiles}
    <CabinetTrend staff={staff} filtered={filtered} pastMonths={pastMonths} months={selected.main} clientPlan={clientPlan} />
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
          <PeriodCells {...period} months={selected.main} monthValues={cabinetRunningTotal(selected.main, actualMonths)} />
        </TableRow>
        {blocks.map((block) => <Fragment key={block.key}>
          <TableRow className={cn("font-semibold text-neutral-600", block.key === "excluded" && "border-t-2 border-t-neutral-400")}>
            <TableCell className={firstColumn}>{block.name}</TableCell>
            <PeriodCells {...period} months={selected[block.key]}
              monthValues={selected[block.key].map((m) => m.count ? m.plan : null)} />
          </TableRow>
          {block.groups.map((g) => {
            const expanded = !collapsed.has(g.id);
            return <Fragment key={g.id}>
              <TableRow className="font-medium text-neutral-600 has-aria-expanded:bg-transparent hover:bg-transparent">
                <TableCell className={cn(firstColumn, "py-1.5")}>
                  <div className="flex items-start gap-1">
                    {g.projects.length > 0 && <button type="button" aria-label={`${expanded ? "Свернуть" : "Развернуть"}: ${g.name}`}
                      aria-expanded={expanded} className="mt-0.5 rounded hover:bg-neutral-100" onClick={() => toggle(g.id)}>
                      <SectionChevron expanded={expanded} />
                    </button>}
                    <div>{g.name}
                      {!g.included && <div className="text-[11px] font-normal text-neutral-500">Не входит в итог</div>}
                      {(g.customer || g.department) && <div className="text-[11px] font-normal text-neutral-500">{[g.customer, g.department].filter(Boolean).join(", ")}</div>}
                    </div>
                  </div>
                </TableCell>
                <PeriodCells {...period} months={g.months} />
              </TableRow>
              {expanded && g.projects.map((p) => <TableRow key={p.id}>
                <TableCell className={cn(firstColumn, "pl-7")}>{p.name}</TableCell>
                <PeriodCells {...period} months={p.months} project={p} onDetail={(month) => setDetail({ groupId: g.id, projectId: p.id, month })} />
              </TableRow>)}
            </Fragment>;
          })}
        </Fragment>)}
      </TableBody>
    </Table>
    {data.annual.length > 0 && blocks.length > 0 && <CabinetYears data={data} blocks={blocks} />}
    {data.expenses && <CabinetExpenses expenses={data.expenses} staff={staff} />}
    {detail && project && <Dialog open onOpenChange={(open) => !open && setDetail(null)}>
      <DialogContent className="inset-y-0 right-0 left-auto h-dvh w-full max-w-xl translate-x-0 translate-y-0 auto-rows-min overflow-y-auto rounded-none p-5">
        <DialogHeader className="pr-8"><DialogTitle>{project.name} · {monthTitle(detailsMonth)}</DialogTitle></DialogHeader>
        <p className="font-medium">Оплачено за месяц: {rub(project.months[detail.month - 1].paid)}</p>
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

function CabinetYears({ data, blocks }: {
  data: CompanyCabinetData;
  blocks: { key: "main" | "excluded"; name: string; groups: Group[] }[];
}) {
  const previous = data.annual.at(-2);
  const latest = data.annual.at(-1)!;
  const { money } = cabinetMoney(!!data.settings);
  return <CabinetSection title="По годам">
    <Table aria-label="По годам" className="w-max" containerClassName={cn(tableBox, "w-fit max-w-full")}>
      <TableHeader><TableRow>
        <TableHead className={cn(firstColumn, "normal-case")}>Группы проектов</TableHead>
        {data.annual.map((y) => <TableHead key={y.year} className={cn(numberCell, "px-3 normal-case")}>{y.year} год</TableHead>)}
        {previous && <TableHead className={cn(numberCell, "px-3 normal-case")}>{latest.year} − {previous.year}</TableHead>}
      </TableRow></TableHeader>
      <TableBody>
        {blocks.flatMap((block) => [block, ...block.groups].map((row) => {
          const isBlock = "key" in row;
          const amounts = (year: typeof latest) => isBlock ? year[row.key] : year.groups[row.id];
          const delta = previous ? amounts(latest).plan - amounts(previous).plan : 0;
          const zero = money(Math.abs(delta)) === money(0);
          return <Fragment key={isBlock ? block.key : row.id}>
            <TableRow className={cn(isBlock && "border-t-2 border-t-neutral-400")}>
              <TableCell colSpan={1 + data.annual.length + Number(!!previous)} className={cn("py-1.5 font-semibold whitespace-normal", !isBlock && "pl-5")}>
                {row.name}
              </TableCell>
            </TableRow>
            {(["plan", "fact"] as const).map((key) => {
              const plan = key === "plan";
              return <TableRow key={key} className={cn(plan && halfShade)}>
                <TableCell className={cn("py-1 text-neutral-500", isBlock ? "pl-5" : "pl-8")}>{plan ? "План" : "Факт"}</TableCell>
                {data.annual.map((y) => <TableCell key={y.year} className={numberCell}>{money(amounts(y)[key])}</TableCell>)}
                {previous && <TableCell className={cn(numberCell, plan && !zero && (delta < 0 ? "text-green-700" : "text-red-700"))}>
                  {plan && (zero ? "0" : <><span className="block text-[10px] leading-tight">{delta < 0 ? "Экономия" : "Перерасход"}</span>{money(Math.abs(delta))}</>)}
                </TableCell>}
              </TableRow>;
            })}
          </Fragment>;
        }))}
      </TableBody>
    </Table>
  </CabinetSection>;
}
