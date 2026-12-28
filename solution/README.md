# solution/ — 参考成品（小满到店 · 2025 年 11 月信息流投放复盘）

零依赖静态站：原生 HTML + CSS + JavaScript；趋势图为运行时生成的内联 SVG；无 npm、无构建、无 CDN、无外链字体或图片。

## 启动

```sh
cd solution
python -m http.server 8080
# 打开 http://127.0.0.1:8080/
```

`file://` 直接双击 `index.html` 也可用（数据打包在 `data.js`，由 `tools/build_data_js.py` 从 `inputs/data/*` 生成）。

URL 参数：`?channels=搜索&campaigns=C2,C4&from=1&to=15`；`?sort=roas&dir=desc`；`?diag=1` 输出诊断 JSON。

## 文件与职责

| 文件 | 职责 |
|---|---|
| `index.html` | 页面骨架：页眉、筛选、6 张 KPI 卡、趋势 / 漏斗 / 排行 / 预算 / 异常 五张卡片、明细表、页脚、tooltip 容器 |
| `styles.css` | 青蓝主题（`--accent: #1e6b7b`）、12 栏 Grid、1120px / 720px 断点、亏损行/超支条/异常标签样式 |
| `charts.js` | `window.CHARTS`：`renderTrend`（柱=花费，线=ROAS，双轴）、`renderFunnel`（按环节最大值归一）、`renderRank`（排列表 + 表头 ▲▼）、`renderBudget`、`renderAnomaly`；`window.FMT` 数字格式 |
| `app.js` | 状态（channels / campaigns / from / to / sortKey / sortDir）→ `compute()` → `render()`；异常三类判定；CSV 导出；诊断块；暴露 `window.__app` |
| `data.js` | `window.CH_DATA`：`campaigns`、`channels`、540 行 `rows`（`[date, campaignIdx, channelIdx, impressions, clicks, spend_cents, conversions, revenue_cents]`） |

## R1–R11 需求 → 实现位置

| 需求 | 实现位置 |
|---|---|
| R1 页面骨架、标题、区间、页脚 | `index.html` `.topbar` / `h1` / `.footer` |
| R2 6 张 KPI 卡随筛选变化，无法计算显示 `—` | `app.js` `renderKpis()`；`impressions > 0`、`conversions > 0`、`spend > 0` 三个保护分支 |
| R3 每日趋势：柱=当日花费（万元），线=当日 ROAS（右轴），花费 0 不画点，悬停提示 | `charts.js` `renderTrend()`（`dayRoas` 为 `null` 时折线断开）；`app.js` 中 `dayAgg` |
| R4 渠道漏斗：按环节全渠道最大值归一、显示 CTR/CVR | `charts.js` `renderFunnel()`；`app.js` 中 `chAgg` |
| R5 排行表：五列表头可排序（首点降序、再点升序，▲▼），ROAS<1 标红「亏损」 | `charts.js` `renderRank()`；`app.js` `state.sortKey/sortDir`、表头 `click`/`keydown` 绑定、`sort` 比较器（null 排最后） |
| R6 预算消耗：日预算×天数，>105% 记超支 | `charts.js` `renderBudget()`；`app.js` `res.budget` |
| R7 异常三类：超预算（计划×日聚合 >105%）、零曝光、高花费零转化，按日期 + 类型序排列 | `app.js` `compute()` 中 `overMap` 聚合与 `res.anomalies` 收集、`seq` 排序；`charts.js` `renderAnomaly()` |
| R8 明细表 + 导出 CSV | `app.js` `renderTable()` / `buildCsv()` / `#export-csv` |
| R9 联动筛选 chips + 下拉 + 重置 | `app.js` `buildControls()` / `syncControls()`；`state.channels/campaigns/from/to` |
| R10 空态：无花费时 4 处空态、KPI 为 0/`—`、无 NaN/Infinity | `compute()` 的 `totalSpend`、`renderXxx` 的 `emptyBlock`、`renderRank` 空 `<td class="empty">` |
| R11 响应式三档无溢出、390 宽 KPI 2 列、键盘可操作 | `styles.css` 媒体查询；chips / select / button / `th[role=button][tabindex=0]` 的键盘支持 |

## 验证

```sh
python tools/verify.py
```

脚本以本目录为 docroot 在 `127.0.0.1:8098` 起静态服务，用无头 Chromium 经 CDP 设 1440 / 768 / 390 视口；对 5 个 URL 状态做 KPI 与 DOM 断言（含空态、单日切片、单渠道切片），并在真实页面上依次：取消渠道 chip、重置、点 ROAS 表头两次（降序/升序）、取导出 CSV、在漏斗卡上派发 `mousemove` 验证 tooltip。结果写入仓库根的 `verification-evidence.json`（含 3 张截图）。
