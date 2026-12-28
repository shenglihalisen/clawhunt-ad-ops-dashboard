#!/usr/bin/env python
"""verify.py — reproducible acceptance harness for the ad-ops-dashboard task package.

Pure Python stdlib for data checks; Pillow + websocket-client + Chromium for browser checks.

    python tools/verify.py            # run everything, write verification-evidence.json
    python tools/verify.py --layout   # only check required paths
"""
import base64
import csv
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
from urllib.parse import quote

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "inputs", "data")
SOL = os.path.join(ROOT, "solution")
EVID = os.path.join(ROOT, "evidence")
PORT = 8098

REQUIRED = [
    "README.md", "LICENSE", "PROVENANCE.md", "rubric.md", "verification-evidence.json",
    "task/brief.md",
    "inputs/data/ad_ops_2025_11.csv", "inputs/data/campaigns.json", "inputs/data/data_dictionary.md",
    "inputs/design/reference.png",
    "solution/README.md", "solution/index.html", "solution/app.js", "solution/charts.js", "solution/styles.css", "solution/data.js",
    "tools/gen_data.py", "tools/build_data_js.py", "tools/verify.py",
    "evidence/shot_1440.png", "evidence/shot_768.png", "evidence/shot_390.png",
]

results = []


def check(name, ok, detail=""):
    results.append({"name": name, "ok": bool(ok), "detail": str(detail)[:400]})
    print(("PASS " if ok else "FAIL ") + name + ((" :: " + str(detail)[:200]) if detail and not ok else ""))
    return bool(ok)


# ----------------------------------------------------------------------------- model (independent recompute)
def money(cents):
    return "¥" + format(cents / 100.0, ",.2f")


class Model:
    def __init__(self):
        self.meta = json.load(open(os.path.join(DATA, "campaigns.json"), encoding="utf-8"))
        self.camps = self.meta["campaigns"]
        self.chans = self.meta["channels"]
        self.cid = {c["id"]: i for i, c in enumerate(self.camps)}
        self.rows = []
        with open(os.path.join(DATA, "ad_ops_2025_11.csv"), encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                self.rows.append({"date": r["date"], "cid": r["campaign_id"], "camp": r["campaign"], "ch": r["channel"],
                                  "imp": int(r["impressions"]), "clk": int(r["clicks"]), "spend": int(r["spend_cents"]),
                                  "conv": int(r["conversions"]), "rev": int(r["revenue_cents"]),
                                  "budget": int(r["daily_budget_cents"])})

    def filtered(self, channels, campaigns, dfrom, dto):
        cs, ps = set(channels), set(campaigns)
        out = []
        for r in self.rows:
            day = int(r["date"][8:10])
            if r["ch"] in cs and r["cid"] in ps and dfrom <= day <= dto:
                out.append(r)
        return out

    def expected(self, channels, campaigns, dfrom, dto):
        rows = self.filtered(channels, campaigns, dfrom, dto)
        spend = sum(r["spend"] for r in rows); imp = sum(r["imp"] for r in rows); clk = sum(r["clk"] for r in rows)
        conv = sum(r["conv"] for r in rows); rev = sum(r["rev"] for r in rows)
        exp = {
            "spend": money(spend), "impressions": format(imp, ","), "conversions": format(conv, ","),
            "ctr": f"{clk / imp * 100:.2f}%" if imp > 0 else "—",
            "cpa": money(spend / conv) if conv > 0 else "—",
            "roas": f"{rev / spend:.2f}" if spend > 0 else "—",
            "rows_n": len(rows), "csv_lines": 1 + len(rows) if rows else 1,
            "zero": spend == 0,
        }
        # funnel (selected channels, only if spend > 0)
        exp["funnel_channels"] = len(channels) if spend > 0 else 0
        # rank
        rank = []
        for c in campaigns:
            rs = [r for r in rows if r["cid"] == c]
            s = sum(r["spend"] for r in rs); im = sum(r["imp"] for r in rs); cl = sum(r["clk"] for r in rs)
            cv = sum(r["conv"] for r in rs); rv = sum(r["rev"] for r in rs)
            rank.append({"id": c, "name": next(x["name"] for x in self.camps if x["id"] == c),
                         "spend": s, "ctr": cl / im if im > 0 else None, "cvr": cv / cl if cl > 0 else None,
                         "cpa": s / cv if cv > 0 else None, "roas": rv / s if s > 0 else None,
                         "loss": s > 0 and rv / s < 1})
        exp["loss_count"] = sum(1 for x in rank if x["loss"])
        # default sort: spend desc (tie: id asc)
        rank_s = sorted(rank, key=lambda x: (-x["spend"], x["id"]))
        exp["rank_first_name"] = rank_s[0]["name"] if spend > 0 and rank_s else ""
        exp["rank_first_roas"] = ("—" if rank_s[0]["roas"] is None else f"{rank_s[0]['roas']:.2f}") if spend > 0 and rank_s else ""
        # ROAS sort variants
        r_desc = sorted(rank, key=lambda x: (x["roas"] is None, -(x["roas"] or 0), x["id"]))
        r_asc = sorted(rank, key=lambda x: (x["roas"] is None, (x["roas"] or 0), x["id"]))
        exp["roas_desc_first"] = r_desc[0]["name"] if r_desc else ""
        exp["roas_asc_first"] = r_asc[0]["name"] if r_asc else ""
        # budget
        nd = dto - dfrom + 1
        over = 0
        for c in self.camps:
            if c["id"] not in campaigns:
                continue
            s = sum(r["spend"] for r in rows if r["cid"] == c["id"])
            if s / (c["daily_budget_cents"] * nd) > 1.05:
                over += 1
        exp["budget_over"] = over
        exp["budget_rows"] = len(campaigns) if spend > 0 else 0
        # anomalies
        anom = []
        for r in rows:
            if r["imp"] == 0:
                anom.append(("zero", r["date"], r["cid"]))
            if r["spend"] >= 5000 and r["conv"] == 0:
                anom.append(("conv", r["date"], r["cid"]))
        for c in self.camps:
            if c["id"] not in campaigns:
                continue
            for day in range(dfrom, dto + 1):
                ds = f"2025-11-{day:02d}"
                s = sum(r["spend"] for r in rows if r["cid"] == c["id"] and r["date"] == ds)
                # only flag days that have at least one row in the filter
                if any(r["cid"] == c["id"] and r["date"] == ds for r in rows) and s > c["daily_budget_cents"] * 1.05:
                    anom.append(("over", ds, c["id"]))
        # expected order: date asc, then type order over(0) zero(1) conv(2)
        torder = {"over": 0, "zero": 1, "conv": 2}
        anom.sort(key=lambda t: (t[1], torder[t[0]], t[2]))
        exp["anomaly_n"] = len(anom)
        exp["anomaly_first_type"] = anom[0][0] if anom else ""
        exp["rank_rows"] = len(campaigns) if spend > 0 else 1
        exp["empty_blocks"] = ((1 if spend == 0 else 0) * 4   # trend + funnel + budget + rank empty cell
                              + (1 if len(anom) == 0 else 0))  # anomaly list empty note
        exp["trend_svg"] = 0 if spend == 0 else 1
        return exp


# ----------------------------------------------------------------------------- headless browser (CDP)
class Browser:
    def __init__(self, profile):
        self.edge = os.environ.get("VERIFY_BROWSER") or self._find_browser()
        self.port = 9530 + (os.getpid() % 200)
        self.proc = subprocess.Popen(
            [self.edge, "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
             "--remote-allow-origins=*", f"--remote-debugging-port={self.port}",
             f"--user-data-dir={profile}", "--window-size=1440,900", "about:blank"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        info = None
        for _ in range(150):
            try:
                info = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{self.port}/json/version", timeout=1).read())
                break
            except Exception:
                time.sleep(0.2)
        if not info:
            raise RuntimeError("headless browser did not start: " + self.edge)
        import websocket
        self.ws = websocket.create_connection(info["webSocketDebuggerUrl"], timeout=60)
        self.n = 0
        t = self._send("Target.createTarget", {"url": "about:blank"})
        self.session = self._send("Target.attachToTarget", {"targetId": t["targetId"], "flatten": True})["sessionId"]
        self._send("Page.enable", session=self.session)
        self._send("Runtime.enable", session=self.session)

    @staticmethod
    def _find_browser():
        cands = [
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        ]
        for c in cands:
            if os.path.exists(c):
                return c
        for n in ("msedge", "chrome", "chromium", "chromium-browser", "google-chrome"):
            p = shutil.which(n)
            if p:
                return p
        raise RuntimeError("no Chromium-based browser found; set VERIFY_BROWSER")

    def _send(self, method, params=None, session=None):
        self.n += 1
        msg = {"id": self.n, "method": method, "params": params or {}}
        if session:
            msg["sessionId"] = session
        self.ws.send(json.dumps(msg))
        deadline = time.time() + 60
        while time.time() < deadline:
            resp = json.loads(self.ws.recv())
            if resp.get("id") == self.n:
                if "error" in resp:
                    raise RuntimeError(f"{method}: {resp['error']}")
                return resp.get("result", {})
        raise RuntimeError("CDP timeout: " + method)

    def viewport(self, w, h):
        self._send("Emulation.setDeviceMetricsOverride",
                   {"width": w, "height": h, "deviceScaleFactor": 1, "mobile": False}, session=self.session)

    def go(self, url, settle=0.25):
        self._send("Page.navigate", {"url": url}, session=self.session)
        time.sleep(settle)
        self.wait_for("document.readyState === 'complete' && !!window.__app", 8.0)

    def wait_for(self, expr, timeout=6.0):
        end = time.time() + timeout
        while time.time() < end:
            try:
                if self.ev("(function(){try{return !!(" + expr + ");}catch(e){return false;}})()"):
                    return True
            except Exception:
                pass
            time.sleep(0.1)
        return False

    def ev(self, expr):
        r = self._send("Runtime.evaluate", {"expression": expr, "returnByValue": True, "awaitPromise": True}, session=self.session)
        if "exceptionDetails" in r:
            raise RuntimeError("JS error: " + json.dumps(r["exceptionDetails"], ensure_ascii=False)[:300])
        return r["result"].get("value")

    def diag(self):
        ok = self.wait_for("document.getElementById('diag') && document.getElementById('diag').textContent.length > 10", 6.0)
        if not ok:
            raise RuntimeError("diag block missing; page errors: " + str(self.ev("JSON.stringify(window.__errors||[])")))
        return json.loads(self.ev("document.getElementById('diag').textContent"))

    def shot(self, path):
        r = self._send("Page.captureScreenshot", {"format": "png"}, session=self.session)
        with open(path, "wb") as f:
            f.write(base64.b64decode(r["data"]))

    def close(self):
        try:
            self.ws.close()
        except Exception:
            pass
        try:
            self.proc.terminate()
            self.proc.wait(timeout=5)
        except Exception:
            pass


def serve(directory, port):
    import http.server
    import socketserver

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=directory, **k)

        def log_message(self, *a):
            pass

        def handle_one_request(self):
            try:
                super().handle_one_request()
            except (ConnectionResetError, ConnectionAbortedError, BrokenPipeError, TimeoutError):
                self.close_connection = True

    class Server(socketserver.ThreadingMixIn, http.server.HTTPServer):
        daemon_threads = True
        allow_reuse_address = True

    httpd = Server(("127.0.0.1", port), Quiet)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


# ----------------------------------------------------------------------------- main
def main():
    only_layout = "--layout" in sys.argv
    os.makedirs(EVID, exist_ok=True)
    missing = [p for p in REQUIRED if not os.path.exists(os.path.join(ROOT, p))]
    check("layout: all %d required paths exist" % len(REQUIRED), not missing, missing)
    if only_layout:
        return 0 if not missing else 1

    M = Model()

    # data checks
    check("data: 540 rows (6 campaigns x 3 channels x 30 days)", len(M.rows) == 540, len(M.rows))
    check("data: 18 rows per day", all(sum(1 for r in M.rows if r["date"] == "2025-11-%02d" % d) == 18 for d in range(1, 31)))
    tot_spend = sum(r["spend"] for r in M.rows); tot_rev = sum(r["rev"] for r in M.rows)
    check("data: total spend CNY 290,788.34", tot_spend == 29078834, tot_spend)
    check("data: total revenue CNY 621,606.51", tot_rev == 62160651, tot_rev)
    check("data: exactly 2 zero-impression rows", sum(1 for r in M.rows if r["imp"] == 0) == 2)
    check("data: exactly 1 high-spend zero-conversion row", sum(1 for r in M.rows if r["spend"] >= 5000 and r["conv"] == 0) == 1)
    check("data: exactly 1 campaign-day over 105% of daily budget",
          sum(1 for c in M.camps for d in range(1, 31)
              if sum(r["spend"] for r in M.rows if r["cid"] == c["id"] and r["date"] == "2025-11-%02d" % d) > c["daily_budget_cents"] * 1.05) == 1)
    check("data: budget column constant per campaign",
          all(len({r["budget"] for r in M.rows if r["cid"] == c["id"]}) == 1 and next(r["budget"] for r in M.rows if r["cid"] == c["id"]) == c["daily_budget_cents"] for c in M.camps))
    # data.js mirrors csv
    djs = open(os.path.join(SOL, "data.js"), encoding="utf-8").read()
    payload = json.loads(djs[djs.index("{"): djs.rindex("}") + 1])
    check("data.js rows == 540 and totals match CSV",
          len(payload["rows"]) == 540 and sum(r[5] for r in payload["rows"]) == tot_spend and sum(r[7] for r in payload["rows"]) == tot_rev)

    # static: zero external references
    ext = []
    for fn in os.listdir(SOL):
        if fn.endswith((".html", ".js", ".css")) and fn != "data.js":
            txt = open(os.path.join(SOL, fn), encoding="utf-8").read()
            for m in re.finditer(r"https?://[^\s\"'<>)]+", txt):
                ext.append(fn + ":" + m.group(0))
    check("static: solution has zero http(s) references", not ext, ext)

    base = f"http://127.0.0.1:{PORT}/index.html"
    httpd = serve(SOL, PORT)
    br = None
    ALL = ["信息流A", "信息流B", "搜索"]
    ALLC = ["C1", "C2", "C3", "C4", "C5", "C6"]
    states = {
        "A_full": ("", ALL, ALLC, 1, 30),
        "B_filtered": ("?channels=" + quote("搜索") + "&campaigns=C2,C4&from=1&to=15", ["搜索"], ["C2", "C4"], 1, 15),
        "C_empty": ("?campaigns=C5&channels=" + quote("信息流B") + "&from=20&to=21", ["信息流B"], ["C5"], 20, 21),
        "D_single_day": ("?campaigns=C6,C3&from=28&to=28", ALL, ["C6", "C3"], 28, 28),
        "E_channel_only": ("?channels=" + quote("信息流A") + "&from=1&to=10", ["信息流A"], ALLC, 1, 10),
    }
    evid = {"states": {}, "interactions": {}, "screenshots": {}, "checks": results}
    try:
        import tempfile
        br = Browser(tempfile.mkdtemp(prefix="ads_dash_prof_"))
        br.viewport(1440, 900)
        for key, (qs, chs, cps, f, t) in states.items():
            sep = "&" if qs else "?"
            br.go(base + qs + sep + "diag=1")
            diag = br.diag()
            exp = M.expected(chs, cps, f, t)
            evid["states"][key] = {"diag": diag, "expected": exp}
            p = key + " "
            check(p + "no JS errors", diag["errors"] == [], diag["errors"])
            hosts = [h for h in diag["resourceHosts"] if h and h not in ("127.0.0.1", "localhost")]
            check(p + "no external resource hosts", not hosts, hosts)
            for k in ("spend", "impressions", "ctr", "conversions", "cpa", "roas"):
                check(p + "kpi." + k, diag["kpi"][k] == exp[k], (diag["kpi"][k], exp[k]))
            c = diag["counts"]
            check(p + "chips 3/6", c["channelChips"] == 3 and c["campaignChips"] == 6, c)
            check(p + "trend svg iff data", c["trendSvg"] == exp["trend_svg"], c["trendSvg"])
            check(p + "funnel channels", c["funnelChannels"] == exp["funnel_channels"], (c["funnelChannels"], exp["funnel_channels"]))
            check(p + "rank rows", c["rankRows"] == exp["rank_rows"], (c["rankRows"], exp["rank_rows"]))
            check(p + "rank loss rows", c["rankLossRows"] == exp["loss_count"], (c["rankLossRows"], exp["loss_count"]))
            check(p + "budget rows", c["budgetRows"] == exp["budget_rows"], (c["budgetRows"], exp["budget_rows"]))
            check(p + "budget over count", c["budgetOver"] == exp["budget_over"], (c["budgetOver"], exp["budget_over"]))
            check(p + "anomaly count", c["anomalyItems"] == exp["anomaly_n"], (c["anomalyItems"], exp["anomaly_n"]))
            check(p + "detail rows", c["detailRows"] == max(1, exp["rows_n"]), (c["detailRows"], exp["rows_n"]))
            check(p + "empty blocks", c["emptyBlocks"] == exp["empty_blocks"], (c["emptyBlocks"], exp["empty_blocks"]))
            check(p + "rank first name (sort=spend desc)", diag["texts"]["rankFirst"] == exp["rank_first_name"], (diag["texts"]["rankFirst"], exp["rank_first_name"]))
            check(p + "rank first roas", diag["texts"]["rankFirstRoas"] == exp["rank_first_roas"], (diag["texts"]["rankFirstRoas"], exp["rank_first_roas"]))
            check(p + "anomaly first type", diag["texts"]["anomalyFirstType"] == exp["anomaly_first_type"], (diag["texts"]["anomalyFirstType"], exp["anomaly_first_type"]))
            check(p + "csv lines", diag["csvLines"] == exp["csv_lines"], (diag["csvLines"], exp["csv_lines"]))
            check(p + "no horizontal overflow (1440)", diag["scrollWidth"] <= diag["innerWidth"], (diag["scrollWidth"], diag["innerWidth"]))

        # --- interactions on the live page ---
        br.go(base + "?diag=1")
        br.wait_for("document.getElementById('diag')", 6.0)
        inter = {}
        # 1) deselect channel 信息流A
        exp1 = M.expected(["信息流B", "搜索"], ALLC, 1, 30)
        br.ev("document.querySelector('#channel-chips .chip[data-channel=\"信息流A\"]').click()")
        time.sleep(0.15)
        r1 = br.ev("document.getElementById('kpi-spend').textContent")
        pressed = br.ev("document.querySelector('#channel-chips .chip[data-channel=\"信息流A\"]').getAttribute('aria-pressed')")
        inter["channel_toggle"] = {"spend": r1, "expected": exp1["spend"], "pressed": pressed, "ok": r1 == exp1["spend"] and pressed == "false"}
        check("interaction: channel chip toggle updates KPI spend", inter["channel_toggle"]["ok"], inter["channel_toggle"])
        # 2) reset
        br.ev("document.getElementById('btn-reset').click()")
        time.sleep(0.15)
        r2 = br.ev("document.getElementById('kpi-spend').textContent")
        check("interaction: reset restores full state", r2 == M.expected(ALL, ALLC, 1, 30)["spend"], r2)
        # 3) sort by ROAS desc then asc
        exp_full = M.expected(ALL, ALLC, 1, 30)
        br.ev("document.querySelector('#rank-table th[data-sort=\"roas\"]').click()")
        time.sleep(0.15)
        s1 = br.ev("document.querySelector('#rank-body tr td').textContent")
        s2 = br.ev("document.querySelector('#rank-body tr td:nth-child(6)').textContent")
        inter["sort_roas_desc"] = {"first": s1, "roas": s2, "expected_first": exp_full["roas_desc_first"], "ok": s1 == exp_full["roas_desc_first"]}
        check("interaction: click ROAS header sorts desc; first row = highest ROAS", inter["sort_roas_desc"]["ok"], s1)
        br.ev("document.querySelector('#rank-table th[data-sort=\"roas\"]').click()")
        time.sleep(0.15)
        s3 = br.ev("document.querySelector('#rank-body tr td').textContent")
        inter["sort_roas_asc"] = {"first": s3, "expected_first": exp_full["roas_asc_first"], "ok": s3 == exp_full["roas_asc_first"]}
        check("interaction: second click sorts asc; first row = lowest ROAS", inter["sort_roas_asc"]["ok"], s3)
        # 4) CSV
        br.ev("document.getElementById('btn-reset').click()")
        time.sleep(0.15)
        csv_txt = br.ev("window.__app.buildCsv()")
        lines = csv_txt.strip().split("\n")
        head_ok = lines[0] == "日期,计划,渠道,曝光,点击,花费(元),转化数,收入(元),ROAS"
        r0 = M.rows[0]
        exp_first = f"{r0['date']},{r0['camp']},{r0['ch']},{r0['imp']},{r0['clk']},{r0['spend'] / 100:.2f},{r0['conv']},{r0['rev'] / 100:.2f},{r0['rev'] / r0['spend']:.2f}"
        first_ok = lines[1] == exp_first
        inter["csv"] = {"lines": len(lines), "head_ok": head_ok, "first_row": lines[1], "expected_first": exp_first, "ok": head_ok and first_ok and len(lines) == 541}
        check("interaction: exported CSV header/first row/541 lines", inter["csv"]["ok"], inter["csv"])
        # 5) tooltip over funnel channel box
        tip = br.ev("""(function(){
            var el=document.querySelector('#funnel .funnel-ch');
            var r=el.getBoundingClientRect();
            el.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:r.left+8,clientY:r.top+8}));
            var t=document.getElementById('tooltip');
            return {hidden:t.hidden,text:t.textContent};
        })()""")
        ok5 = (tip["hidden"] is False) and ("信息流A" in tip["text"])
        inter["tooltip"] = {"tip": tip, "ok": ok5}
        check("interaction: tooltip appears over funnel card", ok5, inter["tooltip"])
        evid["interactions"] = inter

        # --- responsive screenshots ---
        from PIL import Image, ImageStat
        for w, h, name in ((1440, 900, "shot_1440.png"), (768, 1024, "shot_768.png"), (390, 844, "shot_390.png")):
            br.viewport(w, h)
            br.go(base + "?diag=1")
            sw = br.ev("document.documentElement.scrollWidth")
            iw = br.ev("window.innerWidth")
            br.shot(os.path.join(EVID, name))
            im = Image.open(os.path.join(EVID, name)).convert("L")
            st = ImageStat.Stat(im)
            blank = st.stddev[0] < 6
            evid["screenshots"][name] = {"width": im.size[0], "height": im.size[1], "scrollWidth": sw, "innerWidth": iw,
                                         "gray_stddev": round(st.stddev[0], 2), "rendered": not blank}
            check(f"viewport {w}x{h}: no horizontal overflow", sw <= iw, (sw, iw))
            check(f"viewport {w}x{h}: screenshot rendered (not blank)", (not blank) and im.size == (w, h), (im.size, round(st.stddev[0], 2)))
    finally:
        if br:
            br.close()
        httpd.shutdown()

    n_ok = sum(1 for r in results if r["ok"])
    evid["checks"] = results
    evid["summary"] = {"total": len(results), "passed": n_ok, "failed": len(results) - n_ok, "all_passed": n_ok == len(results)}
    evid["environment"] = {"python": sys.version.split()[0], "browser": getattr(br, "edge", "n/a") if br else "n/a",
                           "seed": 20261228, "evidence_note": "browser checks run over http://127.0.0.1:%d (solution/ as docroot)" % PORT}
    with open(os.path.join(ROOT, "verification-evidence.json"), "w", encoding="utf-8") as f:
        json.dump(evid, f, ensure_ascii=False, indent=1)
    print("-" * 60)
    print(("ALL CHECKS PASSED (%d/%d)" if n_ok == len(results) else "FAILED (%d/%d passed)") % (n_ok, len(results)))
    return 0 if n_ok == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
