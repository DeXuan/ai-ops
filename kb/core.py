"""Pure helpers for the KB module (no database, no optional deps)."""
from __future__ import annotations

import math
import re
from collections import defaultdict

CJK_RE = re.compile(r"[\u4e00-\u9fff]")
WORD_RE = re.compile(r"[A-Za-z0-9_]+")


def chunk_text(text: str, max_chars: int = 700, overlap: int = 100) -> list[dict]:
    """Structure-aware chunking: keep heading path, split long sections."""
    lines = str(text or "").replace("\r\n", "\n").split("\n")
    sections: list[tuple[str, list[str]]] = []
    heading = ""
    buf: list[str] = []
    for line in lines:
        stripped = line.strip()
        if re.match(r"^#{1,6}\s+", stripped):
            if buf:
                sections.append((heading, buf))
                buf = []
            heading = stripped.lstrip("#").strip()
            continue
        buf.append(line)
    if buf:
        sections.append((heading, buf))

    out: list[dict] = []
    for heading, rows in sections:
        body = "\n".join(rows).strip()
        if not body:
            continue
        for piece in _split_long(body, max_chars, overlap):
            out.append({"heading": heading, "text": piece})
    if not out and str(text or "").strip():
        out.append({"heading": "", "text": str(text).strip()[:max_chars]})
    return out


def _split_long(text: str, max_chars: int, overlap: int) -> list[str]:
    if len(text) <= max_chars:
        return [text]
    pieces: list[str] = []
    start = 0
    while start < len(text):
        end = min(len(text), start + max_chars)
        if end < len(text):
            window = text[start:end]
            cut = max(
                window.rfind("。"),
                window.rfind("！"),
                window.rfind("？"),
                window.rfind(". "),
                window.rfind("\n"),
            )
            if cut > max_chars * 0.4:
                end = start + cut + 1
        pieces.append(text[start:end].strip())
        if end >= len(text):
            break
        start = max(0, end - overlap)
    return [p for p in pieces if p]


def tokenize_for_fts(text: str) -> str:
    """Prefer jieba; fall back to words + CJK bigrams for FTS5."""
    raw = str(text or "")
    try:
        import jieba  # type: ignore

        return " ".join(t for t in jieba.lcut(raw) if t.strip())
    except Exception:  # noqa: BLE001
        words = WORD_RE.findall(raw)
        cjk = CJK_RE.findall(raw)
        bigrams = ["".join(cjk[i : i + 2]) for i in range(len(cjk) - 1)]
        return " ".join(words + cjk + bigrams)


def rrf_fuse(fts_ids: list[int], vec_ids: list[int], k: int = 60) -> list[tuple[int, float]]:
    scores: dict[int, float] = defaultdict(float)
    for rank, idx in enumerate(fts_ids):
        scores[idx] += 1.0 / (k + rank + 1)
    for rank, idx in enumerate(vec_ids):
        scores[idx] += 1.0 / (k + rank + 1)
    return sorted(scores.items(), key=lambda x: x[1], reverse=True)


def cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(x * x for x in b))
    return dot / (na * nb) if na and nb else 0.0
