"use client";

import Link from "next/link";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { splitCommonExpense, type CommonExpenseWindow } from "@/lib/common-expenses.mjs";
import { formatMoneyWhole } from "@/lib/format";

export type CommonExpenseDetail = {
  name: string;
  archived: boolean;
  amount: number;
  year: number;
  week: number;
  window: CommonExpenseWindow | null;
};

const weekLabel = ({ year, week }: { year: number; week: number }) => `${week}/${String(year).slice(-2)}`;
const percent = new Intl.NumberFormat("ru-RU", { style: "percent", maximumFractionDigits: 1 });

export function CommonExpenseBreakdown({ detail, onClose }: { detail: CommonExpenseDetail; onClose: () => void }) {
  const { name, archived, amount, window } = detail;
  const fallback = window && (window.end.year !== detail.year || window.end.week !== detail.week);
  const rows = splitCommonExpense(amount, window).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.name.localeCompare(b.name, "ru"));
  const number = "break-words px-1.5 py-2 text-right tabular-nums sm:px-2";
  const warningClass = archived ? "text-xs text-neutral-600" : "text-xs text-red-700";
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="flex max-h-[85dvh] max-w-3xl flex-col overflow-hidden">
        <DialogHeader className={archived ? "pr-8 text-neutral-600" : "pr-8"}>
          <DialogTitle className="break-words">{name} · {weekLabel(detail)}</DialogTitle>
          <p className="text-xs text-neutral-600">
            {formatMoneyWhole(amount)} ₽{window && ` · Доли за недели ${weekLabel(window.start)}–${weekLabel(window.end)}`}
          </p>
          {fallback && <p className={warningClass}>В своём окне нет человеко-проектов. Взято распределение недели {weekLabel(window.end)}.</p>}
          {!window && <p className={warningClass}>Нет человеко-проектов и подходящего предыдущего окна. Расход не распределён.</p>}
          {archived && <p className="text-xs text-neutral-600">Архивный проект: расходов по нему быть не должно.</p>}
        </DialogHeader>
        {window && (
          <div className="min-h-0 overflow-y-auto">
            <table className="w-full table-fixed text-xs sm:text-sm">
              <thead className="sticky top-0 border-b bg-popover">
                <tr>
                  <th scope="col" className="w-[40%] px-1.5 py-2 text-left">Проект</th>
                  <th scope="col" className={`w-[22%] ${number}`}>Сумма, ₽</th>
                  <th scope="col" className={`w-[14%] ${number}`}>Доля</th>
                  <th scope="col" className={`w-[24%] ${number}`}>Человеко-проекты</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b">
                    <th scope="row" className="break-words px-1.5 py-2 text-left font-normal">
                      <Link href={`/admin/projects/${row.id}`} prefetch={false} onNavigate={onClose} className="underline underline-offset-2 hover:text-blue-700">
                        {row.name}
                      </Link>
                    </th>
                    <td className={number}>{formatMoneyWhole(row.amount)}</td>
                    <td className={number}>{percent.format(row.count / window.total)}</td>
                    <td className={number}>{row.count}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="font-semibold">
                <tr><th scope="row" className="px-1.5 py-2 text-left">Итого</th>
                  <td className={number}>{formatMoneyWhole(amount)}</td>
                  <td className={number}>100 %</td><td className={number}>{window.total}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
