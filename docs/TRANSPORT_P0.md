# 交通 P0（v200）：概念样张落地 — 道路美术 / 地铁站点 / 立交可读

- 状态：**已实现并验收**（2026-12-19；v200 已安装）；**v201 路口/连接优化**见 `docs/JUNCTION_OPT.md`；**v202 道路主次/退后**见 `docs/ROAD_VISUAL_BALANCE.md`（2026-12-20）。
- 依据：`00_总揽/研究/立体交通-道路美术-地铁-2026-12-18/README.md` + `drafts/{art,grade,metro}.md`；用户确认“概念样张方向没问题，按这个方向做”。
- 范围：P0 低风险快赢；不改 `ROAD_W`/中心线几何/`br`/`elev` 旧语义；不改 01 数据；不重写道路工具。

## 1. 道路美术 P0（默认 `?roadart=1`；`?roadart=0` 回退旧白路）
- 默认 `CONCEPT` 色阶：express `#7F8B9C`/`#566170`、avenue `#C9BDA6`/`#807561`、street `#D8CFBC`/`#9D927C`、lane `#E6DECD`/`#BDB29D`；标线 `#FBF5E7`、双黄 `#E7BB5A`、人行道 `#EFE7D6`、路缘 `#A99E88`、桥面 `#D6CAB3`、石栏 `#F2EAD9`/`#8B7C63`、桥墩 `#CEC3AD`。
- 2km 细节（**`cam.scale≥0.42`**；Bcity 初始 2km=.50、最大 .90）：大道/主街人行道+路缘；大道双黄+车道虚线+边线；主街虚线中线；快速路双幅+中分绿带+护栏+车道线；路口斑马线+停止线；桥=重影+深 casing+石栏+桥墩；高架=重影+桥墩+护栏+中分+车道；匝道轻影（视觉）；上跨处 `上跨·不互通` 注释；`over` 补 2 条落地引道。
- 5km（`scale<0.42`）：只保留 4 级色阶+casing、快速路中分/边线、大道单赭线、桥/高架重影+护栏/中分；不画车道线/斑马线/人行道/桥墩。
- 约束：总宽半径 ≤ 现有 18m 建筑退界；不改 `ROAD_W`/`br`/`elev`；`?roadart=0` 回退；性能：2km 新/旧 A/B `frameMs 5.28 vs 5.18`，p95 16.7ms（60Hz 节拍）、0 长任务；5km accept `raf p95 9.3ms / 0 长任务`。
- 未做（P1/P2）：箭头/信号灯/公交自行车停车带/环岛/隧道/材质纹理/夜间/拥堵沿路段。

## 2. 地铁 P0（世界派生站 + 适配器修正 + 渲染；不改存档结构）
- `metroAutoStations(pts)`：`n=clamp(ceil(L/900)+1,2,12)` 均匀布点（2.83km→5 站@705m）。
- `metroNetworkData()`：
  - **自动线**（新建线 `m.auto=true`；或 0 命名站的旧线）：自动 5 站；命名站**替换**最近自动站（≤340m），其余追加 → 命名 1 站不会把 5 站塌成 1 站；
  - **legacy 线**（01：有命名站且无 `auto`）：只用命名站，**01=4 站原样**（不补自动站）。
- `__bcityWorldView.metroNetwork()` 提供 `{id,color,auto,pts,stations}`；`sim-adapter` 优先使用它，**不再塞首尾端点**（无 network 时交 sim-core `autoStations(900m)`）。
- 渲染：线路色（L1 `#BD5F58` 保留，L2 `#2F7F7D`…）、自动站圆环、共位换乘双环（≤90m；步行换乘 P1）、线号 badge（夹在视口内、不进 `labels.boxes`）、命名站仍由 `drawMapLabels` 画名/点；`tool==='metro'` 或 `?metrocover=1` 显示 800m 覆盖圈。
- 存档/journal：不改 `metro`/`metroStations` 结构（新线多一个可选 `auto:true`）；01 只读；10 组旧档自动获得 5 站；命名首站时 `namingHandlePick` 给线标 `auto`。
- 实测（同状态 A/B，`probe-v200-metro-ab.mjs`；2 站=旧适配器行为、5 站=新）：
  | 组 | 2 站覆盖/客流 | 5 站覆盖/客流 | 容量/分担 |
  |---|---|---|---|
  | G2 | .235 / 13,200 | **.542 / 32,233** | 60k / .55 |
  | G3 | .215 / 11,904 | **.561 / 32,049** | 60k / .55 |
  | G6 | .237 / 6,059 | **.597 / 15,548** | 60k / .55 |
  | G8 | .245 / 13,200 | **.593 / 33,000** | 60k / .535 |
  | G10 | .246 / 10,905 | **.553 / 25,227** | 60k / .55 |
  01：4 站 / coverage .228 / ridership 9,217 / 22 标签 0 重叠 / 414 地 47 路 155 栋 / checks ok / pop 58,409——**逐项不变**。

## 3. 立体交通 P0 子集（可读 + `over` 修复）
- `over` 模板在 (0,±260) 高架两端各补一条落地引道（贝塞尔接地面大道 ±260，`ramp:true`）；原“高架两端悬空孤立”→ 现 **1 个连通分量**（`roadGraph` connected）；UI 标题/提示改“高架跨线+2 落地引道”。
- 高架/桥/匝道按 §1；上跨不互通沿用 `getRoadGraph` 的 `elev` 判断 + 2km `上跨·不互通` 注释。
- **未做（P1，另排 1–2 周 + 2–4 周）**：`layer/endLayer/struct` 层模型、自由高架/隧道、层模式画路、自动 2/4 立交（菱形/喇叭）、隧道、桥头 30m 吸附、`over` 自动引道改为真 `endLayer`。

## 4. 验收（证据：`00_总揽/验收/交通P0-v200/`）
- `accept/`：沿 v199 全量回归 **34/34 PASS**（01 数据/sim/journal/5km 性能/画路/画区/播放/存档/篡改/重载/撤销/v1→v2/导入/新档/存档页/入口/安全/0 pageerror）。
- `restart-v200`：App 重启后 01 归一化 SHA 一致、sim 一致、journal live/saved ok。
- 地铁 A/B：`metro-ab.json`（上表）；`G8-2km-metro-stations.png`、`G8-5km-metro-stations.png`；`naming-probe.json`（命名后仍 5 站）。
- 立体：`over-2km.png`、`over-1km.png`、`interchange2-2km.png`、`interchange2-1km.png`、`grade-probe.json`（`over` 7 路/1 高架/2 匝道/connected=1）。
- 美术：`01-2km.png`、`01-5km.png`、`01-bridge-zoom.png`、`01-1km.png`、`01-2km-roadart0-fallback.png`、`metro2-2km-tool.png`（覆盖圈/双线/换乘）、`metro2-1km.png`、`metro2-5km.png`。
- 性能：`perf-ab`（2km 新/旧）；accept 5km 指标；`fallback-perf.json`。
- 回归：`tools/ci.sh` 16/16；sim-core 15/15；journal 22/22；`check.py` 6/6（17 份旧 fixture 证据仅做版本戳对齐到 v200，未重跑——它们测 m2 建筑/生长/规则，不涉本轮渲染/地铁；见验收 README）。
- 已知边界：旧档 0 命名站线自动 5 站（预期）；01 有 4 命名站保持 4 站；01 若加新命名站则 5 个命名站（legacy 不补自动）；多线换乘只做共位双环（sim 无换乘模型）；隧道/自由高架/箭头/信号灯/桥台未做。

## 5. 文件
- 代码：`visual-prototype/world.js`（V200 色板/`drawRoadsV200`/`drawCrossV200`/`drawMetroV200`/`metroNetworkData`/`metroAutoStations`/`over` 引道/命名 merge）、`visual-prototype/sim-adapter.js`（metroNetwork 优先、去端点注入）、`visual-prototype/world.html`（`over` 标题、`world.js?v=200`、`sim-adapter.js?v=6`）。
- 文档：`docs/ROAD_SYSTEM.md` §5、`docs/ART_BIBLE.md` v200 修订、`docs/KEEP.md`、`docs/TRANSPORT_P0.md`、`CHANGELOG.md`。
