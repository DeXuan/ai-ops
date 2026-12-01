"""Hybrid retrieval and grounded answer generation for KB."""
from __future__ import annotations

import os
import struct
import sys
from pathlib import Path

try:
    from .core import cosine, rrf_fuse, tokenize_for_fts
    from . import store
except ImportError:  # noqa: F401
    from core import cosine, rrf_fuse, tokenize_for_fts
    import store

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
try:
    from shared.llm import LLMError, chat
except Exception:  # noqa: BLE001
    LLMError = Exception  # type: ignore
    chat = None  # type: ignore


def fts_search(conn, query: str, limit: int = 30) -> list[int]:
    if not str(query).strip():
        return []
    if store.has_fts(conn):
        tokens = [t for t in tokenize_for_fts(query).split() if t.strip()]
        if tokens:
            fts_query = " OR ".join('"' + t.replace('"', '""') + '"' for t in tokens[:12])
            try:
                rows = conn.execute(
                    "SELECT rowid FROM chunks_fts WHERE chunks_fts MATCH ? ORDER BY bm25(chunks_fts) LIMIT ?",
                    (fts_query, limit),
                ).fetchall()
                if rows:
                    return [int(r["rowid"]) for r in rows]
            except Exception:  # noqa: BLE001
                pass
    like = f"%{query.strip()}%"
    rows = conn.execute(
        "SELECT id FROM chunks WHERE text LIKE ? OR heading LIKE ? OR tokens LIKE ? LIMIT ?",
        (like, like, like, limit),
    ).fetchall()
    return [int(r["id"]) for r in rows]


def vector_search(conn, query_vec: list[float], limit: int = 30) -> list[int]:
    if not query_vec:
        return []
    scored: list[tuple[float, int]] = []
    for row in conn.execute("SELECT id, embedding, dim FROM chunks WHERE embedding IS NOT NULL"):
        dim = int(row["dim"] or 0)
        if dim != len(query_vec):
            continue
        vec = list(struct.unpack(f"<{dim}f", row["embedding"]))
        scored.append((cosine(query_vec, vec), int(row["id"])))
    scored.sort(reverse=True)
    return [idx for _, idx in scored[:limit]]


def search(conn, query: str, k: int = 8, embed_fn=None) -> list[dict]:
    fts_ids = fts_search(conn, query, limit=max(20, k * 3))
    vec_ids: list[int] = []
    if embed_fn:
        try:
            vec_ids = vector_search(conn, embed_fn([query])[0], limit=max(20, k * 3))
        except Exception:  # noqa: BLE001
            vec_ids = []
    if not fts_ids and not vec_ids:
        return []
    fused = rrf_fuse(fts_ids, vec_ids) if vec_ids else [(i, 1.0 / (60 + n + 1)) for n, i in enumerate(fts_ids)]
    out: list[dict] = []
    for chunk_id, score in fused[:k]:
        row = store.get_chunk(conn, chunk_id)
        if not row:
            continue
        out.append(
            {
                "chunk_id": chunk_id,
                "score": round(score, 6),
                "path": row["path"],
                "title": row["title"],
                "heading": row["heading"] or "",
                "text": row["text"],
            }
        )
    return out


def ask(conn, query: str, k: int = 5, embed_fn=None) -> dict:
    results = search(conn, query, k=k, embed_fn=embed_fn)
    if not results:
        return {"answer": None, "results": [], "error": "没有找到相关片段"}
    if chat is None:
        return {"answer": None, "results": results, "error": "AI 客户端不可用"}
    context = "\n\n".join(
        f"[{i + 1}] 来源：{r['path']} / {r['heading'] or r['title']}\n{r['text']}"
        for i, r in enumerate(results)
    )
    prompt = (
        "你是我的知识库助手。只能根据下面编号的片段回答，"
        "每个结论后必须用 [1][2] 标注来源；如果片段不足以回答，"
        "直接说“资料中没有足够信息”，不要编造。\n\n"
        f"{context}\n\n问题：{query}"
    )
    try:
        answer = chat(
            [
                {"role": "system", "content": "只基于给定资料回答，引用编号，不编造。"},
                {"role": "user", "content": prompt},
            ],
            model=os.environ.get("KB_LLM_MODEL", "gpt-4o-mini"),
            max_tokens=int(os.environ.get("KB_LLM_MAX_TOKENS", "1200")),
            timeout=90,
        )
        return {"answer": answer.strip(), "results": results, "error": ""}
    except LLMError as exc:  # type: ignore[misc]
        return {"answer": None, "results": results, "error": f"AI 不可用：{exc}"}
    except Exception as exc:  # noqa: BLE001
        return {"answer": None, "results": results, "error": f"AI 不可用：{exc}"}
