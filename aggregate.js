// Turning the per-month YAML files into the shape the charts want. No DOM, no fetch,
// no YAML in here -- it takes plain objects so the whole thing is testable in node.

export const START = "2024-01";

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

  return { months, monthly, years, yearly, totals, sports: keys, unitGroups, ignored: [...ignored] };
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


// --- Highlights ---------------------------------------------------------------------
// A short, hand-picked summary over a window of months -- "the year in review". The
// window and the slots both live in data/highlights.yml; nothing here is derived from
// the calendar, so last year's review keeps saying what it said.

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];

/** YAML turns an unquoted 2026-01-01 into a Date and leaves 2026-01 a string. Both mean
 *  a month here, and neither should reach the comparisons below in its own shape. */
const asMonth = (v) =>
  v instanceof Date
    ? `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, "0")}`
    : typeof v === "string" && /^\d{4}-\d{2}/.test(v)
      ? v.slice(0, 7)
      : null;

/** "2026-01".."2026-12" -> "January - December 2026", for the section subtitle. */
export function formatMonthRange(from, to) {
  const name = (m) => MONTH_NAMES[Number(m.split("-")[1]) - 1];
  const year = (m) => m.split("-")[0];
  if (from === to) return `${name(from)} ${year(from)}`;
  if (year(from) === year(to)) return `${name(from)} \u2013 ${name(to)} ${year(to)}`;
  return `${name(from)} ${year(from)} \u2013 ${name(to)} ${year(to)}`;
}

/** Inclusive sum of the given sports over the [from, to] window of "YYYY-MM" keys. */
const sumWindow = (totals, sports, from, to) => {
  let sum = 0;
  for (const [month, row] of Object.entries(totals)) {
    if (month < from || month > to) continue;
    for (const sport of sports) sum += row[sport] ?? 0;
  }
  return round(sum);
};

/**
 * Three slot kinds, and no fourth:
 *
 *   {type: all,   unit: km}        every charted sport measured in that unit
 *   {type: sport, sport: ran}      one sport, or a list of them summed together
 *   {type: text,  value: "..."}    whatever the data cannot know
 *
 * A slot the registry cannot satisfy is dropped and named in `unknown` rather than
 * rendered as a zero -- a missing sport key must not read as "you swam nothing".
 *
 * @param totals  {"2026-01": {ran: 40}}  month -> sport -> value, from buildData
 * @param config  the parsed data/highlights.yml, or null when there is no such file
 * @param sports  the registry, for labels, colours and units
 */
export function buildHighlights({ totals = {}, config, sports = {} }) {
  if (!config || config.show === false) return null;
  const { title = "Year in Review", items = [] } = config;
  const from = asMonth(config.from);
  const to = asMonth(config.to);
  // a window that is missing, malformed or backwards has no honest number to show
  if (!from || !to || from > to || !Array.isArray(items)) return null;

  const unknown = [];
  const out = [];
  items.forEach((item, i) => {
    const slot = { type: "text", ...item };
    const note = slot.note;

    if (slot.type === "text") {
      // a free-text slot is the escape hatch, so it is never dropped for being empty
      out.push({ type: "text", label: slot.label ?? "", value: slot.value ?? "", note });
      return;
    }

    if (slot.type === "all") {
      const unit = slot.unit ?? "km";
      const keys = Object.keys(sports).filter((s) => (sports[s].unit ?? "km") === unit);
      if (!keys.length) { unknown.push(`item ${i}: no sport measured in ${unit}`); return; }
      out.push({
        type: "all",
        label: slot.label ?? "Total distance",
        value: sumWindow(totals, keys, from, to),
        unit,
        sports: keys,
        note,
      });
      return;
    }

    if (slot.type === "sport") {
      const keys = [].concat(slot.sport ?? []);
      const missing = keys.filter((s) => !(s in sports));
      if (!keys.length || missing.length) {
        unknown.push(`item ${i}: unknown sport ${missing.join(", ") || "(none given)"}`);
        return;
      }
      const units = [...new Set(keys.map((s) => sports[s].unit ?? "km"))];
      if (units.length > 1) { unknown.push(`item ${i}: mixed units ${units.join(" + ")}`); return; }
      out.push({
        type: "sport",
        label: slot.label ?? keys.map((s) => sports[s].label ?? s).join(" + "),
        value: sumWindow(totals, keys, from, to),
        unit: units[0],
        // a single sport lends the card its colour; a combo has no one colour to use
        color: keys.length === 1 ? sports[keys[0]].color : undefined,
        sports: keys,
        note,
      });
      return;
    }

    unknown.push(`item ${i}: unknown type ${JSON.stringify(slot.type)}`);
  });

  return { title, from, to, range: formatMonthRange(from, to), items: out, unknown };
}

/**
 * Months the highlight window asks for that the app does not have, split by why.
 *
 *   before  older than the charted range -- that data can never arrive, so a total
 *           covering those months is quietly too small and stays that way
 *   after   later than the charted range -- a window set up for a year still running.
 *           Nothing is wrong; the figure just is not final yet.
 *
 * The browser only walks START..currentMonth, which is what makes the distinction
 * worth drawing at all.
 */
export function highlightGaps({ from, to }, months) {
  if (!months.length || !from || !to) return { before: [], after: [] };
  const first = months[0];
  const last = months[months.length - 1];
  const asked = monthRange(from, to);
  return {
    before: asked.filter((m) => m < first),
    after: asked.filter((m) => m > last),
  };
}
