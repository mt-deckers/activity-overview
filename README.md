# Activity Overview

Monthly and yearly distance charts, plus goal tracking, for walking / running /
cycling / swimming. A static page with no build step: the browser reads the YAML in
`data/` and does the aggregation itself.

## Run locally

`python3 -m http.server 54587`

## Deploy

Just push. [live](https://mt-deckers.github.io/activity-overview/)

## Where the numbers come from

```
data/2026-10.yml     one file per month, written by import_fit.py - never edit by hand
data/amendments.yml  every manual correction, with the reason - never touched by import
data/sports.yml      which sports are charted, their colour and unit
data/goals.json      the goal list
data/highlights.yml  the highlight strip: one window of months, a few chosen slots
vendor/js-yaml.min.js  the only third-party file in the repo, vendored rather than CDN
package.json         "type": "module" plus the test script. No dependencies, no build.
```

**Month files are machine-owned and disposable; `amendments.yml` is human-owned and
permanent.** Anything typed by hand survives a re-import only if it lives in
amendments. `add` is the only operation there and it may be negative -- that is how a
car ride the watch logged as a walk gets removed.

## Importing a watch export

COROS exports FIT (not TCX: its `Sport` attribute is a three-value enum that collapses
walking and swimming into `Other`). An export holds everything the watch ever recorded,
so the **range** decides which months get written:

```
python3 import_fit.py --range 2026-01..2026-12 exportSportData_<id>_<date>/
```

Each month in range is rewritten wholesale. Sessions outside it are counted and
reported, not an error. Stdlib only -- no pip, no Docker needed.

The importer wants a **directory**. COROS sometimes hands you a flat `.zip` of the
whole export instead, so unpack it first:

```
unzip -q exportSportData_<id>_<date>.zip -d export/
python3 import_fit.py --range 2026-11..2026-11 export/
```

(The `.zip` *bundles inside* an export are a different thing -- a multi-sport activity
splits into several `.fit` segments and ships as one zip. The importer reads those
itself.) Raw exports are gitignored; they run to hundreds of MB and the numbers in
`data/` are the only thing worth committing.

Re-importing an open month is normal: it is rewritten from the newer export. Just do
not amend a month until it has closed, or the amendment double-counts against the
fuller re-import.

## Adding a sport

Add a key to `data/sports.yml`. If the watch records it with a distance, give it the
FIT `sport` id and the importer picks it up; otherwise build it from `amendments.yml`.
A sport measured in anything but km gets its own chart rather than sharing the
distance axis.

## The highlight strip

`data/highlights.yml` is the "year in review" at the top of the page: one window of
months, summarised as a handful of cards. The window is **stated, never inferred** --
a review written for 2026 keeps saying what it said once 2027 starts.

```yaml
title: Year in Review
from: "2026-01"    # inclusive
to: "2026-12"      # inclusive
items:
  - {type: all, label: "Everything, together"}
  - {type: sport, sport: ran}
  - {type: text, label: "Best run", value: "10.14 km in 00:57:37", note: "23.08.2026"}
```

Three slot types, and there is no fourth:

```
all      every sport in sports.yml measured in `unit` (default km), summed
sport    one sport key, or a list of them summed together: [walked, ran]
text     free text, for everything the numbers cannot know
```

`label` is optional -- `all` falls back to "Total distance" and `sport` to the registry
label. `note` adds a grey sub-line to any slot. Slots render in the order written, three
across on a wide screen; add a fourth and it wraps. `show: false` hides the section, and
deleting the file does the same.

A slot naming a sport that is not in `sports.yml` is **dropped, not zeroed** -- a typo
must not read as "you swam nothing" -- and says so in the console. Same for a `sport`
list that mixes units: kilometres and reps are not added together.

The window may run past the newest data; that is just a review of a year still going,
and the console says how many months are still to come. A window reaching back before
`START` is the one real mistake, since those months never load -- the test suite fails
on it.

## Retiring a goal

A goal in `data/goals.json` is met or it is retired -- nothing is inferred from the
calendar. `progress.done` is three-state:

```
true        met. green tick, no bar
false       still running. grey circle, progress bar
"retired"   given up on. greyed out, no marker, no bar
```

A yearly goal (one with `progress.activity`) ticks itself off as soon as the charted
distance passes `target`, so it never needs `done: true` -- but it will keep showing a
part-filled bar forever once the year is over, which is what `"retired"` is for. The
row stays in the list; put the final figure in `subtext` if it is worth keeping.

## Tests

`./run.sh` prints the Docker one-liners. With node and pytest already installed:

```
npm test                 # or: node --test 'test/*.test.js'
python3 -m pytest -q
```

- `test/aggregate.test.js` -- the aggregation, on synthetic input, plus the time-based
  rules (`dataIssues`) exercised at fixed clocks: a month file dated in the future, an
  amendment on a month that has not ended, a system clock behind the data
- `test/data.test.js` -- the real `data/` directory: that every sport has a registry
  entry, that every amendment names a reason, that every goal states a `done` the
  renderer understands, that every highlight slot resolves against the registry, and
  that the yearly totals still
  reproduce the old spreadsheet. It never asserts a value for the current month, since
  an open month keeps changing. `LAST_CLOSED` at the top marks how far the pinned
  historical figures reach -- it is a coverage marker, not a chore, and leaving it
  alone forever breaks nothing. Newer months are still checked structurally; they are
  just not reconciled against the old spreadsheet.
- `test_import_fit.py` -- the importer, including a pass over the full export if one
  is present


start local server via:
python3 -m http.server 54587

Watch the project here:
https://github.com/mt-deckers/activity-overview

Check the deployments here:
https://github.com/mt-deckers/activity-overview/deployments

See the latest deployment here:
https://mt-deckers.github.io/activity-overview/
-----------------------------------------------------

import a watch export (the range decides what gets written, not the export):

  python3 import_fit.py --range 2026-01..2026-12 exportSportData_<id>_<date>/

run the tests:

  docker run --rm -v \$(pwd):/app -w /app node:22-alpine node --test 'test/*.test.js'
  docker run --rm -v \$(pwd):/app -w /app python:3.12-slim sh -c \\
    "pip install pytest -q --root-user-action=ignore && python -m pytest -q"
