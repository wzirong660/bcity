# 独立审查（v221 包，Q0–Q41）· 执行方回应与 v223 修复记录

- 输入：`Bcity-独立审查交付_2026-12-22/v221_审查包审查/`（SHA256 全 OK；Q0–Q41；审查对象 v221 包 / HEAD `39e3c4b6`）。
- 本版：**v223 审查修复版**（2026-12-22；源码 HEAD 以本文档所在提交为准；App `world.js?v=223` / `world.css?v=57`；`world.js` 13,024 行）。
- 时间线说明：独立审查针对 v221，并建议“v222 只修不加”；但审查交付时 **v222（街区设区/复合体/目标卡/2x，HEAD `e252dbb4`）已经发布**。因此本版把审查意见落到 **v223**：**只修不加新玩法**，并保持 v222 已交付的街区/目标功能不回退。
- 证据：`00_总揽/验收/独立审查修复-v223/`（accept 37/37、restart 9/9、audit 18/18、CI 16/16、Q0 差异图、证据门禁自测、截图、脚本）。
- 结论：**P0 三条（Q0/Q1/Q2 机制）与 15 条 P1 中的大部分已修**；Q8/Q16/Q17 与性能/长局/Electron 加固等按“owner 决策/下一版”保留，逐条见 §3。

---

## 1. 先回答审查 §8 的 8 个 owner 问题（我们的决定）

1. **Q0 是遗留，不是有意设计**。`canPrep/prepWhy` 调视觉 `demAt` 是 v221 之前的遗留；红线“规则固定 z11/120m”正确。**已修**：`canPrep/prepWhy/canBuild/roadSegmentOk` 全部改读 `terrainAt`（z11/120m + 矢量水面），坡度步长 100m→120m；`demAt` 只留视觉。
   - 差异图（5km 内 120m 网格，1764 点）：旧版在 cam.scale=0.18 与 0.6 下有 **4 点**结论不同；新版 **0 点**不同；新旧对比仅 **3 点**由“可整地”变为“可整地”（旧 false→新 true，均因旧视觉 DEM 与规则 DEM 差异；无 true→false）。01/旧档只读、raw 不变；accept 37/37 通过。详见 `audit/q0-diff-v223.json`。
2. **stamp 是一次性应急，不再作为常规**。v221/v222 的 17 份历史 fixture 已标 `producedHead:370d185c` + `stamped:true`，**不再计入当前版本新鲜证据**；门禁改为要求 `CURRENT_EVIDENCE_FILES`（v223 accept/restart/audit，带 head/versions）由当前 HEAD 产生。默认模式下 17 份 stamped-stale 如实报告、不充当绿灯；`BCITY_STRICT_STAMP=1` 时直接 FAIL。**没有再把旧 fixture 重新盖章**。
3. **坏档策略：①禁止写盘 + 提示走存档页恢复/导出**。已实现：先解析/校验到临时对象，失败置 `corruptSave`（`window.__bcityCorruptSave`），跳过 beforeunload/手动保存，保留原档字节；提供只读 `__bcitySave.raw()` 出口；提示“原档不会被覆盖，请到存档页用备份/导出恢复”。**未做部分恢复**（同意审查：会把残缺状态固化）。
4. **Q6 幽灵路：只修代码，不清洗历史存档**。避免改 01/旧档 raw；老档若已有残段不自动删除（可在未来给只读诊断/手动清理工具）。
5. **Q8 旧档路形：不做“载入固化”迁移**（会改 01/旧档 raw，需 owner 单独决策+迁移方案）。本版只做 Q7：`invalidateRoads()` 清 `roadSmoothCache`，吸附/撤销/改点即时反映到旧路渲染；命中/吸附统一走平滑线留待 Q8 专项。
6. **01 代码级写保护：做，默认锁**。`OFFICIAL_LOCK = slot=1 && !?unlock=1`；`saveWorld` 拒绝并提示；`#save` 禁用；01 浏览/报告/标签不变。迁移/验收用 `?unlock=1` 显式解锁（accept-v223 的 01 项已显式解锁）；`restart` 与日常 01 浏览在锁下运行。历史旧档的 01 autosave 仅保存 `cam/savedAt` 的旧行为不再发生；raw 更稳定。
7. **sim 零建成格：不是有意防御 → 改**。`sim-core/model.js` 不再抛 `no built cells`，空城走同一套 builder 的空数组分支，返回合法空快照（pop/jobs=0）；新档从第 0 秒起 `source="sim"`、`pop=0`，不再“先 estimate 再跳 sim”；`sim-core-test` +1 空城用例（24 pass）；01 sim 数字不变（58,409/15,192）。
8. **v222 不加新功能 / F-20 / F-16 / F-37 / Q35 / Q41**：
   - v222 已发（街区/复合体/目标卡）。**v223 起只修不加**，不再新增玩法；街区回归在 audit 中验证通过。
   - **F-20 城市等级**：v222 已把等级做成“目标卡+阶梯”（描述现状、不扣分/不失败）。本版**不降级/不删**；是否把等级收进年表/改为可选，列入 v224 owner 决策。
   - **F-16 多中心**暂缓；**F-37 立交**只保留 P0 子集方向，本版不动；**经营/挑战模式**不做。
   - **Q35**：正式包菜单「临摹底图」**已删除**；`__bcityTrace` 仅 `?debug=1` 或 `?trace=1` 注册；普通 01/新档页面 `typeof __bcityTrace === "undefined"`（audit 验证；App 重建后主进程无 `临摹底图`/`__bcityTrace`）。作者自用可 `?debug=1`。
   - **Q41**：按代码事实回写文档（120m / 50% / 学校 9000 / 医院 30000 / hillshade 允许；见 `DEV_REQUIREMENTS.md` 顶部 v223 对齐 + `KEEP.md`/`CITY_RULES.md` 对应行）；`KEEP` 旧数字历史行保留但被 v223 对齐覆盖。

---

## 2. v223 已修/已落地（逐条）

| ID | 状态 | 修法（最小改动） | 验证/证据 |
|---|---|---|---|
| **Q0** | ✅ 已修 | `canPrep/prepWhy/canBuild/roadSegmentOk` 改规则 `terrainAt`（z11/120m）；坡度步长 120m；`demAt` 注释纠正 | `audit/q0-*`：1764 点；旧 scaleDiff=4 → 新 0；旧→新仅 3 点 false→true；01 raw 不变；accept 37/37 |
| **Q1** | ✅ 已修 | `loadWorld` 先解析+校验到临时对象；失败置 `corruptSave`、不动 live/不写盘；`beforeunload` 跳过；toast+原因卡；`__bcitySave` 只读诊断/导出原始 JSON | audit Q1 截断 JSON、land 非数组：raw 字节不变、无 buildingGen；`corrupt=true` |
| **Q2** | ✅ 机制修 | fixture 标 `producedHead/stamped`；`check.py` 增加 `CURRENT_EVIDENCE_FILES`；stamped 不计新鲜；strict 模式 FAIL；不再手改旧 fixture | `evidence-gate-selftest.json`：默认 PASS（当前 3/3、历史 17 stamped-stale）；strict FAIL；伪造 head 落后当前证据 FAIL |
| **Q3** | ✅ 已修 | `saveWorld` 单独捕获 `setItem`；失败 toast「保存失败…未写入」、`lastOk=false`；保存按钮只在成功时「已保存」 | audit Q3：模拟 QuotaExceeded → 报错、lastOk=false、无半截存档 |
| **Q4** | ✅ 已修 | legacy `rivercity-world-*` 回退仅 `slot==="1"` | audit Q4：空槽 2 不复制 01（land=0）、不误报损坏 |
| **Q5** | ✅ 已修 | `buildingGen` 仅 parse 成功后赋值；坏档不写盘 | audit Q1/Q5：坏档 raw 无 gen4 |
| **Q6** | ✅ 已修 | `commitRoadPath` 记录 `lenBefore`，拒绝时 `roads.length=lenBefore`（同时移除 rd+autoConnect spur） | audit Q6：强制 `bridgeFloating` 拒绝、autoConnect 成功 → roads 1→1，无残段；重载仍 1 |
| **Q7** | ✅ 已修 | `roadSmoothCache` 改 `let`；`invalidateRoads()` 重建 WeakMap | 代码路径；改点/吸附/撤销后旧路立即用新平滑（无自动化视觉断言，列入测试债） |
| **Q8** | ⏸ 保留 | 不固化迁移；命中/吸附统一暂缓（owner 决策） | 见 §1.5；Q7 已降低缓存陈旧风险 |
| **Q9** | ✅ 已修 | Esc 分支不再提前清 `prepBox`；`pointercancel/blur` 统一 `cancelActivePointer()`（清 drawing/prepBox/road*/latch + `ugbEndOp`） | audit Q9：Esc 后 tool=prepare、toast 正确、prepBox=null、松手不落块 |
| **Q10** | ✅ 已修 | `down` 所有左键操作统一 `setPointerCapture`；`move` 检测鼠标无按键→取消；取消统一清理 | audit Q10：拖出画布在工具栏松手，回画布再移动 land/undo 不变 |
| **Q11** | ✅ 已修 | `sim-core/model.js` 空城不抛错，走空数组 builder 分支；新增单测 | audit Q11：新档 `source=sim/error=null/pop=0`；sim-core-test 24 pass；01 58,409/15,192 不变 |
| **Q12** | ✅ 已修 | `OFFICIAL_LOCK`；`saveWorld` 拒绝；`#save` 禁用；`?unlock=1` 显式解锁 | audit Q12：锁下 saveWorld=false、raw 字节不变；unlock 下保存成功；accept 01 项用 unlock；restart 9/9 |
| **Q13** | ⏸ 未修 | `buildingChecks`/`probeCell` 缓存/节流 | 依赖大城场景；列入 v224 性能项 |
| **Q14** | ⏸ 未修 | `renderTerrainLayer` ImageData 复用/降采样 | 列入 v224 性能项 |
| **Q15** | ✅ 已修 | accept/restart/audit 输出带 `head/versions`、每项 `at`（audit 有 `t0/t1/ms`）、shots 列表；三份进 `CURRENT_EVIDENCE_FILES` | `accept-v223.json`、`restart-v223-after.json`、`audit-v223.json`；check 当前 3/3 新鲜 |
| **Q16** | ⏸ 未修 | 17 份历史 fixture 未重跑；e16-prep 覆盖的“整地确认”语义已被 v221 改写，c14 未重跑 | 已如实标 `stamped/producedHead`；strict 模式会 FAIL；不冒充新鲜。重跑/重写这 2 份列入 v224 |
| **Q17** | ⏸ 未修 | `editRect/editDrag/prepStroke` 死代码簇未删 | 需整地框选/笔刷全量回归；列入 v224（先删死代码再谈拆分） |
| **Q18** | ✅ 已修 | T/L 加修饰键守卫；BUTTON 进早退；点选工具/区栏等后 blur 归还焦点；数字键仅道路工具生效 | audit Q18：点工具后 T 可切层；按钮聚焦时 T 不触发；整地下 2 不改路型；Meta+T 不切层 |
| **Q19** | ◐ 部分 | 引导 600ms 定时器页面隐藏时跳过；暴露 `__bcityGuideTimer` 只读 id | 未按“完成/最小化即 clearInterval”（保留目标卡实时刷新）；列入 v224 |
| **Q20–Q28** | ⏸ 未修 | 性能缓存（roadStats/comClusters/HUD/growth/瓦片缝/主线程解码）、journal baseHash/增量 op、ugb createdAt、growth 确定性、口径主数、旧档路形等 | 审查 Q20–Q28 保留；详见 §3 后续路线 |
| **Q29** | ◐ 部分 | 文档加 v223 对齐说明；`demAt` 误导注释已改 | 其余历史文档未全面重写；`docs/README` 已分“当前/历史” |
| **Q30** | ⏸ 未修 | 10h + 1000 栋大城基线未跑 | 需机器时间；建议 v224 并行跑（F-19/F-25 判定） |
| **Q31** | ⏸ 未修 | 指标表未补 max/over33/n；无 CPU 降速基准 | 列入 v224 性能项 |
| **Q32** | ✅ 已修 | `check_evidence` 删除未使用的 `srcs/newest_src` | check.py 语法/CI 通过 |
| **Q33** | ⏸ 未修 | 建筑读盘 sanitize 与写盘 serialize 往返幂等未统一 | 01 当前稳定；列入 v224 |
| **Q34** | ✅ 采纳 | 沿用 saves/desktop 写前备份/确认纪律；world.js 增加损坏保护/配额提示/01 锁（未复制整套备份逻辑） | 见 Q1/Q3/Q12 |
| **Q35** | ✅ 已修 | 删除桌面菜单「临摹底图」；`__bcityTrace` 仅 `?debug=1`/`?trace=1` 注册；App 重建 | audit：正常页面 undefined、debug 页面 object；主进程源码无 `临摹底图`/`__bcityTrace`；`audit-ux-v221` 需同步改（历史脚本） |
| **Q36** | ✅ 已修 | `curName` 用 `facEsc`；载入时 `road.level` 白名单（非法→street） | audit Q36：注入 `<img onerror>` → pwn=0、level=street |
| **Q37** | ⏸ 部分 | 未改 `devTools:true`/sandbox/CSP/openExternal/will-navigate | 需 owner 决策（正式版是否允许 DevTools；QA 依赖 CDP）。建议 v224 加 `devTools:!app.isPackaged`（QA 用 env 放行）、`sandbox:true`、CSP、外链白名单 |
| **Q38** | ◐ 部分 | 端口占用不再静默换随机端口（报错并提示，保持同源）；移除 `ACAO:*`/CORP `cross-origin`；`/first?reset=1` 仅允许导航请求（页面 fetch 403） | audit Q38：fetch reset→403；端口占用路径未实机占端口测试；`safeJoin` realpath 未加 |
| **Q39** | ✅ 主要写钩子已收口 | `?debug=1` 才注册/生效：`__bcityR1.place`、`__bcityJournal.reset`、`__bcityTrace`、`__bcityBuildings.growth.grow/reset/rebuild/clearZoneCache`、`__bcityNaming.setNamesOn`、`__bcityBakeWorld` | audit：正常页面上述写入口 undefined/拒绝；debug 页面可用。**保留**：UI 等价的 `__bcityUndo`、只读查询、`__bcityTerrain.setLayer` 等视觉调试、验收辅助 `__bcityRoadAPI`（未全部门禁；见 §3） |
| **Q40** | ✅ 已修 | accept/restart/audit 写 `head/versions/startedAt/finishedAt`、每项 `at`、audit `t0/t1/ms`、`shots` 列表；证据摘要按真实字段改写（不再声称“每项截图引用”） | JSON + evidence README；check 当前证据 3/3 |
| **Q41** | ✅ 已修（四组+对齐） | DEV_REQUIREMENTS/KEEP/CITY_RULES：120m、50%、9000/30000、hillshade 允许；KEEP 旧重复项未全删（标注覆盖） | 文档 diff；check.py 通过 |

**合计**：P0 三条全部落地（Q0/Q1 + Q2 机制）；P1 中 Q3/Q4/Q5/Q6/Q7/Q9/Q10/Q11/Q12/Q15/Q18/Q35/Q36/Q39/Q40 已修，Q8/Q13/Q14/Q16/Q17/Q19/Q37/Q38 保留或部分；P2 中 Q32/Q41 已修，其余保留/部分。

---

## 3. 未修/保留项与理由（诚实清单）

**需要 owner 决策/迁移**：
- **Q8 旧档路形**：固化 `r.pts=roadSmoothPts(r);curve=true` 会改 01/旧档 raw；本版不做。替代：Q7 缓存失效；命中/吸附统一可单独做（不改 raw）。
- **Q37 Electron 加固**：`devTools:true` 是当前验收台（CDP）依赖；`sandbox`/CSP/外链白名单需回归 App 与页面；建议 v224 做，QA 用 `BCITY_ALLOW_DEVTOOLS=1` 放行。
- **Q16 历史 fixture**：17 份为 370d185c 产出；e16-prep 的“整地确认”流程在 v221 已变更，c14 需适配后重跑；不重跑就保持 stamped-stale 报告，不用手改掩盖。
- **Q30 10h/大城**：需要机器时间；建议 v224 第一件事跑一组 10h + 1000 栋，回答 F-19/F-25 与 Q13/Q20/Q21/Q25/Q27。

**性能/长局/工程债（v224 建议顺序）**：
1. Q13/Q14/Q20/Q21/Q23：大城性能（`buildingChecks` 缓存、terrain ImageData 复用、HUD/roadStats 缓存、growth grid、瓦片解码 worker）；
2. Q17：死代码簇删除（先删再拆分）；Q8 命中/吸附统一；
3. Q24/Q25/Q26/Q27/Q33/Q28：journal baseHash/增量 op、ugb createdAt、growth 确定性、往返幂等、口径主数；
4. Q16/Q19/Q31/Q37/Q38 剩余；Q39 收口其余验收辅助写钩子；
5. 公开测试/CI：block 端到端、旧档 gen1–4、undo/redo、安全、性能基准、长局。

**v223 的已知风险/边界**：
- Q0 改变了 3/1764 样本点的整地结论（旧 false→新 true）；01/旧档 raw 未动；其他区域（更大范围/不同地图）未做差异图；建议 v224 扩大采样。
- Q1 只保证“坏档不覆盖”；没有新增 world.js 级自动备份（saves/desktop 已有备份/导出；`__bcitySave.raw()` 可导出）。
- Q12 01 锁使 01 的 cam/savedAt 不再自动持久化；`?unlock=1` 时恢复旧行为（验收/迁移用）。
- Q35 删除菜单后，作者自用临摹需 `?trace=1`/`?debug=1`；`audit-ux-v221` 历史脚本若重跑需同步（它检查 `traceEverOn` 及 trace，历史证据不改）。
- Q38 端口占用时报错退出，不再随机端口；若 47801 被占，用户需关闭占用程序；未做自动迁移旧随机端口的存档（不建议，会跨 origin）。
- Q39 仍有验收辅助/UI 等价写入口（`__bcityUndo`、`__bcityRoadAPI.add/load`、`__bcityZones.setBrush` 等）未全部门禁；正式版无 UI 暴露，但脚本可调用；v224 可统一收口（验收脚本带 `?debug=1`）。
- **v222 街区/目标功能**：audit 回归 1 个 49 格住宅街区（13 栋、checks ok、自动播放、目标卡）通过；旧模式对照未在 v223 重跑（v222 证据保留）。

---

## 4. 验证与证据（本版）

| 项 | 结果 |
|---|---|
| `accept-v223` | **37/37 PASS**；01 项显式 `?unlock=1`；`head=f0e250ec`、`versions=js223/css57`；每项 `at`、`shots` 2 张 |
| `restart-v223` | **9/9 PASS**；01 rawNormSha `64c73dc7799ccd3f`；155/79/22/0/checks；sim 58,409/15,192；安装哈希=HEAD；01 锁下 raw 稳定 |
| `audit-v223` | **18/18 PASS**；Q0/Q1/Q3/Q4/Q5/Q6/Q9/Q10/Q11/Q12/Q18/Q35/Q36/Q38/Q39 + 街区回归；0 pageerror |
| `ci` | **PASS 16 / FAIL 0**（sim-core 24 测试、语法、check.py 6/6） |
| 证据门禁 | 默认：当前 3/3 新鲜、17 份历史 stamped-stale 不计入；strict：FAIL（证明 stamp 不再绕过）；伪造 head 落后：FAIL |
| Q0 差异 | 1764 点：旧 scaleDiff=4 → 新 0；旧→新 3 点 false→true；01 raw 不变 |
| 01 | 414/47/155/22/0/checks/候选 exact151/rawNorm `64c73dc7799ccd3f` 不变；raw 键仍无 `zoneMode`；`#save` 锁下禁用 |

证据文件：`00_总揽/验收/独立审查修复-v223/`（README、accept/、restart/、audit/、scripts/、evidence-gate-selftest.json、ci-v223.log、q0-*.json、shots）。

---

## 5. 下一步建议（v224）

1. **先跑长局**：1 组 10h + 1 座 1000 栋大城（Q30），同时采集 Q13/Q14/Q20/Q21/Q23/Q25/Q27 数据；
2. **性能三件**：`buildingChecks` 缓存 / terrain ImageData 复用 / HUD 缓存；以“大城画区拖拽 p95 ≤12ms、elev 层 p95 <10ms”为验收；
3. **旧档/证据**：重写并重跑 e16-prep/c14（Q16）；Q8 命中/吸附统一（不改 raw 方案）；Q17 死代码删除；
4. **Electron 加固**：devTools/sandbox/CSP/外链/`safeJoin` realpath（Q37/Q38 剩余）；
5. **目标/等级产品决策**：F-20 等级是否降级/收进年表；街区模型是否继续深化（B 单体混合楼/手画子区/一键环路）——按审查建议，**先修地基再谈深度**。

> 对审查者的致谢：Q0/Q1/Q6/Q35/Q40 都是我们原清单里没有、且真实存在的缺陷；本版按你们给的行号逐条核对并修复，未改动 01 与旧档 raw。
