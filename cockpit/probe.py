#!/usr/bin/env python3
"""Lightweight weekly health probe for cockpit apps.

Run on the server:
    python3 cockpit/probe.py --apps /var/www/ai-ops/data/apps.json \
      --base https://127.0.0.1:9006/web --insecure --out /var/www/ai-ops/cockpit/data

It writes probe.json next to the cockpit dashboard. The collector stays offline;
probe failures never modify the traffic JSON.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import json
import ssl
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path


def log(*args) -> None:
    print("[probe]", *args, file=sys.stderr, flush=True)


def probe_url(
    url: str, timeout: float = 5, insecure: bool = False, host: str | None = None
) -> dict:
    headers = {"User-Agent": "ai-ops-probe/1.0", "Accept": "*/*"}
    if host:
        headers["Host"] = host
    req = urllib.request.Request(url, method="HEAD", headers=headers)
    ctx = ssl._create_unverified_context() if insecure else ssl.create_default_context()
    # Health targets are local; bypass any environment HTTP(S)_PROXY.
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=ctx)
    )
    started = time.monotonic()
    status = 0
    error = ""
    try:
        with opener.open(req, timeout=timeout) as resp:
            status = int(resp.status)
            ok = status < 400
            error = "" if ok else f"HTTP {status}"
    except urllib.error.HTTPError as exc:
        status = int(exc.code)
        ok = status < 400
        error = f"HTTP {status}"
    except Exception as exc:  # noqa: BLE001
        ok = False
        error = f"{type(exc).__name__}: {exc}"[:160]
    elapsed = round((time.monotonic() - started) * 1000, 1)
    return {
        "url": url,
        "checked_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "status_code": status,
        "ok": ok,
        "response_ms": elapsed,
        "cert_days_left": None,
        "error": error,
    }


def run(
    apps: list[dict],
    base: str,
    *,
    timeout: float = 5,
    workers: int = 8,
    insecure: bool = False,
    host: str | None = None,
    previous: dict | None = None,
) -> dict:
    base = base.rstrip("/")
    prev_apps = (previous or {}).get("apps", {})

    def one(app: dict) -> tuple[str, dict]:
        aid = app["id"]
        row = probe_url(f"{base}/{aid}/", timeout=timeout, insecure=insecure, host=host)
        old = prev_apps.get(aid, {})
        row["consecutive_failures"] = 0 if row["ok"] else int(old.get("consecutive_failures", 0)) + 1
        row["last_ok_at"] = row["checked_at"] if row["ok"] else old.get("last_ok_at", "")
        return aid, row

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        rows = dict(pool.map(one, apps))
    ok_count = sum(1 for row in rows.values() if row["ok"])
    return {
        "schema_version": 1,
        "generated_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "base": base,
        "totals": {
            "apps": len(rows),
            "ok": ok_count,
            "failed": len(rows) - ok_count,
            "consecutive_failures": sum(row["consecutive_failures"] for row in rows.values()),
        },
        "apps": rows,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apps", default="apps.json")
    ap.add_argument("--base", default="http://127.0.0.1:8080/web")
    ap.add_argument("--out", default="cockpit-data")
    ap.add_argument("--timeout", type=float, default=5)
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--insecure", action="store_true", help="skip TLS verification for loopback/self-signed")
    ap.add_argument("--host", default="", help="Host header for nginx virtual hosts")
    args = ap.parse_args()

    apps_path = Path(args.apps)
    if not apps_path.exists():
        log("apps file not found:", apps_path)
        return 1
    data = json.loads(apps_path.read_text(encoding="utf-8"))
    apps = data.get("apps", data if isinstance(data, list) else [])
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    previous = {}
    if (out / "probe.json").exists():
        try:
            previous = json.loads((out / "probe.json").read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            previous = {}
    result = run(
        apps,
        args.base,
        timeout=args.timeout,
        workers=args.workers,
        insecure=args.insecure,
        host=args.host or None,
        previous=previous,
    )
    (out / "probe.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    log("wrote", out / "probe.json", "ok=", result["totals"]["ok"], "failed=", result["totals"]["failed"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
