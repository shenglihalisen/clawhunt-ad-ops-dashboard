#!/usr/bin/env python
"""Generate synthetic ad-ops dataset for the ad-ops-dashboard task package.

Pure standard library, fixed seed -> byte-identical CSV.
Money in integer cents (CNY). 6 campaigns x 3 channels x 30 days = 540 rows.
"""
import csv
import json
import os
import random
from datetime import date, timedelta

SEED = 20261228
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "inputs", "data")

CAMPAIGNS = [
    # id, name, daily_budget_cents, aov_cents, base_cvr, ctr_mult
    ("C1", "新客拉新", 300000, 3900, 0.030, 1.00),
    ("C2", "到店团购", 250000, 8800, 0.042, 1.05),
    ("C3", "会员卡", 150000, 19800, 0.022, 0.90),
    ("C4", "下午茶", 120000, 5200, 0.036, 1.00),
    ("C5", "夜宵", 90000, 4600, 0.028, 0.95),
    ("C6", "品牌词", 60000, 9900, 0.070, 0.85),
]
CHANNELS = [
    # name, spend share, cpm_cents, ctr, cvr_mult, weekend_mult
    ("信息流A", 0.42, 2760, 0.020, 1.00, 0.95),
    ("信息流B", 0.36, 2200, 0.015, 0.88, 1.05),
    ("搜索", 0.22, 4500, 0.046, 1.30, 0.90),
]
# campaign-day spend factor overrides (cause the "over budget" anomaly on purpose)
OVERRIDES = {("C2", "2025-11-28"): 2.95}
# zero-impression rows (channel paused, all zeros)
PAUSED = {("C5", "信息流B", "2025-11-20"), ("C5", "信息流B", "2025-11-21")}
# high-spend zero-conversion rows (tracking broken on that channel/day)
ZERO_CONV = {("C4", "信息流A", "2025-11-15")}


def main():
    os.makedirs(DATA, exist_ok=True)
    rnd = random.Random(SEED)
    rows = []
    d = date(2025, 11, 1)
    end = date(2025, 11, 30)
    while d <= end:
        ds = d.isoformat()
        wd = d.weekday()
        for cid, cname, budget, aov, cvr, ctrm in CAMPAIGNS:
            day_factor = rnd.uniform(0.955, 1.015) * OVERRIDES.get((cid, ds), 1.0)
            day_spend = budget * day_factor
            for ch, share, cpm, ctr, cvrm, wem in CHANNELS:
                if (cid, ch, ds) in PAUSED:
                    rows.append((ds, cid, cname, ch, 0, 0, 0, 0, 0, budget))
                    continue
                spend = int(round(day_spend * share * rnd.uniform(0.97, 1.03)))
                impressions = int(spend / cpm * 1000)
                ctr_day = ctr * ctrm * rnd.uniform(0.90, 1.10)
                clicks = int(round(impressions * ctr_day))
                wk = wem if wd >= 5 else 1.0
                cvr_day = cvr * cvrm * wk * rnd.uniform(0.88, 1.12)
                if (cid, ch, ds) in ZERO_CONV:
                    conv = 0
                else:
                    conv = int(round(clicks * cvr_day))
                revenue = int(round(conv * aov * rnd.uniform(0.93, 1.07)))
                rows.append((ds, cid, cname, ch, impressions, clicks, spend, conv, revenue, budget))
        d += timedelta(days=1)

    out = os.path.join(DATA, "ad_ops_2025_11.csv")
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["date", "campaign_id", "campaign", "channel", "impressions", "clicks",
                    "spend_cents", "conversions", "revenue_cents", "daily_budget_cents"])
        w.writerows(rows)

    meta = {
        "seed": SEED, "month": "2025-11", "days": 30,
        "campaigns": [{"id": c[0], "name": c[1], "daily_budget_cents": c[2]} for c in CAMPAIGNS],
        "channels": [c[0] for c in CHANNELS],
    }
    with open(os.path.join(DATA, "campaigns.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
        f.write("\n")

    # quick summary
    from collections import defaultdict
    sp = defaultdict(int); rv = defaultdict(int); im = 0; cl = 0; cv = 0; spend = 0
    for r in rows:
        sp[r[1]] += r[6]; rv[r[1]] += r[8]; im += r[4]; cl += r[5]; cv += r[7]; spend += r[6]
    print("rows", len(rows), "spend CNY", spend / 100, "rev CNY", sum(rv.values()) / 100,
          "CTR %.3f%%" % (cl / im * 100), "CPA %.2f" % (spend / cv / 100), "ROAS %.2f" % (sum(rv.values()) / spend))
    for c in CAMPAIGNS:
        cid = c[0]
        print(cid, c[1], "spend", sp[cid] / 100, "rev", rv[cid] / 100, "ROAS %.2f" % (rv[cid] / sp[cid]),
              "budget%% %.1f" % (sp[cid] / (c[2] * 30) * 100))


if __name__ == "__main__":
    main()
