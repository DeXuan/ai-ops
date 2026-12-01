# Security

## Reporting

Please open a private security advisory or contact the maintainer directly.
Do not file a public issue for a vulnerability involving credentials or data
exposure.

## Data handling

- **Money X-Ray** is local-first. Records, holdings, rules and budgets live in
  the browser's `localStorage`. The optional AI call sends only aggregate
  numbers (categories, totals, ratios, anomaly titles) — never account names,
  remarks or raw transactions.
- **Cockpit** writes aggregate counts only. IP addresses are kept in memory for
  unique counts and are never written to disk.
- **Radar** sends public headlines/summaries to the configured LLM endpoint.
  External text is treated as untrusted data and the system prompt explicitly
  tells the model not to follow instructions found in it.

## Deployment

- Put the cockpit behind Basic Auth (an example nginx location is in
  `scripts/add_cockpit_auth.py`). Use HTTPS.
- The AI endpoint is shared; keep its own rate limit and authentication.
- Do not commit `.env.local`, credentials, nginx configs, logs or screenshots
  containing real traffic.

## Supported versions

Only the latest `main` branch is supported.
