#!/usr/bin/env python3
"""Convert the transaction sheet of 分析表格.xlsx into Money X-Ray CSV.

Usage:
    python scripts/xlsx_to_csv.py path/to/your.xlsx -o moneyx-sheet3.csv
    python scripts/xlsx_to_csv.py book.xlsx --sheet Sheet3 --out tx.csv

Expected headers (any order): 时间/日期, 事件/备注, 类型/类别, 金额.
Every row is treated as an expense. Account is left blank.
"""
from __future__ import annotations

import argparse
import csv
import datetime as dt
from pathlib import Path

try:
    import openpyxl
    from openpyxl.utils.datetime import from_excel
except ImportError:  # pragma: no cover
    raise SystemExit("需要 openpyxl：pip install openpyxl")


def cell_date(value) -> str:
    if isinstance(value, dt.datetime):
        return value.date().isoformat()
    if isinstance(value, dt.date):
        return value.isoformat()
    if isinstance(value, (int, float)):
        try:
            return from_excel(value).date().isoformat()
        except Exception:  # noqa: BLE001
            return ""
    text = str(value or "").strip()
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d", "%Y/%m/%d", "%Y%m%d"):
        try:
            return dt.datetime.strptime(text, fmt).date().isoformat()
        except ValueError:
            pass
    return text[:10]


def find_header(ws, limit: int = 15) -> tuple[int, dict[str, int]] | None:
    aliases = {
        "date": ("时间", "日期", "date"),
        "remark": ("事件", "备注", "remark", "note"),
        "category": ("类型", "类别", "分类", "category"),
        "amount": ("金额", "amount", "money"),
    }
    for row_idx, row in enumerate(ws.iter_rows(min_row=1, max_row=limit, values_only=True), 1):
        names = {str(v).strip().lower(): i for i, v in enumerate(row) if v is not None}
        mapping: dict[str, int] = {}
        for key, words in aliases.items():
            for word in words:
                if word.lower() in names:
                    mapping[key] = names[word.lower()]
                    break
        if {"date", "amount", "category"}.issubset(mapping):
            return row_idx, mapping
    return None


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("xlsx")
    ap.add_argument("--sheet", default="Sheet3")
    ap.add_argument("-o", "--out", default="moneyx-transactions.csv")
    args = ap.parse_args()

    wb = openpyxl.load_workbook(args.xlsx, read_only=True, data_only=True)
    if args.sheet not in wb.sheetnames:
        raise SystemExit(f"找不到工作表 {args.sheet}；可选：{', '.join(wb.sheetnames)}")
    ws = wb[args.sheet]
    found = find_header(ws)
    if not found:
        raise SystemExit("找不到表头（需要 时间/日期、类型/类别、金额）")
    header_row, m = found

    rows = []
    for row in ws.iter_rows(min_row=header_row + 1, values_only=True):
        date = cell_date(row[m["date"]])
        amount = row[m["amount"]]
        try:
            amount = float(str(amount).replace(",", "").replace("¥", "").strip())
        except (TypeError, ValueError):
            continue
        if not date or amount <= 0:
            continue
        category = str(row[m["category"]] or "未分类").strip()
        remark = str(row[m.get("remark", -1)] or "").strip() if "remark" in m else ""
        rows.append([date, f"{amount:.2f}", "支出", category, "", remark])

    out = Path(args.out)
    with out.open("w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["日期", "金额", "收支类型", "类别", "账户", "备注"])
        writer.writerows(rows)
    print(f"wrote {out} ({len(rows)} rows)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
