// Guards the real contents of data/ -- the month files the importer wrote and the
// amendments written by hand. Reads them the same way the browser does, minus fetch.
//
// Nothing here asserts a value for the *current* month. An open month keeps changing
// until it ends, and gets rewritten by every re-import, so pinning numbers to it
// produces a test that fails for no reason. LAST_CLOSED is the newest month these
// figures were checked against; raise it once a month has ended and been imported.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { buildData, monthRange, currentMonth, START } from "../aggregate.js";

const LAST_CLOSED = "2026-10";

const root = path.join(import.meta.dirname, "..");
// the vendored browser bundle is UMD, so node can load it without a package install
const yaml = createRequire(import.meta.url)(path.join(root, "vendor/js-yaml.min.js"));
const read = (p) => yaml.load(fs.readFileSync(path.join(root, p), "utf8")) ?? {};
const monthFile = (m) => path.join(root, "data", `${m}.yml`);

const sports = read("data/sports.yml");
const amendments = read("data/amendments.yml");

// the full axis the browser would build, so month rollover never breaks the suite...
const months = monthRange(START, currentMonth());
const data = {};
for (const m of months) if (fs.existsSync(monthFile(m))) data[m] = read(`data/${m}.yml`);
const d = buildData({ months, data, amendments, sports });

// ...and a second pass over the closed window only, which is what the figures below
// are actually about
const closed = monthRange(START, LAST_CLOSED);
const closedData = Object.fromEntries(Object.entries(data).filter(([m]) => m <= LAST_CLOSED));
const c = buildData({ months: closed, data: closedData, amendments, sports });
const at = (sport, month) => c.monthly[sport][c.months.indexOf(month)];

test("LAST_CLOSED is actually closed", () => {
  assert.ok(LAST_CLOSED < currentMonth(), `${LAST_CLOSED} has not ended yet`);
});

test("no month file exists for a month that has not started", () => {
  const future = months.filter((m) => m > currentMonth());
  assert.deepEqual(future, []);
  assert.ok(!fs.existsSync(monthFile("2027-01")));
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

test("no amendment touches an open month", () => {
  // amending a month that is still being written double-counts against the re-import
  for (const month of Object.keys(amendments)) {
    assert.ok(month <= LAST_CLOSED, `${month} is still open; amend it after it ends`);
  }
});

test("months before the watch exist only as amendments", () => {
  for (const m of ["2023-12", "2024-01", "2024-02"]) {
    assert.ok(!fs.existsSync(monthFile(m)), `${m} must have no month file`);
  }
  assert.equal(at("ran", "2023-12"), 21.5);
  assert.equal(at("ran", "2024-01"), 14);
  assert.equal(at("ran", "2024-02"), 34.1);
  assert.equal(at("walked", "2023-12"), null);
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

  assert.deepEqual(c.years, ["2023", "2024", "2025", "2026"]);
  assert.equal(c.yearly.ran["2023"], 21.5);
});
