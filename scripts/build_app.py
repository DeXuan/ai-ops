#!/usr/bin/env python3
"""Build a single-file app from src/{index.html,style.css,core.mjs,ui.mjs}.

Usage:
    python3 scripts/build_app.py radar
    python3 scripts/build_app.py moneyx --check
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ALLOWED = {"radar", "moneyx", "cockpit"}


def read(path: Path) -> str:
    if not path.exists():
        raise SystemExit(f"missing: {path}")
    return path.read_text(encoding="utf-8")


def strip_module(code: str) -> str:
    code = re.sub(r"^\s*import\s+.*?;\s*$", "", code, flags=re.M)
    code = re.sub(r"^\s*export\s+", "", code, flags=re.M)
    return code


def build(app: str, check_only: bool = False) -> Path:
    if app not in ALLOWED:
        raise SystemExit(f"unknown app: {app}; choose one of {sorted(ALLOWED)}")
    base = (ROOT / app).resolve()
    if ROOT not in base.parents:
        raise SystemExit("app path escapes the repository")
    src = base / "src"
    html = read(src / "index.html")
    css = read(src / "style.css")
    core = strip_module(read(src / "core.mjs"))
    ui_kit = strip_module(read(ROOT / "shared" / "ui-kit.mjs"))
    ui = strip_module(read(src / "ui.mjs"))
    out = (
        html.replace("/*__CSS__*/", css)
        .replace("/*__CORE__*/", ui_kit + "\n" + core)
        .replace("/*__UI__*/", ui)
    )
    for token in ("/*__CSS__*/", "/*__CORE__*/", "/*__UI__*/"):
        if token in out:
            raise SystemExit(f"unreplaced token: {token}")
    external_attr = re.search(
        r'(?:src|href)\s*=\s*["\']?\s*(?:https?:)?//', out, re.I
    )
    if external_attr:
        raise SystemExit("external src/href found; single-file policy violated")
    if re.search(r'@import\s+(?:url\()?["\']?\s*(?:https?:)?//', out, re.I) or re.search(
        r'url\(\s*["\']?\s*(?:https?:)?//', out, re.I
    ):
        raise SystemExit("external CSS asset found; single-file policy violated")
    if re.search(
        r'(?:fetch|import|importScripts|Worker|WebSocket|EventSource)\s*\(?\s*["\']\s*(?:https?:)?//',
        out,
        re.I,
    ):
        raise SystemExit("external JS request found; single-file policy violated")
    dest = base / "dist" / "index.html"
    if check_only:
        if not dest.exists():
            raise SystemExit(f"missing build: {dest}")
        if dest.read_text(encoding="utf-8") != out:
            raise SystemExit(f"stale build: {dest}; run scripts/build_app.py {app}")
        print(f"{app}: build in sync ({dest.stat().st_size} bytes)")
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(out, encoding="utf-8")
    data_dir = base / "data"
    if data_dir.is_dir():
        target = dest.parent / "data"
        target.mkdir(parents=True, exist_ok=True)
        for item in list(data_dir.glob("*.json")) + list(data_dir.glob("*.xml")):
            (target / item.name).write_text(item.read_text(encoding="utf-8"), encoding="utf-8")
    print(f"{app}: wrote {dest} ({dest.stat().st_size} bytes)")
    return dest


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("app")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    build(args.app, args.check)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
