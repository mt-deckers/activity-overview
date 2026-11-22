// Everything that touches the network or the YAML parser. aggregate.js stays pure.

import { START, monthRange, currentMonth, buildData, amendmentLog } from "./aggregate.js";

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

  const [sports, amendments, goals, ...files] = await Promise.all([
    fetchYaml("data/sports.yml"),
    fetchYaml("data/amendments.yml", { optional: true }),
    fetch("data/goals.json").then((r) => r.json()),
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
  return { ...built, registry: sports, goals, amendments: amendmentLog(amendments ?? {}) };
}
