# 给 Qwen 的复审提示词（v230，整段复制）

> 用法：把下面整段复制给 Qwen；仓库地址 <https://github.com/wzirong660/bcity>（公开）。建议先读 `review/README.md`、`review/13_内部道路与商业建筑_v230.md`、`review/12_F-19长局复活_v229.md`、`review/11_校园独立用地与01清理_v228.md`、`review/07_长局性能与加固_v224.md` 与 `review/06_独立审查回应_v223.md`，再按 `review/` 顺序读；代码在仓库根，可按行号/函数名跳读。

---

你是资深**游戏产品 / 前端架构 / 模拟系统 / 测试 / 开源工程**审查专家。请对 **Bcity v230** 做**复审**（仓库：<https://github.com/wzirong660/bcity>）。这不是让你“帮忙夸”，而是请你：
1. **验证上一轮独立审查（v221 包，Q0–Q41）的修复是否真的成立**；
2. 找 v223 修复引入的新问题/回归；
3. 对未修项与下一版路线给可执行建议。

## 〇、v230 最新变化（先看 review/13）

- **内部道路**：删逐格 120m 方格环 → 街区 BFS 林荫小路（街边开口→中心、绕开楼栋；回车头；住宅暖色步道+双排树/商业冷灰后勤道/公园沙色小径；无中线；仅街区模式，01 内部路 0）；10h 城 31 条/555 树/6 广场/4 停车场。
- **商业 2D**：写字楼=冷蓝玻璃方塔（33.7×28.4m）；商场 92.9×56.3m、综合体 100.7×61.0m（住宅 33×22、商铺 36×22）；商场=天窗/主力店/入口雨棚招牌；综合体+中庭+玻璃塔；商铺=招牌带；商业背景=硬质铺装广场+长条店+广场/停车；业态 5 综合体/9 商场/50 写字楼/23 商铺。
- **01 不变**（rawNorm `f305f103cf512785`；内部路 0）；**F-19 仍过**（10h 198→248→368 栋、44,952→64,944 人；13 波；perf 9.8–10.2ms；重载过）。
- **验证**：accept 37/37、restart 9/9、audit 30/30（+Q230）、art 7 项、f19 ok、campus/01-v2/q8/e16、ci 16/16；门禁 9/9 新鲜 @bcaeb437；App v230。
- **请重点看**：内部道路是否真的像“小路”且与市政路/01 区分清楚？是否还有方格环/断头路？大商业体是否够大、写字楼是否不再像住宅？商业区铺装/长条店/广场/停车是否自然？内部路纯视觉（不进 sim）是否可接受？F-19 仍过是否可信？下一项 ESLint 184E/229W → Q1 计划是否合理？

## 〇b、v229 变化（review/12）

- **F-19 已修**：v228 复现 tick180 后 9h 静止（198 栋/62,759 人）；v229 候选补种/加密波次（157 tick/波、最多 16 波；10h 13 波、+2,770 候选）+ 新街区城目标容量=基础×1.8 → tick180 256 栋/45,732 人 → tick2160 382 栋/65,677 人/16,289 岗/财政 +33.96；tick180 后每里程碑 bld/pop/jobs 均增；重载保留 wave/target 并续长（tick720 328→1120 347）；perf 0 长任务；0 错。
- **兼容**：01 展示档不变（414/43/155/22/rawNorm `f305f103cf512785`；sim 56,174/14,959）；旧 block 存档/01 target=base（不写新键）；新街区城写 targetCapacity/targetFactor/wave。
- **验证**：accept 37/37、restart 9/9、audit 29/29（+Q229）、f19 ok、campus/01-v2/q8/e16、ci 16/16；门禁 8/8 新鲜 @81473f11；App v229。
- **下一项**：ESLint 182 errors/226 warnings → Q1 硬门禁；F-19b（builtRatio=1 后密度升级/用地扩容）；F-24+c14、F-25、F-27；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39。
- **请重点看**：target=base×1.8 口径与早期人口较低（tick180 45.7k vs 62.8k）是否可接受？补种波次/重载保留/缓存还原是否稳？F-19b 是否该列下一阶段？ESLint 分阶段清理计划是否合理？

## 〇b、v228 变化（review/11）

- **学校/医院独立校园**：放学校/医院自动切 2×2 格（240×240m）school/hospital 地块（从 res/com/park 整块切出；不压楼/不压路；贴路或街区内）；街区标签「·含学校/·含医院」；院区收进 240m；续播 2 校园楼+操场/广场；撤销还原；不删原有楼。
- **01 v2 清理**：云台小学→(1200,2520) school 4 格、江汇医院→(840,3480) hospital 4 格（0 楼移除）；江湾小学/江汇一中留公园（非 res/com）；道路 47→43（删 4/40/41/26、缩 15/42/34、重画 36/37、修 2）；贴行重叠 0；550/550 段连通；155 栋/22 标签/0 重叠/checks ok；sim 56,174/14,959/roadKm 45.43；rawNorm `f305f103cf512785`（owner 反馈覆盖旧 01 raw 不变；旧备份保留；seed/App/基线同步）。
- **验证**：accept 37/37、restart 9/9、audit 28/28（+Q228）、campus 9 项、01-v2 全过、ci 16/16；门禁 7/7；0 错。
- **请重点看**：240m 校园切地规则是否合理（不压楼/不压路/贴路或街区内）？01 的 4 所校医院只有 2 所独立校园（另 2 所在公园）是否可接受？道路删/修后 01 是否仍有贴行/怪形？01 rawNorm/人口/就业/seed/基线同步是否合理？F-19 仍未修。

## 〇b、v227 变化（review/10）

- **回应用户「建筑重叠没改完」**：复现 v224 真实漏检——`buildingChecks` 用 `f.w/f.h` 空间键，旋转长条楼 40×120@45° A(2840,2600)/B(2910,2530) SAT 真实重叠但 v226 `checks.overlap=[]`；`reconcileGrowthActive/growthPlacementInfo/growthTick` 3×3 邻格也漏跨格大楼。
- **修复**：四处重叠判定统一改用 `fpBounds`+250m 网格+SAT；旋转对现捕获（`['tB']`）；`activeByCell` 0 处、`footprintOverlapGrid` 7 处；只读 `overlapScan`。10h 189/01 155/工作区 84 份存档全量 SAT → 0 重叠。
- **1000 栋洁净压力**：v224 重叠克隆（视觉误导）→ v227 城外环带 120m 格+SAT 避让，1000 栋/0 重叠；性能 189 冷 1.8ms、洁净 1000 冷 4.0ms、elev 16.5/9.4ms。
- **验证**：accept 37/37、restart 9/9、audit 27/27、ci 16/16；门禁 7/7 新鲜 @`646ae498`；01 不变；0 错。
- **若真实游玩仍见叠楼**：请发截图/存档/位置（当前 84 份存档 0 实际重叠；也可能旧缓存/02-03 存档被验收清理/视觉贴近）。

## 〇b、v226 变化（review/09）

- **Q8 完成**：旧档弯道命中/吸附/重叠/拆除统一按 `roadSmoothPts`；命中映射回 raw 段索引插节点，raw 控制点不迁移/不重写；`__bcityRoadDebug.hit/smooth/raw` 只读。旧档 8 点阶梯：平滑距 raw 34.4m、平滑命中 0.03m、气泡可开、新路起点吸附 0.03m、旧 raw 8→9 仅 +1。
- **离线 DEM z15 CORS**：Q8 放大 1.2 暴露 334 条 CORS error（v223 去全局 ACAO 后 `/dem` 重定向 `<img crossorigin>` 被拦）→ 仅 `/dem/` 恢复 `ACAO:*`（API 无 ACAO）；audit 新增检查通过。
- **验证**：accept 37/37、restart 9/9、audit 26/26、ci 16/16；门禁 5/5 新鲜 @`b352aef7`；01 不变；0 错。
- **未修**：**F-19（v227 第一优先）**；F-24 + c14 重写；F-25 文案、F-27；Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39。

## 〇b、v225 变化（review/08）

- **Q17 完成**：删旧整地矩形编辑/确认按钮死代码簇（`editRect/editDrag/prepStroke/canPrepRect/editCommit/prepConfirm` 等 14 标识符、`#prepConfirm`/`.prep-confirm`）；`world.js` 13,051→12,892 行、函数 664→653；现行整地/撤销/快捷键回归通过。
- **Q16 部分**：e16 旧→obsolete；新增 **e16-prep-current**（4 项全过）进当前证据 4 件套；**c14 重跑 FAIL**（旧坐标/latch 断言，关联 F-24），保留旧 fixture + `rerunV224` 注记。
- **Q8 未做（owner 决策）**：命中/吸附统一留 v226 与 F-24；raw 不改。
- **验证**：accept 37/37、restart 9/9、audit 24/24、ci 16/16；门禁 4/4 新鲜 @`50449a60`；01 rawNorm 不变；0 错。

## 〇b、v224 变化（review/07）

- **F-19 实锤**：10h 新档 9 街区（6 住/2 商/1 复合体=441 格/6.35km²）+学校医院+2 大道，**tick180 长满 189 栋/63,767 人/15,370 岗**（候选 206、active 189、blocked 54、placeable 0），**tick180→2160 共 9 个设计小时完全静止**；根因线索 `capN=frontLen/(46|36)` + 无候选补种；v225 第一优先修 F-19。
- **性能三件**：Q13 `buildingChecks` 状态缓存 + 240m 空间哈希（真实 189 冷 1.8–2.8ms/热 0；合成 1000 冷 141→7.9–12.3ms/热 0）；Q14 地形层 ImageData + 320×180 高程网格/邻格差分（elev 平移 24.9→9.0–9.2ms）；Q20 roadStats/comClusters 缓存。
- **Q37/Q38**：`sandbox:true`、DevTools 默认关（验收 `BCITY_ALLOW_DEVTOOLS=1`）、外链仅项目仓库、`will-navigate` 仅本地同源、4 页 CSP、`safeJoin` realpath、端口不回退、`/first?reset=1` 仅导航（fetch 403）、去 ACAO。
- **验证**：accept 37/37、restart 9/9、audit 22/22、ci 16/16；01 rawNorm 不变；0 pageerror / 0 console error（除故意 403）。
- **未修**：F-19 补种/密度、F-24、F-25 文案、F-27；Q8/Q16/Q17/Q19/Q21/Q23/Q25/Q27/Q28/Q31/Q33/Q39 剩余。

## 一、背景

- Bcity：开源 2D 城市设计沙盒（真实 DEM 地形；修路→围街区→设区→小区/复合体→设施/地铁→城市生长；无通关/失败/评分/自动建城/复制真实城市）。技术栈：静态 HTML/CSS/Canvas 2D + 原生 JS（无框架/打包器）；Electron 桌面壳；`sim-core` 纯 JS；`journal` 撤销/回放；`localStorage` 存档。
- 时间线：独立审查针对 **v221**，建议"v222 只修不加"；但审查交付时 **v222（街区设区/复合体/目标卡/2x）已发**。因此修复落在 **v223**：**只修不加新玩法**，保持 v222 功能不回退。
- 当前版本：**v223**（上游代码 HEAD `f0e250ec` + 文档 `49a704b8`；`world.js?v=223`、`world.css?v=57`；`world.js` 13,024 行 / 664 顶层函数 / 59 个 `window.__bcity*` API）。
- 上一轮审查发现（详见 `review/06_独立审查回应_v223.md`）：
  - **P0**：Q0 整地/可建规则读随相机缩放的视觉 DEM；Q1 坏档扫描后覆盖好档且无备份；Q2 证据戳绕过门禁；
  - **P1**：Q6 幽灵路、Q9 Esc、Q10 指针捕获、Q11 空城 sim、Q12 01 无代码级保护、Q18 快捷键、Q35 菜单临摹底图、Q36 road.level 注入、Q39 写型调试钩子无门禁、Q40 证据字段与文档不符 等。
- v223 自述：Q0/Q1/Q2 机制 + Q3–Q7、Q9–Q12、Q15、Q18、Q32、Q35、Q36、Q39、Q40、Q41 已修；Q8/Q13/Q14/Q16/Q17/Q19/Q30/Q31/Q33/Q37/Q38 剩余/Q39 剩余按 owner 决策/下一版保留。
- 验证（v223）：`accept 37/37`、`restart 9/9`、`audit 18/18`、`ci 16/16`；01 rawNorm `64c73dc7799ccd3f` 不变；0 pageerror。
- 仓库材料：`review/`（06 逐条回应、01 问题与目标、02 架构、03 红线、04 清单、05 证据）、`evidence/v223/`（Q0 差异图、audit/accept/restart JSON、证据门禁自测、shots、脚本）、`evidence/v222/`（街区/旧对照）、`docs/REVIEW_RESPONSE_V223.md`、`docs/BLOCK_ZONING_V222.md`、代码仓库根。

## 二、红线（复审时请尊重；要挑战请标“需 owner 决策/迁移”）

1. **01 官方档**：414 地 / 47 路 / 155 栋 / tick79 / 22 标签 / 0 重叠 / checks ok / 候选 exact151 / rawNorm `64c73dc7799ccd3f`；v223 起 01 默认代码级只读锁（`?unlock=1` 仅维护/迁移），不重排、不改 raw、不改规则/UI。
2. **旧档兼容**：`buildingGen` 1–4 可加载、不重排；无 `zoneMode` 旧档保持旧画区（grid）；旧路无 `curve` 仍走旧平滑；01/旧档不显示新目标卡。
3. **规则/存档不能悄悄改**：规则 DEM 固定 z11/120m（`terrainAt`）；z13/16m 只做地形视觉；建筑检查硬门禁；UGB/7.8km²/临路规则与 v222 一致；改动须给迁移/回归。
4. **产品红线**：不做自动建城/通关/失败/评分/最优解/复制真实城市；不把卫星/OSM 原始数据放游戏/仓库；只做 2D Web；目标卡是“描述+可选下一步”，不扣分不失败；01/旧档保持旧 UI。
5. **开源红线**：MIT；不提交密钥/个人路径/参考原图/DEM/App 二进制；第三方按 `ATTRIBUTION.md`。
6. **证据门禁新规则**：历史 17 份 fixture 标 `producedHead:370d185c`+`stamped:true`，不再计入当前版本新鲜证据；当前版本要求 `CURRENT_EVIDENCE_FILES`（accept/restart/audit）由当前 HEAD 产生；`BCITY_STRICT_STAMP=1` 会因历史 stamped-stale 直接 FAIL。**不要建议把历史 fixture 再手改 head 变绿**。
7. **不要建议整段重写 `world.js`** 或引入打包器/框架；可提分步可回滚拆分。

## 三、请重点复审

### A. 先验证 v223 修复（逐条，尽量给文件:行号/复现）
- **Q0**：`canPrep/prepWhy/canBuild/roadSegmentOk`（约 L1983/L1999/L2018/L2434）是否全部只读 `terrainAt`（z11/120m）+ 矢量水面？还有没有规则路径读视觉 `demAt`/`demZ`？100m→120m 步长是否合理？Q0 差异图（1764 点、旧 4→新 0、旧→新 3 点 false→true）是否可信？01/旧档是否真的不受影响？有无新的边界问题（DEM 未加载时 `NODEM` 行为、z11 瓦片到达前后）？
- **Q1/Q3/Q4/Q5**：`loadWorld` 校验是否足够（land/roads/prep/entries、apply 阶段异常）？坏档是否可能仍被写回？配额失败/序列化失败是否如实？`buildingGen` 时序？legacy 仅 01？`__bcitySave` 是否泄露写入能力？
- **Q2/Q15/Q40**：`check.py` 新门禁是否真的堵住“改 head 戳”？`CURRENT_EVIDENCE_FILES` 三项（accept/restart/audit）是否带 head/versions/时间/截图列表？`producedHead/stamped` 标记是否诚实？strict 模式语义是否合理？17 份历史 fixture 仍未重跑（Q16）这样处理是否可接受？`evidence-stamp-v223.json` 是否清楚？
- **Q6/Q7/Q9/Q10/Q18**：幽灵路回滚是否覆盖 autoConnect spur/插入点（`snapMap`/`roadSnapMeta`）？`roadSmoothCache` 重置是否影响性能/旧路？Esc/cancel/blur 清理是否完整（metro/zone/prep/road）？pointer capture 是否影响平移/右键/触屏？快捷键守卫 + 按钮 blur 是否引入焦点/可访问性问题？
- **Q11**：`sim-core` 空城走 builder 空数组分支是否有隐藏除零/NaN/空统计问题？新档 `source=sim/pop=0` 是否稳定到第一栋楼？01 数字是否不变？
- **Q12**：01 锁是否可从其它入口绕过（迁移、beforeunload、`loadPreset`、undo、调试钩子）？`?unlock=1` 是否只在维护/验收使用？锁下 cam/savedAt 不落盘是否可接受？
- **Q35/Q36/Q38/Q39**：正式包菜单是否真无临摹？`__bcityTrace`/写钩子仅 `?debug=1` 是否完整？`road.level` 转义+白名单是否还有其它注入点？端口占用报错/`/first` 仅导航/去 ACAO 是否影响正常使用/QA？`__bcityUndo` 等保留写入口是否有风险？
- **Q41**：文档数字是否已与代码一致（120m/50%/9000/30000/hillshade）？有没有新的漂移？
- **街区模式回归**：v223 改动是否破坏 v222 街区/复合体/目标/深街区/旧对照？（audit 只做了 1 个住宅街区回归；请判断是否足够。）

### B. 未修项与新风险
- **Q8/Q13/Q14/Q16/Q17/Q19/Q30/Q31/Q33/Q37/Q38 剩余/Q39 剩余**：是否同意“v224 先跑 10h+1000 栋，再做性能三件（buildingChecks 缓存 / terrain ImageData 复用 / HUD 缓存）→ 旧档/证据 → Electron 加固”的顺序？有没有更该先做的？
- **新代码风险**：`canPrep` 规则化后是否会让某些旧玩法/街区自动整地变严或变松？01 锁是否影响用户正常“看报告/切存档”？证据门禁是否让贡献者难以本地通过？`world.js` 13,024 行 + 59 调试 API 的维护风险。
- **开源就绪度**：v223 改动后 `ATTRIBUTION`/许可/CI/无 workflow/Release/贡献流程还有哪些缺口？`evidence/v223` 是否足以让外部审查者复验？

### C. 长期产品问题（可简答）
- 街区设区/目标卡/等级是否继续作为新档默认？下一版主轴应是“修地基（F-19/F-24/10h/性能/Electron）”，还是“街区深化（B 单体混合楼/手画子区/一键环路）”？
- F-20 等级是否降级/收进年表？F-16/F-37/F-39 优先级？

## 四、输出格式

1. **复审结论**（≤150 字）：v223 修复是否可信？还剩哪些 P0/P1？
2. **Q0–Q41 修复核验表**：已修/部分/未修/新问题；给文件:行号或复现步骤；重点标“声称修了但实际没修/修出新问题”。
3. **新发现**（P0/P1/P2，按严重度；含 v223 引入的回归）。
4. **v224 路线建议**：2–3 方案 + 推荐；回答“先性能/长局还是先街区深化”。
5. **给 owner 的 5 个决策问题**。

## 五、已知边界（不用重复，但可反驳）

- 17 份历史 fixture 未重跑（stamped-stale）；e16-prep 语义已变；Q8 旧档路形固化迁移未做；Q13/Q14/Q20–Q28 性能/长局/journal 未做；Q17 死代码未删；Q19 定时器只加隐藏跳过；Q37 Electron 加固（devTools/sandbox/CSP）未做；Q38 `safeJoin` realpath 未加；Q39 仍有 UI 等价/验收辅助写入口（`__bcityUndo`、`__bcityRoadAPI` 等）；Q30 10h/大城未跑；v223 未新增玩法。

谢谢！请尽量具体、可执行、带证据。
