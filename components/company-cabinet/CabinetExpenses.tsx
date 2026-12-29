"use client";

import { useId, useRef, useState } from "react";
import { Tooltip } from "@base-ui/react/tooltip";
import { Cell, Pie, PieChart } from "recharts";
import { cn } from "@/lib/utils";
import type { CompanyCabinetData } from "@/lib/services/company-cabinet";
import { CabinetSection, cabinetMoney } from "./ui";

const colors = ["#2563eb", "#0d9488", "#ea8a28", "#8b5cf6", "#d94676", "#0891b2", "#65a30d", "#db563c"];
const percent = (n: number) => n === 0 ? "<0,1%" : n.toLocaleString("ru-RU", { maximumFractionDigits: 1 }) + "%";

export function CabinetExpenses({ expenses, staff }: {
  expenses: NonNullable<CompanyCabinetData["expenses"]>; staff: boolean;
}) {
  const [mode, setMode] = useState<"plan" | "fact">("fact");
  const [active, setActive] = useState<{ id: string; anchor: Tooltip.Positioner.Props["anchor"] }>();
  const pie = useRef<HTMLDivElement>(null);
  const tooltipId = useId();
  const { rub } = cabinetMoney(staff);
  const { segments, empty, legend, smallIds } = expenses[mode];
  const rows = legend ?? segments;
  const common = rows.filter((s) => s.kind === "common");
  const hovered = rows.find((s) => s.id === active?.id) ?? segments.find((s) => s.id === active?.id);
  const activeRow = active && smallIds.includes(active.id) ? "small" : active?.id;
  const highlighted = (id: string) => id === active?.id || (active?.id === "small" && smallIds.includes(id));
  const color = (s: typeof segments[number], index: number) => s.kind === "unknown" ? "#a3a3a3"
    : s.kind === "common" ? "hsl(215 9% " + (32 + 46 * common.findIndex((row) => row.id === s.id) / common.length) + "%)"
    : colors[index] ?? "hsl(" + (index * 137.5 % 360) + " 56% 49%)";
  const highlight = (id: string, anchor: Tooltip.Positioner.Props["anchor"]) => setActive({ id, anchor });
  function highlightSector(index: number, point: { clientX: number; clientY: number }) {
    // Recharts replaces sector paths on hover. Anchor to a point in the stable chart container.
    const container = pie.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const x = point.clientX - rect.left;
    const y = point.clientY - rect.top;
    highlight(segments[index].id, {
      contextElement: container,
      getBoundingClientRect() {
        const { left, top } = container.getBoundingClientRect();
        return new DOMRect(left + x, top + y, 1, 1);
      },
    });
  }
  const clear = () => setActive(undefined);
  function renderRow(s: typeof rows[number], index: number) {
    return <button key={s.id} type="button" aria-describedby={activeRow === s.id ? tooltipId : undefined}
      onFocus={(e) => highlight(s.id, e.currentTarget)} onBlur={clear}
      onMouseEnter={(e) => highlight(s.id, e.currentTarget)} onMouseLeave={clear}
      onClick={(e) => highlight(s.id, e.currentTarget)} onKeyDown={(e) => { if (e.key === "Escape") clear(); }}
      className={cn("flex w-full items-center gap-2 rounded px-2 py-1 text-left", s.kind === "common" && "pl-5", activeRow === s.id && "bg-blue-50")}>
      <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color(s, index) }} />
      <span className="min-w-0 flex-1 wrap-anywhere">{s.name}</span><span className="tabular-nums">{percent(s.percent)}</span>
    </button>;
  }
  const toggle = <div className="inline-flex overflow-hidden rounded-md border bg-white">
    {(["plan", "fact"] as const).map((key) => <button type="button" key={key} aria-pressed={mode === key}
      className={cn("px-3 py-1 text-xs font-medium text-neutral-700", mode === key && "bg-neutral-900 text-white")}
      onClick={() => { setMode(key); setActive(undefined); }}>{key === "plan" ? "План" : "Факт"}</button>)}
  </div>;
  return <div className="w-full max-w-[860px] rounded-lg border bg-white p-4">
    <CabinetSection title="Виды работ" action={toggle}>
      <div className="grid items-start gap-4 text-xs sm:grid-cols-[200px_minmax(0,1fr)]">
        <div ref={pie} className="mx-auto flex min-h-48 max-w-full items-center justify-center sm:sticky sm:top-3">
          {segments.length ? <PieChart width={200} height={200}>
            <Pie data={segments} nameKey="name" dataKey="amount" outerRadius={91} startAngle={90} endAngle={-270}
              onMouseEnter={(_, i, e) => highlightSector(i, e)} onMouseLeave={clear}
              onTouchEnd={(_, i, event) => {
                // A tap also emits a synthetic mouseout when Recharts replaces the path.
                if (event.cancelable) event.preventDefault();
                highlightSector(i, event.changedTouches[0]);
              }}
              isAnimationActive={false}>
              {segments.map((s, i) => <Cell key={s.id} fill={color(s, i)} fillOpacity={!hovered || highlighted(s.id) ? 1 : 0.25}
                className={cn("origin-center cursor-pointer motion-safe:transition-transform", highlighted(s.id) && "scale-[1.04]")} />)}
            </Pie>
          </PieChart> : <span className="text-neutral-500">Нет расходов</span>}
        </div>
        <div className="grid min-w-0 gap-4 min-[850px]:grid-cols-[minmax(0,4fr)_minmax(0,3fr)]">
          <div>
            {rows.filter((s) => s.kind !== "common").map(renderRow)}
          </div>
          {staff ? <div>
            {common.length > 0 && <div className="flex justify-between gap-2 border-t px-2 py-2 font-medium">
              Общепроектные расходы <span>{percent(common.reduce((sum, row) => sum + row.percent, 0))}</span>
            </div>}
            {common.map(renderRow)}
          </div> : <div className="text-neutral-600">
            {empty.map((name) => <div key={name} className="flex items-center gap-2 px-2 py-1">
              <span className="size-2.5 shrink-0 rounded-sm border" />
              <span className="min-w-0 flex-1 wrap-anywhere">{name}</span><span>—</span>
            </div>)}
          </div>}
        </div>
      </div>
    </CabinetSection>
    {hovered && active && <Tooltip.Root open onOpenChange={(open) => { if (!open) clear(); }}>
      <Tooltip.Portal>
        <Tooltip.Positioner anchor={active.anchor} sideOffset={6} className="pointer-events-none z-50 data-anchor-hidden:invisible">
          <Tooltip.Popup role="tooltip" id={tooltipId} className="max-w-[min(18rem,90vw)] rounded-md bg-neutral-900 px-3 py-1.5 text-xs wrap-anywhere text-white shadow-sm">
            <b>{hovered.name}</b> · {percent(hovered.percent)} · {rub(hovered.amount)}
          </Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>}
  </div>;
}
