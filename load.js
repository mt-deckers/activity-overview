// Everything that touches the network or the YAML parser. aggregate.js stays pure.

import {
  START, monthRange, currentMonth, buildData, amendmentLog, buildHighlights, highlightGaps,
} from "./aggregate.js";

// js-yaml is vendored and loaded as a plain script before this module
const parseYaml = (text) => window.jsyaml.load(text) ?? {};

async function fetchYaml(path, { optional = false } = {}) {
  const res = await fetch(path);
  // GitHub Pages has no directory listing, so a 404 is how we learn a month is empty
  if (!res.ok) {
    if (optional) return null;
    throw new Error(`${path}: ${res.status}`);
  }
  return parseYaml(await res.text());
}

export async function load() {
  const months = monthRange(START, currentMonth());

  const [sports, amendments, goals, highlightConfig, ...files] = await Promise.all([
    fetchYaml("data/sports.yml"),
    fetchYaml("data/amendments.yml", { optional: true }),
    fetch("data/goals.json").then((r) => r.json()),
    // the page is perfectly fine without a highlight strip, so its absence is not a 404
    fetchYaml("data/highlights.yml", { optional: true }),
    ...months.map((m) => fetchYaml(`data/${m}.yml`, { optional: true })),
  ]);

  const data = {};
  months.forEach((m, i) => {
    if (files[i]) data[m] = files[i];
  });

  const built = buildData({ months, data, amendments: amendments ?? {}, sports });
  if (built.ignored.length) {
    console.warn(`ignored sports missing from data/sports.yml: ${built.ignored.join(", ")}`);
  }

  const highlights = buildHighlights({ totals: built.totals, config: highlightConfig, sports });
  if (highlights) {
    // a slot that could not be built would otherwise just be missing from the strip
    for (const u of highlights.unknown) console.warn(`data/highlights.yml: ${u}`);
    const gaps = highlightGaps(highlights, months);
    if (gaps.before.length) {
      console.warn(`data/highlights.yml: ${gaps.before.length} month(s) predate the ` +
        `charted range and can never be counted: ${gaps.before.join(", ")}`);
    }
    if (gaps.after.length) {
      // not a fault: a review of a year still running simply has months left to go
      console.info(`data/highlights.yml: window runs ${gaps.after.length} month(s) past ` +
        `the latest data (${gaps.after.join(", ")}); the figures are not final`);
    }
  }

  return {
    ...built,
    registry: sports,
    goals,
    highlights,
    amendments: amendmentLog(amendments ?? {}),
  };
}
