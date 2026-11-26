import { test } from "node:test";
import assert from "node:assert/strict";
import { buildData, dataIssues, monthRange, currentMonth, amendmentLog } from "../aggregate.js";

const SPORTS = {
  walked: { label: "Walked", color: "#3B82F6", unit: "km" },
  ran: { label: "Ran", color: "#EF4444", unit: "km" },
  swam: { label: "Swam", color: "#F59E0B", unit: "km" },
};
const build = (opts) => buildData({ sports: SPORTS, ...opts });
const at = (d, sport, month) => d.monthly[sport][d.months.indexOf(month)];

test("monthRange is inclusive and rolls the year over", () => {
  assert.deepEqual(monthRange("2024-11", "2025-02"), ["2024-11", "2024-12", "2025-01", "2025-02"]);
  assert.deepEqual(monthRange("2024-05", "2024-05"), ["2024-05"]);
  assert.deepEqual(monthRange("2025-01", "2024-12"), []);
});

test("currentMonth pads single-digit months", () => {
  assert.equal(currentMonth(new Date(2026, 2, 9)), "2026-03");
  assert.equal(currentMonth(new Date(2026, 11, 31)), "2026-12");
});

test("zero renders as a gap, not a point on the floor", () => {
  const d = build({ months: ["2026-01"], data: { "2026-01": { walked: 0, ran: 12 } } });
  assert.equal(at(d, "walked", "2026-01"), null);
  assert.equal(at(d, "ran", "2026-01"), 12);
});

test("a sport missing from a month file is a gap monthly and zero yearly", () => {
  const d = build({ months: ["2026-01"], data: { "2026-01": { walked: 5 } } });
  assert.equal(at(d, "swam", "2026-01"), null);
  assert.equal(d.yearly.swam["2026"], 0);
});

test("a month with no file at all is a gap and does not shift the series", () => {
  const d = build({
    months: monthRange("2026-01", "2026-03"),
    data: { "2026-01": { walked: 10 }, "2026-03": { walked: 30 } },
  });
  assert.deepEqual(d.monthly.walked, [10, null, 30]);
  assert.deepEqual(d.months, ["2026-01", "2026-02", "2026-03"]);
});

test("yearly sums its months and splits on the year boundary", () => {
  const d = build({
    months: monthRange("2025-11", "2026-02"),
    data: {
      "2025-11": { walked: 10 }, "2025-12": { walked: 20 },
      "2026-01": { walked: 30 }, "2026-02": { walked: 40 },
    },
  });
  assert.deepEqual(d.years, ["2025", "2026"]);
  assert.equal(d.yearly.walked["2025"], 30);
  assert.equal(d.yearly.walked["2026"], 70);
});

test("an amendment adds to the month file's number", () => {
  const d = build({
    months: ["2026-06"],
    data: { "2026-06": { swam: 8.9 } },
    amendments: { "2026-06": [{ sport: "swam", add: 0.71, note: "pool set to 25m" }] },
  });
  assert.equal(at(d, "swam", "2026-06"), 9.61);
  assert.equal(d.yearly.swam["2026"], 9.61);
});

test("a negative amendment removes a car ride logged as a walk", () => {
  const d = build({
    months: ["2024-12"],
    data: { "2024-12": { walked: 71.68 } },
    amendments: { "2024-12": [{ sport: "walked", add: -25.63, note: "car ride" }] },
  });
  assert.equal(at(d, "walked", "2024-12"), 46.05);
});

test("several amendments on one month and sport all apply", () => {
  const d = build({
    months: ["2026-10"],
    data: { "2026-10": { swam: 22.36 } },
    amendments: {
      "2026-10": [
        { sport: "swam", add: 0.84, note: "25m pool at 20m setting" },
        { sport: "swam", add: 0.82, note: "27m pool at 25m setting" },
      ],
    },
  });
  assert.equal(at(d, "swam", "2026-10"), 24.02);
});

test("an amendment lands on a month with no file of its own", () => {
  const d = build({
    months: monthRange("2023-12", "2024-01"),
    amendments: { "2023-12": [{ sport: "ran", add: 21.5, note: "pre-watch" }] },
  });
  assert.equal(at(d, "ran", "2023-12"), 21.5);
  assert.equal(at(d, "ran", "2024-01"), null);
  assert.equal(d.yearly.ran["2023"], 21.5);
});

test("a total driven below zero is not clamped", () => {
  const d = build({
    months: ["2026-05"],
    data: { "2026-05": { walked: 30 } },
    amendments: { "2026-05": [{ sport: "walked", add: -100, note: "mostly by car" }] },
  });
  assert.equal(at(d, "walked", "2026-05"), -70);
  assert.equal(d.yearly.walked["2026"], -70);
});

test("sports absent from the registry are ignored and reported", () => {
  const d = build({
    months: ["2026-01"],
    data: { "2026-01": { walked: 5, rowed: 9 } },
    amendments: { "2026-01": [{ sport: "jumped", add: 3 }] },
  });
  assert.deepEqual(d.sports, ["walked", "ran", "swam"]);
  assert.deepEqual(d.ignored.sort(), ["jumped", "rowed"]);
  assert.equal(d.yearly.walked["2026"], 5);
});

test("series are grouped by unit so counts never share the km axis", () => {
  const d = buildData({
    months: ["2026-01"],
    data: { "2026-01": { walked: 5, jumped: 400 } },
    sports: { walked: { unit: "km" }, jumped: { unit: "count" } },
  });
  assert.deepEqual(d.unitGroups, { km: ["walked"], count: ["jumped"] });
});

test("float noise does not leak into the totals", () => {
  const d = build({
    months: monthRange("2026-01", "2026-03"),
    data: { "2026-01": { walked: 0.1 }, "2026-02": { walked: 0.2 }, "2026-03": { walked: 0.3 } },
  });
  assert.equal(d.yearly.walked["2026"], 0.6);
});

test("amendmentLog flattens newest month first", () => {
  const log = amendmentLog({
    "2024-03": [{ sport: "ran", add: 12.6, note: "a" }],
    "2026-10": [{ sport: "swam", add: 0.84, note: "b" }, { sport: "swam", add: 0.82, note: "c" }],
  });
  assert.deepEqual(log.map((a) => a.month), ["2026-10", "2026-10", "2024-03"]);
  assert.equal(log[0].note, "b");
});

// --- the time-based rules, checked at fixed clocks instead of whatever today is -----
// This is what stops the suite rotting: the guards in data.test.js run once at the real
// "now", and these run the same code at the dates that actually matter.

const AT = (iso) => new Date(iso);
const LIVE = {
  monthsOnDisk: ["2024-03", "2026-09", "2026-10"],
  amendments: { "2023-12": [], "2026-10": [] },
  lastClosed: "2026-10",
};

test("rules pass once the newest data has closed", () => {
  assert.deepEqual(dataIssues({ ...LIVE, now: AT("2026-11-24T12:00:00Z") }), {
    futureMonthFiles: [], openAmendments: [], lastClosedNotClosed: [],
  });
});

test("rules still pass years later with LAST_CLOSED left untouched", () => {
  // the whole point: never editing LAST_CLOSED must not break anything
  const future = {
    monthsOnDisk: [...LIVE.monthsOnDisk, "2026-11", "2026-12", "2027-01", "2027-02"],
    amendments: { ...LIVE.amendments, "2026-11": [], "2027-01": [] },
    lastClosed: "2026-10",
  };
  assert.deepEqual(dataIssues({ ...future, now: AT("2027-03-10T12:00:00Z") }), {
    futureMonthFiles: [], openAmendments: [], lastClosedNotClosed: [],
  });
});

test("a month file dated in the future is caught", () => {
  const { futureMonthFiles } = dataIssues({
    monthsOnDisk: ["2026-10", "2026-12", "2027-05"],
    now: AT("2026-11-24T12:00:00Z"),
  });
  assert.deepEqual(futureMonthFiles, ["2026-12", "2027-05"]);
});

test("an amendment on the current month is caught, the month before it is not", () => {
  const { openAmendments } = dataIssues({
    amendments: { "2026-10": [], "2026-11": [], "2026-12": [] },
    now: AT("2026-11-24T12:00:00Z"),
  });
  assert.deepEqual(openAmendments, ["2026-11", "2026-12"]);
});

test("pinning figures to a month that has not ended is caught", () => {
  const open = dataIssues({ lastClosed: "2026-11", now: AT("2026-11-24T12:00:00Z") });
  assert.deepEqual(open.lastClosedNotClosed, ["2026-11"]);
  const closed = dataIssues({ lastClosed: "2026-10", now: AT("2026-11-24T12:00:00Z") });
  assert.deepEqual(closed.lastClosedNotClosed, []);
});

test("a clock behind the data flags it rather than passing quietly", () => {
  // wrong system clock, or month files from the future -- either way, say so
  const issues = dataIssues({ ...LIVE, now: AT("2025-06-15T12:00:00Z") });
  assert.deepEqual(issues.futureMonthFiles, ["2026-09", "2026-10"]);
  assert.deepEqual(issues.openAmendments, ["2026-10"]);
  assert.deepEqual(issues.lastClosedNotClosed, ["2026-10"]);
});

test("the last day of a month still counts that month as open", () => {
  // boundary: 30.11. is still November, so November may not be amended yet
  const issues = dataIssues({
    amendments: { "2026-11": [] },
    lastClosed: "2026-11",
    now: AT("2026-11-30T23:00:00Z"),
  });
  assert.deepEqual(issues.openAmendments, ["2026-11"]);
  assert.deepEqual(issues.lastClosedNotClosed, ["2026-11"]);
});
