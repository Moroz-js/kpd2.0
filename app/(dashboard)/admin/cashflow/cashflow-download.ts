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

export async function prepareCashflowDownload(sourceA: string, sourceB: string, range: CashflowRange) {
  const query = rangeToQuery(range);
  if (sourceA === sourceB) return fetchWorkbook(sourceA, query);

  // A single download keeps browsers from blocking the second workbook.
  const [fileA, fileB, { default: JSZip }] = await Promise.all([
    fetchWorkbook(sourceA, query),
    fetchWorkbook(sourceB, query),
    import("jszip"),
  ]);
  const zip = new JSZip();
  const duplicateFilename = fileA.filename === fileB.filename;
  zip.file(duplicateFilename ? fileA.filename.replace(/\.xlsx$/i, "_A.xlsx") : fileA.filename, fileA.blob.arrayBuffer());
  zip.file(duplicateFilename ? fileB.filename.replace(/\.xlsx$/i, "_B.xlsx") : fileB.filename, fileB.blob.arrayBuffer());
  return {
    blob: await zip.generateAsync({ type: "blob", mimeType: "application/zip" }),
    filename: "Кэшфлоу_и_ДП.zip",
  };
}
