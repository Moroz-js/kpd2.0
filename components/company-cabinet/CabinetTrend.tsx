"use client";

import { CartesianGrid, Label, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CollapsibleSection } from "@/components/ui-custom/CollapsibleSection";
import { buildCabinetTrend, CABINET_MONTHS, type CabinetMonth } from "@/lib/company-cabinet";
import { cabinetMoney } from "./ui";
import { formatMoneyWhole, monthLabel } from "@/lib/format";

export function CabinetTrend({ staff, filtered, pastMonths, months, clientPlan }: {
  staff: boolean; filtered: boolean; pastMonths: number; months: CabinetMonth[]; clientPlan: number | null;
}) {
  const data = buildCabinetTrend(months, pastMonths);
  const { rub } = cabinetMoney(staff);
  const values = [clientPlan ?? 0, ...data.map((point) => point.paid ?? point.projection ?? 0)];
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const planColor = filtered ? "#a3a3a3" : "#737373";
  return <CollapsibleSection sectionId="company-cabinet-chart" title="График накопленного итога">
    <div className="h-64 w-full min-w-0" aria-label="График накопленного итога">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 0, height: 256 }}>
        <LineChart data={data} margin={{ top: 16, right: 16, bottom: 2, left: 4 }}>
          <CartesianGrid stroke="#e5e5e5" vertical={false} />
          <XAxis dataKey="month" type="number" ticks={CABINET_MONTHS} domain={[1, 12]} tickFormatter={monthLabel} tick={{ fontSize: 11 }} />
          <YAxis width={82} domain={[low, high + (high - low || 1) * 0.13]} tickFormatter={formatMoneyWhole} tick={{ fontSize: 10 }} />
          <Tooltip content={({ active, payload, label }) => {
            const value = payload?.[0]?.value;
            return !active || typeof value !== "number" ? null : (
              <div className="rounded-md border bg-white px-2 py-1 text-xs shadow-sm">{monthLabel(Number(label))} · {rub(value)}</div>
            );
          }} />
          {clientPlan !== null && <ReferenceLine y={clientPlan} stroke={planColor} strokeDasharray="5 4">
            <Label value={`План на год ${rub(clientPlan)}`} position="insideBottomRight" offset={5} fontSize={11} fill={planColor} />
          </ReferenceLine>}
          {pastMonths < 12 && <Line dataKey="projection" type="linear" stroke="#a3a3a3" strokeWidth={2} dot={{ r: 3, fill: "#a3a3a3" }} isAnimationActive={false} />}
          {pastMonths > 0 && <Line dataKey="paid" type="linear" stroke="#2563eb" strokeWidth={2} dot={{ r: 3, fill: "#2563eb" }} isAnimationActive={false} />}
        </LineChart>
      </ResponsiveContainer>
    </div>
  </CollapsibleSection>;
}
