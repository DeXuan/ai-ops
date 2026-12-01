"""SQLite storage for KB: documents, chunks, FTS5, optional embeddings."""
from __future__ import annotations

import json
import sqlite3
import struct
from pathlib import Path

from core import tokenize_for_fts


def connect(db_path: str | Path) -> sqlite3.Connection:
    path = Path(db_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path))
    conn.row_factory = sqlite3.Row
    return conn


def init_db(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS documents (
            id INTEGER PRIMARY KEY,
            path TEXT UNIQUE NOT NULL,
            title TEXT,
            hash TEXT NOT NULL,
            mtime REAL,
            tags TEXT,
            acl TEXT
        );
        CREATE TABLE IF NOT EXISTS chunks (
            id INTEGER PRIMARY KEY,
            doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
            chunk_index INTEGER NOT NULL,
            heading TEXT,
            text TEXT NOT NULL,
            tokens TEXT,
            embedding BLOB,
            dim INTEGER
        );
        CREATE INDEX IF NOT EXISTS idx_chunks_doc ON chunks(doc_id);
        CREATE TABLE IF NOT EXISTS meta (
            key TEXT PRIMARY KEY,
            value TEXT
        );
        """
    )
    try:
        conn.execute(
            "CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(text, tokens, tokenize='unicode61')"
        )
        _set_meta(conn, "fts5", "1")
    except sqlite3.OperationalError:
        _set_meta(conn, "fts5", "0")
    conn.commit()


def _set_meta(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute(
        "INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, value),
    )


def has_fts(conn: sqlite3.Connection) -> bool:
    row = conn.execute("SELECT value FROM meta WHERE key='fts5'").fetchone()
    return bool(row and row["value"] == "1")


def upsert_document(
    conn: sqlite3.Connection,
    *,
    path: str,
    title: str,
    file_hash: str,
    mtime: float,
    chunks: list[dict],
    embeddings: list[list[float]] | None = None,
    tags: str = "",
    acl: str = "",
) -> None:
    old = conn.execute("SELECT id FROM documents WHERE path=?", (path,)).fetchone()
    if old:
        doc_id = old["id"]
        ids = [r["id"] for r in conn.execute("SELECT id FROM chunks WHERE doc_id=?", (doc_id,))]
        if ids and has_fts(conn):
            conn.executemany("DELETE FROM chunks_fts WHERE rowid=?", [(i,) for i in ids])
        conn.execute("DELETE FROM chunks WHERE doc_id=?", (doc_id,))
        conn.execute(
            "UPDATE documents SET title=?, hash=?, mtime=?, tags=?, acl=? WHERE id=?",
            (title, file_hash, mtime, tags, acl, doc_id),
        )
    else:
        cur = conn.execute(
            "INSERT INTO documents(path,title,hash,mtime,tags,acl) VALUES(?,?,?,?,?,?)",
            (path, title, file_hash, mtime, tags, acl),
        )
        doc_id = int(cur.lastrowid)

    for i, chunk in enumerate(chunks):
        emb = embeddings[i] if embeddings and i < len(embeddings) else None
        blob = struct.pack(f"<{len(emb)}f", *emb) if emb else None
        fts_text = f"{chunk.get('heading', '')}\n{chunk['text']}"
        fts_tokens = tokenize_for_fts(fts_text)
        cur = conn.execute(
            "INSERT INTO chunks(doc_id,chunk_index,heading,text,tokens,embedding,dim) VALUES(?,?,?,?,?,?,?)",
            (
                doc_id,
                i,
                chunk.get("heading", ""),
                chunk["text"],
                fts_tokens,
                blob,
                len(emb) if emb else None,
            ),
        )
        if has_fts(conn):
            conn.execute(
                "INSERT INTO chunks_fts(rowid,text,tokens) VALUES(?,?,?)",
                (cur.lastrowid, fts_text, fts_tokens),
            )
    conn.commit()


def get_chunk(conn: sqlite3.Connection, chunk_id: int) -> dict | None:
    row = conn.execute(
        """SELECT c.*, d.path, d.title, d.tags, d.acl
           FROM chunks c JOIN documents d ON d.id=c.doc_id WHERE c.id=?""",
        (chunk_id,),
    ).fetchone()
    if not row:
        return None
    out = dict(row)
    if out.get("embedding"):
        dim = out.get("dim") or 0
        out["embedding"] = list(struct.unpack(f"<{dim}f", out["embedding"]))
    return out


def stats(conn: sqlite3.Connection) -> dict:
    docs = conn.execute("SELECT COUNT(*) AS n FROM documents").fetchone()["n"]
    chunks = conn.execute("SELECT COUNT(*) AS n FROM chunks").fetchone()["n"]
    embedded = conn.execute("SELECT COUNT(*) AS n FROM chunks WHERE embedding IS NOT NULL").fetchone()["n"]
    return {"documents": docs, "chunks": chunks, "embedded_chunks": embedded, "fts5": has_fts(conn)}
