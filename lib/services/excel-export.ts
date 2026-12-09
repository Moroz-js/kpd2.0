/**
 * Экспорт актуального кэшфлоу в Excel: числа с того же расчёта, что /api/cashflow.
 * По листу на год, без формул и без шаблона сметы.
 */

import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { cashflowMonthGroups } from "@/lib/cashflow-range";
import type { buildProjectDashboard } from "@/lib/project-dashboard";
import {
  buildCashflowYears,
  listCashflowExportYears,
  loadCashflowTables,
  type CashflowProjectRow,
  type CashflowRangeData,
  type CashflowYearData,
} from "@/lib/services/cashflow";

const MONEY = "#,##0";
const HEADER_FILL: ExcelJS.FillPattern = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF5F5F5" } };
const SECTION_FILL: ExcelJS.FillPattern = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEEEEE" } };
const CURRENT_FILL: ExcelJS.FillPattern = { type: "pattern", pattern: "solid", fgColor: { argb: "FFDBEAFE" } };
const THIN: Partial<ExcelJS.Border> = { style: "thin", color: { argb: "FFE5E5E5" } };
const BORDERS: Partial<ExcelJS.Borders> = { top: THIN, left: THIN, bottom: THIN, right: THIN };

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

function monthGroups(weeks: CashflowYearData["weeks"]): { label: string; count: number }[] {
  const groups: { label: string; count: number }[] = [];
  for (const week of weeks) {
    const last = groups[groups.length - 1];
    if (last?.label === week.monthName) last.count += 1;
    else groups.push({ label: week.monthName, count: 1 });
  }
  return groups;
}

function styleLabel(cell: ExcelJS.Cell, opts?: { italic?: boolean; bold?: boolean; muted?: boolean; align?: ExcelJS.Alignment["horizontal"] }) {
  cell.font = {
    name: "Calibri",
    size: 10,
    italic: opts?.italic ?? false,
    bold: opts?.bold ?? false,
    color: { argb: opts?.muted ? "FF737373" : "FF171717" },
  };
  cell.alignment = { vertical: "middle", horizontal: opts?.align ?? "left", indent: 1 };
  cell.border = BORDERS;
}

function styleMoney(
  cell: ExcelJS.Cell,
  value: number | null,
  opts?: { bold?: boolean; muted?: boolean; danger?: boolean; current?: boolean; format?: string }
) {
  if (value === null) {
    cell.value = null;
  } else {
    cell.value = opts?.format ? value : Math.round(value);
    cell.numFmt = opts?.format ?? MONEY;
  }
  cell.font = {
    name: "Calibri",
    size: 10,
    bold: opts?.bold ?? false,
    color: { argb: opts?.danger ? "FFDC2626" : opts?.muted ? "FF737373" : "FF171717" },
  };
  cell.alignment = { vertical: "middle", horizontal: "right" };
  cell.border = BORDERS;
  if (opts?.current) cell.fill = CURRENT_FILL;
}

function writeWeekValues(
  row: ExcelJS.Row,
  values: (number | null)[],
  currentWeek: number | null,
  opts?: { bold?: boolean; muted?: boolean; dangerZero?: boolean; format?: string }
) {
  values.forEach((value, index) => {
    const cell = row.getCell(index + 3);
    const danger = opts?.dangerZero && value !== null && Math.round(value) !== 0;
    styleMoney(cell, value, {
      bold: opts?.bold,
      muted: opts?.muted,
      danger,
      current: currentWeek === index + 1,
      format: opts?.format,
    });
  });
}

function styleHeader(row: ExcelJS.Row, currentColumn: number | null, wrapText = false) {
  row.height = wrapText ? 28 : 18;
  row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    cell.fill = colNumber === currentColumn ? CURRENT_FILL : HEADER_FILL;
    cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF525252" } };
    cell.alignment = { vertical: "middle", horizontal: colNumber === 1 ? "left" : "center", wrapText };
    cell.border = BORDERS;
  });
}

function addSectionRow(sheet: ExcelJS.Worksheet, title: string, weekCount: number) {
  const row = sheet.addRow([title, null, ...Array.from({ length: weekCount }, () => null)]);
  row.height = 18;
  const titleCell = row.getCell(1);
  titleCell.value = title;
  titleCell.fill = SECTION_FILL;
  titleCell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF171717" } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  titleCell.border = BORDERS;
  for (let col = 2; col <= weekCount + 2; col += 1) {
    const cell = row.getCell(col);
    cell.fill = SECTION_FILL;
    cell.border = BORDERS;
  }
}

type MetricStyle = { total?: number | null; italic?: boolean; dangerZero?: boolean; format?: string };

function addMetricRow(
  sheet: ExcelJS.Worksheet,
  label: string,
  values: (number | null)[],
  currentWeek: number | null,
  opts?: MetricStyle,
) {
  const row = sheet.addRow([label, opts?.total ?? null, ...values]);
  styleLabel(row.getCell(1), { italic: opts?.italic ?? true, muted: true, align: "right" });
  styleMoney(row.getCell(2), opts?.total === undefined ? sum(values.map((value) => value ?? 0)) : opts.total, opts);
  writeWeekValues(row, values, currentWeek, opts);
}

function addProjectRows(
  sheet: ExcelJS.Worksheet,
  title: string,
  projects: CashflowProjectRow[],
  pick: (project: CashflowProjectRow) => number[],
  weekCount: number,
  currentWeek: number | null,
  format?: string,
) {
  addSectionRow(sheet, title, weekCount);
  writeProjectRows(sheet, projects, pick, weekCount, currentWeek, format);
}

function writeProjectRows(
  sheet: ExcelJS.Worksheet,
  projects: (CashflowProjectRow & { archived?: boolean })[],
  pick: (project: CashflowProjectRow) => number[],
  weekCount: number,
  currentWeek: number | null,
  format?: string,
) {
  if (projects.length === 0) {
    const empty = sheet.addRow(["Нет данных", null, ...Array.from({ length: weekCount }, () => null)]);
    styleLabel(empty.getCell(1), { muted: true });
    return;
  }
  for (const project of projects) {
    const values = pick(project);
    const muted = project.type !== "client";
    const total = sum(values);
    const row = sheet.addRow([project.archived ? `${project.name} (архивный)` : project.name, total, ...values]);
    styleLabel(row.getCell(1), { muted });
    styleMoney(row.getCell(2), total, { bold: true, muted, format, danger: project.archived && total !== 0 });
    writeWeekValues(row, values, currentWeek, { muted, format, dangerZero: project.archived });
  }
}

function writeCashflowSheet(workbook: ExcelJS.Workbook, name: string, data: CashflowYearData | CashflowRangeData) {
  const sheet = workbook.addWorksheet(name, {
    views: [{ state: "frozen", xSplit: 2, ySplit: 2, activeCell: "C3" }],
  });
  const weeks = data.weeks;
  const currentWeek = weeks.findIndex((week) =>
    (week.year ?? ("year" in data ? data.year : null)) === data.currentWeekYear && week.week === data.currentWeek
  ) + 1 || null;
  const format = "year" in data ? undefined : MONEY;

  sheet.columns = [
    { width: 42 },
    { width: 12 },
    ...weeks.map(() => ({ width: 9 })),
  ];

  const monthRow = sheet.addRow(["Показатель / Проект", "Итого"]);
  const weekRow = sheet.addRow(["Неделя", ""]);
  let col = 3;
  const groups = "year" in data ? monthGroups(data.weeks) : cashflowMonthGroups(data.weeks);
  for (const group of groups) {
    if (group.count > 1) sheet.mergeCells(monthRow.number, col, monthRow.number, col + group.count - 1);
    monthRow.getCell(col).value = group.label;
    col += group.count;
  }
  weeks.forEach((week, index) => {
    weekRow.getCell(index + 3).value = week.year === undefined ? week.week : `${week.week}\n${week.year}`;
  });
  const currentColumn = currentWeek === null ? null : currentWeek + 2;
  styleHeader(monthRow, currentColumn);
  styleHeader(weekRow, currentColumn, !("year" in data));

  const addSummary = (label: string, values: (number | null)[], opts?: MetricStyle) =>
    addMetricRow(sheet, label, values, currentWeek, { ...opts, format });
  addSectionRow(sheet, "Сводка", weeks.length);
  addSummary("Баланс на начало", data.summary.balanceStart, {
    total: "year" in data ? data.openingBalance : data.summary.balanceStart[0] ?? 0,
    italic: true,
  });
  addSummary("Приход (факт)", data.summary.incomeFact);
  addSummary("Приход (план)", data.summary.incomePlanOnly);
  addSummary("Приход (план+факт)", data.summary.incomePlanFact);
  addSummary("Расход (план-факт) из ДП", data.summary.expensePlanDP);
  addSummary("Баланс (сметы/ДП)", data.summary.balanceEndDP);
  addSummary("Баланс руками", data.summary.manualBalance, { total: null });
  addSummary("Баланс на счетах", data.balanceInAccounts, {
    total: data.balanceInAccounts.reduce<number | null>((total, value) => {
      if (value === null) return total;
      return (total ?? 0) + value;
    }, null),
  });
  addSummary("Несхождение", data.discrepancy, {
    dangerZero: true,
    total: data.discrepancy.reduce<number | null>((total, value) => {
      if (value === null) return total;
      return (total ?? 0) + value;
    }, null),
  });
  addSummary("Оплачено из смет", data.summary.paidFromBudget);
  addSummary("Неоплачено из смет", data.summary.unpaidFromBudget);
  addSummary("Несхождение план и факт в ДП", data.discrepancyDPFact, { dangerZero: true });
  addSummary("Проектные расходы", data.aggregates.projectExpenses);
  addSummary("Непроектные расходы", data.aggregates.nonProjectExpenses);

  const unallocated = data.aggregates.unallocatedCommonExpenses;
  if (unallocated?.some(Boolean)) addSummary("Общепроектные (не распределены)", unallocated);
  const allProjects = [...data.externalProjects, ...data.internalProjects];
  const common = data.commonExpenseProjects ?? [];
  for (const [key, label] of [["plan", "План расходов из дашбордов проектов"], ["iw", "План-факт расходов из работ"]] as const) {
    addSectionRow(sheet, label, weeks.length);
    if (allProjects.length || !common.length) writeProjectRows(sheet, allProjects, (project) => project[key], weeks.length, currentWeek, format);
    if (common.length) {
      const someUnallocated = common.some((source) => source[key].some((amount, i) => amount && !data.commonExpenseWindows?.[i]));
      addSectionRow(sheet, someUnallocated ? "Общепроектные: распределённые суммы исключены из итогов" :
        "Не входят в итоги — учтены через распределённые доли в проектах", weeks.length);
      writeProjectRows(sheet, common, (project) => project[key], weeks.length, currentWeek, format);
    }
  }
  addProjectRows(sheet, "План доходов", [...allProjects, ...common.filter((project) => !project.archived || project.charges.some(Boolean))],
    (project) => project.charges, weeks.length, currentWeek, format);

  sheet.getColumn(1).width = 42;
  sheet.getColumn(2).width = 12;
  weeks.forEach((_, index) => {
    sheet.getColumn(index + 3).width = 9;
  });
  sheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

export async function buildCashflowWorkbook(years: CashflowYearData[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "КПД";
  workbook.created = new Date();
  for (const year of years) writeCashflowSheet(workbook, String(year.year), year);
  const raw = await workbook.xlsx.writeBuffer();
  return Buffer.from(raw);
}

export type ProjectWorkbookSheet = {
  id: string;
  name: string;
  openingBalance: number;
  dashboard: ReturnType<typeof buildProjectDashboard>;
};

function uniqueSheetName(name: string, used: Set<string>) {
  const base = name.replace(/[\\/*?:[\]]/g, " ").trim().replace(/^'+|'+$/g, "").trim() || "Проект";
  for (let n = 1; ; n += 1) {
    const suffix = n === 1 ? "" : ` ${n}`;
    const stem = base.slice(0, 31 - suffix.length).replace(/[\uD800-\uDBFF]$/, "").trimEnd().replace(/'+$/, "");
    const candidate = `${stem}${suffix}`;
    const key = candidate.toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      return candidate;
    }
  }
}

function writeProjectSheet(sheet: ExcelJS.Worksheet, project: ProjectWorkbookSheet, caption: string) {
  const { weeks, summary, workTypes, planLines, commonExpenses, firstEditableWeek } = project.dashboard;
  sheet.columns = [{ width: 42 }, { width: 12 }, ...weeks.map(() => ({ width: 9 }))];
  sheet.addRow([project.name]);
  sheet.addRow([caption]);
  sheet.mergeCells(1, 1, 1, weeks.length + 2);
  sheet.mergeCells(2, 1, 2, weeks.length + 2);
  styleLabel(sheet.getCell("A1"), { bold: true });
  styleLabel(sheet.getCell("A2"), { muted: true });
  const months = sheet.addRow([null, null, ...weeks.map((week) => week.monthName)]);
  const weekRow = sheet.addRow(["Показатель / Статья", "Итого", ...weeks.map((week) => week.week)]);
  const currentColumn = firstEditableWeek === null ? null : firstEditableWeek + 2;
  styleHeader(months, currentColumn);
  styleHeader(weekRow, currentColumn);

  const addRow = (label: string, values: number[], opts?: MetricStyle) =>
    addMetricRow(sheet, label, values, firstEditableWeek, { format: MONEY, ...opts });
  function addCommonExpenses(key: "estimate" | "plan") {
    const lines = commonExpenses.filter((source) => !source.archived || source[key].some(Boolean));
    if (!lines.length) return;
    addRow("Общепроектные расходы", weeks.map((_, i) => sum(lines.map((source) => source[key][i]))));
    for (const source of lines) {
      addRow(source.archived ? `${source.shortName} (архивный)` : source.shortName, source[key],
        { italic: false, dangerZero: source.archived });
    }
  }
  addSectionRow(sheet, "Сводка", weeks.length);
  addRow("Кэшфлоу (нараст.)", summary.cashflow, { total: project.openingBalance });
  addRow("Доход, факт+план", summary.incomePlanFact);
  addRow("Доход, факт", summary.incomeFact);
  addRow("Доход, план", summary.incomePlan);
  addRow("Доход накоп. итогом", summary.incomeCumulative, { total: null });
  addRow("Маржа в моменте %", summary.marginPct, { total: null, format: "0%" });
  addRow("Расходы (факт+долг+план)", summary.expenses);

  addSectionRow(sheet, "Расходы из смет по статьям", weeks.length);
  addRow("Итого по статьям", summary.expenses);
  for (const article of [...workTypes].sort((a, b) => a.name.localeCompare(b.name, "ru"))) {
    addRow(article.name, article.weeks, { italic: false });
  }
  addCommonExpenses("estimate");

  addSectionRow(sheet, "План-фикс расходов по статьям", weeks.length);
  addRow("Итого по статьям", summary.expensePlan);
  const articles = new Map<string, { name: string; totals: number[] }>();
  for (const line of planLines) {
    let article = articles.get(line.workTypeId);
    if (!article) {
      article = { name: line.workTypeName, totals: weeks.map(() => 0) };
      articles.set(line.workTypeId, article);
    }
    line.weeks.forEach((value, i) => { article.totals[i] += Number(value ?? 0); });
  }
  for (const article of [...articles.values()].sort((a, b) => a.name.localeCompare(b.name, "ru"))) {
    addRow(article.name, article.totals, { italic: false });
  }
  addCommonExpenses("plan");
}

export async function buildCashflowComparisonWorkbook(
  cashflow: CashflowRangeData,
  projects: ProjectWorkbookSheet[],
  dateLabel: string,
  cutoffLabel: string,
  asOf: Date,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "КПД";
  workbook.created = asOf;
  const name = `Кэшфлоу ${dateLabel}`;
  writeCashflowSheet(workbook, name, cashflow);
  const used = new Set([name.toLowerCase(), "history"]);
  for (const project of [...projects].sort((a, b) => a.name.localeCompare(b.name, "ru") || a.id.localeCompare(b.id))) {
    const sheet = workbook.addWorksheet(uniqueSheetName(project.name, used), {
      views: [{ state: "frozen", xSplit: 2, ySplit: 4, activeCell: "C5" }],
    });
    writeProjectSheet(sheet, project, `ДП по состоянию на ${dateLabel} · ${cutoffLabel} МСК`);
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export async function buildExportWorkbook(): Promise<Buffer> {
  const tables = await loadCashflowTables(prisma);
  const now = new Date();
  const years = listCashflowExportYears(tables, now);
  const data = buildCashflowYears(tables, years, now);
  return buildCashflowWorkbook(years.map((year) => data.get(year)!));
}
