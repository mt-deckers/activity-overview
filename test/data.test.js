// Guards the real contents of data/ -- the month files the importer wrote and the
// amendments written by hand. Reads them the same way the browser does, minus fetch.
//
// Nothing here asserts a value for the *current* month. An open month keeps changing
// until it ends, and gets rewritten by every re-import, so pinning numbers to it
// produces a test that fails for no reason.
//
// LAST_CLOSED marks how far the pinned historical figures reach. It is a coverage
// marker, not a chore: leaving it alone forever is fine and nothing breaks. Months
// past it are still checked structurally -- registry, amendment shape, no files from
// the future -- they just are not value-reconciled against the old spreadsheet.
// Raise it only if you want those figures pinned too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import {
  buildData, dataIssues, monthRange, currentMonth, buildHighlights, highlightGaps, START,
} from "../aggregate.js";

const LAST_CLOSED = "2026-10";

const root = path.join(import.meta.dirname, "..");
// the vendored browser bundle is UMD, so node can load it without a package install
const yaml = createRequire(import.meta.url)(path.join(root, "vendor/js-yaml.min.js"));
const read = (p) => yaml.load(fs.readFileSync(path.join(root, p), "utf8")) ?? {};
const monthFile = (m) => path.join(root, "data", `${m}.yml`);

const sports = read("data/sports.yml");
const amendments = read("data/amendments.yml");
const goals = JSON.parse(fs.readFileSync(path.join(root, "data/goals.json"), "utf8"));
// optional: the page renders perfectly well with no highlight strip at all
const highlightConfig = fs.existsSync(path.join(root, "data/highlights.yml"))
  ? read("data/highlights.yml")
  : null;

// Month files are read from the directory, not from a clock-derived range: the figures
// below must mean the same thing whatever today is. (The browser cannot list a
// directory on GitHub Pages, which is why it walks a range instead.)
const onDisk = fs
  .readdirSync(path.join(root, "data"))
  .filter((f) => /^\d{4}-\d{2}\.yml$/.test(f))
  .map((f) => f.slice(0, 7))
  .sort();
const data = Object.fromEntries(onDisk.map((m) => [m, read(`data/${m}.yml`)]));

// the axis the browser would build today -- only used for the registry check
const months = monthRange(START, currentMonth());
const d = buildData({ months, data, amendments, sports });

// ...and a second pass over the closed window only, which is what the figures below
// are actually about
const closed = monthRange(START, LAST_CLOSED);
const closedData = Object.fromEntries(Object.entries(data).filter(([m]) => m <= LAST_CLOSED));
const c = buildData({ months: closed, data: closedData, amendments, sports });
const at = (sport, month) => c.monthly[sport][c.months.indexOf(month)];

test("the data obeys every time-based rule, as of today", () => {
  // the rules themselves are exercised across many clocks in aggregate.test.js;
  // here they are applied once, to the real directory, at the real "now"
  assert.ok(onDisk.length > 0, "expected month files in data/");
  assert.deepEqual(dataIssues({ monthsOnDisk: onDisk, amendments, lastClosed: LAST_CLOSED }), {
    futureMonthFiles: [],
    openAmendments: [],
    lastClosedNotClosed: [],
  });
});

test("every sport in the data has a registry entry", () => {
  assert.deepEqual(d.ignored, []);
});

test("every amendment names a known sport, a numeric add and a reason", () => {
  for (const [month, list] of Object.entries(amendments)) {
    assert.ok(Array.isArray(list), `${month} must hold a list`);
    for (const a of list) {
      assert.ok(a.sport in sports, `${month}: unknown sport ${a.sport}`);
      assert.equal(typeof a.add, "number", `${month}/${a.sport}: add must be a number`);
      assert.ok(a.note?.length > 0, `${month}/${a.sport}: amendments must say why`);
    }
  }
});

test("months before the watch exist only as amendments", () => {
  for (const m of ["2024-01", "2024-02"]) {
    assert.ok(!fs.existsSync(monthFile(m)), `${m} must have no month file`);
  }
  assert.equal(at("ran", "2024-01"), 14);
  assert.equal(at("ran", "2024-02"), 34.1);
  assert.equal(at("walked", "2024-01"), null);
});

test("March 2024 adds back the half-month the export cannot reach", () => {
  assert.equal(data["2024-03"].walked, 16.38);
  assert.equal(at("walked", "2024-03"), 48.77); // the figure the spreadsheet always had
  assert.equal(at("ran", "2024-03"), 44.89);
});

test("car rides logged as walks are removed", () => {
  assert.equal(at("walked", "2024-06"), 127.96); // 148.51 - 20.55
  assert.equal(at("walked", "2024-12"), 46.05); //  71.68 - 25.63
});

test("the hand-measured run with no watch session survives", () => {
  assert.equal(data["2026-03"].ran, undefined);
  assert.equal(at("ran", "2026-03"), 15.49);
});

test("pool-length corrections restore the swim series", () => {
  assert.equal(at("swam", "2026-06"), 9.61);
  assert.equal(at("swam", "2026-07"), 8.15);
  assert.equal(at("swam", "2026-08"), 12.96);
  assert.equal(at("swam", "2026-09"), 13.14);
  assert.equal(at("swam", "2026-10"), 24.02);
});

test("October 2026 is the first fully imported month", () => {
  assert.equal(at("walked", "2026-10"), 130.01);
  assert.equal(at("ran", "2026-10"), 44.1);
  assert.equal(at("cycled", "2026-10"), 302.95);
});

test("the closed series still reproduces the old spreadsheet, to the kilometre", () => {
  // Left: the yearly totals data.yml always carried. Right: what the FIT import plus
  // amendments now produces. Every gap is deliberate and named. 2026 is a part-year
  // here -- it runs to LAST_CLOSED, not to December.
  const close = (got, want, slack, why) =>
    assert.ok(Math.abs(got - want) <= slack, `${why}: got ${got}, expected ~${want}`);

  close(c.yearly.ran["2024"], 336.68, 0.01, "2024 ran is unchanged");
  close(c.yearly.cycled["2024"], 810.28, 0.1, "2024 cycled, rounding only");
  close(c.yearly.cycled["2025"], 2299.35, 0.1, "2025 cycled, rounding only");

  // the car-ride amendments remove the exact rides (20.55 + 25.63) where the
  // spreadsheet subtracted round numbers (20.50 + 25.00) -- 0.68 km apart, on purpose
  close(c.yearly.walked["2024"], 794.91 - 0.68, 0.1, "2024 walked minus the exact rides");
  // the watch caught 4 km in April 2025 that never reached the spreadsheet
  close(c.yearly.walked["2025"], 1601.96 + 4.0, 0.1, "2025 walked including 2025-04");
  // and 0.5 km of running in June 2025, same story
  close(c.yearly.ran["2025"], 94.43 + 0.49, 0.1, "2025 ran including 2025-06");

  // 2026 through LAST_CLOSED: Jan-Sep from the spreadsheet plus October from FIT
  close(c.yearly.ran["2026"], 450.68 + 44.1, 0.01, "2026 ran through October");
  close(c.yearly.cycled["2026"], 2461.61 + 302.95, 0.1, "2026 cycled through October");
  // swim is genuinely new: FIT distance plus 4.90 km of pool-length corrections
  close(c.yearly.swam["2026"], 62.98 + 4.9, 0.02, "2026 swam through October, corrected");

  assert.deepEqual(c.years, ["2024", "2025", "2026"]);
});

test("every goal states a progress the renderer understands", () => {
  // `done` is the three-state: true, false, "retired". A typo like "retire" would
  // otherwise render as a plain unfinished goal instead of a greyed-out one.
  for (const g of goals) {
    const label = g.year ?? g.date;
    assert.ok(label !== undefined, `goal "${g.text}" needs a year or a date`);
    if (g.progress === undefined) continue;
    const { activity, target, done } = g.progress;
    assert.ok(
      done === undefined || done === true || done === false || done === "retired",
      `${label} "${g.text}": done must be true, false or "retired", got ${JSON.stringify(done)}`,
    );
    // a yearly goal is driven by the charts, so its activities have to be charted
    for (const a of [].concat(activity ?? [])) {
      assert.ok(a in sports, `${label} "${g.text}": unknown activity ${a}`);
      assert.equal(typeof target, "number", `${label} "${g.text}": needs a numeric target`);
    }
  }
});

test("the highlight strip is configured in a way the renderer understands", (t) => {
  if (!highlightConfig) return t.skip("no data/highlights.yml");
  const h = buildHighlights({ totals: d.totals, config: highlightConfig, sports });
  // null means the window itself is unusable -- missing, malformed or backwards
  assert.ok(h, "data/highlights.yml has no usable from/to window");
  // every slot named a type and a sport the registry knows; a dropped one is a typo
  assert.deepEqual(h.unknown, []);
  assert.ok(h.items.length > 0, "a highlight section with no slots should be show: false");

  // a window older than the charted range sums months that will never load. One that
  // runs past today is fine and expected -- a review of the year you are still in.
  const { before } = highlightGaps(h, months);
  assert.deepEqual(before, [], `highlight window starts before ${START}`);
});

test("a computed highlight agrees with the charts it sits above", () => {
  if (!highlightConfig) return;
  // Same figures, two paths: the strip sums its own window out of `totals`, the charts
  // sum calendar years. Pinning a number here would break on the next import of the
  // open month, so the test pins the relationship instead.
  const year = "2026";
  const h = buildHighlights({
    totals: d.totals,
    sports,
    config: {
      from: `${year}-01`,
      to: `${year}-12`,
      items: [{ type: "all" }, { type: "sport", sport: "ran" }],
    },
  });
  const km = Object.keys(sports).filter((s) => (sports[s].unit ?? "km") === "km");
  const charted = km.reduce((sum, s) => sum + d.yearly[s][year], 0);
  // per-sport rounding on one side, one rounding on the other -- a few hundredths apart
  assert.ok(Math.abs(h.items[0].value - charted) <= 0.05, `all: ${h.items[0].value} vs ${charted}`);
  assert.equal(h.items[1].value, d.yearly.ran[year]);
});
