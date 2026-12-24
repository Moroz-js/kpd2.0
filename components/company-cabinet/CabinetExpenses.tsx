"use client";

import { useState } from "react";
import { Cell, Pie, PieChart } from "recharts";
import { cn } from "@/lib/utils";
import type { CompanyCabinetData } from "@/lib/services/company-cabinet";
import { CabinetSection, cabinetMoney } from "./ui";

const colors = ["#2563eb", "#0d9488", "#ea8a28", "#8b5cf6", "#d94676", "#0891b2", "#65a30d", "#db563c"];
const percent = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + "%";

export function CabinetExpenses({ expenses, staff }: {
  expenses: NonNullable<CompanyCabinetData["expenses"]>; staff: boolean;
}) {
  const [mode, setMode] = useState<"plan" | "fact">("fact");
  const [active, setActive] = useState<string>();
  const { rub } = cabinetMoney(staff);
  const { segments, empty } = expenses[mode];
  const common = segments.filter((s) => s.kind === "common");
  const hovered = segments.find((s) => s.id === active);
  const color = (s: typeof segments[number], index: number) => s.kind === "unknown" ? "#a3a3a3"
    : s.kind === "common" ? "hsl(215 9% " + (32 + 46 * common.indexOf(s) / common.length) + "%)"
    : colors[index] ?? "hsl(" + (index * 137.5 % 360) + " 56% 49%)";
  const toggle = <div className="inline-flex rounded-md border bg-neutral-100 p-0.5">
    {(["plan", "fact"] as const).map((key) => <button type="button" key={key} aria-pressed={mode === key}
      className={cn("rounded px-3 py-1 text-xs font-medium text-neutral-500", mode === key && "bg-white text-neutral-900 shadow-sm")}
      onClick={() => { setMode(key); setActive(undefined); }}>{key === "plan" ? "План" : "Факт"}</button>)}
  </div>;
  return <CabinetSection title="Расходы по видам работ" action={toggle}>
    <div className="grid items-start gap-4 rounded-md border bg-white p-4 text-xs md:grid-cols-[260px_1fr]">
      <div className="relative mx-auto flex min-h-48 max-w-full items-center justify-center">
        {segments.length ? <PieChart width={250} height={250}>
          <Pie data={segments} nameKey="name" dataKey="amount" outerRadius={118} startAngle={90} endAngle={-270}
            onMouseEnter={(_, i) => setActive(segments[i].id)} onMouseLeave={() => setActive(undefined)}
            isAnimationActive={false}>
            {segments.map((s, i) => <Cell key={s.id} fill={color(s, i)} fillOpacity={!hovered || hovered === s ? 1 : 0.3} />)}
          </Pie>
        </PieChart> : <span className="text-neutral-500">Нет расходов</span>}
        {hovered && <div role="tooltip" className="pointer-events-none absolute bottom-1 max-w-60 rounded-md border bg-white px-3 py-2 shadow-sm">
          <b>{hovered.name}</b><div>{percent(hovered.percent)} · {rub(hovered.amount)}</div>
        </div>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          {segments.map((s, i) => <div key={s.id}>
            {s === common[0] && <div className="mt-2 flex justify-between gap-2 border-t px-2 py-2 font-medium">
              Общепроектные расходы <span>{percent(common.reduce((sum, row) => sum + row.percent, 0))}</span>
            </div>}
            <div tabIndex={0} onFocus={() => setActive(s.id)} onBlur={() => setActive(undefined)}
              onMouseEnter={() => setActive(s.id)} onMouseLeave={() => setActive(undefined)}
              className={cn("flex items-center gap-2 rounded px-2 py-1.5", s.kind === "common" && "pl-5", s === hovered && "bg-blue-50")}>
              <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color(s, i) }} />
              <span className="min-w-0 flex-1 wrap-anywhere">{s.name}</span><span className="tabular-nums">{percent(s.percent)}</span>
            </div>
          </div>)}
        </div>
        <div className="text-neutral-400">
          {empty.map((name) => <div key={name} className="flex justify-between gap-2 px-2 py-1.5">{name}<span>—</span></div>)}
        </div>
      </div>
    </div>
  </CabinetSection>;
}
