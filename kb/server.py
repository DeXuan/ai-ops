"""Tiny stdlib HTTP server for KB.

    python kb/server.py --db kb/data/kb.sqlite --port 8020

Serves:
  GET  /                single-file UI
  GET  /api/stats
  GET  /api/search?q=...&k=8
  POST /api/ask  {"query": "...", "k": 5}
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

try:
    from . import store, search as kb_search
    from .embed import get_embedder
except ImportError:  # noqa: F401
    import store
    import search as kb_search
    from embed import get_embedder

ROOT = Path(__file__).resolve().parent
DB_PATH = str(ROOT / "data" / "kb.sqlite")
EMBED_FN = None


class Handler(BaseHTTPRequestHandler):
    server_version = "kb/1.0"

    def log_message(self, *args):  # noqa: D102
        pass

    def _json(self, status: int, obj: dict) -> None:
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _conn(self):
        import store as s

        conn = s.connect(DB_PATH)
        s.init_db(conn)
        return conn

    def do_GET(self):  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in ("/", "/index.html"):
            html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
            body = html.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if parsed.path == "/api/stats":
            conn = self._conn()
            try:
                self._json(200, store.stats(conn))
            finally:
                conn.close()
            return
        if parsed.path == "/api/search":
            qs = urllib.parse.parse_qs(parsed.query)
            query = (qs.get("q") or [""])[0]
            k = int((qs.get("k") or ["8"])[0])
            conn = self._conn()
            try:
                results = kb_search.search(conn, query, k=k, embed_fn=EMBED_FN)
                self._json(200, {"query": query, "results": results})
            finally:
                conn.close()
            return
        self._json(404, {"error": "not found"})

    def do_POST(self):  # noqa: N802
        if self.path != "/api/ask":
            self._json(404, {"error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > 32768:
                raise ValueError("body too large")
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            query = str(payload.get("query") or "").strip()
            if not query:
                raise ValueError("query is required")
            k = max(1, min(10, int(payload.get("k") or 5)))
        except (ValueError, json.JSONDecodeError) as exc:
            self._json(400, {"error": str(exc)})
            return
        conn = self._conn()
        try:
            result = kb_search.ask(conn, query, k=k, embed_fn=EMBED_FN)
            self._json(200, result)
        finally:
            conn.close()


def main() -> int:
    global DB_PATH, EMBED_FN
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", default=DB_PATH)
    ap.add_argument("--port", type=int, default=8020)
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--embed", action="store_true")
    args = ap.parse_args()
    DB_PATH = args.db
    if args.embed:
        try:
            EMBED_FN = get_embedder()
            print("[kb] embeddings enabled", file=sys.stderr)
        except Exception as exc:  # noqa: BLE001
            print(f"[kb] embeddings disabled: {exc}", file=sys.stderr)
    conn = store.connect(DB_PATH)
    store.init_db(conn)
    conn.close()
    server = ThreadingHTTPServer((args.host, args.port), Handler)
    print(f"[kb] http://{args.host}:{args.port} db={DB_PATH}", file=sys.stderr, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
