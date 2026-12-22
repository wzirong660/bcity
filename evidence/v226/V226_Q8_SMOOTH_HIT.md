# v226：Q8 旧档弯道命中/吸附统一走平滑线（raw 不迁移）+ 离线 DEM z15 CORS 修复

- 时间：2026-12-22；范围：**旧档/证据收尾（Q8）**，不加玩法、不改规则。
- 代码 HEAD：`44bd9612`（+ 文档提交）；App v226（`world.js?v=226`、`world.css?v=60`）。
- 证据：`00_总揽/验收/Q8平滑命中-v226/`；公开仓 Release v226。
- 结论：**Q8 完成**——旧档弯道（raw 阶梯控制点、无 `curve`）点选/接路/拆除/重叠判定统一走 `roadSmoothPts`，插入节点映射回 raw 段索引，**raw 控制点不迁移、不重写**；实测平滑点距 raw **34.4m**，平滑命中 **0.03m**，在平滑点可打开道路气泡并从该点拖出新路（起点偏差 0.03m）；旧路 raw 仅插入 1 个接驳点、原 8 点全保留。**顺带修掉 Q8 证据暴露的离线 DEM z15 CORS 回归**（v223 去全局 ACAO 后，Electron 离线 `/dem` 重定向的 `<img crossorigin>` 被拦；现仅 `/dem/` 放行 `ACAO:*`，API 仍无 ACAO）。

## 1. Q8 改动（`visual-prototype/world.js`）

| 函数 | 改动 |
|---|---|
| `nearestRoadSpot` | 最近点按 `roadSmoothPts(r)` 计算；返回的 `i` 映射回 raw 最近段（供 `insertIntoRoad` 插节点），`x/y` 为平滑点 |
| `nearestPointOnRoad` | 垂足按 `roadSmoothPts(r)` 计算（自动 T 的落点与视觉一致） |
| `roadAlignEnd` | 起点在旧路上的角度对齐读平滑线 |
| `findRoadHit` | 新路与旧路的相交/重叠按旧路平滑线判断（旧档弯道不因 raw 折线误判/漏判） |
| `__bcityRoadDebug` | 新增只读 `hit(x,y)` / `smooth(i)` / `raw(i)`（证据/调试；无写操作；普通页可见；写型钩子门禁不变） |

- **raw 语义**：旧档 `r.pts` 原控制点保留；接驳/插入时只在 raw 插入新节点（既有行为），不重排/不平滑化 raw、不写 `curve`、不迁移存档；旧档与 01 数据格式不变。
- 影响面：路工具点选/升级、接路吸附、拆除、重叠/锁存判断；建筑临街/路网仍走 `roadSmoothPts`/segments（原本已一致）。

## 2. 证据（旧档弯道）

- 注入旧式路：raw 8 点阶梯（`(2200,2500)→(2300,2500)→(2300,2600)→…→(2600,2800)`，无 `curve`、`br` 全 false）；`roadSmoothPts` 2 轮平滑；平滑线上距 raw 最远点偏差 **34.4m**。
- 在平滑点（2534.4, 2765.6）：
  - `hit` = **d 0.03m**（v225 raw 命中会是 34.4m，超出 1.2 缩放的吸附容差 ~11.7m → 漏选；`hitFar` 60m 偏移 d=35.4m 也证明 raw 判据）；
  - 点选 → `#roadBubble.on` 打开「主街 · 0.70 km · 已接路网…升级/从这里接一条路」；
  - 从该点拖新路 → 新路起点距平滑点 **0.03m**；旧路 raw 8→9（仅 +1 接驳点），原 8 点全部保留；共 2 条路；0 pageerror / 0 console error。
- 截图：`q8/01-旧档弯道-平滑线.png`、`02-平滑点选中旧路.png`、`03-新路吸附平滑点.png`。

## 3. 离线 DEM z15 CORS（Q8 证据发现并修复）

- 现象：Q8 放大到 1.2 缩放（z15 离线瓦片）时 334 个 `Access to image at 'http://127.0.0.1:47801/dem/15/...' (redirected from S3) ... blocked by CORS policy`；DEM 加载用 `new Image(); im.crossOrigin="anonymous"`，而 v223 去全局 ACAO 后 `/dem` 无 CORS 头。
- 修复（`desktop/main.js`）：**仅 `/dem/` 响应**加 `Access-Control-Allow-Origin: *`（公开 Terrarium 瓦片，无敏感数据）；其它 API 仍无 ACAO；`safeJoin` realpath/端口/reset 等 Q38 加固不变。
- 验证：`/dem/15/26513/13445.png` 200 + `ACAO:*` + image/png；Q8 证据 0 console error；audit 新增「离线 DEM 近景 z15 CORS」项通过；CSP 仍为 `'self'` + Terrarium S3。
- 说明：这是 v224 加固后近景离线 DEM 的真实回归（此前 10h/大城测试在 5km/街区视角走 S3 或未放大到 z15，未触发）；已补进 v226 证据与审计。

## 4. 验证与证据

| 项 | 结果 |
|---|---|
| `accept-v226` | 37/37 PASS；01 项 `?unlock=1`；head 44bd9612 / js226 / css60 |
| `restart-v226` | 9/9 PASS；01 rawNorm `64c73dc7799ccd3f`；155/79/22/0/checks；sim 58,409/15,192；安装哈希=HEAD |
| `audit-v226` | **26/26 PASS**；v225 24 项 + Q8 + 离线 DEM CORS；Q13/Q14 复测 189 冷 1.0ms/热 0、1000 冷 8ms/热 0、elev p95 16.6ms；0 console error（排除故意 403） |
| `q8-old-road-v226` | 9 子项全过（oldIsRaw/smoothDeviation/smoothHit/rawWouldMiss/bubbleAtSmooth/snapStart/rawNotMigrated/twoRoads/noErrs） |
| e16-prep-current（v226 重生成） | 4 项全过（head 44bd9612 / js226 / css60） |
| `ci` | PASS 16 / FAIL 0；门禁当前 **5/5** 新鲜 @44bd9612（accept/restart/audit/q8/e16）；历史 17 stamped-stale 不计；strict FAIL 预期 |
| 证据 | `00_总揽/验收/Q8平滑命中-v226/`（accept/restart/audit、q8 manifest+3 截图、e16-current、脚本、CI）；公开仓 `evidence/v226/` |

## 5. 仍未修（v227 候选）

- **F-19（第一优先）**：10h 场景 tick180 长满 189 栋/63,767 人后 9 小时静止；候选补种/密度 + 10h 复测。
- **F-24 + c14**：旧 c14 junction-latch 重跑 FAIL（旧坐标/快速甩过断言；关联路工具手势）；Q8 已统一平滑命中，c14 需按新行为重写后重跑。
- F-25 文案、F-27 首屏；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39 剩余。
