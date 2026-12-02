#!/usr/bin/env python3
"""Import a Netscape bookmarks HTML export into the KB.

    python kb/import_bookmarks.py bookmarks.html --manifest kb/data/bookmarks_manifest.json

Default behaviour:
  - classify by folder/domain
  - skip empty titles, session URLs, localhost/private hosts, exact duplicates
  - fetch article bodies for Learning/AI/Dev/Life/ReadLater/Job (max 50)
  - write Markdown under kb_docs/bookmarks/<category>/
  - optionally index with --ingest
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html.parser
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from pathlib import Path

try:
    from . import ingest as kb_ingest
except ImportError:  # noqa: F401
    import ingest as kb_ingest

ARTICLE_DOMAINS = (
    "mp.weixin.qq.com",
    "www.cnblogs.com",
    "blog.csdn.net",
    "bbs.csdn.net",
    "zhuanlan.zhihu.com",
    "www.jianshu.com",
    "juejin.cn",
    "www.aboutyun.com",
    "www.360doc.com",
)
AI_DOMAINS = (
    "openai.com",
    "claude.ai",
    "anthropic.com",
    "siliconflow.cn",
    "bigmodel.cn",
    "modelscope.cn",
    "trae.cn",
    "qwen",
    "dashscope",
    "workbuddy.cn",
    "agent2api",
    "token-fbi.com",
)
WORK_DOMAINS = ("huawei.com", "huaweicloud.com", "shixizhi.huawei.com")
SESSION_RE = re.compile(
    r"(?:[?&#])(?:ticket|sid|session|token|auth|key|secret|password|passwd|signature|sig)=",
    re.I,
)
PRIVATE_RE = re.compile(
    r"^(?:localhost|127\.0\.0\.1|0\.0\.0\.0|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.|::1)", re.I
)


class BookmarkParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.folders: list[str] = []
        self.pending = ""
        self.in_h3 = False
        self.in_a = False
        self.a_text = ""
        self.a_href = ""
        self.a_date = ""
        self.items: list[dict] = []

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        data = dict(attrs)
        if tag == "dl":
            if self.pending:
                self.folders.append(self.pending)
                self.pending = ""
        elif tag == "h3":
            self.in_h3 = True
            self.pending = ""
        elif tag == "a":
            self.in_a = True
            self.a_text = ""
            self.a_href = data.get("href", "")
            self.a_date = data.get("add_date", "")

    def handle_data(self, data):
        if self.in_h3:
            self.pending += data
        if self.in_a:
            self.a_text += data

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag == "h3":
            self.in_h3 = False
            self.pending = self.pending.strip()
        elif tag == "a":
            if self.in_a and self.a_href.strip():
                self.items.append(
                    {
                        "title": self.a_text.strip(),
                        "url": self.a_href.strip(),
                        "folder": "/".join(self.folders),
                        "add_date": self.a_date.strip(),
                    }
                )
            self.in_a = False
        elif tag == "dl":
            if self.folders:
                self.folders.pop()


def parse_bookmarks(text: str) -> list[dict]:
    parser = BookmarkParser()
    parser.feed(text)
    return parser.items


def host_of(url: str) -> str:
    try:
        return (urllib.parse.urlsplit(url).hostname or "").lower()
    except ValueError:
        return ""


def is_article(url: str) -> bool:
    host = host_of(url)
    return any(host == d or host.endswith("." + d) for d in ARTICLE_DOMAINS)


def classify(item: dict) -> tuple[str, str, str]:
    """Return (category, kind, skip_reason)."""
    url = item.get("url", "")
    title = item.get("title", "").strip()
    folder = item.get("folder", "")
    host = host_of(url)
    if not title:
        return "Skip", "skip", "empty title"
    if not re.match(r"^https?://", url, re.I):
        return "Skip", "skip", "unsupported scheme"
    if SESSION_RE.search(url):
        return "Skip", "skip", "session/token URL"
    if PRIVATE_RE.match(host):
        return "Skip", "skip", "localhost/private host"
    low = folder.lower()
    if "ai平台" in low:
        return "AI", "article" if is_article(url) else "tool", ""
    if "rfc" in low or "support" in low or "/oa" in low or "其他/oa" in low:
        return "Work", "doc", ""
    if any(host == d or host.endswith("." + d) for d in WORK_DOMAINS):
        return "Work", "doc", ""
    if "learning" in low:
        return ("Learning", "article", "") if is_article(url) else ("Learning", "doc", "")
    if "爱打工" in folder:
        return "Job", "tool", ""
    if "爱读书" in folder or "爱名画" in folder:
        return "Life", "article" if is_article(url) else "tool", ""
    if host == "github.com" or host.endswith(".github.com"):
        return "Dev", "repo", ""
    if is_article(url):
        return "ReadLater", "article", ""
    if any(d in host for d in AI_DOMAINS):
        return "AI", "tool", ""
    return "Life", "tool", ""


def safe_filename(title: str, url: str) -> str:
    base = re.sub(r"[^\w\u4e00-\u9fff-]+", "-", title).strip("-")[:60] or "untitled"
    digest = hashlib.sha1(url.encode("utf-8")).hexdigest()[:8]
    return f"{base}-{digest}.md"


class _TextParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts: list[str] = []
        self.title = ""
        self._in_title = False
        self._skip = 0

    def handle_starttag(self, tag, attrs):
        tag = tag.lower()
        if tag in ("script", "style", "noscript"):
            self._skip += 1
        elif tag == "title":
            self._in_title = True
        elif tag in ("p", "div", "br", "li", "h1", "h2", "h3", "tr"):
            self.parts.append("\n")

    def handle_endtag(self, tag):
        tag = tag.lower()
        if tag in ("script", "style", "noscript"):
            self._skip = max(0, self._skip - 1)
        elif tag == "title":
            self._in_title = False

    def handle_data(self, data):
        if self._skip:
            return
        if self._in_title:
            self.title += data.strip()
        if data.strip():
            self.parts.append(data.strip())


def extract_article(raw: bytes, content_type: str = "") -> tuple[str, str]:
    charset = "utf-8"
    match = re.search(r"charset=([\w-]+)", content_type, re.I)
    if match:
        charset = match.group(1)
    for enc in (charset, "utf-8", "gb18030"):
        try:
            text = raw.decode(enc, errors="replace")
            break
        except LookupError:
            continue
    parser = _TextParser()
    parser.feed(text)
    body = "\n".join(x for x in parser.parts if x.strip())
    body = re.sub(r"\n{3,}", "\n\n", body).strip()
    return parser.title, body


def fetch_article(url: str, timeout: int = 15, no_proxy: bool = False) -> tuple[str, str, str]:
    headers = {"User-Agent": "Mozilla/5.0 (compatible; ai-ops-kb/1.0)", "Accept": "text/html,*/*"}
    host = host_of(url)
    opener = urllib.request.build_opener()
    if no_proxy or PRIVATE_RE.match(host):
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    req = urllib.request.Request(url, headers=headers)
    try:
        with opener.open(req, timeout=timeout) as resp:
            if not PRIVATE_RE.match(host) and PRIVATE_RE.match(host_of(resp.geturl())):
                return "", "", "redirect to private host"
            raw = resp.read(2_000_000)
            ctype = resp.headers.get("Content-Type", "")
            if "html" not in ctype.lower() and "text" not in ctype.lower():
                return "", "", f"unsupported content-type: {ctype[:80]}"
            title, body = extract_article(raw, ctype)
            if any(x in body for x in ("环境异常", "完成验证", "访问过于频繁")):
                return title, body, "anti-bot page"
            return title, body, ""
    except urllib.error.HTTPError as exc:
        return "", "", f"HTTP {exc.code}"
    except Exception as exc:  # noqa: BLE001
        return "", "", f"{type(exc).__name__}: {exc}"[:160]


def write_markdown(out_dir: Path, item: dict, title: str, body: str, category: str) -> Path:
    path = out_dir / category / safe_filename(title or item["title"], item["url"])
    path.parent.mkdir(parents=True, exist_ok=True)
    front = (
        "---\n"
        f"title: {json.dumps(title or item['title'], ensure_ascii=False)}\n"
        f"source: {json.dumps(item['url'], ensure_ascii=False)}\n"
        f"bookmark_folder: {json.dumps(item['folder'], ensure_ascii=False)}\n"
        f"category: {category}\n"
        f"fetched_at: {dt.datetime.now().astimezone().isoformat(timespec='seconds')}\n"
        "---\n\n"
    )
    path.write_text(front + f"# {title or item['title']}\n\n{body}\n", encoding="utf-8")
    return path


def import_bookmarks(
    html_text: str,
    *,
    manifest_path: Path,
    out_dir: Path,
    categories: set[str],
    limit: int,
    fetch: bool,
    include_work: bool,
    delay: float = 0.5,
    timeout: int = 15,
    no_proxy: bool = False,
    resume: bool = True,
    retry_failed: bool = False,
) -> dict:
    items = parse_bookmarks(html_text)
    previous: dict[str, dict] = {}
    if resume and manifest_path.exists():
        try:
            old = json.loads(manifest_path.read_text(encoding="utf-8"))
            previous = {x["url"]: x for x in old.get("items", []) if x.get("url")}
        except (OSError, ValueError):
            previous = {}
    seen: set[str] = set()
    rows: list[dict] = []
    counts = Counter()
    skipped = Counter()
    fetched = 0
    for item in items:
        if item["url"] in seen:
            category, kind, reason = "Skip", "skip", "exact duplicate"
        else:
            seen.add(item["url"])
            category, kind, reason = classify(item)
            if category == "Work" and not include_work:
                counts["Work"] += 1
                skipped["work excluded (use --include-work)"] += 1
                rows.append(
                    {
                        **item,
                        "category": "Work",
                        "kind": kind,
                        "status": "skipped",
                        "reason": "work excluded (use --include-work)",
                    }
                )
                continue
        if reason:
            skipped[reason] += 1
            rows.append({**item, "category": "Skip", "kind": "skip", "status": "skipped", "reason": reason})
            continue
        counts[category] += 1
        old = previous.get(item["url"]) or {}
        old_path = old.get("path") or ""
        if old.get("status") == "imported" and old_path and Path(old_path).exists():
            rows.append({**item, "category": category, "kind": kind, "status": "imported", "path": old_path, "reason": ""})
            continue
        if old.get("status") in ("failed", "empty") and not retry_failed:
            rows.append(
                {
                    **item,
                    "category": category,
                    "kind": kind,
                    "status": old["status"],
                    "reason": old.get("reason", ""),
                }
            )
            continue
        row = {**item, "category": category, "kind": kind, "status": "pending", "reason": ""}
        if fetch and category in categories and kind == "article" and fetched < limit:
            fetched += 1
            time.sleep(delay)
            page_title, body, error = fetch_article(item["url"], timeout=timeout, no_proxy=no_proxy)
            if error:
                row.update(status="failed", reason=error)
            elif len(body) < 200:
                row.update(status="empty", reason="body too short")
            else:
                path = write_markdown(out_dir, item, page_title or item["title"], body, category)
                row.update(status="imported", path=str(path))
            print(f"[{fetched}/{limit}] {row['status']} {item['url'][:100]}", flush=True)
        rows.append(row)
    manifest = {
        "generated_at": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "total": len(items),
        "categories": dict(counts),
        "statuses": dict(Counter(x["status"] for x in rows)),
        "skipped": dict(skipped),
        "items": rows,
    }
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")
    return manifest


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("html", help="bookmarks HTML export")
    ap.add_argument("--manifest", default="kb/data/bookmarks_manifest.json")
    ap.add_argument("--out", default="kb_docs/bookmarks")
    ap.add_argument(
        "--categories",
        default="Learning,AI,Dev,Life,ReadLater,Job",
        help="comma-separated categories to fetch",
    )
    ap.add_argument("--limit", type=int, default=50, help="max article fetches; 0 = all")
    ap.add_argument("--delay", type=float, default=0.5, help="seconds between requests")
    ap.add_argument("--timeout", type=int, default=15, help="per-request timeout")
    ap.add_argument("--no-proxy", action="store_true", help="ignore HTTP(S)_PROXY (useful for broken proxies)")
    ap.add_argument("--no-fetch", action="store_true", help="only classify and write manifest")
    ap.add_argument("--no-resume", action="store_true", help="ignore previous manifest statuses")
    ap.add_argument("--retry-failed", action="store_true", help="retry previously failed/empty articles")
    ap.add_argument("--include-work", action="store_true", help="include Huawei work links in manifest")
    ap.add_argument("--ingest", action="store_true", help="index the written Markdown into --db")
    ap.add_argument("--db", default="kb/data/kb.sqlite")
    ap.add_argument("--embed", action="store_true")
    args = ap.parse_args()

    text = Path(args.html).read_text(encoding="utf-8", errors="replace")
    cats = {x.strip() for x in args.categories.split(",") if x.strip()}
    limit = args.limit if args.limit > 0 else 10**9
    manifest = import_bookmarks(
        text,
        manifest_path=Path(args.manifest),
        out_dir=Path(args.out),
        categories=cats,
        limit=limit,
        fetch=not args.no_fetch,
        include_work=args.include_work,
        delay=args.delay,
        timeout=args.timeout,
        no_proxy=args.no_proxy,
        resume=not args.no_resume,
        retry_failed=args.retry_failed,
    )
    print(
        "bookmarks:",
        {
            "total": manifest["total"],
            "categories": manifest["categories"],
            "statuses": manifest["statuses"],
            "skipped": manifest["skipped"],
            "manifest": args.manifest,
        },
    )
    if args.ingest:
        kb_ingest.ingest(args.out, args.db, embed=args.embed)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())