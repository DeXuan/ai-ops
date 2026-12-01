#!/usr/bin/env python3
"""站点驾驶舱 · nginx log collector.

Run on the server (needs read access to /var/log/nginx):
    python3 cockpit/collect.py --out /var/www/ai-ops/cockpit/data

Only aggregate numbers are written; raw IPs never leave this process.
"""
from __future__ import annotations

import argparse
import datetime as dt
import gzip
import json
import os
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import unquote, urlparse

LOG_RE = re.compile(
    r'^(?P<ip>\S+) \S+ \S+ \[(?P<ts>[^\]]+)\] '
    r'"(?P<method>[A-Z]+) (?P<path>[^"]*?) HTTP/[^"]+" '
    r'(?P<status>\d{3}) (?P<bytes>\d+|-) '
    r'"(?P<ref>[^"]*)" "(?P<ua>[^"]*)"'
)
BOT_RE = re.compile(r"bot|spider|crawl|slurp|python-requests|curl|wget|headless|scan", re.I)
RESERVED = {"data", "assets", "fonts", "api", "static"}
APP_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,40}$")
DEFAULT_INTERNAL_HOSTS = ("localhost",)


def log(*args) -> None:
    print("[cockpit]", *args, file=sys.stderr, flush=True)


def parse_ts(value: str) -> dt.datetime | None:
    try:
        return dt.datetime.strptime(value, "%d/%b/%Y:%H:%M:%S %z")
    except ValueError:
        return None


def open_log(path: Path):
    if path.suffix == ".gz":
        return gzip.open(path, "rt", encoding="utf-8", errors="replace")
    return path.open("r", encoding="utf-8", errors="replace")


def app_of(path: str) -> str:
    path = unquote(path.split("?", 1)[0])
    if not path.startswith("/web/"):
        return ""
    rest = path[len("/web/") :]
    if not rest:
        return ""
    first = rest.split("/", 1)[0]
    return first if first and first not in RESERVED else ""


def load_apps(path: str) -> list[dict]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    apps = data.get("apps", data if isinstance(data, list) else [])
    return [
        {
            "id": a.get("id", ""),
            "title": a.get("title", ""),
            "category": a.get("category", ""),
            "path": a.get("path", f"/web/{a.get('id', '')}/"),
        }
        for a in apps
        if a.get("id")
    ]


def collect(
    apps_path: str,
    logs_dir: str,
    days: int,
    now: dt.datetime,
    portal_paths: list[str] | None = None,
    internal_hosts: tuple[str, ...] = DEFAULT_INTERNAL_HOSTS,
    home_path: str | None = None,
    catalog_path: str | None = None,
) -> dict:
    apps = load_apps(apps_path)
    app_ids = {a["id"] for a in apps}
    cutoff = now - dt.timedelta(days=days)
    cutoff7 = now - dt.timedelta(days=7)
    cutoff14 = now - dt.timedelta(days=14)
    day_keys = [(now.date() - dt.timedelta(days=i)).isoformat() for i in range(days - 1, -1, -1)]
    trend_dates = [(now.date() - dt.timedelta(days=i)).isoformat() for i in range(29, -1, -1)]

    home_inbound = Counter()
    catalog_inbound = Counter()
    extra_inbound = Counter()
    portal_files: list[str] = []

    def count_links(raw: str, target: Counter) -> None:
        path = Path(raw)
        if not path.exists():
            return
        portal_files.append(str(path))
        text = path.read_text(encoding="utf-8", errors="replace")
        for match in re.finditer(r"/web/([a-z0-9-]+)/", text):
            aid = match.group(1)
            if aid in app_ids:
                target[aid] += 1

    if home_path:
        count_links(home_path, home_inbound)
    if catalog_path:
        count_links(catalog_path, catalog_inbound)
    for raw in portal_paths or []:
        count_links(raw, extra_inbound)
    inbound = home_inbound + catalog_inbound + extra_inbound

    req = Counter()
    req7 = Counter()
    req_prev7 = Counter()
    ips = defaultdict(set)
    ips7 = defaultdict(set)
    ips_prev7 = defaultdict(set)
    day_app = defaultdict(Counter)
    err = Counter()
    err7 = Counter()
    nbytes = Counter()
    last_seen = {}
    bot = Counter()
    ref_kind = defaultdict(Counter)
    ref_host = defaultdict(Counter)
    daily_req = Counter()
    daily_ips = defaultdict(set)

    total_req = 0
    total_req7 = 0
    total_ips: set[str] = set()
    total_ips7: set[str] = set()
    portal = Counter()
    portal_ips = defaultdict(set)
    unknown = Counter()
    lines_scanned = 0
    lines_in_window = 0
    used_files: list[str] = []

    log_path = Path(logs_dir)
    files = sorted(
        [p for p in log_path.glob("access.log*") if p.is_file()],
        key=lambda p: (p.suffix == ".gz", p.name),
    )
    for path in files:
        used_files.append(path.name)
        try:
            with open_log(path) as fh:
                for line in fh:
                    lines_scanned += 1
                    m = LOG_RE.match(line)
                    if not m:
                        continue
                    ts = parse_ts(m.group("ts"))
                    if not ts or ts < cutoff:
                        continue
                    lines_in_window += 1
                    ip = m.group("ip")
                    raw_path = m.group("path").split("?", 1)[0]
                    if any(raw_path.startswith(f"/web/{r}/") for r in RESERVED):
                        continue
                    status = int(m.group("status"))
                    size = int(m.group("bytes")) if m.group("bytes") != "-" else 0
                    ua = m.group("ua")
                    is_bot = bool(BOT_RE.search(ua))
                    day = ts.date().isoformat()

                    total_req += 1
                    total_ips.add(ip)
                    daily_req[day] += 1
                    daily_ips[day].add(ip)
                    if ts >= cutoff7:
                        total_req7 += 1
                        total_ips7.add(ip)
                    elif ts >= cutoff14:
                        pass

                    if raw_path in ("/", "/web", "/web/"):
                        portal["requests"] += 1
                        portal_ips["all"].add(ip)
                        if ts >= cutoff7:
                            portal["requests_7d"] += 1
                            portal_ips["7d"].add(ip)

                    app = app_of(raw_path)
                    if not app:
                        continue
                    if app not in app_ids:
                        if APP_ID_RE.match(app):
                            unknown[app] += 1
                        continue
                    req[app] += 1
                    ips[app].add(ip)
                    nbytes[app] += size
                    if status >= 400:
                        err[app] += 1
                    if is_bot:
                        bot[app] += 1
                    if app not in last_seen or ts > last_seen[app]:
                        last_seen[app] = ts
                    if ts >= cutoff7:
                        req7[app] += 1
                        ips7[app].add(ip)
                        if status >= 400:
                            err7[app] += 1
                    elif ts >= cutoff14:
                        req_prev7[app] += 1
                        ips_prev7[app].add(ip)
                    if ts >= cutoff:
                        day_app[app][ts.date().isoformat()] += 1

                    ref = m.group("ref")
                    if not ref or ref == "-":
                        ref_kind[app]["direct"] += 1
                    else:
                        host = urlparse(ref).hostname or ""
                        if any(host.endswith(h) for h in internal_hosts):
                            ref_kind[app]["internal"] += 1
                        else:
                            ref_kind[app]["external"] += 1
                            if host:
                                ref_host[app][host] += 1
        except OSError as exc:
            log("skip", path.name, exc)

    out_apps = []
    for app in apps:
        aid = app["id"]
        total = req[aid]
        recent = req7[aid]
        prev7 = req_prev7[aid]
        links = inbound[aid]
        home_links = home_inbound[aid]
        catalog_links = catalog_inbound[aid]
        status = "zero" if total == 0 else ("low" if total < 5 or len(ips[aid]) < 2 else "active")
        if total == 0:
            action = "orphan" if links == 0 else ("catalog_only" if home_links == 0 else "hidden")
        elif total < 5:
            action = "low"
        else:
            action = "active"
        delta7 = None if prev7 == 0 else round(((recent - prev7) / prev7) * 100, 1)
        out_apps.append(
            {
                **app,
                "requests_30d": total,
                "requests_7d": recent,
                "requests_prev7": prev7,
                "delta_7d": delta7,
                "inbound_links": links,
                "home_inbound": home_links,
                "catalog_inbound": catalog_links,
                "action": action,
                "unique_30d": len(ips[aid]),
                "unique_7d": len(ips7[aid]),
                "unique_prev7": len(ips_prev7[aid]),
                "trend_30d": [day_app[aid].get(d, 0) for d in trend_dates],
                "trend_14d": [day_app[aid].get(d, 0) for d in trend_dates[-14:]],
                "errors_30d": err[aid],
                "errors_7d": err7[aid],
                "bytes_30d": nbytes[aid],
                "bot_share": round((bot[aid] / total) * 100, 1) if total else 0,
                "last_seen": last_seen[aid].isoformat(timespec="seconds") if aid in last_seen else "",
                "referers": dict(ref_kind[aid]),
                "top_external": [h for h, _ in ref_host[aid].most_common(3)],
                "status": status,
            }
        )
    out_apps.sort(key=lambda x: (x["requests_30d"], x["requests_7d"]), reverse=True)

    return {
        "schema_version": 2,
        "generated_at": now.isoformat(timespec="seconds"),
        "window_days": days,
        "log_files": used_files,
        "lines_scanned": lines_scanned,
        "lines_in_window": lines_in_window,
        "totals": {
            "requests_30d": total_req,
            "requests_7d": total_req7,
            "unique_30d": len(total_ips),
            "unique_7d": len(total_ips7),
            "apps_total": len(apps),
            "apps_active": sum(1 for a in out_apps if a["requests_30d"] > 0),
            "apps_zero": sum(1 for a in out_apps if a["requests_30d"] == 0),
            "apps_low": sum(1 for a in out_apps if a["status"] == "low"),
            "apps_orphan": sum(1 for a in out_apps if a["action"] == "orphan"),
            "apps_catalog_only": sum(1 for a in out_apps if a["action"] == "catalog_only"),
            "apps_hidden": sum(1 for a in out_apps if a["action"] == "hidden"),
            "apps_linked": sum(1 for a in out_apps if a["inbound_links"] > 0),
            "inbound_links": sum(a["inbound_links"] for a in out_apps),
        },
        "trend_dates": trend_dates,
        "portal_files": portal_files,
        "portal_home": home_path or "",
        "portal_catalog": catalog_path or "",
        "portal": {
            "requests_30d": portal["requests"],
            "requests_7d": portal["requests_7d"],
            "unique_30d": len(portal_ips["all"]),
            "unique_7d": len(portal_ips["7d"]),
        },
        "apps": out_apps,
        "unknown": [{"id": k, "requests_30d": v} for k, v in unknown.most_common(20)],
        "daily": [
            {"date": d, "requests": daily_req[d], "unique": len(daily_ips[d])} for d in day_keys
        ],
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apps", default=os.environ.get("AI_OPS_APPS", "apps.json"))
    ap.add_argument("--logs", default="/var/log/nginx")
    ap.add_argument("--out", default="cockpit-data")
    ap.add_argument("--days", type=int, default=30)
    ap.add_argument("--now", help="ISO time for reproducible tests")
    ap.add_argument(
        "--portal-home",
        default=os.environ.get("AI_OPS_PORTAL_HOME", "index.html"),
        help="portal homepage used for home inbound links",
    )
    ap.add_argument(
        "--portal-catalog",
        default=os.environ.get("AI_OPS_PORTAL_CATALOG", "apps-all.html"),
        help="full catalog page used for catalog inbound links",
    )
    ap.add_argument(
        "--portal",
        default=os.environ.get("AI_OPS_PORTAL", ""),
        help="extra comma-separated portal HTML files",
    )
    ap.add_argument(
        "--internal-host",
        action="append",
        dest="internal_hosts",
        help="hostname suffix treated as internal referer (repeatable)",
    )
    args = ap.parse_args()

    now = dt.datetime.fromisoformat(args.now) if args.now else dt.datetime.now().astimezone()
    if now.tzinfo is None:
        now = now.astimezone()
    data = collect(
        args.apps,
        args.logs,
        args.days,
        now,
        [p for p in args.portal.split(",") if p.strip()],
        tuple(args.internal_hosts or DEFAULT_INTERNAL_HOSTS),
        args.portal_home,
        args.portal_catalog,
    )
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    text = json.dumps(data, ensure_ascii=False, indent=2)
    (out / "latest.json").write_text(text, encoding="utf-8")
    (out / "cockpit.json").write_text(text, encoding="utf-8")
    (out / f"cockpit-{now.date().isoformat()}.json").write_text(text, encoding="utf-8")
    log(
        "wrote",
        out / "latest.json",
        "requests=",
        data["totals"]["requests_30d"],
        "apps_active=",
        data["totals"]["apps_active"],
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
