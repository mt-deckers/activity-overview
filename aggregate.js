// Turning the per-month YAML files into the shape the charts want. No DOM, no fetch,
// no YAML in here -- it takes plain objects so the whole thing is testable in node.

export const START = "2023-12";

/** Inclusive list of "YYYY-MM" labels. The chart's x-axis is this, gaps and all. */
export function monthRange(start, end) {
  const out = [];
  let [y, m] = start.split("-").map(Number);
  const [ey, em] = end.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(`${y}-${String(m).padStart(2, "0")}`);
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

/** The current month, in the same format. */
export function currentMonth(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

// Floats land on 0.30000000000000004 territory fast when you add 30-odd of them.
const round = (n) => Math.round(n * 100) / 100;

/**
 * @param months     ["2024-01", ...]            the full axis, including empty months
 * @param data       {"2024-01": {walked: 1.2}}  one entry per month file that exists
 * @param amendments {"2024-01": [{sport, add}]} manual deltas, may be negative
 * @param sports     {walked: {label, color, unit}, ...}  the registry; the authority
 *                   on what gets charted, in the order it is written
 */
export function buildData({ months, data = {}, amendments = {}, sports }) {
  const keys = Object.keys(sports);
  const known = new Set(keys);

  // month -> sport -> km, month files first, then every amendment folded on top
  const totals = {};
  const ignored = new Set();
  for (const month of months) {
    const row = {};
    for (const [sport, value] of Object.entries(data[month] ?? {})) {
      if (!known.has(sport)) { ignored.add(sport); continue; }
      if (typeof value === "number") row[sport] = (row[sport] ?? 0) + value;
    }
    for (const a of amendments[month] ?? []) {
      if (!known.has(a.sport)) { ignored.add(a.sport); continue; }
      if (typeof a.add === "number") row[a.sport] = (row[a.sport] ?? 0) + a.add;
    }
    totals[month] = row;
  }

  // a month with nothing in it is a gap in the line, not a zero -- and a total driven
  // below zero by an amendment stays visible, because a negative bar is the point
  const monthly = {};
  for (const sport of keys) {
    monthly[sport] = months.map((m) => {
      const v = totals[m][sport];
      return v === undefined || v === 0 ? null : round(v);
    });
  }

  const years = [...new Set(months.map((m) => m.split("-")[0]))].sort();
  const yearly = {};
  for (const sport of keys) {
    yearly[sport] = Object.fromEntries(years.map((y) => [y, 0]));
    for (const month of months) {
      yearly[sport][month.split("-")[0]] += totals[month][sport] ?? 0;
    }
    for (const y of years) yearly[sport][y] = round(yearly[sport][y]);
  }

  // one chart per unit, so a sport counted in reps never shares an axis with kilometres
  const unitGroups = {};
  for (const sport of keys) {
    const unit = sports[sport].unit ?? "km";
    (unitGroups[unit] ??= []).push(sport);
  }

  return { months, monthly, years, yearly, sports: keys, unitGroups, ignored: [...ignored] };
}

/**
 * The rules a data/ directory has to obey, as data rather than assertions, so they can
 * be checked at any point in time instead of only at "now".
 *
 * @param monthsOnDisk ["2024-03", ...]  the month files that exist
 * @param amendments   {"2024-03": [...]}
 * @param lastClosed   how far the pinned historical figures reach
 * @param now          the clock to judge against; defaults to the real one
 * @returns every violation found, each as a list -- all empty means all good
 */
export function dataIssues({ monthsOnDisk = [], amendments = {}, lastClosed, now }) {
  const cur = currentMonth(now);
  return {
    // a month that has not started cannot have been imported
    futureMonthFiles: monthsOnDisk.filter((m) => m > cur),
    // amending a month still being written double-counts against the next re-import
    openAmendments: Object.keys(amendments).filter((m) => m >= cur),
    // pinning figures to a month that has not ended yet makes them change under you
    lastClosedNotClosed: lastClosed !== undefined && lastClosed >= cur ? [lastClosed] : [],
  };
}

/** Flattened amendment list, newest month first -- the app shows these as footnotes. */
export function amendmentLog(amendments) {
  return Object.entries(amendments)
    .sort((a, b) => b[0].localeCompare(a[0]))
    .flatMap(([month, list]) => list.map((a) => ({ month, ...a })));
}
