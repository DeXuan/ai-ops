# Data schemas

All generated JSON uses `schema_version: 2`. Consumers should ignore unknown
fields; producers should not remove fields without bumping the version.

## Radar

### `radar/data/latest.json`

```json
{
  "schema_version": 2,
  "date": "2026-12-01",
  "generated_at": "2026-12-01T08:02:11+08:00",
  "ai_generated": true,
  "ai_stage": "full",
  "model": "gpt-4o-mini",
  "memo": "一句忠告",
  "source_counts": { "HN": 12, "GitHub": 6, "ProductHunt": 6 },
  "source_status": {
    "HN": { "ok": true, "count": 12 },
    "GitHub": { "ok": false, "count": 6, "stale": true, "error": "..." }
  },
  "item_count": 24,
  "dedup_skipped": 4,
  "ideas": [
    {
      "id": "2026-12-01-1",
      "title": "中文名 · ENGLISH",
      "one_liner": "一句话",
      "need": "谁在什么场景反复遇到什么麻烦",
      "evidence": [{ "source": "HN", "title": "...", "url": "https://..." }],
      "community": ["HN 顶层评论摘录"],
      "why_now": "...",
      "fit": "...",
      "duplicate_of": null,
      "mvp": ["步骤 1", "步骤 2", "步骤 3"],
      "scores": { "need": 9, "fit": 8, "feasible": 7, "distribution": 6 },
      "total": 77.5,
      "tags": ["工具", "财务"],
      "risks": "..."
    }
  ],
  "rejected": [{ "title": "...", "reason": "..." }],
  "top_item": "..."
}
```

`ai_stage`:

- `full`: AI wrote all cards.
- `select_only`: AI failed; cards are deterministic shortlist cards.
- `heuristic`: no AI; hottest items only.

### `radar/data/index.json`

```json
{
  "generated_at": "...",
  "dates": [
    { "date": "2026-12-01", "generated_at": "...", "ai_stage": "full", "ideas": 3, "titles": ["..."] }
  ]
}
```

### `radar/data/interests.json`

Optional server-side interest config, exported from the UI's “关注配置” button:

```json
{ "tags": ["AI", "财务"] }
```

`radar/collect.py` adds a +25 score bonus to candidates whose title/summary
contains one of these words during pre-selection.

### `radar/data/seen.json`

`{ "https://example.com/story": "2026-12-01" }` — URL to last-seen date.
Entries older than 14 days are pruned.

### Browser state

- `radar.interests.v1`: array of starred tag names.
- `radar.decisions.v1`: `{ [ideaId]: { status: "do"|"skip", reason, note, at } }`.

### `radar/data/feed.xml`

RSS 2.0 feed of the three latest ideas. Each `<item>` has `title`, `link`,
`guid` (idea id), `description` (one-liner + need + tags) and `pubDate`.

### `radar/data/cache/<source>.json`

```json
{ "date": "2026-12-01", "items": [/* raw source items */] }
```

## Cockpit

### `cockpit/data/latest.json`

```json
{
  "schema_version": 2,
  "generated_at": "2026-12-01T12:00:00+08:00",
  "window_days": 30,
  "log_files": ["access.log"],
  "lines_scanned": 12000,
  "lines_in_window": 11000,
  "totals": {
    "requests_30d": 12000,
    "requests_7d": 7000,
    "unique_30d": 1500,
    "unique_7d": 900,
    "apps_total": 40,
    "apps_active": 3,
    "apps_zero": 37,
    "apps_low": 4,
    "apps_orphan": 2,
    "apps_catalog_only": 10,
    "apps_hidden": 25,
    "apps_linked": 38,
    "inbound_links": 120
  },
  "portal": { "requests_30d": 4000, "requests_7d": 2200, "unique_30d": 1200, "unique_7d": 650 },
  "apps": [
    {
      "id": "demo-app",
      "title": "示例应用",
      "category": "决策与财务",
      "path": "/web/demo-app/",
      "requests_30d": 0,
      "requests_7d": 0,
      "requests_prev7": 0,
      "delta_7d": null,
      "inbound_links": 3,
      "home_inbound": 2,
      "catalog_inbound": 1,
      "action": "hidden",
      "unique_30d": 0,
      "unique_7d": 0,
      "unique_prev7": 0,
      "trend_30d": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      "trend_14d": [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      "errors_30d": 0,
      "errors_7d": 0,
      "bytes_30d": 0,
      "bot_share": 0,
      "status": "zero",
      "last_seen": "",
      "referers": { "internal": 0, "external": 0, "direct": 0 },
      "top_external": []
    }
  ],
  "unknown": [{ "id": "unknown-app", "requests_30d": 21 }],
  "daily": [{ "date": "2026-11-02", "requests": 0, "unique": 0 }],
  "trend_dates": ["2026-11-02", "..."],
  "portal_home": "/var/www/ai-ops/index.html",
  "portal_catalog": "/var/www/ai-ops/apps-all.html"
}
```

### `cockpit/data/probe.json`

```json
{
  "schema_version": 2,
  "generated_at": "...",
  "base": "https://example.com/web",
  "totals": { "apps": 40, "up": 37, "degraded": 1, "down": 2, "unknown": 0,
              "ok": 37, "failed": 2, "consecutive_failures": 3 },
  "apps": {
    "demo-app": {
      "url": "https://example.com/web/demo-app/",
      "checked_at": "...",
      "status_code": 200,
      "ok": true,
      "state": "up",
      "state_since": "...",
      "response_ms": 42.5,
      "cert_days_left": null,
      "consecutive_failures": 0,
      "last_ok_at": "...",
      "error": "",
      "history": [{ "date": "...", "state": "up", "status_code": 200, "response_ms": 42.5 }],
      "alerts": []
    }
  }
}
```

States: `up` (2xx/3xx and fast), `degraded` (2xx/3xx but slow, or 401/403),
`down` (network error, 5xx or other 4xx), `unknown` (never probed). The UI
merges this file with `latest.json` by app id. A probe failure never changes
traffic data.

`action`:

- `orphan`: zero traffic, no inbound link.
- `catalog_only`: zero traffic, only linked from the catalog.
- `hidden`: zero traffic, linked from the homepage.
- `low`: fewer than 5 requests or fewer than 2 unique IPs.
- `active`: everything else.

## Money X-Ray (browser `localStorage`)

| Key | Value |
|---|---|
| `moneyx.records.v1` | `Record[]` |
| `moneyx.holdings.v1` | `Holding[]` |
| `moneyx.rules.v1` | `Rule[]` |
| `moneyx.budgets.v1` | `{ [YYYY-MM]: { [category]: number } }` |
| `moneyx.recurring.v1` | `{ [category]: { confirmed: [YYYY-MM], skipped: [YYYY-MM] } }` |
| `moneyx.ai.last` | timestamp of the last AI call (30s cooldown) |

### Record

```json
{
  "id": "2026-11-01-expense-100-餐饮",
  "date": "2026-11-01",
  "type": "expense",
  "amount": 100,
  "category": "餐饮",
  "account": "微信",
  "remark": "午饭",
  "status": "交易成功",
  "importedId": "ext-TX001",
  "externalId": "TX001",
  "ruleKeyword": "星巴克"
}
```

`importedId` is assigned before rules run and is the stable key for import
deduplication. When the source exposes a transaction id (`交易号` / `交易单号` /
`流水号`), it becomes `importedId` (`ext-…`); otherwise a content hash is used.
`externalId` keeps the raw source id. Closed/failed transactions are dropped;
when `商品说明` is empty, `交易对方` fills `remark`. `ruleKeyword` is optional
provenance.

### Rule

```json
{
  "id": "rule-...",
  "enabled": true,
  "match": "all",
  "conditions": [
    { "field": "remark", "op": "contains", "value": "星巴克" },
    { "field": "amount", "op": "between", "value": [20, 100] },
    { "field": "type", "op": "is", "value": "expense" }
  ],
  "actions": { "category": "咖啡", "account": "微信" },
  "stop": true
}
```

- `field`: `remark | category | account | amount | type`
- ops: `contains | equals | notContains` (text), `gte | lte | between` (amount), `is` (type)
- `match`: `all` (AND) or `any` (OR)
- `stop`: stop evaluating further rules after this match

Rules run in array order. Legacy rules (`{ keyword, minAmount, maxAmount, type,
category, account }`) are still accepted and converted on load, so old backups
keep working.

### Holding

```json
{ "code": "110011", "name": "基金名", "amount": 60000, "cost": 55000,
  "currentValue": 62000, "theme": "主动权益", "feeRate": 1.5 }
```

Recurring items also expose `confidence`, `nextDue` and `priceChange`.
`moneyx.recurring.v1` stores per-category month confirmations; the report
shows “本月已确认” after the user clicks 确认已付.
Budget status is `none | ok | warn | over` (`warn` at >= 80%; the report calls
out >= 95% separately and lists over-budget amounts).

### Import formats

- Finance JSON: an array, or `{ "records": [...] }` (compatible with
  fin-tracker backups).
- Finance CSV: `日期,金额,收支类型,类别,账户,备注` (UTF-8 BOM ok).
- Holdings CSV: `代码,名称,金额,成本,当前市值,主题,费率`.
- Money X-Ray backup: `{ "app": "moneyx", "schema_version": 2, "records": [...],
  "holdings": [...], "rules": [...], "budgets": {...} }`.

## Versioning

- `schema_version` is present on generated JSON and Money X-Ray backups.
- Additive fields do not require a version bump.
- Renaming/removing a field requires a bump and a UI fallback.
