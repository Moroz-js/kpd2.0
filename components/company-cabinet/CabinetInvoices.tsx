"use client";

import { DocumentLink } from "@/components/BusinessDocuments";
import { Fragment, useState } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FilterResetButton } from "@/components/ui-custom/FilterResetButton";
import { MultiSelectFilter } from "@/components/ui-custom/MultiSelectFilter";
import { CABINET_MONTHS, monthKey } from "@/lib/company-cabinet";
import { CHARGE_STATUSES } from "@/lib/statuses";
import { monthFullLabel } from "@/lib/format";
import { compactCell, compactHead } from "@/lib/table-styles";
import { cn } from "@/lib/utils";
import type { CabinetInvoice, CompanyCabinetData } from "@/lib/services/company-cabinet";
import { cabinetMoney, CabinetSelect, InvoiceDate, InvoiceDetails, InvoiceStatus, type SaveCabinet, WorkTypes, monthTitle, noGroupLabel } from "./ui";

const statuses = ["paid", "to_pay", "planned"] as const;
const statusOptions = statuses.map((value) => ({ value, label: CHARGE_STATUSES[value].label }));

export function CabinetInvoices({ data, save, saving }: { data: CompanyCabinetData; save?: SaveCabinet; saving: boolean }) {
  const { money, rub } = cabinetMoney(!!data.settings);
  const months = CABINET_MONTHS.map((month) => ({ value: String(month), label: monthFullLabel(month) }));
  const [monthFilter, setMonthFilter] = useState(() => months.map((m) => m.value));
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [groupFilter, setGroupFilter] = useState<string[]>([]);
  const groups = new Map(data.groups.map((g) => [g.id, g.name]));
  const groupLabel = (id: string | null) => id ? groups.get(id) ?? noGroupLabel : noGroupLabel;
  const groupOptions = data.groups.map((g) => ({ value: g.id, label: g.name }));
  if (data.invoices.some((i) => !i.groupId)) groupOptions.push({ value: "none", label: noGroupLabel });
  const visible = data.invoices.filter((i) => (!statusFilter.length || statusFilter.includes(i.status))
    && (monthFilter.length === 12 || (i.month && monthFilter.includes(String(Number(i.month.slice(-2))))))
    && (!groupFilter.length || groupFilter.includes(i.groupId ?? "none")));
  const monthOptions = data.plans.flatMap((p) => CABINET_MONTHS.map((month) => monthKey(p.year, month)));
  const buckets = new Map<string | null, CabinetInvoice[]>();
  const totals = { amount: 0, paid: 0, to_pay: 0, planned: 0 };
  for (const invoice of visible) {
    if (!buckets.has(invoice.month)) buckets.set(invoice.month, []);
    buckets.get(invoice.month)!.push(invoice);
    totals.amount += invoice.amount;
    totals[invoice.status] += invoice.amount;
  }
  const headings = ["Номер", "Сумма", "Статус", "Дата оплаты", "Месяц в сводке", "Группа проектов", "Проект", "Виды работ", "Детали", "Документы"];
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center gap-2">
      <FilterResetButton active={monthFilter.length !== 12 || statusFilter.length > 0 || groupFilter.length > 0} onClick={() => { setStatusFilter([]); setGroupFilter([]); setMonthFilter(months.map((m) => m.value)); }} />
      <MultiSelectFilter label="Месяц" options={months} value={monthFilter} onChange={setMonthFilter} resetToAll />
      <MultiSelectFilter label="Статус" options={statusOptions} value={statusFilter} onChange={setStatusFilter} />
      <MultiSelectFilter label="Группа проектов" options={groupOptions} value={groupFilter} onChange={setGroupFilter} />
    </div>
    <div className="flex w-fit max-w-full flex-wrap gap-x-4 gap-y-1 rounded-md border bg-white px-3 py-2 text-xs text-neutral-600">
      <span>Начислений: <b>{visible.length}</b></span>
      <span>Сумма: <b>{rub(totals.amount)}</b></span>
      {statuses.map((status) => <span key={status}>{CHARGE_STATUSES[status].label}: <b>{rub(totals[status])}</b></span>)}
    </div>
    <Table aria-label="Счета компании" className="w-max text-xs" containerClassName="w-fit max-w-full rounded-md border bg-white">
      <TableHeader>
        <TableRow>{headings.map((label, index) => <TableHead key={label} className={cn(compactHead, index === 1 && "text-right")}>{label}</TableHead>)}</TableRow>
      </TableHeader>
      <TableBody>
        {!visible.length && <TableRow><TableCell colSpan={headings.length} className="py-8 text-center text-neutral-500">Нет начислений</TableCell></TableRow>}
        {[...buckets].map(([month, invoices]) => <Fragment key={month ?? "undated"}>
          <TableRow className="border-t-2 border-t-neutral-200 bg-neutral-50 font-semibold">
            <TableCell colSpan={headings.length} className={compactCell}>{monthTitle(month)} <span className="ml-3 tabular-nums">{rub(invoices.reduce((sum, i) => sum + i.amount, 0))}</span></TableCell>
          </TableRow>
          {invoices.map((invoice) => {
            const edit = invoice.edit;
            return <TableRow key={invoice.id}>
              <TableCell className={cn(compactCell, "font-medium")}>{invoice.number}</TableCell>
              <TableCell className={cn(compactCell, "text-right font-medium tabular-nums")}>{money(invoice.amount)}</TableCell>
              <TableCell className={compactCell}><InvoiceStatus invoice={invoice} /></TableCell>
              <TableCell className={compactCell}><InvoiceDate invoice={invoice} /></TableCell>
              <TableCell className={compactCell}>{edit && save ? (
                <CabinetSelect aria-label={`Месяц в сводке: ${invoice.number}`} value={edit.overrideMonth ?? ""} disabled={saving}
                  className={cn("w-full max-w-36", edit.overrideMonth && edit.overrideMonth !== edit.defaultMonth && "border-blue-200 bg-blue-50 text-blue-700")}
                  onChange={(e) => void save({ op: "charge", chargeId: invoice.id, month: e.target.value || null })}>
                  <option value="">{monthTitle(edit.defaultMonth)}</option>
                  {monthOptions.filter((option) => option !== edit.defaultMonth || option === edit.overrideMonth).map((option) => (
                    <option key={option} value={option}>{monthTitle(option)}</option>
                  ))}
                </CabinetSelect>
              ) : monthTitle(invoice.month)}</TableCell>
              <TableCell className={compactCell}>{edit && save ? (
                <CabinetSelect aria-label={`Группа проектов: ${invoice.number}`} value={edit.overrideGroupId ?? ""} disabled={saving}
                  className={cn("w-full max-w-48", edit.overrideGroupId && edit.overrideGroupId !== edit.defaultGroupId && "border-blue-200 bg-blue-50 text-blue-700")}
                  onChange={(e) => void save({ op: "charge", chargeId: invoice.id, groupId: e.target.value || null })}>
                  <option value="">{groupLabel(edit.defaultGroupId)}</option>
                  {data.groups.filter((g) => g.id !== edit.defaultGroupId || g.id === edit.overrideGroupId).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </CabinetSelect>
              ) : <div className="max-w-48 wrap-anywhere whitespace-normal">{groupLabel(invoice.groupId)}</div>}</TableCell>
              <TableCell className={compactCell}><div className="max-w-48 wrap-anywhere whitespace-normal">{invoice.projectName}</div></TableCell>
              <TableCell className={compactCell}><div className="max-w-44 wrap-anywhere whitespace-normal"><WorkTypes types={invoice.workTypes} missing={!!invoice.month && invoice.month < data.currentMonth} /></div></TableCell>
              <TableCell className={compactCell}><div className="max-w-48"><InvoiceDetails invoice={invoice} /></div></TableCell>
              <TableCell className={compactCell}>
                <div className="grid max-w-56 gap-1">
                  {invoice.documents.length ? invoice.documents.map((doc) => <DocumentLink key={doc.id} doc={doc} />) : "—"}
                </div>
              </TableCell>
            </TableRow>;
          })}
        </Fragment>)}
      </TableBody>
    </Table>
  </div>;
}
