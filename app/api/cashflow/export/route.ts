import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { MAX_CASHFLOW_RANGE_MONTHS, parseCashflowRange, rangeMonths } from "@/lib/cashflow-range";
import { moscowDateKey } from "@/lib/iso-weeks";
import { isAdmin } from "@/lib/permissions";
import { buildCashflowComparisonExport } from "@/lib/services/cashflow-comparison-export";
import { resolveDataSource, SnapshotSourceError } from "@/lib/snapshots/data-source";
import { SECTION_MODELS } from "@/lib/snapshots/schema";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const params = req.nextUrl.searchParams;
  const sourceId = params.get("source");
  if (!sourceId || !/^[a-zA-Z0-9_-]{1,128}$/.test(sourceId)) {
    return NextResponse.json({ error: "Укажите источник выгрузки" }, { status: 400 });
  }
  const now = new Date();
  try {
    const source = await resolveDataSource(sourceId);
    const asOf = source.metadata?.cutoffAt ?? now;
    const businessDate = source.metadata?.businessDate.toISOString().slice(0, 10) ?? moscowDateKey(asOf);
    const range = parseCashflowRange(params.get("from"), params.get("to"), new Date(`${businessDate}T12:00:00`));
    if (rangeMonths(range) > MAX_CASHFLOW_RANGE_MONTHS) {
      return NextResponse.json({ error: "Период не может быть длиннее 60 месяцев" }, { status: 400 });
    }

    const tables = await source.load([...SECTION_MODELS.cashflow, "WorkType"]);
    const { buffer, filename } = await buildCashflowComparisonExport(tables, range, asOf, source.metadata?.businessDate);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="cashflow-projects.xlsx"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (error instanceof SnapshotSourceError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    throw error;
  }
}
