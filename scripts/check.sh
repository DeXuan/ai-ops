#!/usr/bin/env bash
# One-command local gate: compile, unit tests, build.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

python scripts/release_check.py
python -m compileall -q shared radar cockpit scripts
python -m unittest radar/tests/test_collect.py
python -m unittest cockpit/tests/test_collect.py
node --test radar/tests/core.test.mjs
node --test moneyx/tests/core.test.mjs
node --test cockpit/tests/core.test.mjs
python scripts/build_app.py radar
python scripts/build_app.py moneyx
python scripts/build_app.py cockpit
echo "check: OK"
