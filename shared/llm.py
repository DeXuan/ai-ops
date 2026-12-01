#!/usr/bin/env python3
"""Minimal OpenAI-compatible client for an OpenAI-compatible proxy.

The proxy is reachable from the server at https://127.0.0.1:9006/ai/v1/
(with the site Host header). Override with AI_BASE_URL / AI_MODEL.
No third-party dependencies.
"""
from __future__ import annotations

import json
import os
import re
import ssl
import time
import urllib.error
import urllib.request

DEFAULT_BASE = os.environ.get("AI_BASE_URL", "http://127.0.0.1:3000/v1")
DEFAULT_HOST = os.environ.get("AI_HOST", "localhost")
DEFAULT_MODEL = os.environ.get("AI_MODEL", "deepseek-v4-pro")


class LLMError(RuntimeError):
    pass


def _endpoint() -> str:
    base = os.environ.get("AI_BASE_URL", DEFAULT_BASE).rstrip("/")
    return base + "/chat/completions"


def chat(
    messages: list[dict],
    *,
    model: str | None = None,
    temperature: float = 0.4,
    max_tokens: int = 4000,
    timeout: int = 180,
    retries: int = 2,
    response_format: dict | None = None,
) -> str:
    payload = {
        "model": model or os.environ.get("AI_MODEL", DEFAULT_MODEL),
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "stream": False,
    }
    if response_format:
        payload["response_format"] = response_format
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "Host": os.environ.get("AI_HOST", DEFAULT_HOST),
        "User-Agent": "ai-ops/1.0",
    }
    ctx = (
        ssl._create_unverified_context()
        if os.environ.get("AI_INSECURE") == "1"
        else ssl.create_default_context()
    )
    last_err: Exception | None = None
    for attempt in range(retries + 1):
        try:
            req = urllib.request.Request(
                _endpoint(), data=body, headers=headers, method="POST"
            )
            with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
                data = json.loads(resp.read().decode("utf-8", "replace"))
            choices = data.get("choices") or []
            if not choices:
                raise LLMError(f"empty choices: {str(data)[:300]}")
            message = choices[0].get("message") or {}
            content = (message.get("content") or "").strip()
            if not content:
                # Some reasoning models put the visible answer in reasoning_content.
                content = (message.get("reasoning_content") or "").strip()
            if not content:
                raise LLMError("empty content")
            return content
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, LLMError) as exc:
            last_err = exc
            if attempt < retries:
                time.sleep(2 * (attempt + 1))
    raise LLMError(f"LLM call failed: {last_err}")


def extract_json(text: str) -> dict:
    """Pull the first JSON object out of a model response."""
    cleaned = text.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.split("\n", 1)[-1]
        if cleaned.rstrip().endswith("```"):
            cleaned = cleaned.rstrip()[:-3]
    start = cleaned.find("{")
    end = cleaned.rfind("}")
    if start < 0 or end <= start:
        raise LLMError("no JSON object in response")
    body = cleaned[start : end + 1]
    body = re.sub(r",\s*([}\]])", r"\1", body)
    # Models sometimes concatenate two JSON objects; take the first complete one.
    try:
        obj, _ = json.JSONDecoder().raw_decode(body)
        return obj
    except json.JSONDecodeError:
        return json.loads(body, strict=False)


if __name__ == "__main__":
    import sys

    prompt = sys.argv[1] if len(sys.argv) > 1 else "只回复 OK"
    print(chat([{"role": "user", "content": prompt}], max_tokens=32))
