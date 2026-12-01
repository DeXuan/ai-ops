# Architecture

AI OPS is three small, independently deployable tools that share one idea:
**a static single-file frontend + a tiny stdlib collector + JSON as the contract**.

```
                    ┌──────────────────────────────────────────┐
                    │              browser (static)            │
                    │  radar/dist  moneyx/dist  cockpit/dist   │
                    └───────────────▲──────────────────────────┘
                                    │ fetch JSON
        ┌───────────────────────────┼───────────────────────────┐
        │                           │                           │
┌───────┴────────┐        ┌─────────┴────────┐        ┌─────────┴────────┐
│ radar/collect  │        │ moneyx (local)   │        │ cockpit/collect   │
│ HN/GitHub/PH   │        │ CSV/JSON import  │        │ nginx access.log  │
│ → dedup/cache  │        │ rules/budgets    │        │ + portal HTML     │
│ → AI 3 cards   │        │ localStorage     │        │ → aggregate JSON  │
└───────┬────────┘        └──────────────────┘        └─────────┬────────┘
        │                                                       │
        └─────────────────── data/*.json ──────────────────────┘
```

## Components

### 1. Radar

- `radar/collect.py` fetches Hacker News (Algolia), GitHub Trending and the
  Product Hunt Atom feed.
- Each source is cached under `radar/data/cache/<source>.json`; if a source
  fails, the last 7-day cache is used and the UI marks it stale.
- Items seen in the last 14 days are skipped (`seen.json`) unless that would
  leave fewer than three candidates.
- A deterministic `preselect()` chooses three candidates (Ask HN / Show HN /
  heat, one per source) so the LLM is not asked to rank 60 items.
- The LLM writes the three idea cards. If the AI returns malformed JSON or
  times out, the collector writes rule-based "初筛" cards instead of failing
  or overwriting a previous full result with noise.
- Output: `data/latest.json`, `data/YYYY-MM-DD.json`, `data/index.json`,
  `data/seen.json`, `data/cache/`.

### 2. Money X-Ray

- Pure browser app; no backend and no network calls except the optional AI
  button.
- Imports the JSON backup / CSV of a personal finance app, plus a holdings CSV.
- A small rule engine (keyword → category/account) runs at import time.
- Records receive a stable `importedId` before rules, so re-importing the same
  statement after a rule change does not create duplicates.
- Analysis is deterministic: monthly summary, category changes, anomalies,
  fixed costs, budgets, account summary, fund concentration/fees.
- AI receives only aggregate numbers (no account names, remarks or raw rows).

### 3. KB (knowledge base)

- `kb/ingest.py` scans `md/txt/html/pdf/docx`, chunks by headings, stores in
  SQLite (`documents`, `chunks`, FTS5, optional embedding BLOBs).
- `kb/search.py` fuses FTS5 and optional vector results with RRF; `ask()` builds
  a numbered context and requires citations.
- `kb/server.py` is a stdlib HTTP API + single-file UI; bind to localhost and
  put it behind nginx Basic Auth for remote use.

### 4. Cockpit

- `cockpit/collect.py` parses nginx combined logs (plain or `.gz`) for a
  configurable window.
- It also parses portal HTML to count `/web/<app>/` links separately for the
  homepage and the full catalog.
- Actions:
  - `orphan`: zero traffic and zero links.
  - `catalog_only`: zero traffic, only linked from the full catalog.
  - `hidden`: zero traffic, linked from the homepage.
  - `low`: fewer than 5 requests.
  - `active`: everything else.
- A separate weekly `probe.py` job records status code, latency and
  consecutive failures per app; it writes `probe.json` and never touches the
  traffic JSON.
- Only aggregate counts are written; IP addresses are kept in memory for
  unique counts and never persisted.
- The dashboard is served behind Basic Auth by the example nginx snippet.

## Build system

`scripts/build_app.py <app>` inlines `src/index.html`, `src/style.css`,
`src/core.mjs` and `src/ui.mjs` into a single `dist/index.html`. `core.mjs`
contains pure functions and is tested directly with `node --test`; `ui.mjs`
owns the DOM. This keeps the shipped artifact dependency-free while still
allowing unit tests.

## Deployment topology (example)

- Static files: `$WEB_ROOT/{radar,moneyx,cockpit}/`
- Collectors: `$OPS_ROOT/{radar,cockpit,shared}/`
- Cron: `/etc/cron.d/ai-ops` (runs as a dedicated non-root `aiops` user;
  `adm` group read access for nginx logs)
- The reverse proxy serves `$WEB_ROOT` under `/web/`; cockpit has an extra
  `location ^~ /web/cockpit/` with Basic Auth; `/web-ai/v1/` goes through
  `shared/ai_guard.py` (model allowlist, token/body caps, per-IP limit).

## Design principles

1. **Local-first by default.** Personal finance data never leaves the browser.
2. **Deterministic before generative.** Math, dedup and classification are
   code; AI is used only for synthesis where it adds leverage.
3. **Single-file delivery.** No CDN, no bundler, no runtime dependency.
4. **Fail visibly and honestly.** AI fallbacks are labelled; stale sources are
   marked; zero-traffic is not confused with "dead".
5. **Aggregate, don't collect.** The cockpit stores counts, not visitors.
