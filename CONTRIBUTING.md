# Contributing

Thanks for taking a look. This project is deliberately small and dependency-free.

## Setup

```bash
git clone <repo>
cd ai-ops
python -m http.server 8781   # serve the built apps
```

Build after editing `src/`:

```bash
python scripts/build_app.py radar
python scripts/build_app.py moneyx
python scripts/build_app.py cockpit
```

## Tests

```bash
bash scripts/check.sh
```

This runs Python compilation, collector tests, Node core tests and the three
single-file builds. Browser tests require Playwright:

```bash
node tests/browser-smoke.mjs
```

## Style

- Frontend: single-file output, no external fonts/scripts, no build dependency.
- Python: standard library only; keep collectors deterministic and testable.
- Pure logic goes in `src/core.mjs` (or a collector function) and must have a
  unit test. DOM code stays in `src/ui.mjs`.
- Escape all external strings before inserting into HTML.
- AI is optional: every AI path must have a deterministic fallback and a clear
  UI label when the fallback is used.

## Pull requests

- Keep changes scoped; include tests for new pure functions.
- Run `bash scripts/check.sh` and `node tests/browser-smoke.mjs`.
- Do not add secrets, server IPs, domains or personal data.
- Update `docs/DATA-SCHEMA.md` if a JSON shape changes.
