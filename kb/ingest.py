"""Ingest a folder into the KB SQLite database.

Usage:
    python kb/ingest.py kb_docs --db kb/data/kb.sqlite
    python kb/ingest.py kb_docs --db kb/data/kb.sqlite --embed
"""
from __future__ import annotations

import argparse
import hashlib
import html.parser
import os
import re
import subprocess
import sys
from pathlib import Path

try:  # script mode vs package mode
    from .core import chunk_text
    from .embed import get_embedder
    from . import store
except ImportError:  # noqa: F401
    from core import chunk_text
    from embed import get_embedder
    import store


class _TextParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.parts: list[str] = []
        self.title = ""
        self._in_title = False

    def handle_starttag(self, tag, attrs):
        if tag.lower() == "title":
            self._in_title = True

    def handle_endtag(self, tag):
        if tag.lower() == "title":
            self._in_title = False
        if tag.lower() in ("p", "div", "br", "li", "h1", "h2", "h3", "tr"):
            self.parts.append("\n")

    def handle_data(self, data):
        if self._in_title:
            self.title += data.strip()
        if data.strip():
            self.parts.append(data.strip())


def read_text(path: Path) -> tuple[str, str]:
    suffix = path.suffix.lower()
    if suffix in (".md", ".markdown", ".txt"):
        for enc in ("utf-8", "gb18030", "latin-1"):
            try:
                text = path.read_text(encoding=enc)
                break
            except UnicodeDecodeError:
                continue
        else:
            return path.stem, ""
        title_match = re.search(r"^#\s+(.+)$", text, re.M)
        return (title_match.group(1).strip() if title_match else path.stem), text
    if suffix in (".html", ".htm"):
        parser = _TextParser()
        parser.feed(path.read_text(encoding="utf-8", errors="replace"))
        return (parser.title or path.stem), "".join(parser.parts)
    if suffix == ".pdf":
        try:
            from pypdf import PdfReader  # type: ignore

            reader = PdfReader(str(path))
            text = "\n".join((page.extract_text() or "") for page in reader.pages)
            return path.stem, text
        except Exception:  # noqa: BLE001
            try:
                out = subprocess.run(
                    ["pdftotext", str(path), "-"], capture_output=True, text=True, timeout=30
                )
                return path.stem, out.stdout
            except Exception:  # noqa: BLE001
                return path.stem, ""
    if suffix == ".docx":
        try:
            import docx  # type: ignore

            doc = docx.Document(str(path))
            text = "\n".join(p.text for p in doc.paragraphs)
            return path.stem, text
        except Exception:  # noqa: BLE001
            return path.stem, ""
    return path.stem, ""


def file_hash(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for block in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()


def iter_files(root: Path):
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if any(part.startswith(".") for part in path.parts):
            continue
        if path.suffix.lower() in (".md", ".markdown", ".txt", ".html", ".htm", ".pdf", ".docx"):
            yield path


def ingest(root: str, db_path: str, embed: bool = False) -> dict:
    root_path = Path(root)
    if not root_path.exists():
        raise SystemExit(f"folder not found: {root_path}")
    conn = store.connect(db_path)
    store.init_db(conn)
    embedder = get_embedder() if embed else None
    added = updated = skipped = chunks_total = 0
    for path in iter_files(root_path):
        digest = file_hash(path)
        rel = str(path.relative_to(root_path))
        old = conn.execute("SELECT id, hash FROM documents WHERE path=?", (rel,)).fetchone()
        if old and old["hash"] == digest:
            skipped += 1
            continue
        title, text = read_text(path)
        chunks = chunk_text(text)
        if not chunks:
            print(f"  skip (empty): {rel}")
            continue
        embeddings = embedder([c["text"] for c in chunks]) if embedder else None
        store.upsert_document(
            conn,
            path=rel,
            title=title,
            file_hash=digest,
            mtime=path.stat().st_mtime,
            chunks=chunks,
            embeddings=embeddings,
        )
        chunks_total += len(chunks)
        if old:
            updated += 1
        else:
            added += 1
        print(f"  + {rel} ({len(chunks)} chunks)")
    conn.close()
    return {
        "added": added,
        "updated": updated,
        "skipped": skipped,
        "chunks": chunks_total,
        "embedded": bool(embed),
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("root", help="folder containing md/txt/html/pdf/docx")
    ap.add_argument("--db", default="kb/data/kb.sqlite")
    ap.add_argument("--embed", action="store_true", help="use sentence-transformers if installed")
    ap.add_argument("--reset", action="store_true", help="delete the database first")
    args = ap.parse_args()
    if args.reset and Path(args.db).exists():
        Path(args.db).unlink()
    stats = ingest(args.root, args.db, embed=args.embed)
    print("ingest:", stats)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
