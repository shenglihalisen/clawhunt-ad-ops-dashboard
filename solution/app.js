/* app.js — state, filtering, KPI computation, wiring for the ad-ops dashboard. */
(function () {
  "use strict";

  var D = window.CH_DATA;
  var CH = window.CHARTS;
  var F = window.FMT;
  var CAMP = D.campaigns;      // [{id, name, daily_budget_cents}]
  var CHAN = D.channels;       // [names]
  var DAYS = 30;

  window.__errors = [];
  window.addEventListener("error", function (e) { window.__errors.push(String(e.message || e.error || e)); });
  window.addEventListener("unhandledrejection", function (e) { window.__errors.push("unhandledrejection: " + String(e.reason)); });

  var params = new URLSearchParams(location.search);
  var state = { channels: {}, campaigns: {}, from: 1, to: DAYS, sortKey: "spend", sortDir: "desc" };
  CHAN.forEach(function (c) { state.channels[c] = true; });
  CAMP.forEach(function (c) { state.campaigns[c.id] = true; });

  if (params.get("channels")) {
    var pickedCh = params.get("channels").split(",").map(function (s) { return s.trim(); }).filter(function (s) { return CHAN.indexOf(s) >= 0; });
    if (pickedCh.length) { CHAN.forEach(function (c) { state.channels[c] = pickedCh.indexOf(c) >= 0; }); }
  }
  if (params.get("campaigns")) {
    var pickedCp = params.get("campaigns").split(",").map(function (s) { return s.trim(); }).filter(function (s) { return CAMP.some(function (c) { return c.id === s; }); });
    if (pickedCp.length) { CAMP.forEach(function (c) { state.campaigns[c.id] = pickedCp.indexOf(c.id) >= 0; }); }
  }
  var qf = parseInt(params.get("from"), 10), qt = parseInt(params.get("to"), 10);
  if (qf >= 1 && qf <= DAYS) state.from = qf;
  if (qt >= 1 && qt <= DAYS) state.to = qt;
  if (state.from > state.to) { var tt = state.from; state.from = state.to; state.to = tt; }
  if (params.get("sort")) state.sortKey = params.get("sort");
  if (params.get("dir") === "asc" || params.get("dir") === "desc") state.sortDir = params.get("dir");

  function dayOf(dateStr) { return parseInt(dateStr.slice(8, 10), 10); }

  /* ---------------- compute ---------------- */
  function compute() {
    var from = state.from, to = state.to;
    var chSel = CHAN.map(function (c) { return !!state.channels[c]; });
    var cpSel = CAMP.map(function (c) { return !!state.campaigns[c.id]; });
    var res = {
      spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0,
      days: [], daySpend: [], dayRoas: [],
      channels: [], rank: [], budget: [], anomalies: [], detail: []
    };
    var nDays = to - from + 1;
    var dayAgg = [];
    for (var d = 0; d < nDays; d++) dayAgg.push({ spend: 0, revenue: 0 });
    var chAgg = CHAN.map(function () { return { impressions: 0, clicks: 0, conversions: 0, spend: 0, revenue: 0 }; });
    var cpAgg = CAMP.map(function () { return { spend: 0, impressions: 0, clicks: 0, conversions: 0, revenue: 0 }; });
    var overMap = {};

    for (var i = 0; i < D.rows.length; i++) {
      var r = D.rows[i]; // [date, ci, hi, impr, clicks, spend, conv, rev]
      var day = dayOf(r[0]);
      if (day < from || day > to || !cpSel[r[1]] || !chSel[r[2]]) continue;
      res.spend += r[5]; res.impressions += r[3]; res.clicks += r[4]; res.conversions += r[6]; res.revenue += r[7];
      dayAgg[day - from].spend += r[5]; dayAgg[day - from].revenue += r[7];
      chAgg[r[2]].impressions += r[3]; chAgg[r[2]].clicks += r[4]; chAgg[r[2]].conversions += r[6]; chAgg[r[2]].spend += r[5]; chAgg[r[2]].revenue += r[7];
      cpAgg[r[1]].spend += r[5]; cpAgg[r[1]].impressions += r[3]; cpAgg[r[1]].clicks += r[4]; cpAgg[r[1]].conversions += r[6]; cpAgg[r[1]].revenue += r[7];
      var ok = r[1] + "|" + r[0];
      overMap[ok] = (overMap[ok] || 0) + r[5];
      res.detail.push({ date: r[0], campaign: CAMP[r[1]].name, channel: CHAN[r[2]], impressions: r[3], clicks: r[4], spend: r[5], conversions: r[6], revenue: r[7] });
      if (r[3] === 0) {
        res.anomalies.push({
          type: "zero", label: "零曝光", date: r[0], seq: 1,
          title: CAMP[r[1]].name + " \u00b7 " + CHAN[r[2]] + " \u00b7 " + r[0].slice(5),
          desc: "\u5f53\u65e5\u66dd\u5149 0\uff0c\u82b1\u8d39 " + F.money(r[5]) + "\uff08\u7591\u4f3c\u505c\u6295\uff09"
        });
      }
      if (r[5] >= 5000 && r[6] === 0) {
        res.anomalies.push({
          type: "conv", label: "\u9ad8\u82b1\u8d39\u96f6\u8f6c\u5316", date: r[0], seq: 2,
          title: CAMP[r[1]].name + " \u00b7 " + CHAN[r[2]] + " \u00b7 " + r[0].slice(5),
          desc: "\u82b1\u8d39 " + F.money(r[5]) + "\uff0c\u8f6c\u5316 0 \u6b21"
        });
      }
    }
    // over-budget anomalies: campaign-day spend > daily_budget * 1.05
    CAMP.forEach(function (c, ci) {
      if (!cpSel[ci]) return;
      for (var k in overMap) {
        if (!Object.prototype.hasOwnProperty.call(overMap, k)) continue;
        var parts = k.split("|");
        if (parseInt(parts[0], 10) !== ci) continue;
        var limit = c.daily_budget_cents * 1.05;
        if (overMap[k] > limit) {
          var pct = overMap[k] / c.daily_budget_cents;
          res.anomalies.push({
            type: "over", label: "\u8d85\u9884\u7b97", date: parts[1], seq: 0,
            title: c.name + " \u00b7 " + parts[1].slice(5),
            desc: "\u5f53\u65e5\u82b1\u8d39 " + F.money(overMap[k]) + "\uff0c\u65e5\u9884\u7b97 " + F.money(c.daily_budget_cents) + "\uff08" + F.pct1(pct) + "\uff09"
          });
        }
      }
    });
    res.anomalies.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return a.seq - b.seq;
    });

    // trend series
    for (var d2 = 0; d2 < nDays; d2++) {
      res.days.push(from + d2);
      res.daySpend.push(dayAgg[d2].spend);
      res.dayRoas.push(dayAgg[d2].spend > 0 ? dayAgg[d2].revenue / dayAgg[d2].spend : null);
    }
    res.totalSpend = res.spend;

    // funnel per selected channel
    CHAN.forEach(function (name, hi) {
      if (!chSel[hi]) return;
      var a = chAgg[hi];
      res.channels.push({
        name: name, impressions: a.impressions, clicks: a.clicks, conversions: a.conversions,
        ctr: a.impressions > 0 ? a.clicks / a.impressions : null,
        cvr: a.clicks > 0 ? a.conversions / a.clicks : null
      });
    });

    // ranking
    CAMP.forEach(function (c, ci) {
      if (!cpSel[ci]) return;
      var a = cpAgg[ci];
      res.rank.push({
        id: c.id, name: c.name, spend: a.spend, impressions: a.impressions, clicks: a.clicks, conversions: a.conversions, revenue: a.revenue,
        ctr: a.impressions > 0 ? a.clicks / a.impressions : null,
        cvr: a.clicks > 0 ? a.conversions / a.clicks : null,
        cpa: a.conversions > 0 ? a.spend / a.conversions : null,
        roas: a.spend > 0 ? a.revenue / a.spend : null
      });
    });
    var key = state.sortKey, dir = state.sortDir === "asc" ? 1 : -1;
    res.rank.sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (av === null && bv === null) return a.id < b.id ? -1 : 1;
      if (av === null) return 1;
      if (bv === null) return -1;
      if (av === bv) return a.id < b.id ? -1 : 1;
      return (av - bv) * dir;
    });

    // budget
    CAMP.forEach(function (c, ci) {
      if (!cpSel[ci]) return;
      var budget = c.daily_budget_cents * nDays;
      var spend = cpAgg[ci].spend;
      var pct = budget > 0 ? spend / budget : null;
      res.budget.push({ id: c.id, name: c.name, spend: spend, budget: budget, pct: pct, over: pct !== null && pct > 1.05 });
    });

    return res;
  }

  /* ---------------- csv ---------------- */
  function csvCell(v) {
    var s = String(v);
    if (/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function buildCsv(res) {
    var lines = ["\u65e5\u671f,\u8ba1\u5212,\u6e20\u9053,\u66dd\u5149,\u70b9\u51fb,\u82b1\u8d39(\u5143),\u8f6c\u5316\u6570,\u6536\u5165(\u5143),ROAS"];
    res.detail.forEach(function (d) {
      lines.push([
        d.date, csvCell(d.campaign), csvCell(d.channel), d.impressions, d.clicks,
        (d.spend / 100).toFixed(2), d.conversions, (d.revenue / 100).toFixed(2),
        d.spend > 0 ? (d.revenue / d.spend).toFixed(2) : ""
      ].join(","));
    });
    return lines.join("\n") + "\n";
  }

  /* ---------------- render ---------------- */
  var $ = function (id) { return document.getElementById(id); };
  var lastRes = null;

  function renderKpis(res) {
    $("kpi-spend").textContent = F.money(res.spend);
    $("kpi-spend-sub").textContent = state.from + "\u2013" + state.to + "\u65e5 \u00b7 \u5171 " + res.detail.length + " \u6761\u8bb0\u5f55";
    $("kpi-impressions").textContent = F.int(res.impressions);
    $("kpi-impressions-sub").textContent = "\u70b9\u51fb " + F.int(res.clicks) + " \u6b21";
    $("kpi-ctr").textContent = res.impressions > 0 ? F.pct2(res.clicks / res.impressions) : "\u2014";
    $("kpi-conversions").textContent = F.int(res.conversions);
    $("kpi-conversions-sub").textContent = "\u8f6c\u5316\u7387 " + (res.clicks > 0 ? F.pct1(res.conversions / res.clicks) : "\u2014");
    $("kpi-cpa").textContent = res.conversions > 0 ? F.money(res.spend / res.conversions) : "\u2014";
    var roasEl = $("kpi-roas");
    roasEl.textContent = res.spend > 0 ? F.roas(res.revenue / res.spend) : "\u2014";
    roasEl.className = "kpi-value" + (res.spend > 0 ? (res.revenue / res.spend >= 1 ? " good" : " bad") : "");
    $("kpi-roas-sub").textContent = res.spend > 0 ? "\u6536\u5165 " + F.money(res.revenue) : "\u6536\u5165 \u2014";
  }

  function renderSummary(res) {
    var chs = CHAN.filter(function (c) { return state.channels[c]; });
    var cps = CAMP.filter(function (c) { return state.campaigns[c.id]; });
    var chTxt = chs.length === CHAN.length ? "\u5168\u90e8\u6e20\u9053" : (chs.length ? chs.join("\u3001") : "\u672a\u9009\u6e20\u9053");
    var cpTxt = cps.length === CAMP.length ? "\u5168\u90e8\u8ba1\u5212" : (cps.length ? cps.map(function (c) { return c.name; }).join("\u3001") : "\u672a\u9009\u8ba1\u5212");
    $("filter-summary").textContent = "\u5f53\u524d\u67e5\u770b\uff1a" + chTxt + " \u00b7 " + cpTxt + " \u00b7 11\u6708" + state.from + "\u65e5\u81f3" + state.to + "\u65e5";
  }

  function renderTable(res) {
    var body = $("detail-body");
    if (!res.detail.length) {
      body.innerHTML = '<tr><td colspan="9" class="empty">\u6240\u9009\u6761\u4ef6\u4e0b\u65e0\u6295\u653e\u6570\u636e</td></tr>';
      return;
    }
    var html = [];
    res.detail.forEach(function (d) {
      html.push("<tr><td>" + d.date + "</td><td>" + d.campaign + "</td><td>" + d.channel +
        '</td><td class="num">' + F.int(d.impressions) + '</td><td class="num">' + F.int(d.clicks) +
        '</td><td class="num">' + F.money(d.spend) + '</td><td class="num">' + F.int(d.conversions) +
        '</td><td class="num">' + F.money(d.revenue) + '</td><td class="num">' + (d.spend > 0 ? F.roas(d.revenue / d.spend) : "\u2014") + "</td></tr>");
    });
    body.innerHTML = html.join("");
  }

  function render() {
    var res = compute();
    lastRes = res;
    renderSummary(res);
    renderKpis(res);
    CH.renderTrend($("trend"), { days: res.days, spend: res.daySpend, roas: res.dayRoas, totalSpend: res.totalSpend });
    CH.renderFunnel($("funnel"), { channels: res.channels, totalSpend: res.totalSpend });
    CH.renderRank($("rank-table"), { rank: res.rank, totalSpend: res.totalSpend }, state.sortKey, state.sortDir);
    CH.renderBudget($("budget"), { budget: res.budget, totalSpend: res.totalSpend });
    CH.renderAnomaly($("anomaly"), res.anomalies, $("anomaly-count"));
    renderTable(res);
    syncControls();
  }

  /* ---------------- controls ---------------- */
  function buildControls() {
    var chBox = $("channel-chips");
    chBox.innerHTML = "";
    CHAN.forEach(function (name) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "chip"; b.setAttribute("data-channel", name);
      b.setAttribute("aria-pressed", state.channels[name] ? "true" : "false");
      b.textContent = name;
      b.addEventListener("click", function () { state.channels[name] = !state.channels[name]; render(); });
      chBox.appendChild(b);
    });
    var cpBox = $("campaign-chips");
    cpBox.innerHTML = "";
    CAMP.forEach(function (c) {
      var b = document.createElement("button");
      b.type = "button"; b.className = "chip"; b.setAttribute("data-campaign", c.id);
      b.setAttribute("aria-pressed", state.campaigns[c.id] ? "true" : "false");
      b.textContent = c.name;
      b.addEventListener("click", function () { state.campaigns[c.id] = !state.campaigns[c.id]; render(); });
      cpBox.appendChild(b);
    });
    var sf = $("sel-from"), st = $("sel-to");
    sf.innerHTML = ""; st.innerHTML = "";
    for (var d = 1; d <= DAYS; d++) {
      var o1 = document.createElement("option"); o1.value = d; o1.textContent = d + "\u65e5"; sf.appendChild(o1);
      var o2 = document.createElement("option"); o2.value = d; o2.textContent = d + "\u65e5"; st.appendChild(o2);
    }
    sf.addEventListener("change", function () {
      state.from = parseInt(sf.value, 10);
      if (state.from > state.to) state.to = state.from;
      render();
    });
    st.addEventListener("change", function () {
      state.to = parseInt(st.value, 10);
      if (state.to < state.from) state.from = state.to;
      render();
    });
    $("btn-all-channels").addEventListener("click", function () { CHAN.forEach(function (c) { state.channels[c] = true; }); render(); });
    $("btn-all-campaigns").addEventListener("click", function () { CAMP.forEach(function (c) { state.campaigns[c.id] = true; }); render(); });
    $("btn-reset").addEventListener("click", function () {
      CHAN.forEach(function (c) { state.channels[c] = true; });
      CAMP.forEach(function (c) { state.campaigns[c.id] = true; });
      state.from = 1; state.to = DAYS;
      render();
    });
    var ths = document.querySelectorAll("#rank-table th.sortable");
    for (var h = 0; h < ths.length; h++) {
      (function (th) {
        th.setAttribute("tabindex", "0");
        th.setAttribute("role", "button");
        var act = function () {
          var k = th.getAttribute("data-sort");
          if (state.sortKey === k) state.sortDir = state.sortDir === "desc" ? "asc" : "desc";
          else { state.sortKey = k; state.sortDir = "desc"; }
          render();
        };
        th.addEventListener("click", act);
        th.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(); } });
      })(ths[h]);
    }
    $("export-csv").addEventListener("click", function () {
      var csv = buildCsv(lastRes || compute());
      var blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url; a.download = "ad_ops_detail_" + state.from + "-" + state.to + ".csv";
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 500);
    });
  }

  function syncControls() {
    var chips = document.querySelectorAll("#channel-chips .chip");
    for (var i = 0; i < chips.length; i++) {
      var n = chips[i].getAttribute("data-channel");
      chips[i].setAttribute("aria-pressed", state.channels[n] ? "true" : "false");
    }
    var cps = document.querySelectorAll("#campaign-chips .chip");
    for (var j = 0; j < cps.length; j++) {
      var id = cps[j].getAttribute("data-campaign");
      cps[j].setAttribute("aria-pressed", state.campaigns[id] ? "true" : "false");
    }
    $("sel-from").value = String(state.from);
    $("sel-to").value = String(state.to);
  }

  /* ---------------- tooltip ---------------- */
  function bindTooltip() {
    var tip = $("tooltip");
    function show(el, x, y) {
      tip.innerHTML = el.getAttribute("data-tip");
      tip.hidden = false;
      var w = tip.offsetWidth, h = tip.offsetHeight;
      var left = Math.min(window.innerWidth - w - 8, x + 14);
      var top = y + 16;
      if (top + h > window.innerHeight - 8) top = y - h - 12;
      tip.style.left = Math.max(8, left) + "px";
      tip.style.top = Math.max(8, top) + "px";
    }
    function hide() { tip.hidden = true; }
    document.addEventListener("mousemove", function (e) {
      var el = e.target && e.target.closest ? e.target.closest("[data-tip]") : null;
      if (el) show(el, e.clientX, e.clientY); else hide();
    });
    document.addEventListener("scroll", hide, true);
    document.addEventListener("mouseleave", hide);
    window.addEventListener("blur", hide);
  }

  /* ---------------- diag ---------------- */
  function writeDiag() {
    if (params.get("diag") !== "1") return;
    var hosts = {};
    try {
      performance.getEntriesByType("resource").forEach(function (r) {
        var h = "";
        try { h = new URL(r.name).hostname; } catch (e) { h = "(inline)"; }
        hosts[h] = (hosts[h] || 0) + 1;
      });
    } catch (e) { hosts["(error)"] = 1; }
    var firstRank = document.querySelector("#rank-body tr[data-campaign]");
    var firstAnom = document.querySelector("#anomaly li[data-type]");
    var csv = buildCsv(lastRes || compute());
    var diag = {
      errors: window.__errors,
      resourceHosts: hosts,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      kpi: {
        spend: $("kpi-spend").textContent,
        impressions: $("kpi-impressions").textContent,
        ctr: $("kpi-ctr").textContent,
        conversions: $("kpi-conversions").textContent,
        cpa: $("kpi-cpa").textContent,
        roas: $("kpi-roas").textContent
      },
      counts: {
        channelChips: document.querySelectorAll("#channel-chips .chip").length,
        campaignChips: document.querySelectorAll("#campaign-chips .chip").length,
        trendSvg: document.querySelectorAll("#trend svg").length,
        funnelChannels: document.querySelectorAll("#funnel .funnel-ch").length,
        rankRows: document.querySelectorAll("#rank-body tr").length,
        rankLossRows: document.querySelectorAll("#rank-body tr.loss").length,
        budgetRows: document.querySelectorAll("#budget .budget-row").length,
        budgetOver: document.querySelectorAll("#budget .b-fill.over").length,
        anomalyItems: document.querySelectorAll("#anomaly li[data-type]").length,
        detailRows: document.querySelectorAll("#detail-body tr").length,
        emptyBlocks: document.querySelectorAll(".empty").length
      },
      texts: {
        rankFirst: firstRank ? (firstRank.querySelector("td") || {}).textContent : "",
        rankFirstRoas: firstRank ? firstRank.querySelectorAll("td")[5].textContent : "",
        anomalyFirstType: firstAnom ? firstAnom.getAttribute("data-type") : "",
        anomalyFirstTitle: firstAnom && firstAnom.querySelector(".a-title") ? firstAnom.querySelector(".a-title").textContent : "",
        anomalyCountText: $("anomaly-count").textContent,
        sortKey: state.sortKey, sortDir: state.sortDir
      },
      summary: $("filter-summary").textContent,
      csvLines: csv.trim().split("\n").length,
      csvHead: csv.split("\n")[0]
    };
    var pre = document.createElement("pre");
    pre.id = "diag"; pre.hidden = true; pre.textContent = JSON.stringify(diag);
    document.body.appendChild(pre);
  }

  function boot() {
    buildControls();
    bindTooltip();
    render();
    writeDiag();
  }

  window.__app = { state: state, compute: compute, render: render, buildCsv: function () { return buildCsv(lastRes || compute()); } };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
