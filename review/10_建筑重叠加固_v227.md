# v227：建筑重叠检查补全（fpBounds 空间网格）+ 1000 栋压力测试去重叠

- 时间：2026-12-22；范围：回应用户「建筑重叠问题没有改完」；不改玩法/规则/存档。
- 代码 HEAD：`46d941c1`（+ 文档提交）；App v227（`world.js?v=227`、`world.css?v=61`）。
- 证据：`00_总揽/验收/建筑重叠加固-v227/`；公开仓 Release v227。
- 结论：**确实还有一处真实缺口，且是我们 v224 性能改动引入的**——`buildingChecks` 的重叠空间哈希用 `f.w/f.h` 当键，遇到**旋转长条/异形/大进深楼**会漏检；同时生长/协调/placeable 的重叠门禁只看 3×3 邻格，可能漏掉跨两格的大楼。v227 全部改用生成器同款 **`fpBounds`（旋转/多矩形真实包围盒）+ 250m 空间网格 + SAT**；旋转长条楼回归用例从“漏检”变为捕获。另：v224 的 1000 栋压力测试用“重叠克隆”，视觉上像没修好——v227 改为城外环带 120m 格、逐栋 SAT 避让的 **0 重叠** 1000 栋；实测仍是 0 重叠。

## 1. 问题复现（修复前）

- 真实数据先排查：10h 城 189 栋、01 155 栋、16 份旧 10h 存档、以及工作区 **84 份存档全量两两 SAT（gap 1.5m）→ 0 对重叠**；增量建街区、加小区、改密度、升路、撤销/重做、存盘重载、斜向路旋转楼（25 格街区 31 栋，角度 ~141°）也都是 0 重叠。说明常规生长不叠。
- 但构造出**真实漏检**：两栋 40×120m 长条楼、旋转 45°：
  - A `(2840,2600)`、B `(2910,2530)`；`footprintOverlap(A,[B],1.5)` = **true**（SAT 真实重叠）；
  - v224–v226 `buildingChecks()` 的 `checks.overlap` = **[]**（漏检）；
  - 原因：v224 Q13 的键用 `f.w/f.h ±10m`，未考虑旋转后真实包围盒；两栋的“查询格”不交，而实际 SAT 相交。这是**v224 引入的回归**。
- 同一类风险在生长链路：`reconcileGrowthActive`、`growthPlacementInfo`、`growthTick` 的 `overlapsActive` 都只查候选所在格 ±1（3×3 `activeByCell`）；对旋转/大进深/跨两格的楼可能漏判，进而允许在已有楼上长新楼（旧版生成器/刷新候选时尤其危险）。

## 2. 修复

| 位置 | v224–v226 | v227 |
|---|---|---|
| `buildingChecks` 重叠 | 自建 `OV_G=240` 键，`f.w/f.h+10` | 复用 `placedGridAdd` + `footprintOverlapGrid`（`fpBounds` + 250m 网格 + SAT，gap 1.5） |
| `reconcileGrowthActive` 候选阻断 | `activeByCell` 3×3 + `footprintOverlap` | `activeGrid`（`fpBounds`）+ `footprintOverlapGrid` |
| `growthPlacementInfo` 可落位 | `activeByCell` 3×3 | 同上 |
| `growthTick` 生长门禁 | `activeByCell` 3×3 | 同上 |

- 与生成器 `generateBuildings` 用**同一套** `fpBounds/placedGridAdd/footprintOverlapGrid`（该套一直是正确的，所以候选生成本身无重叠；缺的是“检查/门禁”侧）。
- `__bcityBuildings.overlapScan(gap)` 新增只读全量两两 SAT 扫描（证据/诊断用；无写操作）。
- 未改：建筑生成规则、gap=6m、旧档不重排、01/存档格式；无新玩法。

## 3. 证据（`建筑重叠加固-v227/`）

- **overlap/manifest.json**：`real189` 189/brute 0/checks 0/checksOk true；`real01` 155/brute 0/checks 0；`rotatedPair`：brute **true**、`checks.overlap` **[tB]**、`scanPairs` [[tA,tB]]（v226 漏检用例现被捕获）；静态：`activeByCell` 0 处、`footprintOverlapGrid` 7 处、checks/growthTick/placement/reconcile 四处门禁均为 fpBounds 网格；0 pageerror / 0 console error。
- **overlap/save-scan.json**：工作区 **84 份存档**全量 SAT（gap 1.5）→ **0 份有重叠 / 0 对**。旧 10h 存档（39–345 栋）也都 0 实际重叠（部分两两净距 2–6m，属“近”，不是重叠）。
- **bigcity/perf.json（1000 洁净版）**：189 真实 + 811 克隆排入城外环带（120m 格、逐栋 SAT 避让、绕开城区）；`total 1000 / added 811 / overlapScan 0 / checks.overlap 0`；viol 仅 `outsideZone 1622 / frontage 811`（克隆在区外，预期；不再有 overlap/road/perCell 噪音）。截图 `02-1000-clean-clones.png` 不再有叠楼。
- **性能不回归**（audit-v227 复测）：189 实城 `buildingChecks` 冷 **1.8ms** / 热 0；洁净 1000 栋冷 **4.0ms** / 热 0；pan p95 9.5ms、zone hover 9.8ms、elev 层 p95 16.5ms（1000）/ 9.4ms（189）；over33 0。
- **真实城复扫**：10h 189、01 155 复测 brute/checks 0；q8 旧档弯道与 e16 现行整地按 v227 重新生成（head 46d941c1）仍全过。
- **回归**：`accept-v227` 37/37、`restart-v227` 9/9、`audit-v227` **27/27**（新增 Q227 重叠加固；Q13/Q14 改为洁净 1000）、`ci` 16/16；门禁当前 **7/7** 新鲜 @46d941c1（accept/restart/audit/overlap/bigcity/q8/e16）；01 rawNorm `64c73dc7799ccd3f` 不变；0 console error（排除故意 403）。
- 版本：`world.js?v=227`、`world.css?v=61`；`world.js` 12,891 行 / 653 顶层函数 / 59 API。

## 4. 说明与仍需确认

- 如果你是在**真实游玩**里看到“楼叠楼”，很可能是：① 旧版 App/旧缓存页面；② 某个旧存档（但现在 84 份扫描 0 重叠）；③ 视觉上“贴得近/阴影/屋顶/留白”而不是 footprint 重叠；④ **02/03 存档**——我们的验收脚本每次会清理测试槽 02/03（当前 App 只剩 01 + 备份），如果你自建的城市在 02/03，可能已被清理。**若 v227 里仍能看到重叠，请发一张截图/存档（或告诉我街区位置），我按那个场景复现。**
- 若旧档里确实存在重叠楼（当前扫描没有），v227 会在 `buildingChecks` 如实报 `overlap`；本版不做自动挪楼（避免改动 01/旧档 raw）；可另做“旧档重叠修复/提示”。
- 未修仍为：**F-19**（10h tick180 长满后静止/候选补种）、**F-24 + c14**、F-25 文案、F-27；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39。
