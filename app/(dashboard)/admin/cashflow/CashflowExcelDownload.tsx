"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { rangeToQuery, type CashflowRange } from "@/lib/cashflow-range";

async function fetchWorkbook(source: string, rangeQuery: string) {
  const response = await fetch(`/api/cashflow/export?${rangeQuery}&source=${encodeURIComponent(source)}`);
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.error ?? "Не удалось сформировать Excel");
  }
  const encoded = response.headers.get("Content-Disposition")?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  return { blob: await response.blob(), filename: encoded ? decodeURIComponent(encoded) : "Кэшфлоу_и_ДП.xlsx" };
}

function downloadWorkbook({ blob, filename }: Awaited<ReturnType<typeof fetchWorkbook>>) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function CashflowExcelDownload({ sourceA, sourceB, range, disabled }: {
  sourceA: string;
  sourceB: string;
  range: CashflowRange;
  disabled?: boolean;
}) {
  const [loading, setLoading] = useState(false);

  async function handleDownload() {
    setLoading(true);
    try {
      const query = rangeToQuery(range);
      const sources = [...new Set([sourceA, sourceB])];
      const files = await Promise.all(sources.map((source) => fetchWorkbook(source, query)));
      files.forEach(downloadWorkbook);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Не удалось скачать Excel");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button type="button" size="sm" variant="outline" className="h-8 text-xs"
      onClick={handleDownload} disabled={loading || disabled} aria-busy={loading}>
      {loading ? <Loader2 className="animate-spin" /> : <Download />}
      {loading ? "Формируется…" : "Скачать Excel"}
    </Button>
  );
}
