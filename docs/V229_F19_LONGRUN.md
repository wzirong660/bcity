# v229：F-19 长局复活——候选补种/加密波次 + 新街区城目标容量

- 时间：2026-12-23；回应用户（美咕噜实际核查）：「F-19 仍 open：10h 长局 tick180 后城市停止生长；请列下一项第一优先：先复现、再修复、补完整 10h 回归」。
- 代码 HEAD：`81473f11`（+文档提交）；App v229（`world.js?v=229`、`world.css?v=63`；`world.js` 13,042 行）。
- 证据：`00_总揽/验收/F-19长局复活-v229/`（before v228 / after v229 / manifest / 重载 / 截图 / 脚本 / 日志）；公开仓 Release v229。
- 结论：**F-19 已复现并修复**。v228 复现：tick180 长满 198 栋/62,759 人后至 tick2160 **9 小时完全静止**（候选 213、placeable 0、人口/就业/财政不变）。v229：tick180 **256 栋/45,732 人** → tick2160 **382 栋/65,677 人/16,289 岗/财政 +33.96**；13 个补种波次、每约 1 小时一波，**10h 内持续生长**，不再静止；中途重载保留目标容量/波次并继续长楼；0 console error；01 展示档不变（414 地/43 路/155 栋/22 标签/rawNorm `f305f103cf512785`）。

## 1. 根因（v228 实测复现）

- 候选一次性生成（10h 街区城 213 个候选），`growthTick` 只从这 213 个里挑；到 tick180 已有 198 栋、`placeable=0`（剩余候选被已建重叠/每格上限挡住）；`generateBuildings` 不再重算，也没有补种/加密机制 → 之后 9 小时 0 新楼、人口/就业/财政冻结。
- v224 首次复现（189 栋/63,767 人），v225–v228 未改；本次先在 **v228** 用同一 10h harness 复现（198 栋/62,759 人；见 `before/`），再修。

## 2. 修复（v229）

1. **候选补种/加密波次**（`replenishGrowthCandidates`，`growthTick` 内调用）：
   - 当 `placeable≤2` 且到达补种时刻（`GROWTH_WAVE_INTERVAL=157 tick` ≈ 0.87 设计小时），用新 wave seed 重新生成一批候选（`generateBuildings()` + 临时 `buildingSeedOverride`，缓存快照后还原），追加进 `growthState.candidates`，id 重映射避免冲突；既有 active/候选/blocked 全保留。
   - 最多 `GROWTH_WAVE_MAX=16` 波；无新增也推进波次；`placeable>2`（还有候选没长完）时顺延 30 tick，不抢跑。
   - 候选生成期间临时改 `buildingSeedOverride` 前后：`zoneBuildCache` 快照还原、`buildingSeq` 还原、`_gpCache` 失效；不改存档结构（候选不落盘）。
   - 长满提示改为「本区候选已长满/暂无可落位（候选 N）；约 X tick 后补种/加密新一批」，不再让玩家误以为永久停摆。
2. **新街区城目标容量（加密预留）**：
   - 背景：sim 的 `built` = Σ已建容量 / Σ候选容量；补种会稀释分母 → 第一版实测 pop/jobs 从 41k 一路掉到 8.7k（楼越多、人越少）。因此分母改为**稳定目标容量**。
   - `targetCapacity = baseFullCapacity × 1.8`（仅 `GROWTH_MODE===2 && blockModeOn()` 的**新街区城**；实测 10h 加密后已建容量≈1.83×基础，1.8 即加密预留）。`growthBuiltRatio` 用 targetCapacity；`baseFullCapacity` 固定为基础候选容量，不随补种膨胀。
   - **兼容**：01（旧画区/grid）与所有已有存档（无 `targetCapacity` 键）target=base，口径与 v228 完全一致；新街区城存档写 `targetCapacity/targetFactor`（以及 `wave`），重载恢复；01 raw 不新增任何键（rawNorm 不变）。旧 10h 存档（v224 final-save）加载仍按旧口径，audit Q13/Q14 不变。
   - 效果：tick180 时 built≈9,914/14,360=0.69（人口 45,732；v228 为 0.955/62,759），随后随补种加密升到 1.0（tick~1800，人口 65,501）；人口/就业/财政随建筑持续增长，不再「一满就顶到上限」。
3. **重载保留**：`growthSnapshot` 写 `wave`（wave>0）与 `targetCapacity/targetFactor`（targetFactor>1）；`restoreGrowthSave` 优先按 `targetFactor` 恢复目标容量（读档瞬间 DEM/候选未就绪、`baseCap` 为 0 时也能恢复），并恢复波次；`refreshGrowthCandidates` 不再清零 `wave`（否则重载后重放旧种子波次会空转）；下一波按当前 tick+157 重新计时。
4. **版本**：`world.js?v=229`、`world.css?v=63`；`world.js` 12,950→13,042 行。

## 3. 完整 10h 回归（`f19-v229.mjs`；同一 v224 harness：真实 UI 3×3 路网 → 9 街区 → 学校/医院 → 大道 → 快进）

| tick | v228 复现（before） | v229 修复（after） |
|---|---|---|
| 9 | 54 栋 / 20,149 人 / 4,827 岗 / −28.74 | 54 栋 / 11,630 人 / 2,688 岗 / −40.47 |
| 180 | 198 / 62,759 / 15,553 / +29.94 | **256 / 45,732 / 11,301 / +6.54** |
| 360 | 198 / 62,759 / 15,553 / +29.94 | 296 / 51,779 / 12,823 / +14.87 |
| 720 | 198 / 62,759 / 15,553 / +29.94 | 328 / 56,490 / 14,004 / +21.35 |
| 1080 | 198 / 62,759 / 15,553 / +29.94 | 347 / 59,917 / 14,856 / +26.05 |
| 1260 | 198 / 62,759 / 15,553 / +29.94 | 353 / 60,799 / 15,075 / +27.26 |
| 1440 | 198 / 62,759 / 15,553 / +29.94 | 365 / 63,488 / 15,744 / +30.96 |
| 1620 | 198 / 62,759 / 15,553 / +29.94 | 373 / 64,657 / 16,035 / +32.56 |
| 1800 | 198 / 62,759 / 15,553 / +29.94 | 377 / 65,501 / 16,245 / +33.72 |
| 2160 | 198 / 62,759 / 15,553 / +29.94 | **382 / 65,677 / 16,289 / +33.96** |

- **before**：tick180–2160 逐里程碑 bld/pop/jobs/fiscal 全同 →「静止」复现（`before_static_v228=true`）。
- **after**：tick180 后每一里程碑 bld、pop、jobs 均高于 tick180（`after_growth_continues_10h=true`）；tick180→2160：**198→256→382 栋（+93%）**、**45,732→65,677 人（+44%）**、**11,301→16,289 岗（+44%）**、财政 **+6.54→+33.96**；终点 382 栋/65,677 人/16,289 岗/财政 +33.96（对比 v228 终点 198/62,759/15,553/+29.94）。
- 波次：`waveInterval=157`、`waveMax=16`、10h 实际 **13 波**、追加候选 **2,770**、最终候选 2,983；`target=14,360`（baseFull 7,978×1.8）；`placeable=0` 时是在「等下一波」，每 ~1 小时一波新楼。
- 全程 checks ok / 0 违规 / 0 overlap；`__bcityJournal.verify` ok；0 pageerror / 0 console error；最终存档 1,197,946 bytes。
- 性能 @tick1800：pan p95 **8.8ms**、zone hover p95 **9.0ms**、elevPan p95 **8.8ms**（manifest 终跑；前一次 9.3/9.3/9.2）、longtask **0**；内存峰值约 214MB；补种不会造成 >33ms 帧或长任务（perf 采样窗口内 0 长任务）。
- **重载**：
  - 终点重载：382 栋/65,677 人/16,289 岗、`wave=13`、`target=14,360`、checks/journal/0 overlap 全部一致（`final_reload_ok=true`）。
  - 中途重载（tick720 存档，328 栋）：载入后 bld=328、target=14,360、wave=4 保留；快进 400 tick → tick1120 **347 栋**、pop 58,097→60,278、wave=6、+422 候选；重载后继续补种长楼（`mid_reload_ok=true`）。
- 说明：中途重载时 sim 的 `tick` 重放口径（当前 built 重放）会让 tick720 载入瞬间人口与连续快进值略有差异（58,097 vs 56,490），属既有 sim 重载语义，v229 未改；重载后继续生长/最终一致已验证。

## 4. 验证与证据

| 项 | 结果 |
|---|---|
| `f19-v229` | **ok=true**；10h 生长（198→256→382 / 45,732→65,677 人 / 就业+财政增 / 13 波）、perf、终点重载、中途重载、0 错全过 |
| `accept-v229` | **37/37 PASS**（01 不变：414/43/155/tick79/22 标签/0 重叠/checks ok） |
| `restart-v229` | **9/9 PASS**；rawNorm **`f305f103cf512785`** 不变；sim 56,174/14,959 与基线一致 |
| `audit-v229` | **29/29 PASS**（+Q229 F-19；Q228 校园/01 清理；Q13/Q14 189 冷 1.1ms、洁净 1000 冷 4.0ms、elev p95 9.3ms；0 console error 除故意 403） |
| `campus` / `01-v2` / `q8` / `e16` | 按 v229 重生成，全过（校园 2×2、01 43 路/155 栋/0 贴行；Q8；e16 4/4） |
| `ci` | **16/16**；门禁当前 **8/8** 新鲜 @`81473f11`（accept/restart/audit/F-19/campus/01-v2/q8/e16）；历史 17 stamped-stale；strict FAIL 预期 |
| 01 展示档 | 不变：414 地 / 43 路 / 155 栋 / 22 标签 / 0 重叠 / checks ok；云台小学/江汇医院独立校园；rawNorm `f305f103cf512785` |

证据：`00_总揽/验收/F-19长局复活-v229/`（`before/` v228 复现、`after/` v229 10h+截图+`mid-save-720.json`、`manifest.json`、`accept/`、`restart/`、`audit/`、`campus/`、`01-v2/`、`q8/`、`scripts/`、日志）。

## 5. 边界 / 未修

- v229 解决的是「候选长满后不再补种 → 城市静止」；当目标容量 builtRatio 达到 1.0（tick~1800）后，人口/就业贴合当前用地的容量×入住率（≈65.7k/16.3k），后续波次仍会加密楼栋但人口不再无限上涨；要让 10h 之后人口继续大幅增长，需要**密度升级/用地扩容**（F-19b，未做）。
- 新街区城的早期人口比 v228 低（tick180 45.7k vs 62.8k；因目标容量含 1.8× 加密预留）；10h 终点 65.7k > 62.8k。01 与既有存档口径不变（target=base）。
- 仍未修：**ESLint 基线**（v229 实测 182 errors / 226 warnings；见下）、F-24+c14、F-25 文案、F-27 首屏；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39；江湾小学/江汇一中仍在公园（非 res/com）。
- **下一项（用户要求「ESLint 随后」）**：清 ESLint 至 Q1 硬门禁。v229 实测：`no-empty` 138（空 catch）、`no-unreachable` 25、`no-unsanitized/property` 17（innerHTML）、`no-dupe-keys` 2；warnings `no-unused-vars` 226（world.js 224 / sim-adapter 2）；均集中在 world.js。计划：先安全批处理（空 catch/未用变量/重复键/不可达代码），再逐处 innerHTML→DOM 构造，最后 `BCITY_LINT_STRICT=1` 进 pre-commit 切 Q1；目标 0 errors / 0 warnings，并保持 accept/restart/audit/10h 回归。
