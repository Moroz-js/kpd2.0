import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { resolveDataSource, SnapshotSourceError } from "@/lib/snapshots/data-source";
import { SECTION_MODELS } from "@/lib/snapshots/schema";
import { MAX_CASHFLOW_RANGE_MONTHS, parseCashflowRange, rangeMonths, type CashflowRange } from "@/lib/cashflow-range";
import { buildCashflowChartData } from "@/lib/services/cashflow-chart";

export const dynamic = "force-dynamic";

async function buildSeries(sourceId: string, range: CashflowRange, now: Date, withComparison: boolean) {
  const source = await resolveDataSource(sourceId);
  const tables = await source.load(SECTION_MODELS.cashflow);
  const asOf = source.metadata?.cutoffAt ?? now;
  return {
    source: source.metadata ?? { id: "live", businessDate: null, cutoffAt: asOf },
    data: buildCashflowChartData(tables, range, asOf, withComparison),
  };
}

export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isAdmin(user)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const range = parseCashflowRange(
    req.nextUrl.searchParams.get("from"),
    req.nextUrl.searchParams.get("to")
  );
  if (rangeMonths(range) > MAX_CASHFLOW_RANGE_MONTHS) {
    return NextResponse.json({ error: "Период слишком длинный" }, { status: 400 });
  }
  const sourceA = req.nextUrl.searchParams.get("sourceA") ?? req.nextUrl.searchParams.get("source") ?? "live";
  const sourceB = req.nextUrl.searchParams.get("sourceB");
  const now = new Date();

  try {
    const left = buildSeries(sourceA, range, now, sourceB !== null);
    const [seriesA, seriesB] = await Promise.all([
      left,
      sourceB === sourceA ? left : sourceB ? buildSeries(sourceB, range, now, true) : null,
    ]);
    return NextResponse.json({ range, seriesA, seriesB });
  } catch (error) {
    if (error instanceof SnapshotSourceError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    throw error;
  }
}
