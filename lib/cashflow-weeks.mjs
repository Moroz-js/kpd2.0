const WEEK = 7 * 86400000;
const businessDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit",
});

function moscowDay(value) {
  const [year, month, day] = businessDay.format(value instanceof Date ? value : new Date(value)).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function isoPoint(date) {
  const thursday = new Date(date);
  thursday.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const year = thursday.getUTCFullYear();
  return { year, week: Math.floor((thursday.getTime() - Date.UTC(year, 0, 1)) / WEEK) + 1 };
}

export function weeksInYear(year) {
  return isoPoint(new Date(Date.UTC(year, 11, 28))).week;
}

/** Monday 00:00 Moscow is the only switch from fact to plan, including ISO New Year. */
export function cashflowCurrentWeek(value) {
  return isoPoint(moscowDay(value));
}

/** Transactions stay in their Moscow calendar year for year-end cashflow carry. */
export function cashflowWeekYear(value) {
  const date = moscowDay(value);
  const year = date.getUTCFullYear();
  const point = isoPoint(date);
  return { year, week: point.year > year ? weeksInYear(year) : point.year < year ? 1 : point.week };
}

/** Ignore incomplete legacy dates, preferring valid actual over planned payment. */
export function cashflowPaymentWeek(actual, planned) {
  for (const value of [actual, planned]) {
    if (value == null) continue;
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isFinite(date.getTime())) return cashflowWeekYear(date);
  }
  return null;
}

/** A continuous week axis, including between week 52/53 and the next year. */
export function cashflowWeekIndex(year, week) {
  const jan4 = new Date(Date.UTC(year, 0, 4));
  // The epoch (1970-01-01) and every ISO-week Thursday belong to the same grid.
  const thursday = jan4.getTime() + (4 - (jan4.getUTCDay() || 7)) * 86400000;
  return thursday / WEEK + week - 1;
}

export function cashflowWeekFromIndex(index) {
  return isoPoint(new Date(index * WEEK));
}
