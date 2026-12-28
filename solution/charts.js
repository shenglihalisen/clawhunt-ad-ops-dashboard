/* charts.js — hand-written renderers for the ad-ops dashboard. No third-party libraries. */
(function () {
  "use strict";

  var FMT = {
    money: function (cents) {
      return "\u00a5" + (cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    },
    int: function (n) { return Number(n).toLocaleString("en-US"); },
    pct2: function (x) { return (x * 100).toFixed(2) + "%"; },
    pct1: function (x) { return (x * 100).toFixed(1) + "%"; },
    roas: function (x) { return x === null || x === undefined ? "\u2014" : x.toFixed(2); },
    x: function (x) { return x === null || x === undefined ? "\u2014" : x.toFixed(2); }
  };
  window.FMT = FMT;

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function niceCeil(v) {
    if (v <= 0) return 1;
    var p = Math.pow(10, Math.floor(Math.log10(v)));
    var n = v / p;
    var m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 4 ? 4 : n <= 5 ? 5 : n <= 8 ? 8 : 10;
    return m * p;
  }
  function emptyBlock(text) { return '<div class="empty">' + esc(text) + "</div>"; }

  /* 1. daily spend bars + ROAS line */
  function renderTrend(root, model) {
    if (model.totalSpend === 0) { root.innerHTML = emptyBlock("\u6240\u9009\u6761\u4ef6\u4e0b\u65e0\u6295\u653e\u6570\u636e"); return; }
    var days = model.days, spend = model.spend, roas = model.roas;
    var W = 640, H = 280, L = 58, R = 46, T = 18, B = 32;
    var pw = W - L - R, ph = H - T - B;
    var maxSpend = niceCeil(Math.max.apply(null, spend) * 1.18);
    var maxRoas = niceCeil(Math.max.apply(null, roas.filter(function (v) { return v !== null; })) * 1.25);
    var n = days.length, band = pw / n;
    var x = function (i) { return L + band * i + band / 2; };
    var ySpend = function (v) { return T + ph - (v / maxSpend) * ph; };
    var yRoas = function (v) { return T + ph - (v / maxRoas) * ph; };
    var p = [];
    p.push('<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="\u6bcf\u65e5\u82b1\u8d39\u4e0e ROAS \u8d8b\u52bf">');
    for (var t = 0; t <= 4; t++) {
      var gv = maxSpend * t / 4, gy = ySpend(gv);
      p.push('<line class="axis-line" x1="' + L + '" y1="' + gy.toFixed(2) + '" x2="' + (W - R) + '" y2="' + gy.toFixed(2) + '"/>');
      p.push('<text class="axis-label" x="' + (L - 8) + '" y="' + (gy + 3.5).toFixed(2) + '" text-anchor="end">' + (gv / 100000).toFixed(1) + "\u4e07</text>");
    }
    for (var t2 = 0; t2 <= 4; t2 += 2) {
      var ov = maxRoas * t2 / 4;
      p.push('<text class="axis-label" x="' + (W - R + 8) + '" y="' + (yRoas(ov) + 3.5).toFixed(2) + '">' + ov.toFixed(1) + "</text>");
    }
    var bw = Math.min(22, band * 0.5);
    for (var i = 0; i < n; i++) {
      var by = ySpend(spend[i]);
      p.push('<rect x="' + (x(i) - bw / 2).toFixed(2) + '" y="' + by.toFixed(2) + '" width="' + bw.toFixed(2) + '" height="' + Math.max(0, ySpend(0) - by).toFixed(2) + '" rx="3" fill="#cfe3e8"/>');
    }
    var segs = [], cur = [];
    for (var i2 = 0; i2 < n; i2++) {
      if (roas[i2] === null) { if (cur.length) segs.push(cur); cur = []; }
      else cur.push(x(i2).toFixed(2) + "," + yRoas(roas[i2]).toFixed(2));
    }
    if (cur.length) segs.push(cur);
    segs.forEach(function (seg) {
      if (seg.length > 1) p.push('<polyline fill="none" stroke="#1e6b7b" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" points="' + seg.join(" ") + '"/>');
    });
    for (var i3 = 0; i3 < n; i3++) {
      if (roas[i3] !== null) p.push('<circle cx="' + x(i3).toFixed(2) + '" cy="' + yRoas(roas[i3]).toFixed(2) + '" r="3.2" fill="#fff" stroke="#1e6b7b" stroke-width="2"/>');
      if (i3 === 0 || i3 === n - 1 || (n <= 12) || (i3 % Math.ceil(n / 10) === 0)) {
        p.push('<text class="axis-label" x="' + x(i3).toFixed(2) + '" y="' + (H - 10) + '" text-anchor="middle">' + days[i3] + "</text>");
      }
    }
    for (var i4 = 0; i4 < n; i4++) {
      var tip = "11-" + String(days[i4]).padStart(2, "0") + " \u00b7 \u82b1\u8d39 " + FMT.money(spend[i4]) + " \u00b7 ROAS " + FMT.roas(roas[i4]);
      p.push('<rect class="hover-band" x="' + (L + band * i4).toFixed(2) + '" y="' + T + '" width="' + band.toFixed(2) + '" height="' + ph + '" data-tip="' + esc(tip) + '"/>');
    }
    p.push("</svg>");
    root.innerHTML = p.join("");
  }

  /* 2. channel funnel */
  function renderFunnel(root, model) {
    if (model.totalSpend === 0) { root.innerHTML = emptyBlock("\u6240\u9009\u6761\u4ef6\u4e0b\u65e0\u6295\u653e\u6570\u636e"); return; }
    var chs = model.channels;
    var maxI = 1, maxC = 1, maxV = 1;
    chs.forEach(function (c) { if (c.impressions > maxI) maxI = c.impressions; if (c.clicks > maxC) maxC = c.clicks; if (c.conversions > maxV) maxV = c.conversions; });
    var html = [];
    chs.forEach(function (c) {
      var tip = c.name + " \u00b7 \u66dd\u5149 " + FMT.int(c.impressions) + " \u00b7 \u70b9\u51fb " + FMT.int(c.clicks) + " \u00b7 \u8f6c\u5316 " + FMT.int(c.conversions);
      html.push('<div class="funnel-ch" data-tip="' + esc(tip) + '">');
      html.push('<div class="funnel-ch-head"><span class="funnel-ch-name">' + esc(c.name) + '</span><span class="funnel-ch-rates">CTR ' + FMT.pct2(c.ctr) + " \u00b7 CVR " + FMT.pct1(c.cvr) + "</span></div>");
      html.push(stage("曝光", c.impressions, c.impressions / maxI, "s1"));
      html.push(stage("点击", c.clicks, c.clicks / maxC, "s2"));
      html.push(stage("转化", c.conversions, c.conversions / maxV, "s3"));
      html.push("</div>");
    });
    root.innerHTML = html.join("");
    function stage(lbl, val, ratio, cls) {
      return '<div class="funnel-stage"><span class="lbl">' + lbl + '</span><span class="track"><span class="fill ' + cls + '" style="width:' + Math.max(2, ratio * 100).toFixed(1) + '%"></span></span><span class="val">' + FMT.int(val) + "</span></div>";
    }
  }

  /* 3. campaign ranking table */
  function renderRank(root, model, sortKey, sortDir) {
    var heads = root.querySelectorAll("th.sortable");
    for (var h = 0; h < heads.length; h++) {
      var k = heads[h].getAttribute("data-sort");
      heads[h].setAttribute("aria-sort", k === sortKey ? (sortDir === "desc" ? "descending" : "ascending") : "none");
      var arrow = heads[h].querySelector(".arrow");
      if (arrow) arrow.textContent = k === sortKey ? (sortDir === "desc" ? "\u25bc" : "\u25b2") : "";
    }
    var body = document.getElementById("rank-body");
    if (model.totalSpend === 0) { body.innerHTML = '<tr><td colspan="7" class="empty">\u6240\u9009\u6761\u4ef6\u4e0b\u65e0\u6295\u653e\u6570\u636e</td></tr>'; root.setAttribute("data-empty", "1"); return; }
    root.setAttribute("data-empty", "0");
    var q = model.rank;
    var html = [];
    q.forEach(function (c) {
      var loss = c.roas !== null && c.roas < 1;
      html.push('<tr class="' + (loss ? "loss" : "") + '" data-campaign="' + c.id + '">');
      html.push("<td>" + esc(c.name) + "</td>");
      html.push('<td class="num">' + FMT.money(c.spend) + "</td>");
      html.push('<td class="num">' + (c.ctr === null ? "\u2014" : FMT.pct2(c.ctr)) + "</td>");
      html.push('<td class="num">' + (c.cvr === null ? "\u2014" : FMT.pct1(c.cvr)) + "</td>");
      html.push('<td class="num">' + (c.cpa === null ? "\u2014" : FMT.money(c.cpa)) + "</td>");
      html.push('<td class="num">' + FMT.roas(c.roas) + "</td>");
      html.push("<td>" + (c.roas === null ? "\u2014" : loss ? '<span class="tag bad">\u4e8f\u635f</span>' : '<span class="tag ok">\u76c8\u5229</span>') + "</td>");
      html.push("</tr>");
    });
    body.innerHTML = html.join("");
  }

  /* 4. budget progress */
  function renderBudget(root, model) {
    if (model.totalSpend === 0) { root.innerHTML = emptyBlock("\u6240\u9009\u6761\u4ef6\u4e0b\u65e0\u6295\u653e\u6570\u636e"); return; }
    var html = [];
    model.budget.forEach(function (b) {
      var w = Math.min(1, b.pct) * 100;
      var tip = b.name + " \u00b7 \u533a\u95f4\u82b1\u8d39 " + FMT.money(b.spend) + " \u00b7 \u5f53\u671f\u9884\u7b97 " + FMT.money(b.budget) + " \u00b7 " + FMT.pct1(b.pct);
      html.push('<div class="budget-row" data-campaign="' + b.id + '" data-tip="' + esc(tip) + '">');
      html.push('<span class="b-name">' + esc(b.name) + "</span>");
      html.push('<span class="b-track"><span class="b-fill' + (b.over ? " over" : "") + '" style="width:' + w.toFixed(1) + '%"></span></span>');
      html.push('<span class="b-pct">' + FMT.pct1(b.pct) + "</span>");
      html.push('<span class="badge-cell">' + (b.over ? '<span class="tag bad">\u8d85\u652f</span>' : '<span class="tag ok">\u6b63\u5e38</span>') + "</span>");
      html.push("</div>");
    });
    root.innerHTML = html.join("");
  }

  /* 5. anomaly list */
  function renderAnomaly(root, items, countEl) {
    if (countEl) countEl.textContent = items.length + " \u6761";
    if (!items.length) { root.innerHTML = '<li style="display:block;border:0;padding:0"><div class="empty">\u6240\u9009\u6761\u4ef6\u4e0b\u672a\u53d1\u73b0\u5f02\u5e38</div></li>'; return; }
    var html = [];
    items.forEach(function (it) {
      var cls = it.type === "over" ? "t-over" : it.type === "zero" ? "t-zero" : "t-conv";
      html.push('<li data-type="' + it.type + '"><span class="a-type ' + cls + '">' + esc(it.label) + '</span><div class="a-body"><div class="a-title">' + esc(it.title) + '</div><div class="a-desc">' + esc(it.desc) + "</div></div></li>");
    });
    root.innerHTML = html.join("");
  }

  window.CHARTS = { renderTrend: renderTrend, renderFunnel: renderFunnel, renderRank: renderRank, renderBudget: renderBudget, renderAnomaly: renderAnomaly };
})();
