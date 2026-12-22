# v224：长局 / 大城基线 + 性能三件 + Electron 加固

- 时间：2026-12-22；范围：**只做测量与地基修复，不加新玩法**。
- 代码 HEAD：`d80b7470`（+ 文档提交）；App v224（`world.js?v=224`、`world.css?v=58`）。
- 证据：`00_总揽/验收/长局性能与加固-v224/`（longrun、bigcity、accept 37/37、restart 9/9、audit 22/22、CI 16/16、脚本/日志/截图）。
- 结论：**F-19 被实锤且比预期更严重**（10h 里 9 小时城市完全静止）；**Q13/Q14/Q20 性能三件已修并达标**（1000 栋合成压力 buildingChecks 141ms→8–12ms 冷 / 0.1ms 热；elev 层平移 25ms→9ms）；**Q37/Q38 Electron/CSP 加固完成**（sandbox、devTools 环境门禁、外链/导航白名单、CSP 四页、safeJoin realpath、端口不回退）。F-19 修复与 Q8/Q16/Q17/Q21/Q23 等留待 v225。

---

## 1. 10h 长局基线（Q30 / F-19 / F-25）

**方法**：v224 App 新档（slot2，block 模式）→ 真实 UI 拖 3×3 路网（12 条主街）→ 点街区设 9 块（6 住宅 / 2 商业 / 1 复合体；每块 49 格，共 441 格=6.35km²）→ 学校+医院 → 两条路升大道（buildTick=9）→ `__bcityTime.step()` 逐 tick 快进（每 tick 走完整 growth+sim）到 180/360/720/1080/1260/1440/1620/1800（10h=150 年）+2160（+30 年）；每里程碑采 pop/jobs/fiscal/候选/placeable/存档字节/journal/内存；1800 处做性能采样。

| 里程碑 | tick | 楼栋 | 人口 | 就业 | 财政（收/支/余） | 候选 | 已建 | 可落位 | 存档 | journal | 内存 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 建完 | 9 | 54 | 21,300 | 5,124 | 30.0/57.2/**−27.1** | 206 | 54 | 152 | 720KB | 25 | 81MB |
| 1h/15y | 180 | **189** | **63,767** | **15,370** | 87.9/57.2/**+30.7** | 206 | 189 | **0** | 749KB | 26 | 78MB |
| 2h/30y | 360 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 938KB | 27 | 106MB |
| 4h/60y | 720 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 939KB | 28 | 112MB |
| 6h/90y | 1080 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 941KB | 29 | 109MB |
| 7h/105y | 1260 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 943KB | 30 | 104MB |
| 8h/120y | 1440 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 944KB | 31 | 105MB |
| 9h/135y | 1620 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 946KB | 32 | 104MB |
| **10h/150y** | 1800 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 947KB | 33 | 105MB |
| **+30y** | 2160 | 189 | 63,767 | 15,370 | +30.7 | 206 | 189 | 0 | 949KB | 34 | 109MB |

**F-19 实锤（P1，比旧报告更严重）**：
- 城市在 **tick 180（1 设计小时 / 15 年）就长满**：189 栋 / 63,767 人；从 tick 180 到 2160 的 **9 个设计小时完全静止**（楼栋/人口/就业/财政/候选全部不变）；toast 从 tick 180 起就是「本区候选已长满/暂无可落位（候选 206）」。
- 候选池只有 **206**（441 格 ≈ 0.47 栋/格；9 块每块 14–22 候选）；active 189；`blocked` 54；剩余 17 个候选因与已建楼重叠/落位失败而 `placeable=0`；**没有候选补种/加密/更新机制**。
- 直接根因线索：`generateBuildings` 的 `gen2` 候选数按临街长度封顶 `capN=round(frontLen/(type==="com"?46:36))`（960m 街区 ≈ 27 候选），且 `count` 先被 `capN` 截断；空域/进深利用不足；生成后不补种。
- 对比 v199 10 组：39–345 栋、6,566–83,653 人；本次 189 栋/63,767 人处于区间内，但**长满更早**（block 模式 2x + 一次性规划 9 块）；旧组同样在 30 年后趋静——F-19 是系统性的，不是本场景偶然。
- 10h 的“静止”不等于“崩溃”：checks 全 true、0 pageerror、0 违规、财政稳定、年表/阶段/提示正常；但作为“看城市长大”的沙盒，**9 小时没有新楼**是核心体验问题。

**F-25 财政**：本场景建完 −27.1（收入未起来、服务/道路成本已付）→ tick 180 起 **+30.7**（收 87.9 / 支 57.2）并稳定；01 仍 −58（不同城市结构）。**没有失败/惩罚**，但 01 的负结余解释仍待做（F-25 口径/文案）。  
**F-23 存档/内存**：建完 720KB → 2160 949KB（接近 1MB；journal 25→34 条；tick 180→360 有一次 ~190KB 增长，需查 compact/写入）；内存 78–112MB（1 次异常 112MB 后回落）。  
**性能（tick 1800，真实 189 栋）**：pan p95 9.2ms、zone hover p95 9.3ms、elev 层平移 p95 **9.0ms**（v223 基线 24.9）、long task 0、over33 0；buildingChecks 热 0ms / 冷约 2ms。

**建议（v225，F-19 第一步）**：
1. 街区模式候选数提高（降低 `capN` 除数 / 增加进深排数 / 按格容量而非仅临街长度），目标 49 格街区候选从 ~20 → ~40；
2. **候选补种**：`placeable` 低/耗尽时，在未满格/空域生成新一波候选（保持 active 与确定性；只对 block/gen4 新档，旧档/01 不动）；
3. 允许/鼓励“加密/更新”而非只靠扩区；调完用同一 10h harness 复测（目标：10h 全程仍有增长，或至少长满推迟到 6h+）；
4. 10h 复测同时记录 F-24 路工具、F-25 文案、F-23 存档/journel。

---

## 2. 性能三件（Q13/Q14/Q20）

**Q13 `buildingChecks` 缓存 + 空间哈希**（`visual-prototype/world.js`）：
- 按 `landRevision/roadRevision/terrainVer/centerRev/buildingCacheKey/list 长度+首尾 id/active 数/block` 缓存结果；重叠检查从 O(B²) 全表比较改为 240m 网格邻域哈希。
- 实测（`bigcity/perf.json`）：
  - 真实 189 栋：冷 **2.8ms → 1.8–2.8ms**；热 **0–0.1ms**（原每次 7.9–9.7ms）。
  - 合成 1000 栋（189 真实 + 811 克隆，仅压力测试；有预期违规）：冷 **141ms → 7.9–12.3ms**（约 12–18×），热 **0–0.1ms**；zone hover/pan 仍 p95 9.0–9.3ms（vsync 饱和），无 long task。
  - 说明：合成 1000 栋不是自然可达规模（自然 10h 上限 189 栋/6.35km²；预算内理论 ~250–480 也远低于 1000）；1000 用于验证 O(B²) 修复有效。

**Q14 地形层 ImageData/高程网格复用**（`renderTerrainLayer`）：
- 复用 `terrImg`（ImageData）与 `terrElevGrid`（320×180 Float32Array）；elev 层先采 1 次/px 高程，坡向晕渲用网格邻格差分（≈60m 步长，代替每 px 4 次额外 `terrainVisualElev`）；`shade` 同网格；`contour` 复用网格。
- 实测：真实 189 栋 elev 层平移 p95 **24.9ms → 9.0–9.2ms**，max 16.8–17.0，over33 0；合成 1000 栋 p95 9.4–16.7ms（受 1000 栋渲染/GC 影响，仍 over33 0；基线 25ms）。elev 图例/观感由截图与视觉抽查确认（颜色/晕渲公式保持）。

**Q20 HUD 统计缓存**：`roadStats()` 按 `roadRevision`、`comClusters()` 按 `landRevision` 缓存；pan/zone hover 仍 9.0–9.3ms（无回退）。`metroStats/prepAreaKm2` 等未加缓存（开销小；列入观察）。  
**未做**：Q21 growth grid/stale、Q23 瓦片解码 worker、Q31 max/over33 进指标表、Q25 journal 增量 op——留 v225。

---

## 3. Electron / 安全加固（Q37/Q38）

- **Q37**：`webPreferences` 加 `sandbox:true`；`devTools` 改为 `!app.isPackaged || BCITY_ALLOW_DEVTOOLS=1`（正式包默认关；验收/CDP 用环境变量开）；`setWindowOpenHandler` 仅放行 `https://github.com/wzirong660/bcity…`；`will-navigate` 仅允许本地同源；**4 个页面加 CSP**（`default-src 'self'`；script/style `'unsafe-inline'`（历史内联）；img/connect 放行 Terrarium S3；worker-src `'self' blob:`；object-src none）。App 重建；smoke：新档/01 加载、DEM、sim、0 console error（除故意 403）；audit 22 项验证。
- **Q38**：`safeJoin` 加 `realpathSync` 防符号链接逃逸（并导出给 mock 单测）；端口占用保持报错退出（不换 origin）；移除 `ACAO:*`/CORP；`/first?reset=1` 仅导航请求（页面 fetch 403，audit 验证）；`/health` 仍可用。
- 未做：CSP 仍含 `'unsafe-inline'`（历史内联脚本/`onclick`；进一步收紧需把内联事件迁出，成本高）；`sandbox` 下未做 preload/权限模型；安全审计仍建议 v225 做一次专项。
- 说明：正式包默认关 DevTools 后，**验收脚本必须用 `BCITY_ALLOW_DEVTOOLS=1` 启动 App**（已写入 `desktop/README.md`）；普通玩家不受影响。

---

## 4. 未修/保留（v225 候选）

- **F-19 候选补种/密度**（最高优先，见 §1）；**F-24 路工具极端落空**；**F-25** 财政解释；**F-27** 首屏。
- **Q8** 旧档路形（命中/吸附统一，不改 raw 方案）；**Q16** 历史 fixture 重跑（e16-prep 语义已变）；**Q17** 死代码簇（`editRect/editDrag/prepStroke`；本版未删，避免与性能/加固混在一起）；**Q19** 定时器仅隐藏跳过；**Q21/Q23/Q25/Q27/Q28/Q31/Q33**；**Q39** 剩余 UI 等价/验收辅助写入口。
- 10h 大城自然上限 189 栋说明“1000 栋自然城”在 7.8km² 预算下不可达；若未来要“大都会”体量，需要 F-19 密度/更新与预算/中心规则一起设计（owner 决策）。

## 5. 验证与证据

| 项 | 结果 |
|---|---|
| `accept-v224` | 37/37 PASS；01 项 `?unlock=1`；head d80b7470 / js224 / css58 |
| `restart-v224` | 9/9 PASS；01 rawNorm `64c73dc7799ccd3f`；155/79/22/0/checks；sim 58,409/15,192；安装哈希=HEAD |
| `audit-v224` | 22/22 PASS；Q0/Q1/Q3–Q6/Q9–Q12/Q13/Q14/Q18/Q35–Q39 + 街区回归 + 0 console error（排除故意 403） |
| `ci` | PASS 16 / FAIL 0（sim-core 24 tests、语法、check.py 6/6） |
| 证据门禁 | 当前 3/3 新鲜 @d80b7470；历史 17 stamped-stale 不计入；strict 仍 FAIL（预期） |
| longrun | 10 里程碑完整；0 pageerror；0 checks 违规；`longrun/result.json`、`final-save.json`、截图 8 张 |
| bigcity | 189 实城 + 1000 合成；`bigcity/perf.json`、截图 2 张 |

> 复现：`v224-longrun.mjs`、`v224-bigcity.mjs`、`audit-v224.mjs`、`accept-v224.mjs`、`restart-v224.mjs` 均在 `evidence/长局性能与加固-v224/scripts/`；需本地 App v224（`BCITY_ALLOW_DEVTOOLS=1` 启动）+ 01 演示档。
