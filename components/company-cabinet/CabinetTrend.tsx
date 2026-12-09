"use client";

import { CartesianGrid, Label, LabelList, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CollapsibleSection } from "@/components/ui-custom/CollapsibleSection";
import { buildCabinetTrend, CABINET_MONTHS, type CabinetMonth } from "@/lib/company-cabinet";
import { formatMoneyWhole, formatMoneyRub, monthLabel } from "@/lib/format";

export function CabinetTrend({ name, months, actualMonths, clientPlan }: {
  name: string; months: CabinetMonth[]; actualMonths: number; clientPlan: number | null;
}) {
  const { points, intersection, finalAmount } = buildCabinetTrend(months, actualMonths, clientPlan);
  const data = points.map((point) => ({ ...point, finalLabel: point.month === 12 && point.projection !== null ? formatMoneyRub(finalAmount) : null }));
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
              <div className="rounded-md border bg-white px-2 py-1 text-xs shadow-sm">{formatMoneyRub(value)}</div>
            );
          }} />
          {clientPlan !== null && <ReferenceLine segment={[{ x: 7, y: clientPlan }, { x: 12, y: clientPlan }]} stroke="#171717" strokeWidth={1.5}>
            <Label value={`План ${name}`} position="insideTopLeft" offset={6} fontSize={11} />
            <Label value={formatMoneyRub(clientPlan)} position="insideTopRight" offset={6} fontSize={11} />
          </ReferenceLine>}
          {clientPlan !== null && intersection !== null && <ReferenceLine segment={[{ x: intersection, y: low }, { x: intersection, y: clientPlan }]}
            stroke="#737373" strokeDasharray="4 4" />}
          <Line dataKey="paid" type="linear" stroke="#2563eb" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
          <Line dataKey="projection" type="linear" stroke="#9ca3af" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false}>
            <LabelList dataKey="finalLabel" position="top" offset={9} className="fill-neutral-600 text-[11px]" />
          </Line>
        </LineChart>
      </ResponsiveContainer>
    </div>
  </CollapsibleSection>;
}
