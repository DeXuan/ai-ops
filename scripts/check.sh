#!/usr/bin/env bash
# One-command local gate: compile, unit tests, build.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

python -m compileall -q shared radar cockpit kb scripts
python -m unittest shared/tests/test_llm.py
python -m unittest shared/tests/test_ai_guard.py
python -m unittest radar/tests/test_collect.py
python -m unittest cockpit/tests/test_collect.py
python -m unittest cockpit/tests/test_probe.py
python -m unittest kb/tests/test_core.py
python -m unittest kb/tests/test_import_bookmarks.py
node --test radar/tests/core.test.mjs
node --test moneyx/tests/core.test.mjs
node --test cockpit/tests/core.test.mjs
node --test shared/tests/ui-kit.test.mjs
python scripts/build_app.py radar
python scripts/build_app.py moneyx
python scripts/build_app.py cockpit
python scripts/release_check.py
python scripts/build_app.py radar --check
python scripts/build_app.py moneyx --check
python scripts/build_app.py cockpit --check
echo "check: OK"
