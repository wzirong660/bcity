# Bcity · 2D 城市设计沙盒

> **在真实地形上，用路围出街区、设住宅 / 商业 / 公园 / 复合体，看城市自己长出来。**
> 纯静态 Canvas 2D + 原生 JS ｜ 无需构建 ｜ 无框架、无打包器、无运行时第三方 JS

**版本：v230**（2026-12-23）｜ 许可证：[MIT](LICENSE) ｜ 开源仓库：<https://github.com/wzirong660/bcity> ｜ [Release v230](https://github.com/wzirong660/bcity/releases/tag/v230) ｜ [审查/讨论 Issue #1](https://github.com/wzirong660/bcity/issues/1)

![Bcity v222：住宅街区 + 复合体 + 城市目标卡](evidence/v222/after/05-住宅+复合体-成长与目标卡.png)

> 两个街区：左边住宅（梧桐里·小高层），右边复合体（江湾新村 + 云栖苑 + 沿街商业 + 小公园）；左下是**城市目标卡**（村镇 → 小城，2/4）。

---

## 这是什么

Bcity 是一个 **2D 城市设计沙盒**，不是经营闯关，也不是自动建城模拟器：

- **你画，它长**：整地 → 修路 → 围街区 → 设区（住宅/商业/公园/复合体）→ 配学校/医院/地铁，城市会按你的规划长出楼、人口、名字、商圈和小区。
- **没有通关、没有失败、没有评分**：等级和目标只是描述现状 + 可选的下一步，不扣分、不惩罚。
- **不复制真实城市**：真实 DEM 只提供地形与江河水系；城市形态、地名、建筑是生成/风格化的。
- **普通玩家优先，进阶按需**：先默认“随手画得懂、看得爽、长得快”；想深入时再打开城市报告、顾问、数据图层与指标口径。

当前开放的起点是**江汇（宜昌）5km 起步区**（200 × 200 km 世界中的一块）；01 是预置的只读展示城市「江湾云台」，新档从自然地形开始。

---

## v230：内部道路重做（街区林荫小路）+ 商业建筑 2D 识别（回应用户「小方格内部路太敷衍；大商业体要更大；写字楼像住宅」）

详见 [`docs/V230_ART_LANES_COM.md`](docs/V230_ART_LANES_COM.md)、[`evidence/v230/`](evidence/v230/)：

- **内部道路不再是逐格 120m 方格环**：改街区级 BFS 小路（12m 栅格；街边开口→街区中心；绕开规则楼/广场/停车/操场；住宅≤3/商业 2/公园 1；尽端回车头+支路）；住宅=暖色步道+双排树（10h 城 555 棵）、商业=冷灰后勤道（虚线泊位）、公园=沙色蜿蜒小径；无中线、约 4.2–7.6m、明显细于市政路；仅街区模式（01 内部路 0）。10h 城 31 条内部路/6 广场/4 停车场。
- **商业 2D 识别**：写字楼→**冷蓝玻璃方塔**（`tower` 方形塔、幕墙网格+核心筒+女儿墙；avg 33.7×28.4m；高 58–128m）；商场 **92.9×56.3m**、综合体 **100.7×61.0m**（最大 110×66.7m；vs 住宅 33×22m、商铺 36×22m）；商场=天窗带+主力店+入口雨棚招牌；综合体+中庭+屋顶玻璃塔；商铺=招牌带；商业背景=**硬质铺装广场 + 长条店 + 3 广场 + 2 停车场**（不再小住宅盒）；业态 5 综合体/9 商场/50 写字楼/23 商铺（旧 5/4/77/15）。
- **01 展示档不变**：414 地/43 路/155 栋/22 标签/rawNorm `f305f103cf512785`/sim 56,174/14,959；内部路 0。
- **F-19 仍过**：v230 10h 198→248→368 栋、44,952→64,944 人、16,106 岗、财政 +32.95；13 波；重载/中途重载过；perf 9.8/10.0/10.2ms、0 长任务；0 错（栋数/人口与 v229 差异来自大商业体占地与业态占比）。
- **验证**：`accept 37/37`、`restart 9/9`、`audit 30/30`（+Q230）、`art` 7 项、`f19` ok、`campus/01-v2/q8/e16` 重生成、`ci 16/16`；门禁 **9/9** 新鲜 @`bcaeb437`；0 console error（除故意 403）。证据：[`evidence/v230/`](evidence/v230/)（含 `art/before-v229/` ↔ `art/after-v230/` 对照）。
- **下一项：ESLint → Q1**（v230 实测 184 errors/229 warnings）；F-19b、F-24+c14、F-25、F-27、Q… 仍 open；内部路仍纯视觉。

## v229：F-19 长局复活——候选补种/加密波次 + 新街区城目标容量（回应用户「10h 长局 tick180 后城市停止生长」）

详见 [`docs/V229_F19_LONGRUN.md`](docs/V229_F19_LONGRUN.md)、[`evidence/v229/`](evidence/v229/)：

- **先复现**：v228 同 v224 harness：tick180 长满 198 栋/62,759 人后至 tick2160 **9 小时完全静止**（候选 213、placeable 0、人口/就业/财政不变）。
- **修复**：候选补种/加密波次（`placeable≤2` 时每 157 tick ≈0.87 设计小时换 wave seed 补一批候选；最多 16 波；10h 实际 **13 波**、+2,770 候选；既有 active/候选保留、id 重映射、缓存/序号还原）；新街区城目标容量 = 基础候选容量 × **1.8**（加密预留；`growthBuiltRatio` 用稳定目标容量，避免补种稀释 built → 人口/就业崩）；01 与旧存档 target=base 口径不变、不写新键；`growthSnapshot` 新街区城写 `targetCapacity/targetFactor/wave`，重载恢复并保留波次。
- **10h 结果**：tick180 **256 栋/45,732 人/11,301 岗/财政 +6.54** → tick2160 **382 栋/65,677 人/16,289 岗/财政 +33.96**；tick180 后每个里程碑 bld/pop/jobs 均继续增长（**+93% 楼 / +44% 人 / +44% 岗**）；对比 v228 终点 198/62,759/15,553/+29.94。
- **重载**：终点重载保留 382/65,677/16,289/wave13/target14,360；中途 tick720（328 栋、wave4、target14,360）重载后 +400 tick → 347 栋、pop 58,097→60,278、wave6，继续补种。
- **性能**：@tick1800 pan p95 8.8ms / zone hover 9.0ms / elev 8.8ms、longtask 0；0 pageerror/console error；存档 1,197,946 bytes。
- **验证**：`accept 37/37`、`restart 9/9`（01 rawNorm `f305f103cf512785` 不变）、`audit 29/29`（+Q229）、`f19` ok、`campus/01-v2/q8/e16` 按 v229 重生成、`ci 16/16`；门禁 **8/8** 新鲜 @`81473f11`；01 不变（414/43/155/22/sim 56,174/14,959）。证据：[`evidence/v229/`](evidence/v229/)。
- **边界**：builtRatio→1（tick~1800）后人口贴合用地容量×入住率（≈65.7k/16.3k）；10h 后继续大涨人口需密度升级/用地扩容（F-19b 未做）；新街区城早期人口因 1.8× 预留低于 v228（tick180 45.7k vs 62.8k），10h 终点 65.7k>62.8k。**下一项：ESLint 182 errors/226 warnings → Q1 硬门禁**；F-24+c14、F-25、F-27；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39；江湾小学/江汇一中仍在公园。

## v228：学校/医院独立校园地块 + 01 展示档清理（回应用户「医院学校和住宅商业重合；最后一张图道路也重合」）

详见 [`docs/V228_CAMPUS_01V2.md`](docs/V228_CAMPUS_01V2.md)、[`evidence/v228/`](evidence/v228/)：

- **学校/医院不再叠在住宅/商业用地上**：放学校/医院时自动在附近选 **2×2 格（240×240m）空地**（不压楼、不压路、UGB+整地+可建、贴路或街区内），从原用地（res/com/park/未设区）整块切为 school/hospital 区；街区标签「·含学校/·含医院」；院区收进 240m；续播长 2 栋校园楼 + 操场/广场（gen4）；撤销还原原用地并剔除校园楼；不删原有建筑。
- **01 展示档 v2**：云台小学→(1200,2520) 独立 school 4 格、江汇医院→(840,3480) 独立 hospital 4 格（0 栋楼被移除）；道路 **47→43**：删内环 4、平行短街 40/41、贴行街 26；缩 15/42/34；重画 36/37；修 2 号支路；roadNames 重映射。**贴行重叠扫描 0**；550/550 段连通 1 分量、74 路口；155 栋 / 22 标签 / 0 重叠 / checks ok 保持；sim 新基线 pop **56,174**、jobs **14,959**、roadKm 45.43、财政 −55.2；rawNorm **`f305f103cf512785`**（owner 反馈覆盖旧「01 raw 不变」；旧备份保留；App 01 + seed + 重启基线同步）。
- **验证**：`accept 37/37`、`restart 9/9`、`audit 28/28`（+Q228；Q13/Q14 189 冷 1.1ms、洁净 1000 冷 4.3ms、elev p95 9.3ms）、`campus` 9 项、`01-v2` 全过、`ci 16/16`；门禁 **7/7** 新鲜；0 console error（除故意 403）。证据：[`evidence/v228/`](evidence/v228/)。
- **说明**：江湾小学/江汇一中仍在公园（非 res/com），院区已收进 240m；如需四所全部独立校园可下轮切 park。未修：**F-19**、**F-24 + c14**、F-25 文案、F-27；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39。

## v227：建筑重叠检查补全 + 1000 栋洁净压力测试（回应用户「建筑重叠问题没有改完」）

详见 [`docs/V227_OVERLAP_FIX.md`](docs/V227_OVERLAP_FIX.md)、[`evidence/v227/`](evidence/v227/)：

- **确认真实缺口（v224 引入）**：`buildingChecks` 重叠空间键用 `f.w/f.h`，旋转长条/异形/大进深楼会漏检——复现：40×120 转 45° 两栋 A(2840,2600)/B(2910,2530)，SAT 真实重叠，v226 `checks.overlap=[]`；生长/协调/placeable 的 3×3 邻格门禁也会漏跨格大楼。
- **修复**：`buildingChecks`、`reconcileGrowthActive`、`growthPlacementInfo`、`growthTick` 全部改用生成器同款 **`fpBounds` + 250m 网格 + SAT**；旋转对现被捕获（`checks.overlap=['tB']`、`overlapScan=[['tA','tB']]`）；`activeByCell` 0 处、`footprintOverlapGrid` 7 处；新增只读 `__bcityBuildings.overlapScan`。
- **数据核查**：10h 189 栋、01 155 栋、工作区 **84 份存档**全量 SAT（gap 1.5）→ **0 对重叠**；增量建街/加小区/改密度/升路/撤销重做/重载/斜向旋转楼均 0 重叠（常规生长不叠）。
- **1000 栋压力测试去重叠**：v224 的 1000 栋是重叠克隆（视觉误导）；v227 将 811 克隆排入城外环带（120m 格、逐栋 SAT 避让）→ **1000 栋 / overlapScan 0 / checks.overlap 0**；截图不再叠楼。
- **性能不回归**：189 冷 1.8ms/热 0；洁净 1000 冷 4.0ms/热 0；pan p95 9.5、zone hover 9.8、elev p95 16.5(1000)/9.4(189)。
- **验证**：`accept 37/37`、`restart 9/9`、`audit 27/27`（+Q227）、`ci 16/16`；门禁 **7/7** 新鲜 @`646ae498`；01 rawNorm `64c73dc7799ccd3f` 不变；0 console error（除故意 403）。证据：[`evidence/v227/`](evidence/v227/)。
- **若真实游玩仍见叠楼**：请发截图/存档/街区位置（当前 84 份存档 0 实际重叠；也可能旧缓存、02/03 存档被验收清理，或视觉贴近/阴影）。未修：F-19、F-24+c14、F-25 文案、F-27；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39。

## v226：Q8 旧档弯道命中/吸附统一走平滑线 + 离线 DEM z15 CORS 修复（不加玩法）

v224 计划「旧档/证据（Q8/Q16/Q17）」最后一项收尾（详见 [`docs/V226_Q8_SMOOTH_HIT.md`](docs/V226_Q8_SMOOTH_HIT.md)、[`evidence/v226/`](evidence/v226/)）：

- **Q8 完成**：`nearestRoadSpot/nearestPointOnRoad/roadAlignEnd/findRoadHit` 统一按 `roadSmoothPts`（旧档弯道点选/接路/拆除/重叠与视觉一致）；命中点映射回 raw 段索引供插节点，**旧档 raw 控制点不迁移/不重写**；`__bcityRoadDebug` 增只读 `hit/smooth/raw`。
- **旧档弯道实测**：raw 8 点阶梯，平滑线距 raw 最大 **34.4m**；平滑点命中 **0.03m**（旧 raw 命中会 34.4m 漏选）；平滑点可打开道路气泡、可拖出新路（起点偏差 0.03m）；旧 raw 8→9 仅 +1 接驳点、原 8 点全保留；0 错。
- **顺带修复离线 DEM z15 CORS**：Q8 放大到 1.2 缩放暴露 334 条 CORS error（v223 去全局 ACAO 后 `/dem` 重定向的 `<img crossorigin>` 被拦）→ `desktop/main.js` **仅 `/dem/`** 恢复 `ACAO:*`（API 仍无 ACAO）；`/dem/15/...` 200+ACAO+image/png。
- **验证**：`accept 37/37`、`restart 9/9`、`audit 26/26`、`ci 16/16`；门禁当前 **5/5** 新鲜 @`b352aef7`；e16 v226 重生成 4/4；01 rawNorm `64c73dc7799ccd3f` 不变；0 pageerror / 0 console error（除故意 403）。证据：[`evidence/v226/`](evidence/v226/)。
- **未修**：**F-19**（v227 第一优先：10h 静止/候选补种）；**F-24 + c14** 重写；F-25 文案、F-27；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39。

## v225：Q17 死代码清理 + Q16 现行整地证据（不加玩法）

v224 计划里的「旧档/证据（Q8/Q16/Q17）」收尾（详见 [`docs/V225_DEADCODE_EVIDENCE.md`](docs/V225_DEADCODE_EVIDENCE.md)、[`evidence/v225/`](evidence/v225/)）：

- **Q17 完成**：删除旧整地矩形编辑/确认按钮死代码簇（`editRect/editDrag/prepStroke/canPrepRect/editCommit/prepConfirm` 等 14 个标识符、`#prepConfirm` 按钮与 `.prep-confirm` CSS）；`world.js` **13,051→12,891 行**（-159）、顶层函数 664→653；现行框选整地/撤销/快捷键回归通过。
- **Q16 部分完成并如实记录**：e16 旧「确认按钮 C」已在 v206 取消 → 标 `obsolete`；新增现行整地证据 **e16-prep-current**（点一下自动成块 0→1、拖框 1→2、Esc 不落块、Ctrl+Z 2→1、无 `#prepConfirm`、0 错），纳入当前证据 4 件套。**c14 junction-latch 按新道路行为重跑 FAIL**（旧坐标 + 快速甩过 latch 断言未触发，关联 F-24）；旧 fixture 保留、写 `rerunV224` 注记、不手改断言。
- **Q8 未做（owner 决策）**：命中/吸附统一走平滑线会牵动插入节点/拓扑/端点垂足/桥校验，且 c14 已暴露路工具行为与旧断言不一致；留 v226 与 F-24 一起做（命中用平滑点、插入映射回 raw 段索引，raw 不改）。
- **验证**：`accept 37/37`、`restart 9/9`、`audit 24/24`、`ci 16/16`；门禁当前 **4/4** 新鲜 @`50449a60`；01 rawNorm `64c73dc7799ccd3f` 不变；0 pageerror / 0 console error（除故意 403）。证据：[`evidence/v225/`](evidence/v225/)。
- **未修**：F-19（v226 第一优先）、F-24、F-25 文案、F-27；Q8/Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39 剩余。

## v224：长局/大城基线 + 性能三件 + Electron 加固（不加新玩法）

先跑 10h + 大城基线，再修性能地基与桌面安全（详见 [`docs/V224_LONGRUN_PERF.md`](docs/V224_LONGRUN_PERF.md)、[`evidence/v224/`](evidence/v224/)）：

- **10h 长局基线 → F-19 实锤**：新档 9 街区（6 住宅/2 商业/1 复合体=441 格/6.35km²）+学校医院+2 大道，**tick 180（1 设计小时/15 年）就长满 189 栋 / 63,767 人 / 15,370 岗**（候选 206、active 189、blocked 54、placeable 0），**tick 180→2160 共 9 个设计小时完全静止**（楼栋/人口/就业/财政全不变）。根因线索：`capN=frontLen/(46|36)` 候选封顶 + 无候选补种。F-25 本场景 +30.7（建完 −27.1）；存档 720→949KB；内存 78–112MB。**F-19 修复（候选补种/密度）列为 v225 第一优先。**
- **性能三件（Q13/Q14/Q20）**：`buildingChecks` 按状态缓存 + 240m 空间哈希（真实 189 栋冷 1.8–2.8ms / 热 0–0.1ms；合成 1000 栋冷 **141→7.9–12.3ms**、热 0–0.1ms）；`renderTerrainLayer` 复用 ImageData + 320×180 高程网格/邻格差分（elev 层平移 p95 **24.9→9.0–9.2ms**，over33 0）；`roadStats`/`comClusters` 按 revision 缓存；pan / zone hover p95 9.0–9.3ms。
- **Electron / CSP 加固（Q37/Q38）**：正式包 `sandbox:true`；`devTools` 默认关（验收用 `BCITY_ALLOW_DEVTOOLS=1`）；外链仅项目仓库；`will-navigate` 仅本地同源；4 页 CSP；`safeJoin` realpath；端口占用不换 origin；`/first?reset=1` 仅导航（fetch 403）；去 `ACAO:*`。
- **验证**：`accept 37/37`、`restart 9/9`、`audit 22/22`、`ci 16/16`；01 rawNorm `64c73dc7799ccd3f` 不变；0 pageerror / 0 console error（除故意 403）。证据：[`evidence/v224/`](evidence/v224/)（longrun/bigcity/accept/restart/audit/脚本/截图）。
- **未修**：F-19 补种/密度、F-24/F-25 文案/F-27；Q8/Q16/Q17/Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39 剩余；自然 10h 上限 189 栋（6.35km²），1000 栋为合成压力测试。

## v223：独立审查修复（只修不加）

独立审查（v221 审查包，Q0–Q41）查出 3 条 P0 + 一批 P1；v222 已发（街区设区），**v223 只修不加**、保持 v222 功能不回退：

- **规则采样归位（Q0）**：整地/可建/桥判定改读固定 **z11/120m 规则地形**，不再随相机缩放的视觉 DEM 变化。1764 点差异图：旧版 2 个缩放档有 4 点结论不同 → 新版 0 点；旧→新仅 3 点 false→true；01 raw 不变。
- **存档安全（Q1/Q3/Q4/Q5）**：坏档先校验、不覆盖原档、禁用自动保存并提示走存档页恢复/导出；写盘配额失败如实报错；legacy 回退键仅 01 槽；`buildingGen` 时序修正。
- **01 只读锁（Q12）**：01 展示档默认代码级只读（`#save` 禁用、`saveWorld` 拒绝、提示复制到 02/03）；维护/验收用 `?unlock=1` 显式解锁。
- **输入/道路（Q6/Q7/Q9/Q10/Q18）**：幽灵路回滚；旧路平滑缓存失效；整地 Esc 留在工具并正确取消；所有左键操作指针捕获 + 拖出画布不粘滞；T/L/数字键快捷键守卫。
- **空城 sim（Q11）**：零建成格返回合法空快照（新档 `source="sim"`、`pop=0`），不再先“估算”再跳 sim。
- **红线/安全（Q35/Q36/Q39）**：删除正式包「临摹底图」菜单；`__bcityTrace` 与写型调试钩子仅 `?debug=1`（或 `?trace=1`）；存档 `road.level` 转义 + 白名单。
- **证据链（Q2/Q15/Q40/Q32）**：17 份历史 fixture 如实标 `producedHead:370d185c` + `stamped:true`，**不再充当新鲜证据**；当前版本要求 accept/restart/audit 主证据绑定 HEAD；`BCITY_STRICT_STAMP=1` 可强制红灯；删死变量。
- **文档对齐（Q41/Q29）**：120m / 50% / 学校 9000 / 医院 30000 / hillshade 允许。
- **验证**：`accept 37/37`、`restart 9/9`、`audit 18/18`、`ci 16/16`；0 pageerror。证据：[`evidence/v223/`](evidence/v223/)；逐条回应（含未修项）：[`docs/REVIEW_RESPONSE_V223.md`](docs/REVIEW_RESPONSE_V223.md)；复审提示：[`review/00_给Qwen的提示词.md`](review/00_给Qwen的提示词.md)。
- **未修/保留**：Q8 旧档路形迁移、Q13/Q14/Q20–Q28 性能/长局/journal、Q16 历史 fixture 重跑、Q17 死代码、Q19 定时器清理、Q37 Electron 加固（devTools/sandbox/CSP）、Q30 10h/大城基线、Q39 剩余验收辅助写钩子；下一版建议先跑 10h+大城、再做性能三件。

## v222：街区设区 + 城市目标 + 快节奏

> 用户反馈：“区域/区划不对”——想用道路围成一个地方再设住宅/商业/公园，里面加小区或复合体；“进度太慢、无聊、卡手、不自由、指示不明确、没有明确目标”，并提醒“级别系统别忘了”“先用旧做对照，做原型自评，达标再装进游戏”。

- **街区设区**：用 4 条路围出一块地 → 点「设区」→ 悬停整块高亮+面积 → 点街区弹气泡 → 选 **住宅 / 商业 / 公园 / 复合体**；整块自动整地、自动设区、独立区名、可一次撤销。端点差 40–60m 也能自动补成街区；拖框/画笔/矩形仍可自由补边。
- **复合体 & 小区**：住宅街区自动成为小区（有名字/风格）；点街区可「＋加小区」；**复合体** = 2 个小区 + 沿街商业（商场/综合体/写字楼/商铺）+ 小公园，带“复合体·小区+商业+公园”名牌（49 格时：住宅 32 / 商业 15 / 公园 2）。
- **深街区也能长**：0.70km²、49 格的大街区，内部深处可正常落楼并过建筑检查（实测 44 栋，`checks ok`）；仅对“街区模式 + 已接路网”的设区格生效。
- **更快、更爽**：新档默认 2x，首次设区自动播放；街区模式成长加速。49 格街区 **0.6s 长 10 栋**；两街区 tick10 共 44 栋 / 10,756 人；约 1 分钟到「小城」。
- **更清楚的引导**：新档教程 7 步 → **5 步**；起步清单改为街区 6 步；气泡内联说明；每个目标行直接给动作按钮。
- **明确目标 + 级别系统**：起步完成后出现**城市目标卡**——空地 → 聚落 → 村镇 → 小城 → 城市 → 大都市；显示下一级要求/当前进度/动作按钮；升级弹提示；不扣分、不失败；可折叠成“小城 → 城市 · 下一步：地铁 ≥ 1 条线”。
- **旧做对照、旧档不动**：`?block=0` 可强制旧画区；无 `zoneMode` 的旧档自动回旧画区；01 展示档自 **v228** 起为清理后的 **v2**（414 地 / **43 路** / 155 栋 / 22 标签 / 0 重叠 / checks ok / 校医院独立校园 / rawNorm `f305f103cf512785`；旧备份保留作迁移；旧「01 完全不变」红线由 owner 反馈覆盖）。
- 原型自评（旧对照 6 格/8 栋/1,267 人 vs 新 49 格/0.6s 10 栋/5,919 人）与完整边界见 [`docs/BLOCK_ZONING_V222.md`](docs/BLOCK_ZONING_V222.md)、[`review/01_当前问题与目标.md`](review/01_当前问题与目标.md)、[`evidence/v222/`](evidence/v222/)。

### 更多实机画面

| 街区悬停 + 设区气泡 | 升级大道 + 学校 → 小城 | 5 步新教程 |
|---|---|---|
| ![街区悬停与气泡](evidence/v222/after/03-街区悬停与设区气泡.png) | ![小城](evidence/v222/after/06-升级大道+学校-小城.png) | ![教程](evidence/v222/after/08-新手教程-修路围街区.png) |

更多（旧模式对照、复合体气泡、重载、起步清单）在 [`evidence/v222/after/`](evidence/v222/after/)。

---

## 快速开始

### 网页版（推荐先玩）

需要 Python 3（只用来起静态服务器）；首次加载真实地形需要联网（Terrarium 公开 DEM 瓦片），断网时回退程序地形。

```bash
git clone https://github.com/wzirong660/bcity.git
cd bcity
python3 -m http.server 8812
```

打开 <http://127.0.0.1:8812/visual-prototype/> → 江汇 → **存档 02「新建」**（街区模式）。

> 01 展示档「江湾云台」默认**只读**（可自由浏览/看报告/看目标；保存与自动保存被锁，避免误改）；想编辑请到「存档」页复制到 02/03。`?unlock=1` 只给维护/迁移用。

**90 秒试玩路线**

1. 点底栏「道路」，从**起步点附近**起笔，拖 4 条路围成一个圈（不用严丝合缝，端点差 40–60m 会自动接上/补上）。
2. 点「设区」→ 点街区里面：整块高亮 → 弹气泡 → 点「住宅区」。自动 2x 播放，楼马上长出来。
3. 再围一个街区，点进去 → 选「复合体」（小区 + 沿街商业 + 小公园）。
4. 点一条路 → 气泡里「升级为大道」；底栏「学校」放到街区里 → 看左下目标卡从「村镇 → 小城」变成「小城 → 城市」。
5. 空格暂停/继续；`Ctrl/⌘+Z` 撤销；`Esc` 关气泡/取消；右键拖拽随时平移。

**操作**：左键拖拽平移 / 滚轮缩放 / 双击放大 / `0` 回城；工具在底栏；`Esc` 取消；空格播放/暂停；`Ctrl/⌘+Z` 撤销。

**对照旧模式**：在地址栏的 `world.html` 后加 `?block=0`（旧画区/旧起步卡/旧成长）。`?block=1` 可对非 01 槽强制街区模式。

### 桌面版（可选）

仓库不随附 App 二进制和离线 DEM 瓦片；Electron 壳源码在 [`desktop/`](desktop/README.md)，可自行 `npm install` + 构建 macOS App（可回退在线 DEM）。

---

## 功能地图（v222）

- **地形与水系**：200 × 200 km 有界世界；真实 DEM 流式加载（z10–z15，规则层 120m / 地形视觉层 ~16m + 坡向晕渲）；水面/河道矢量遮罩；`T` 只切地形图层；预烘焙 5km 底图。
- **道路**：主街 / 大道 / 快速路 / 匝道 / 高架 / 桥；拖拽或点起点→点终点；自动吸附/接路/路口；新路近似直线+圆角；旧路保持旧几何；升级/拆除/撤销。
- **整地与区划**：整地跟手（悬停所见即所得 + 手画框 + 落块预览）；UGB、7.8km² 预算；v222 街区设区/复合体/小区；旧画区（笔刷/矩形/清区/学校区/医院区）保留。
- **建筑**：gen4 命名小区、校园（2 栋+场地/操场）、商业业态（商场/综合体/写字楼/商铺，占地差 3–7 倍）、真实卫星描边衍生的丰富形态；不叠、不千篇一律；生长/检查（frontage/outside/overlap…）。
- **设施与地铁**：学校/医院设施（覆盖/容量）；独立地铁系统（线路/站点/换乘/覆盖/客流/环线/改线/命名/撤销）。
- **目标与引导**：起步清单、5 步教程、城市目标卡、升级提示、toast/推荐动作。
- **进阶层**：城市报告、顾问、数据图层（地价/人口/交通/学校/医院覆盖）、近 12 月对照、指标口径、城市年表/阶段。
- **技术**：Canvas 2D 渲染 + LOD；`sim-core` 纯 JS 模拟（人口/就业/交通/地铁/需求/财政）；`journal` 撤销/回放/校验；`localStorage` 存档（3 槽 + 备份）；Electron 桌面壳。

---

## 项目结构

```
visual-prototype/     游戏前端：world.html/js/css、journal、sim-adapter、advisor、assets、water、base…
sim-core/             纯 JS 模拟核（人口/就业/交通/地铁/需求/财政）
tools/                tools/qa（单测/生长/日志/验收）、run-tests.sh、check.py、build_water.py
desktop/              Electron 壳源码（macOS；页面与离线 DEM 不入库，可自行构建）
docs/                 设计/实施/保留项/工作流（当前生效：BLOCK_ZONING_V222.md、KEEP.md、ORDINARY_FIRST.md 等）
review/               给 Qwen/审查者的导览、问题与目标、架构、红线、清单、证据摘要、独立审查回应
evidence/v222/        v222 验收：10 张截图、旧/新对照、audit/eval/demo/test JSON、accept/restart/CI、脚本
evidence/v223/        v223 验收：review-fix audit 18/18、accept 37/37、restart 9/9、Q0 差异图、证据门禁自测、CI
evidence/v224/        v224 验收：10h 长局 result/final-save/截图、bigcity perf、accept 37/37、restart 9/9、audit 22/22、CI
evidence/v225/        v225 验收：Q17 死代码、e16-prep-current、c14 rerun FAIL 记录、accept 37/37、restart 9/9、audit 24/24、CI
evidence/v226/        v226 验收：Q8 manifest+3 截图、离线 DEM CORS、e16/ c14、accept 37/37、restart 9/9、audit 26/26、CI
evidence/v227/        v227 验收：overlap/（旋转对+84 存档扫描）、洁净 bigcity perf+截图、accept/restart/audit 27、CI
evidence/v228/        v228 验收：campus 独立校园 + 01-v2（43 路/155 栋/0 贴行/raw/截图）+ accept/restart/audit 28/CI
evidence/v229/        v229 验收：F-19 10h before(v228 静止)/after(198→382 栋、45,732→65,677 人；13 波)/重载/截图 + accept/restart/audit 29/CI
evidence/v230/        v230 验收：art before-v229/after-v230（内部路/商业 2D）、F-19 10h、accept/restart/audit 30/CI
```

关键入口：`visual-prototype/world.js`（13,336 行；街区设区约 L8977–L9310，目标/引导约 L10817–L11070，存档/载入约 L11422–L11620）；说明见 [`review/02_架构与数据模型.md`](review/02_架构与数据模型.md)、[`docs/BLOCK_ZONING_V222.md`](docs/BLOCK_ZONING_V222.md)、[`docs/REVIEW_RESPONSE_V223.md`](docs/REVIEW_RESPONSE_V223.md)。

---

## 开发与测试

```bash
# 轻量测试（无需 App / 私有 fixture）
bash tools/qa/run-tests.sh
# = node --check world.js + sim-core 单测 + 生长单测 + journal 单测（无样本自动 skip）+ check.py 6 项

# 只做静态检查
python3 tools/check.py
```

- **验收证据**：v224 跑过 `accept 37/37`、`restart 9/9`、`audit 22/22`、`ci 16/16`（见 [`evidence/v224/`](evidence/v224/)；v223/v222 见 [`evidence/v223/`](evidence/v223/)、[`evidence/v222/`](evidence/v222/)）；`accept/restart/audit` 依赖本地 01 演示档、固定端口与安装好的 App，公开仓保留结果与脚本，不提供一键重跑。
- **证据门禁**：公开仓 `python3 tools/check.py` 会跳过本地证据台；维护者工作区/CI 默认要求当前版本主证据（accept/restart/audit）由当前 HEAD 产生，17 份历史 fixture 标 `stamped` 只作历史、不计新鲜；`BCITY_STRICT_STAMP=1` 会因历史 stamped-stale 直接 FAIL（证明“改 head 戳”不再能绕过门禁）。
- **贡献**：先读 [`CONTRIBUTING.md`](CONTRIBUTING.md) 与 [`review/03_红线与兼容约束.md`](review/03_红线与兼容约束.md)；01 只读、旧档兼容、规则/存档不能悄悄改。
- **文档**：当前版看 `docs/BLOCK_ZONING_V222.md`、`docs/KEEP.md`、`docs/ORDINARY_FIRST.md`、`docs/DEV_REQUIREMENTS.md`（顶部有 v222 增量）；`docs/` 也保留历史设计记录（Unity/旧 5km 等已作废），以标注“v222/当前”的文档为准。

---

## 开源与致谢

- 代码与项目内容采用 **MIT**（见 [`LICENSE`](LICENSE)）。
- 第三方数据/参考素材/依赖的边界与署名见 [`ATTRIBUTION.md`](ATTRIBUTION.md)：地形来自公开 Terrarium 瓦片（运行时在线加载，离线瓦片不随仓）；真实卫星/OSM 仅作本地形态研究参考，**原图与含参考描边的 v221 海报不随仓库/游戏分发**（`poster/` 在公开仓移除）；游戏运行时无第三方 JS/CDN。
- 本项目在 AI 编程代理协助下迭代（v212–v222）；产品方向、反馈与决策由 owner 给出；所有验收数字来自真实 App/浏览器运行。
- 欢迎 Issue / PR：审查导览见 [`review/README.md`](review/README.md)，可直接复制 [`review/00_给Qwen的提示词.md`](review/00_给Qwen的提示词.md) 给 Qwen 或其他审查者。

---

## 已知边界与下一步

- 第一块街区仍需 4 条路（教程/清单引导）；一键起步环路/自动补路未做。
- UGB、7.8km² 预算、未接路不长楼仍在；旧画区仍限临路 150m——不是无规则沙盒。
- 复合体先做**街区级混合**（A）；**单体混合楼**（B）留给 gen5；街区内手画子区未做；配比为启发式。
- 学校/医院仍走设施或旧学校区/医院区笔刷；街区气泡不含；等级按设施计。
- 10h 大城未重跑；F-19（候选耗尽/停长）、F-24（路工具极端落空）、F-25（财政口径）、F-22（离线 DEM）等仍开放；详见 [`review/01_当前问题与目标.md`](review/01_当前问题与目标.md)。
- **F-19 已修（v229）**：v228 复现 tick180 后 9h 静止；v229 候选补种/加密波次 + 新街区城目标容量 → 10h tick180 256 栋/45,732 人 → tick2160 382 栋/65,677 人/16,289 岗/财政 +33.96；13 波；重载保留并续长（`docs/V229_F19_LONGRUN.md`）。**F-19b**（builtRatio=1 后密度升级/用地扩容）仍开放。
- **下一项：ESLint → Q1**：v230 基线 184 errors/229 warnings（`no-empty` 138、`no-unreachable` 25、`no-unsanitized/property` 17、`no-dupe-keys` 2；`no-unused-vars` 229），清到 `BCITY_LINT_STRICT=1` 可过。
- **美术（v230）**：内部道路重做 + 商业 2D 识别（见 v230 段与 `docs/V230_ART_LANES_COM.md`）；内部路仍纯视觉。
- **建筑重叠**：v227 已补全检查/生长门禁（`fpBounds` 网格）并清掉 1000 栋重叠克隆；84 份存档 0 实际重叠。
- **校医院/01**：v228 起学校/医院占独立 240m 校园地块；01 v2 校医院独立、道路 47→43 去重 0 贴行；江湾小学/江汇一中仍在公园（非 res/com）。
- **Q8 已完成（v226）**：旧档弯道命中/吸附/重叠/拆除走平滑线，raw 不迁移；只剩 **c14 旧断言**（F-24 路工具手势）待重写。
- 旧档/01 不显示新目标卡；`world.js` 体量、文档漂移、无 GitHub Actions 是已知工程债；v223 审查未修项见 [`docs/REVIEW_RESPONSE_V223.md`](docs/REVIEW_RESPONSE_V223.md) §3（Q8/Q16/Q17/Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39 等；Q13/Q14/Q20/Q37/Q38 已在 v224 处理）。
- 计划：**v227 第一优先 F-19 候选补种/密度 + 10h 复测**；再 F-24 + c14 重写 + Q21/Q23；之后讨论街区深化（B 单体混合楼/手画子区/一键环路）。

---

## English

**Bcity** is an open-source 2D city-design sandbox built with vanilla Canvas 2D + JavaScript: draw roads to enclose blocks, designate them as residential / commercial / park / mixed-use (“compound”: two communities + street-front shops + a small park), add schools/metro, and watch the city grow on real DEM terrain. No win/lose, no scoring, no auto-building, no copied real cities. v222 added block zoning, compounds, deep-block growth, a 5-step tutorial, 2x auto-play, and a tier-goal card; v223 was a review-fix release; **v224 adds a 10h growth baseline (finding F-19: a fully planned city saturates at tick 180 and stays static for the remaining 9 design hours), performance work (cached/spatial `buildingChecks`, reused terrain ImageData/elevation grid, HUD caches), and Electron/CSP hardening**. Existing saves and the official 01 showcase stay on the classic grid zoning; 01 is code-locked read-only by default (`?unlock=1` for maintainers). Run `python3 -m http.server 8812`, open `/visual-prototype/`, create a new city in slot 02, and draw four roads around the start point.

- License: [MIT](LICENSE) · Review guide: [`review/README.md`](review/README.md) · v230 evidence: [`evidence/v230/`](evidence/v230/) · v230 report: [`docs/V230_ART_LANES_COM.md`](docs/V230_ART_LANES_COM.md) · v229 report: [`docs/V229_F19_LONGRUN.md`](docs/V229_F19_LONGRUN.md) · v225 report: [`docs/V225_DEADCODE_EVIDENCE.md`](docs/V225_DEADCODE_EVIDENCE.md)
- Third-party data/attribution: [`ATTRIBUTION.md`](ATTRIBUTION.md) — raw satellite/OSM reference imagery and offline DEM tiles are **not** redistributed here.
