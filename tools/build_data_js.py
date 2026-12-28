#!/usr/bin/env python
"""Pack inputs/data/ad_ops_2025_11.csv + campaigns.json into solution/data.js (file:// friendly)."""
import csv
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "inputs", "data")
OUT = os.path.join(ROOT, "solution", "data.js")


def main():
    meta = json.load(open(os.path.join(DATA, "campaigns.json"), encoding="utf-8"))
    campaigns = meta["campaigns"]
    channels = meta["channels"]
    cidx = {c["id"]: i for i, c in enumerate(campaigns)}
    hidx = {c: i for i, c in enumerate(channels)}
    with open(os.path.join(DATA, "ad_ops_2025_11.csv"), encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    packed = [[r["date"], cidx[r["campaign_id"]], hidx[r["channel"]], int(r["impressions"]), int(r["clicks"]),
               int(r["spend_cents"]), int(r["conversions"]), int(r["revenue_cents"])] for r in rows]
    payload = {
        "meta": {"title": "小满到店 · 2025 年 11 月信息流投放复盘", "currency": "CNY", "seed": 20261228,
                 "source": "inputs/data/ad_ops_2025_11.csv (synthetic, tools/gen_data.py)"},
        "campaigns": campaigns,
        "channels": channels,
        "rows": packed,
    }
    js = "window.CH_DATA = " + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + ";\n"
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(js)
    print("wrote", OUT, len(js), "bytes;", len(packed), "rows")


if __name__ == "__main__":
    main()
