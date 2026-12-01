# Security

## Reporting

Please open a private security advisory or contact the maintainer directly.
Do not file a public issue for a vulnerability involving credentials or data
exposure.

## Data handling

- **Money X-Ray** is local-first. Records, holdings, rules and budgets live in
  the browser's `localStorage`. The optional AI call sends only aggregate
  numbers (categories, totals, ratios, anomaly kinds/titles), category/theme
  names and at most the fund concentration ratios — never account names,
  remarks, raw transactions or individual fund names.
- **Cockpit** writes aggregate counts only. IP addresses are kept in memory for
  unique counts and are never written to disk.
- **Radar** sends public headlines/summaries to the configured LLM endpoint.
  TLS is verified by default; `AI_INSECURE=1` exists only for a loopback
  self-signed endpoint and should not be used across a network.
  External text is treated as untrusted data and the system prompt explicitly
  tells the model not to follow instructions found in it.

## Deployment

- Put the cockpit behind Basic Auth (see `deploy/nginx-cockpit.conf`) and
  verify with `scripts/check_cockpit_auth.sh`. Use HTTPS.
- The built pages include a CSP meta tag; also apply
  `deploy/nginx-security-headers.conf` (CSP, frame denial, nosniff) and run
  collectors as a dedicated `CRON_USER` (`aiops`) with only the needed read
  access (nginx logs via `adm`).
- The AI endpoint is shared; keep its own rate limit, authentication, model
  allowlist and request-size/`max_tokens` caps. `limit_req` is not auth.
- The browser apps use `/web-ai/v1/` served by `shared/ai_guard.py` (model
  allowlist, token/body/message caps, per-IP rate limit). The shared `/ai/v1/`
  still needs auth/quota at the gateway.
- Do not commit `.env.local`, credentials, nginx configs, logs or screenshots
  containing real traffic.

## Supported versions

Only the latest `main` branch is supported.
