// Pure calculation shared by the Next server and the standalone Node snapshot worker.
import { buildCommonExpenseAllocation } from "./common-expenses.mjs";
import { cashflowCurrentWeek, cashflowPaymentWeek, weeksInYear } from "./cashflow-weeks.mjs";

/** @param {import('./cashflow-balance').CashflowBalanceInput} input */
export function calculateCashflowBalances({ openingBalance, openingBudget = openingBalance, income, expenseDP, expenseBudget, manualBalance }) {
  if ([expenseDP, expenseBudget, manualBalance].some((values) => values.length !== income.length)) {
    throw new Error("Массивы кэшфлоу должны иметь одинаковую длину");
  }
  const balanceStartDP = [], balanceEndDP = [], balanceEndBudget = [];
  let dp = openingBalance, budget = openingBudget;
  for (let i = 0; i < income.length; i++) {
    balanceStartDP.push(dp);
    dp = dp + income[i] - expenseDP[i];
    budget = budget + income[i] - expenseBudget[i];
    balanceEndDP.push(dp);
    balanceEndBudget.push(budget);
    dp = manualBalance[i] ?? dp; // Override the following week's opening, not this week's closing.
  }
  return { balanceStartDP, balanceEndDP, balanceEndBudget };
}

const zeroes = (length) => Array.from({ length }, () => 0);
function projectFlows(count) {
  return { charges: zeroes(count), iw: zeroes(count), iwPaid: zeroes(count), plan: zeroes(count) };
}
function newYear(year) {
  const count = weeksInYear(year);
  return {
    byType: new Map(),
    count, ...projectFlows(count), chargesPaid: zeroes(count), opening: /** @type {number|null} */ (null),
    manual: /** @type {(number|null)[]} */ (Array(count).fill(null)),
    projects: /** @type {Map<string, ReturnType<typeof projectFlows>>} */ (new Map()),
  };
}

/** Index transactions once, before selecting visible weeks or even years. */
function indexYears(tables, comparisonProjects) {
  const years = new Map();
  const activeIds = new Set(tables.activeProjects.map((p) => p.id));
  const planIds = new Set([...activeIds, ...(tables.commonExpenseSources ?? []).map((p) => p.id)]);
  const trackedIds = new Set([...planIds, ...comparisonProjects.map((p) => p.id)]);
  function bucket(year) {
    if (!years.has(year)) years.set(year, newYear(year));
    return years.get(year);
  }
  function add(group, projectId, i, key, amount, workTypeId = null) {
    group[key][i] += amount;
    if (!trackedIds.has(projectId)) return;
    if (!group.projects.has(projectId)) group.projects.set(projectId, projectFlows(group.count));
    group.projects.get(projectId)[key][i] += amount;
    if (!comparisonProjects.length || !amount || (key !== "iw" && key !== "iwPaid" && key !== "plan")) return;
    if (!group.byType.has(projectId)) group.byType.set(projectId, new Map());
    const types = group.byType.get(projectId);
    const id = workTypeId || "unknown";
    if (!types.has(id)) types.set(id, { plan: zeroes(group.count), iw: zeroes(group.count), iwPaid: zeroes(group.count) });
    types.get(id)[key][i] += amount;
  }
  for (const row of tables.charges) {
    if (!activeIds.has(row.order?.projectId)) continue;
    const point = cashflowPaymentWeek(row.paidAt, row.paidPlanAt);
    if (!point) continue;
    const { year, week } = point;
    const group = bucket(year);
    add(group, row.order.projectId, week - 1, "charges", row.amount);
    if (row.status === "paid") group.chargesPaid[week - 1] += row.amount;
  }
  for (const source of [tables.works, tables.otherExpenses]) {
    for (const row of source) {
      const point = cashflowPaymentWeek(row.paidAt, row.plannedPayAt);
      if (!point) continue;
      const { year, week } = point;
      const group = bucket(year);
      add(group, row.projectId, week - 1, "iw", row.amount, row.workTypeId);
      if (row.workStatus === "paid") add(group, row.projectId, week - 1, "iwPaid", row.amount, row.workTypeId);
    }
  }
  for (const { year, week, amount, projectId, workTypeId } of tables.planLines) {
    if (!planIds.has(projectId)) continue;
    const group = bucket(year);
    if (week >= 1 && week <= group.count) add(group, projectId, week - 1, "plan", amount, workTypeId);
  }
  for (const { year, week, amount } of tables.manualBalances) {
    const group = bucket(year);
    if (week >= 1 && week <= group.count) group.manual[week - 1] = amount;
  }
  for (const { year, amount } of tables.openingBalances) bucket(year).opening = amount;
  return years;
}

/**
 * Empty years have no movements: skipping them carries both balances unchanged.
 * Annual overrides anchor both company lines, never an individual project.
 * @param {import('./services/cashflow').CashflowTables} tables
 * @param {number[]|undefined} requested undefined = all data years plus the as-of year
 * @param {Date} now
 * @param {{id: string, name: string, cashflowInitial?: number}[]} comparisonProjects
 * @returns {Map<number, import('./cashflow-balance').CashflowLedgerYear>}
 */
export function buildCashflowLedgers(tables, requested, now = new Date(), comparisonProjects = []) {
  const inputs = indexYears(tables, comparisonProjects);
  const current = cashflowCurrentWeek(now);
  const allocation = buildCommonExpenseAllocation(tables, now);
  const listed = [...tables.activeProjects, ...allocation.sources.filter(({ archived }) => archived)
    .map((source) => ({ ...source, type: "internal" }))];
  const wanted = new Set(requested ?? [...inputs.keys(), current.year]);
  const last = Math.max(...wanted);
  const years = [...new Set([...wanted, ...inputs.keys()])].filter((year) => year <= last).sort((a, b) => a - b);
  const result = new Map();
  const projectCarry = new Map();
  let dp = 0, budget = 0;
  for (const year of years) {
    /** @type {ReturnType<typeof newYear>} */
    const group = inputs.get(year) ?? newYear(year);
    const openingBalance = group.opening ?? dp;
    const firstPlanWeek = year < current.year ? group.count + 1 : year === current.year ? current.week : 1;
    const commonExpenseWindows = allocation.sources.length === 0 ? [] : Array.from({ length: group.count }, (_, i) => {
      const { window, distributions } = allocation.getWeek(year, i + 1);
      // Keep rows for projects with informational shares. The source amounts are already in the company totals.
      for (const { shares } of distributions) {
        for (const id of shares.keys()) {
          if (!group.projects.has(id)) group.projects.set(id, projectFlows(group.count));
        }
      }
      // Past source plan follows its dashboard (KD-403).
      if (i + 1 < firstPlanWeek) {
        for (const { id } of allocation.sources) {
          const flows = group.projects.get(id);
          if (!flows) continue;
          group.plan[i] += flows.iw[i] - flows.plan[i];
          flows.plan[i] = flows.iw[i];
        }
      }
      return distributions.length ? window : null;
    });
    const expensesFor = (actual, plan) => plan.map((amount, i) => i + 1 < firstPlanWeek ? actual[i] : amount);
    // Period comparison follows the company cash balance. The separate week dialog includes all estimates.
    const expenseDP = expensesFor(group.iwPaid, group.plan);
    const balances = calculateCashflowBalances({ openingBalance, openingBudget: group.opening ?? budget,
      income: group.charges, expenseDP, expenseBudget: group.iw, manualBalance: group.manual });
    dp = group.manual.at(-1) ?? balances.balanceEndDP.at(-1);
    budget = balances.balanceEndBudget.at(-1);

    const projects = listed.map(({ id, name, type }) => {
      const flows = group.projects.get(id) ?? projectFlows(group.count);
      const previous = projectCarry.get(id) ?? { dp: 0, budget: 0 };
      let projectDP = previous.dp, projectBudget = previous.budget;
      const cashflow = flows.charges.map((amount, i) => (projectDP += amount - flows.plan[i]));
      const budgetCashflow = flows.charges.map((amount, i) => (projectBudget += amount - flows.iw[i]));
      projectCarry.set(id, { dp: projectDP, budget: projectBudget });
      const visible = group.projects.has(id) || previous.dp !== 0 || previous.budget !== 0;
      return { id, name, type, ...flows, cashflow, budgetCashflow, visible };
    });
    if (wanted.has(year)) {
      const noOverrides = new Array(group.count).fill(null);
      const projectWeeks = (actual) => comparisonProjects.map(({ id, name, cashflowInitial }) => {
        const flows = group.projects.get(id) ?? projectFlows(group.count);
        const expenseDP = expensesFor(flows[actual], flows.plan);
        const { balanceStartDP, balanceEndDP } = calculateCashflowBalances({
          openingBalance: cashflowInitial ?? 0,
          income: flows.charges, expenseDP, expenseBudget: expenseDP, manualBalance: noOverrides,
        });
        const workTypes = Array.from(group.byType.get(id) ?? new Map(), ([typeId, values]) =>
          ({ id: typeId, expenseDP: expensesFor(values[actual], values.plan) }));
        return { id, name, workTypes, balanceStartDP, balanceEndDP, income: flows.charges, expenseDP };
      });
      result.set(year, { openingBalance, ...balances, projects, expenseDP, income: group.charges,
        comparisonExpenseDP: expensesFor(group.iw, group.plan),
        comparisonProjects: projectWeeks("iw"), periodProjects: projectWeeks("iwPaid"), commonExpenseWindows,
        incomeFact: group.chargesPaid, paid: group.iwPaid, issued: group.iw, plan: group.plan, manualBalance: group.manual });
    }
  }
  return result;
}
