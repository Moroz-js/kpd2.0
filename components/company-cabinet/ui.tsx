import type { ComponentProps, ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui-custom/StatusBadge";
import { formatMoney, formatMoneyWhole, formatDate, formatDateShort, monthFullLabel } from "@/lib/format";
import { CHARGE_STATUSES } from "@/lib/statuses";
import { cn } from "@/lib/utils";
import type { CabinetInvoice } from "@/lib/services/company-cabinet";
import type { CabinetOperation } from "@/lib/services/company-cabinet-settings";

export const noGroupLabel = "Не выбрано";
export type SaveCabinet = (operation: CabinetOperation) => Promise<{ name?: string; password?: string } | null>;

export function CabinetSelect({ className, ...props }: ComponentProps<"select">) {
  return <select {...props} className={cn(
    "h-8 max-w-full rounded-md border border-neutral-200 bg-white px-2 text-xs outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60",
    className,
  )} />;
}

export function CabinetSection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return <section className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-base font-semibold text-neutral-900">{title}</h2>{action}
    </div>
    {children}
  </section>;
}

export function monthTitle(key: string | null) {
  if (!key) return "Без месяца";
  return `${monthFullLabel(Number(key.slice(-2)))} ${key.slice(0, 4)}`;
}

export function InvoiceStatus({ invoice }: { invoice: CabinetInvoice }) {
  return <StatusBadge {...CHARGE_STATUSES[invoice.status]} />;
}

export function InvoiceDate({ invoice, short = false }: { invoice: CabinetInvoice; short?: boolean }) {
  const label = short ? formatDateShort(invoice.paymentDate) : formatDate(invoice.paymentDate);
  return invoice.status !== "paid" && invoice.paymentDate ? <span className="text-neutral-500">план {label}</span> : label;
}

export function WorkTypes({ types, missing = false }: { types: string[]; missing?: boolean }) {
  if (!types.length) return missing ? <span className="text-orange-700">Не было оплаченных работ</span> : <span className="text-neutral-400">—</span>;
  return <div className="flex flex-wrap gap-1">
    {types.map((type) => (
      <Badge key={type} className="h-auto min-h-5 max-w-full py-px wrap-anywhere whitespace-normal" variant="secondary">
        {type}
      </Badge>
    ))}
  </div>;
}

export function InvoiceDetails({ invoice }: { invoice: CabinetInvoice }) {
  const details = [
    ["Комментарий", invoice.paymentPurpose],
    ["Номер счёта", invoice.invoiceNumber],
    ["Заказ", invoice.edit?.orderNumber],
    ["Дата фактической оплаты", invoice.paidAt && formatDate(invoice.paidAt)],
  ].filter(([, value]) => value);
  if (!details.length) return <span className="text-neutral-400">—</span>;
  return <dl className="space-y-0.5 whitespace-normal break-words text-[11px] leading-snug">
    {details.map(([label, value]) => <div key={label}><dt className="inline text-neutral-500">{label}: </dt><dd className="inline">{value}</dd></div>)}
  </dl>;
}

export function cabinetMoney(staff: boolean) {
  const money = staff ? formatMoney : formatMoneyWhole;
  return {
    money,
    rub: (n: number | null) => n === null ? "—" : money(n) + " руб.",
  };
}
