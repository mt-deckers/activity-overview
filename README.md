# Activity Overview

Monthly and yearly distance charts, plus goal tracking, for walking / running /
cycling / swimming. A static page with no build step: the browser reads the YAML in
`data/` and does the aggregation itself.

## Run locally

`python3 -m http.server 8000`

## Deploy

Just push. [live](https://mt-deckers.github.io/activity-overview/)

## Where the numbers come from

```
data/2026-10.yml     one file per month, written by import_fit.py - never edit by hand
data/amendments.yml  every manual correction, with the reason - never touched by import
data/sports.yml      which sports are charted, their colour and unit
data/goals.json      the goal list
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

## Adding a sport

Add a key to `data/sports.yml`. If the watch records it with a distance, give it the
FIT `sport` id and the importer picks it up; otherwise build it from `amendments.yml`.
A sport measured in anything but km gets its own chart rather than sharing the
distance axis.

## Tests

`./run.sh` prints the two commands. `test/*.test.js` covers the aggregation,
`test_import_fit.py` covers the importer.
