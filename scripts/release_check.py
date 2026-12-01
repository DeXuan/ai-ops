#!/usr/bin/env python3
"""Fail if tracked files contain secrets or real cockpit data.

Run from the repo root. Uses `git ls-files` when available, so uncommitted
runtime data in the working tree does not fail the check.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SECRET_PATTERNS = [
    "100.91.60.84",
    "C:/Users/gdx",
    r"C:\Users\gdx",
    "f2IF79",
    "xn--888",
    "恭喜发财",
    "/root/cockpit",
    "/var/www/aihot",
    "aihot-v2",
    "shengling",
    "cmb-",
]
COCKPIT_DATA_GLOBS = (
    "cockpit/data/*.json",
    "cockpit/dist/data/*.json",
)
SKIP_SUFFIX = {".png", ".jpg", ".jpeg", ".gif", ".gz", ".ico", ".woff", ".woff2"}


def files() -> list[Path]:
    try:
        out = subprocess.check_output(["git", "ls-files"], cwd=ROOT, text=True)
        return [ROOT / line for line in out.splitlines() if line.strip()]
    except (subprocess.CalledProcessError, FileNotFoundError):
        return [p for p in ROOT.rglob("*") if p.is_file() and ".git" not in p.parts]


def main() -> int:
    errors: list[str] = []
    for path in files():
        if not path.is_file() or path.suffix.lower() in SKIP_SUFFIX:
            continue
        if path.name == "release_check.py":
            continue
        if path.name == ".env.local":
            errors.append(f"{path}: .env.local must never be tracked")
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for pattern in SECRET_PATTERNS:
            if pattern in text:
                errors.append(f"{path}: contains forbidden pattern {pattern!r}")
        is_cockpit_data = any(path.match(pattern) for pattern in COCKPIT_DATA_GLOBS)
        if is_cockpit_data:
            try:
                data = json.loads(text)
                total = int(data.get("totals", {}).get("apps_total", 0))
                if total > 10:
                    errors.append(f"{path}: looks like real cockpit data ({total} apps)")
                if "/var/www/aihot" in text or "shengling" in text or "cmb-" in text:
                    errors.append(f"{path}: contains deployment-specific paths or app ids")
            except (json.JSONDecodeError, ValueError):
                errors.append(f"{path}: invalid cockpit JSON")
    if errors:
        print("\n".join(errors), file=sys.stderr)
        print(f"release check failed: {len(errors)} issue(s)", file=sys.stderr)
        return 1
    print("release check: OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
