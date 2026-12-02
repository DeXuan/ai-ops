# Changelog

## 0.7.0 — 2026-12-02

- KB bookmark importer (`kb/import_bookmarks.py`): parses Netscape HTML,
  classifies by folder/domain, filters session/private/duplicate URLs, writes
  a manifest, fetches article bodies into Markdown, and optionally ingests.
  Supports resumable batches (`--limit`), `--retry-failed`, `--no-proxy`,
  and `--include-work` (Work links are listed but not fetched by default).
- `.gitignore`: bookmark manifests and fetched content stay private.

## 0.6.0 — 2026-12-01

- New `kb/` module: local-first RAG knowledge base with SQLite FTS5,
  optional sentence-transformers vectors, hybrid RRF retrieval, cited answers,
  and a single-file UI.

## 0.5.0 — 2026-12-01

- Shared `ui-kit.mjs` inlined into all three builds: `esc`, `toast`,
  `trapFocus`, `callAi` no longer duplicated.
- Radar server-side interest config: UI exports `interests.json`; collector
  adds a +25 pre-selection bonus for matching candidates.

## 0.4.1 — 2026-12-01

- Cockpit: per-app 30-day trend series in addition to 14-day compatibility.

## 0.4.0 — 2026-12-01

- Radar: starred-tag interest profile now boosts ranking (not just filters).
- Security: CSP meta in all three single-file apps; AI guard on dedicated
  `/web-ai/v1/`; cron runs as non-root `aiops` with adm-group log access.
- Ops: deploy/cron scripts support `CRON_USER`; nginx security header template.

## 0.3.1 — 2026-12-01

- AI guard service: separate `/web-ai/v1/` endpoint with model allowlist,
  `max_tokens`/body/message caps and per-IP rate limiting.

## 0.3.0 — 2026-12-01

- Money X-Ray rules: multi-condition engine (`all`/`any`, text/amount/type
  operators, ordered stop), hit-count preview, legacy rule migration.
- Money X-Ray budgets: 95% near-limit callout in addition to 80% warn.

## 0.2.1 — 2026-12-01

- Cockpit health probe: four states (`up/degraded/down/unknown`), state
  history, state-change alerts, configurable slow threshold.
- Money X-Ray: recurring payment confirmation per month, included in backup.
- Radar: HN top-comment excerpts for the three selected candidates, shown as
  community evidence and passed to the LLM; atomic cache/seen/index writes;
  richer RSS `content:encoded`; per-item AI fill after a failed batch;
  starred-tag interest profile and “★ 关注” filter.
- Money X-Ray: filter `交易关闭/失败` rows, use `交易对方` as remark fallback.

## 0.2.0 — 2026-12-01

- **Radar**: RSS feed (`feed.xml`), main-flow integration test, atomic-safe
  JSON repair, source cache/seen fixes.
- **Money X-Ray**: Alipay/WeChat CSV headers and preamble, amount-range rules,
  recurring `next_due`/confidence, 80% budget warnings, backup restore confirm.
- **Cockpit**: weekly health probes (`probe.py`), health dots/detail, CSP and
  frame headers in the example nginx snippets, sticky header/first column,
  mobile column hiding, debounced search.
- **Tooling**: stricter build asset guard, content-equal `--check`, broader
  release check, shared LLM tests, CI probe tests.

## 0.1.0 — 2026-12-01

Initial public release.

- **Radar**: HN/GitHub/Product Hunt ingestion, per-source cache/fallback,
  cross-day URL dedup, deterministic shortlist, AI idea cards with honest
  fallback, tags, history, source health.
- **Money X-Ray**: finance JSON/CSV import, stable import IDs and duplicate
  detection, keyword rules, monthly X-ray, fixed-cost detection, category
  budgets, account summary, fund diagnostics, aggregate-only AI.
- **Cockpit**: nginx log aggregation, home vs catalog inbound links, action
  classification (orphan/catalog-only/hidden/low/active), 7/30-day metrics,
  14-day trends, per-app detail drawer, Basic Auth example.
- Build: single-file frontends, stdlib Python collectors, CI, unit tests,
  Playwright smoke tests, architecture/data-schema docs, MIT license.
