# 小满到店 · 2025 年 11 月信息流投放复盘看板 — Visual Coding 题包（数据看板 · 广告投放 · 中等）

一道完整的 Visual Coding 创意编程评测题：给定 540 行合成投放数据（6 计划 × 3 渠道 × 30 天）、指标口径文档、自然语言需求（三轮演进）与参考图，用原生代码交付离线可运行、可联动的投放复盘看板。

四部分齐全：**原始需求**（`task/brief.md`）· **输入素材**（`inputs/`）· **参考成品**（`solution/`）· **验收 rubric**（`rubric.md`）。编号 #02153，场景「数据看板 · 广告投放 · 中等」。

## 验收标准 → 文件映射

| 验收标准 | 对应文件 | 说明 |
|---|---|---|
| 1. 四部分齐全，放一个仓库 | `task/brief.md` · `inputs/` · `solution/` · `rubric.md` | 本 README 顶部即入口 |
| 2. 参考成品干净环境可启动运行、与需求逐条对应 | `solution/index.html` 等 5 个文件 + `solution/README.md` 的 R1–R11 对照表 | 零依赖静态站：`python -m http.server 8080 --directory solution`，或 `file://` 直接打开 |
| 3. rubric 对视觉 / 功能 / 定量各有可判定条件 | `rubric.md` | 视觉 V1–V5、功能 F1–F6、定量 Q1–Q6，全部「是 / 否」+ 复核方法 + 期望值 + 反向检查 |
| 4. 素材来源与授权（覆盖训练并允许改写） | `PROVENANCE.md` · `LICENSE` | 全部自建/自生成；MIT；逐文件来源表 |
| 5. 属指定场景与题型、不与其他单重复 | `task/brief.md` 第 1 行 · 本 README | 品牌「小满到店」、6 计划 3 渠道、数据与题面均原创；编号 #02153 |

## 目录结构

```
ad-ops-dashboard/
├─ README.md                  本文件
├─ task/brief.md              原始需求 R1–R11，三轮演进（v1 基础复盘 / v2 结构分析 / v3 预警与交付）
├─ inputs/
│  ├─ data/ad_ops_2025_11.csv 540 行：30 天 × 6 计划 × 3 渠道（曝光/点击/花费/转化/收入/日预算）
│  ├─ data/campaigns.json     计划与日预算元信息（seed 20261228）
│  ├─ data/data_dictionary.md 指标口径、异常判定规则、日期筛选语义、已知数据特征
│  └─ design/reference.png    1440×900 参考成品截图
├─ solution/                  零依赖参考成品
│  ├─ index.html              页面骨架（页眉 / 筛选 / KPI / 趋势 / 漏斗 / 排行 / 预算 / 异常 / 明细）
│  ├─ styles.css              青蓝主题、CSS Grid 响应式（1120px / 720px 断点）
│  ├─ charts.js               手写渲染：趋势双轴图、渠道漏斗、排行表、预算进度、异常列表
│  ├─ app.js                  状态、筛选、指标计算、排序、异常判定、CSV 导出、诊断块
│  ├─ data.js                 由 inputs/data 生成的页面数据
│  └─ README.md               R1–R11 需求 → 实现位置对照 + 启动说明
├─ tools/
│  ├─ gen_data.py             合成数据生成器（seed 20261228，标准库，可复现）
│  ├─ build_data_js.py        CSV → solution/data.js 打包
│  └─ verify.py               验收脚本（独立复算 + CDP 无头浏览器交互断言 + 截图）
├─ evidence/                  截图（1440 / 768 / 390）
├─ rubric.md                  评分器（V / F / Q 三表 + 反向检查）
├─ PROVENANCE.md · LICENSE    来源、授权、MIT
└─ verification-evidence.json 自动验收实测输出
```

## 启动（参考成品）

```sh
cd solution
python -m http.server 8080
# 打开 http://127.0.0.1:8080/
```

也可直接双击 `solution/index.html`（`file://` 下同样可用，数据已打包进 `data.js`）。

可选 URL 参数：`?channels=搜索&campaigns=C2,C4&from=1&to=15` 设定初始筛选；`?sort=roas&dir=desc` 设定初始排序；`?diag=1` 在页面底部输出诊断 JSON。

## 验收（一键复现）

```sh
python tools/verify.py          # 全量：布局 + 数据复算 + 5 个状态 + 5 项交互 + 3 档视口截图
python tools/verify.py --layout # 只检查必需路径
```

依赖：Python 3.10+、`pillow`、`websocket-client`、本机 Chromium 内核浏览器（Edge / Chrome，可用环境变量 `VERIFY_BROWSER` 指定路径）。
成功时末行打印 `ALL CHECKS PASSED (n/n)`，并覆盖写入 `verification-evidence.json`。

最近一次结果：**138 / 138 通过**（见 `verification-evidence.json` 的 `summary` 字段）。

## 关键实测数字（全量：3 渠道 × 6 计划 × 30 天）

| 指标 | 值 |
|---|---|
| 总花费 | ¥290,788.34 |
| 总曝光 | 10,602,168 |
| 点击率 CTR | 2.08% |
| 转化数 | 7,979 |
| 转化成本 CPA | ¥36.44 |
| ROAS | 2.14 |
| 亏损计划 | 2 个：新客拉新 0.94、夜宵 0.98 |
| 预算超支 | 1 个：到店团购 105.7% |
| 异常 | 4 条：11-15 下午茶·信息流A 高花费零转化；11-20、11-21 夜宵·信息流B 零曝光；11-28 到店团购 超预算 297.6% |
