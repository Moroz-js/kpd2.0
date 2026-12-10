"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { CashflowRange } from "@/lib/cashflow-range";
import { prepareCashflowDownload } from "./cashflow-download";

function downloadFile({ blob, filename }: Awaited<ReturnType<typeof prepareCashflowDownload>>) {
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
      downloadFile(await prepareCashflowDownload(sourceA, sourceB, range));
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
      {loading ? "Формируется…" : sourceA === sourceB ? "Скачать Excel" : "Скачать Excel (ZIP)"}
    </Button>
  );
}
