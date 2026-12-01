"""Optional sentence-transformers embeddings."""
from __future__ import annotations

import os
from functools import lru_cache


@lru_cache(maxsize=1)
def get_embedder():
    try:
        from sentence_transformers import SentenceTransformer  # type: ignore
    except Exception as exc:  # noqa: BLE001
        raise RuntimeError(
            "sentence-transformers 未安装；可先只用 FTS5 检索，"
            "或 pip install sentence-transformers"
        ) from exc
    model_name = os.environ.get("KB_EMBED_MODEL", "BAAI/bge-small-zh-v1.5")
    model = SentenceTransformer(model_name)

    def embed(texts: list[str]) -> list[list[float]]:
        vecs = model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
        return [v.tolist() for v in vecs]

    return embed
