#!/bin/bash

cat << EOF
-----------------------------------------------------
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
-----------------------------------------------------
EOF
