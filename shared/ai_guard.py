#!/usr/bin/env python3
"""Small OpenAI-compatible guard in front of the shared AI proxy.

It does not replace /ai/v1/. It exposes a separate endpoint that:
  - only allows a configured model allowlist (default: gpt-4o-mini)
  - clamps max_tokens (default 2000) and request body size
  - rate-limits per client IP in memory
  - forwards non-streaming requests to the upstream

Run as a local service behind nginx:
    AI_UPSTREAM=https://127.0.0.1:9006/ai/v1/chat/completions \
    AI_HOST=example.com AI_INSECURE=1 \
    python3 shared/ai_guard.py --port 9021
"""
from __future__ import annotations

import argparse
import json
import os
import ssl
import sys
import time
import urllib.error
import urllib.request
from collections import defaultdict, deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DEFAULT_MODEL = "gpt-4o-mini"
DEFAULT_MAX_TOKENS = 2000
DEFAULT_MAX_BODY = 32768
DEFAULT_MAX_CHARS = 16000
DEFAULT_RATE = 10


class GuardError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


def allowed_models() -> set[str]:
    return {
        x.strip()
        for x in os.environ.get("AI_ALLOWED_MODELS", DEFAULT_MODEL).split(",")
        if x.strip()
    }


def sanitize_payload(payload: dict) -> dict:
    if not isinstance(payload, dict):
        raise GuardError(400, "request body must be a JSON object")
    model = str(payload.get("model") or "")
    if model not in allowed_models():
        raise GuardError(400, f"model not allowed: {model or '(empty)'}")
    messages = payload.get("messages")
    if not isinstance(messages, list) or not messages:
        raise GuardError(400, "messages must be a non-empty array")
    total = sum(len(str(m.get("content") or "")) for m in messages if isinstance(m, dict))
    if total > int(os.environ.get("AI_MAX_CHARS", DEFAULT_MAX_CHARS)):
        raise GuardError(413, "messages too large")
    try:
        requested = int(payload.get("max_tokens") or 800)
    except (TypeError, ValueError):
        raise GuardError(400, "max_tokens must be an integer")
    payload = dict(payload)
    payload["max_tokens"] = max(1, min(requested, int(os.environ.get("AI_MAX_TOKENS", DEFAULT_MAX_TOKENS))))
    payload["stream"] = False
    return payload


class RateLimiter:
    def __init__(self, per_minute: int):
        self.per_minute = per_minute
        self.hits: dict[str, deque] = defaultdict(deque)

    def allow(self, key: str, now: float | None = None) -> bool:
        now = time.monotonic() if now is None else now
        bucket = self.hits[key]
        while bucket and now - bucket[0] > 60:
            bucket.popleft()
        if len(bucket) >= self.per_minute:
            return False
        bucket.append(now)
        return True


def _ssl_context() -> ssl.SSLContext:
    if os.environ.get("AI_INSECURE") == "1":
        return ssl._create_unverified_context()
    return ssl.create_default_context()


def forward(payload: dict) -> tuple[int, bytes, str]:
    upstream = os.environ.get(
        "AI_UPSTREAM", "https://127.0.0.1:9006/ai/v1/chat/completions"
    )
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": "ai-ops-guard/1.0",
        "Host": os.environ.get("AI_HOST", "localhost"),
    }
    req = urllib.request.Request(
        upstream,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    opener = urllib.request.build_opener(
        urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=_ssl_context())
    )
    try:
        with opener.open(req, timeout=90) as resp:
            return resp.status, resp.read(), resp.headers.get("Content-Type", "application/json")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read(), exc.headers.get("Content-Type", "application/json")
    except Exception as exc:  # noqa: BLE001
        return 502, json.dumps({"error": {"message": str(exc)[:200], "type": "guard_upstream"}}).encode(), "application/json"


def make_handler(limiter: RateLimiter):
    class Handler(BaseHTTPRequestHandler):
        server_version = "ai-ops-guard/1.0"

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

        def do_GET(self):  # noqa: N802
            if self.path.rstrip("/") in ("/healthz", "/v1/healthz"):
                self._json(200, {"ok": True, "allowed_models": sorted(allowed_models())})
            else:
                self._json(404, {"error": "not found"})

        def do_POST(self):  # noqa: N802
            if not self.path.endswith("/chat/completions"):
                self._json(404, {"error": "not found"})
                return
            # nginx sets X-Real-IP; prefer it over a spoofable X-Forwarded-For.
            xff = [x.strip() for x in (self.headers.get("X-Forwarded-For") or "").split(",") if x.strip()]
            ip = self.headers.get("X-Real-IP") or (xff[-1] if xff else "") or self.client_address[0]
            if not limiter.allow(ip):
                self._json(429, {"error": {"message": "rate limit exceeded", "type": "guard_rate_limit"}})
                return
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = 0
            if length <= 0 or length > int(os.environ.get("AI_MAX_BODY", DEFAULT_MAX_BODY)):
                self._json(413, {"error": {"message": "body too large"}})
                return
            try:
                payload = json.loads(self.rfile.read(length).decode("utf-8", "replace"))
                payload = sanitize_payload(payload)
            except GuardError as exc:
                self._json(exc.status, {"error": {"message": exc.message, "type": "guard_reject"}})
                return
            except (json.JSONDecodeError, UnicodeDecodeError):
                self._json(400, {"error": {"message": "invalid JSON", "type": "guard_reject"}})
                return
            started = time.monotonic()
            status, body, content_type = forward(payload)
            elapsed = int((time.monotonic() - started) * 1000)
            print(
                f"[ai-guard] ip={ip} status={status} model={payload.get('model')} "
                f"max_tokens={payload.get('max_tokens')} ms={elapsed}",
                file=sys.stderr,
                flush=True,
            )
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    return Handler


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=int(os.environ.get("AI_GUARD_PORT", "9021")))
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--rate", type=int, default=int(os.environ.get("AI_RATE_PER_MIN", DEFAULT_RATE)))
    args = ap.parse_args()
    server = ThreadingHTTPServer((args.host, args.port), make_handler(RateLimiter(args.rate)))
    print(
        f"[ai-guard] listening on {args.host}:{args.port} models={sorted(allowed_models())}",
        file=sys.stderr,
        flush=True,
    )
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())