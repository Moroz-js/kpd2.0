"use client";

import { CartesianGrid, Label, LabelList, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CollapsibleSection } from "@/components/ui-custom/CollapsibleSection";
import { buildCabinetTrend, CABINET_MONTHS, type CabinetMonth } from "@/lib/company-cabinet";
import { cabinetMoney } from "./ui";
import { formatMoneyWhole, monthLabel } from "@/lib/format";

export function CabinetTrend({ staff, filtered, pastMonths, name, months, actualMonths, clientPlan }: {
  staff: boolean; filtered: boolean; pastMonths: number; name: string; months: CabinetMonth[]; actualMonths: number; clientPlan: number | null;
}) {
  const { points, intersection, finalAmount } = buildCabinetTrend(months, actualMonths, clientPlan);
  const { rub } = cabinetMoney(staff);
  const data = points.map((point) => ({ ...point,
    paid: point.month <= pastMonths ? point.paid : null,
    projection: point.month >= pastMonths ? point.paid ?? point.projection : null,
    finalLabel: point.month === 12 && point.projection !== null ? rub(finalAmount) : null }));
  const values = [clientPlan ?? 0, ...points.flatMap((point) => [point.paid ?? 0, point.projection ?? 0])];
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  return <CollapsibleSection sectionId="company-cabinet-chart" title="График накопленного итога">
    <div className="h-64 w-full min-w-0" aria-label="График накопленного итога">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 0, height: 256 }}>
        <LineChart data={data} margin={{ top: 12, right: 42, bottom: 2, left: 4 }}>
          <CartesianGrid stroke="#e5e5e5" vertical={false} />
          <XAxis dataKey="month" type="number" ticks={CABINET_MONTHS} domain={[1, 12]} tickFormatter={monthLabel} tick={{ fontSize: 11 }} />
          <YAxis width={88} domain={[low, high + (high - low || 1) * 0.13]} tickFormatter={formatMoneyWhole} tick={{ fontSize: 10 }} />
          <Tooltip content={({ active, payload }) => {
            const value = payload?.[0]?.value;
            return !active || typeof value !== "number" ? null : (
              <div className="rounded-md border bg-white px-2 py-1 text-xs shadow-sm">{rub(value)}</div>
            );
          }} />
          {clientPlan !== null && <ReferenceLine y={clientPlan} stroke={filtered ? "#a3a3a3" : "#171717"} strokeWidth={1.5} strokeDasharray="5 4">
            <Label value={`План ${name} · ${rub(clientPlan)}`} position="insideTopRight" offset={6} fontSize={11} />
          </ReferenceLine>}
          {clientPlan !== null && intersection !== null && <ReferenceLine segment={[{ x: intersection, y: low }, { x: intersection, y: clientPlan }]}
            stroke="#737373" strokeDasharray="4 4" />}
          <Line dataKey="paid" type="linear" stroke="#2563eb" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
          <Line dataKey="projection" type="linear" stroke="#9ca3af" strokeWidth={2} dot={false} isAnimationActive={false}>
            <LabelList dataKey="finalLabel" position="top" offset={9} className="fill-neutral-600 text-[11px]" />
          </Line>
        </LineChart>
      </ResponsiveContainer>
    </div>
  </CollapsibleSection>;
}
