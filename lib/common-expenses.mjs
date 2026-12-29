import { cashflowCurrentWeek, cashflowPaymentWeek, cashflowWeekFromIndex, cashflowWeekIndex, weeksInYear } from "./cashflow-weeks.mjs";

/** @typedef {{id: string, name: string, shortName: string, archived: boolean}} CommonExpenseSource */
/** @typedef {{year: number, week: number}} Week */
/** @typedef {{start: Week, end: Week, total: number, projects: {id: string, name: string, count: number}[]}} CommonExpenseWindow */
/** @typedef {{iw: number, iwPaid: number, plan: number}} Expenses */
/** @typedef {CommonExpenseSource & {estimate: number[], paid: number[], plan: number[]}} DashboardCommonExpense */

export const COMPANY_COMMON_EXPENSE_LABEL = "Общепроектные расходы (входят в итоги)";
export const PROJECT_COMMON_EXPENSE_LABEL = "Общепроектные расходы (не входят в итоги проекта)";

const normalize = (value) => typeof value === "string" ? value.trim().toLowerCase() : "";

/** Classify by client fields, never by fragments of a project's display name. */
export function isCommonExpenseClient({ company, department }) {
  return normalize(company) === "кпд" && normalize(department) === "общепроектные расходы";
}

export function cashflowProjectCatalog(projects, clients, executors) {
  const sourceClients = new Set(clients.filter(isCommonExpenseClient).map(({ id }) => id));
  /** @type {CommonExpenseSource[]} */
  const commonExpenseSources = projects.flatMap((project) => sourceClients.has(project.clientId) ? [{
    id: project.id, name: project.name, shortName: project.shortName || project.name, archived: project.status !== "active",
  }] : []);
  return {
    activeProjects: projects.filter(({ status }) => status === "active"),
    commonExpenseSources,
    orbitExecutorIds: executors.filter(({ companyStatus }) => typeof companyStatus === "string" &&
      companyStatus.split(",").some((status) => status.trim() === "orbit")).map(({ id }) => id),
  };
}

/**
 * Split in kopecks using largest remainders, preserving the amount even with legacy sub-kopeck data.
 * @param {number} amount
 * @param {CommonExpenseWindow|null} window
 */
export function splitCommonExpense(amount, window) {
  if (!window || !amount) return [];
  const sign = Math.sign(amount);
  const cents = Math.round(Math.abs(amount) * 100);
  const parts = window.projects.map((project) => {
    const value = cents * project.count / window.total;
    const whole = Math.floor(value);
    return { project, whole, remainder: value - whole };
  }).sort((a, b) => b.remainder - a.remainder || a.project.id.localeCompare(b.project.id));
  const extra = cents - parts.reduce((total, part) => total + part.whole, 0);
  const subCent = amount - sign * cents / 100;
  return parts.map(({ project, whole }, i) => ({ ...project,
    amount: sign * (whole + (i < extra ? 1 : 0)) / 100 + (i === 0 ? subCent : 0),
  }));
}

/** @param {Pick<import('./services/cashflow').CashflowTables, 'activeProjects'|'commonExpenseSources'|'orbitExecutorIds'|'works'|'otherExpenses'|'planLines'>} tables */
export function buildCommonExpenseAllocation(tables, asOf) {
  const sources = tables.commonExpenseSources ?? [];
  const sourceIds = new Set(sources.map(({ id }) => id));
  const recipients = new Map(tables.activeProjects.filter(({ id, type }) => type === "client" && !sourceIds.has(id))
    .map(({ id, name }) => [id, name]));
  const orbit = new Set(tables.orbitExecutorIds ?? []);
  const { year, week } = cashflowCurrentWeek(asOf);
  const today = cashflowWeekIndex(year, week);
  /** @type {Map<number, Map<string, Set<string>>>} */
  const activity = new Map();
  /** @type {Map<number, Map<string, Expenses>>} */
  const costs = new Map();

  function recordActivity(index, projectId, executorId) {
    if (!recipients.has(projectId) || !orbit.has(executorId)) return;
    if (!activity.has(index)) activity.set(index, new Map());
    const projects = activity.get(index);
    if (!projects.has(projectId)) projects.set(projectId, new Set());
    projects.get(projectId).add(executorId);
  }

  function costAt(index, projectId) {
    if (!costs.has(index)) costs.set(index, new Map());
    const projects = costs.get(index);
    if (!projects.has(projectId)) projects.set(projectId, { iw: 0, iwPaid: 0, plan: 0 });
    return projects.get(projectId);
  }

  if (sources.length > 0) {
    // «Выставленные работы» is the union of personal estimates and other expenses.
    for (const rows of [tables.works, tables.otherExpenses]) {
      for (const row of rows) {
        if (!sourceIds.has(row.projectId) && (!recipients.has(row.projectId) || !orbit.has(row.executorId))) continue;
        const point = cashflowPaymentWeek(row.paidAt, row.plannedPayAt);
        if (!point) continue;
        const index = cashflowWeekIndex(point.year, point.week);
        if (index < today) recordActivity(index, row.projectId, row.executorId);
        if (sourceIds.has(row.projectId)) {
          const cost = costAt(index, row.projectId);
          cost.iw += row.amount;
          if (row.workStatus === "paid") cost.iwPaid += row.amount;
          if (index < today) cost.plan += row.amount; // KD-403: ДП takes past plan from estimates.
        }
      }
    }
    for (const row of tables.planLines) {
      if (!row.amount || row.week < 1 || row.week > weeksInYear(row.year)) continue;
      const index = cashflowWeekIndex(row.year, row.week);
      if (index < today) continue;
      recordActivity(index, row.projectId, row.executorId);
      if (sourceIds.has(row.projectId)) costAt(index, row.projectId).plan += row.amount;
    }
  }

  const activeWeeks = [...activity.keys()].sort((a, b) => a - b);
  /** @returns {CommonExpenseWindow|null} */
  function windowAt(index) {
    let lo = 0, hi = activeWeeks.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (activeWeeks[mid] <= index) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return null;
    // If the last activity is outside the target six weeks, its final eligible window is the fallback.
    const end = Math.min(index, activeWeeks[lo - 1] + 5);
    const start = end - 5;
    /** @type {Map<string, Set<string>>} */
    const included = new Map();
    for (let i = start; i <= end; i++) {
      for (const [id, people] of activity.get(i) ?? []) {
        if (!included.has(id)) included.set(id, new Set());
        for (const person of people) included.get(id).add(person);
      }
    }
    const projects = [...included].map(([id, people]) => ({ id, name: recipients.get(id), count: people.size }));
    return { start: cashflowWeekFromIndex(start), end: cashflowWeekFromIndex(end), projects,
      total: projects.reduce((sum, project) => sum + project.count, 0) };
  }

  /** @type {Map<number, ReturnType<typeof calculateWeek>>} */
  const cache = new Map();
  function calculateWeek(index) {
    const weekCosts = costs.get(index);
    const window = weekCosts ? windowAt(index) : null;
    const distributions = [...(weekCosts ?? [])].map(([id, amounts]) => {
      /** @type {Map<string, Expenses>} */
      const shares = new Map();
      for (const key of /** @type {(keyof Expenses)[]} */ (["iw", "iwPaid", "plan"])) {
        for (const part of splitCommonExpense(amounts[key], window)) {
          if (!part.amount) continue;
          if (!shares.has(part.id)) shares.set(part.id, { iw: 0, iwPaid: 0, plan: 0 });
          shares.get(part.id)[key] = part.amount;
        }
      }
      return { id, amounts, shares };
    });
    return { window, distributions };
  }

  return {
    sources, recipients,
    getWeek(year, week) {
      const index = cashflowWeekIndex(year, week);
      const cached = cache.get(index);
      if (cached) return cached;
      const result = calculateWeek(index);
      cache.set(index, result);
      return result;
    },
  };
}

/** @returns {DashboardCommonExpense[]} */
export function projectCommonExpenseRows(allocation, id, year) {
  if (!allocation.recipients.has(id) || allocation.sources.length === 0) return [];
  const count = weeksInYear(year);
  const rows = new Map(allocation.sources.map((source) => [source.id, {
    ...source, estimate: new Array(count).fill(0), paid: new Array(count).fill(0), plan: new Array(count).fill(0),
  }]));
  for (let week = 1; week <= count; week++) {
    for (const { id: sourceId, shares } of allocation.getWeek(year, week).distributions) {
      const row = rows.get(sourceId);
      const share = shares.get(id);
      if (!share) continue;
      row.estimate[week - 1] = share.iw;
      row.paid[week - 1] = share.iwPaid;
      row.plan[week - 1] = share.plan;
    }
  }
  return [...rows.values()].filter((row) => !row.archived || row.estimate.some(Boolean) || row.plan.some(Boolean))
    .sort((a, b) => Number(a.archived) - Number(b.archived) || a.shortName.localeCompare(b.shortName, "ru"));
}
