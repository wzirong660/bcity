# Bcity 项目索引

## 入口

- **主程序**：`visual-prototype/index.html` → `world.html`
- **必须保留**：`docs/KEEP.md`
- **工作流**：`docs/WORKFLOW.md`
- **美术方向**：`docs/ART_BIBLE.md`
- **视觉基准**：`docs/target-yichang-5km.png`

## 当前状态

- 200 × 200 km 方形世界
- 相机可见区域真实 DEM 流式加载（z10–z14 随视野切换）
- 六城起点
- 整地 / 道路 / 用地 / 设施 / 地铁 / 拆除
- HUD / 城市报告 / 起步目标 / 存档
- 相机缩放、平移、边界钳制
- 看全 200km（⤢）与比例尺
- 水系层（江汇：真实河网 + 湖泊，全缩放可见）

## 活跃文档

- `docs/KEEP.md`
- `docs/WORKFLOW.md`
- `docs/ART_BIBLE.md`
- `docs/DEV_REQUIREMENTS.md`
- `docs/WORLD_VIEW_200KM.md`（v203：200km 视野/底图/DEM）
- `docs/WORLD_SCALE.md`
- `docs/CAMERA_LOD.md`
- `docs/ROAD_SYSTEM.md`
- `docs/FACILITY_PALETTE.md`
- `docs/ENGINE_DECISION.md`
- `docs/SIMULATION.md`
- `docs/TARGET_MAP.md`
- `docs/REAL_BASE.md`
- `docs/GDD.md`
- `docs/TRANSPORT_P0.md`（v200：道路美术/地铁站点/立交可读）
- `docs/JUNCTION_OPT.md`（v201：路口/连接优化）
- `docs/ROAD_VISUAL_BALANCE.md`（v202：道路主次/退后）
- `docs/INTERACTION_AUDIT_V204.md`（v204：缩放/移动+修路玩法体检与小修）
- `docs/SIMPLE_ROAD_V205.md`（v205：傻瓜修路——拖一条线自动变好看）
- `docs/PREP_V206.md`（v206：傻瓜整地——拖一个框/点一下自动成块）
- `docs/ZOOM_V207.md`（v207：缩放更顺手——全图/回城切换、城市标记可点、双击放大、视野标签）
- `docs/PREP_V208.md`（v208：整地补完——预算/余量显示、空整地块单块移除、双击防抖）
- `docs/ROAD_V209.md`（v209：道路补完——点击-点击修路、点已有路升级）
- `docs/INTUITION_V210.md`（v210：直觉打磨——缩放/整地/道路的普通玩家无感化）
- `docs/STEP_ZONE_BUBBLE_V211.md`（v211：一步画区 + 路升级气泡）
- `docs/ORDINARY_FIRST.md`（普通玩家优先：玩法+美术设计 & 进阶层路线图）
- `docs/PLAYER_LAYER_V212.md`（v212：普通玩家层（一）起步清单/下一步/城市反馈）
- `docs/PLAYER_LAYER_V213.md`（v213：普通玩家层（二）设施落点/覆盖圈/缺口提示）
- `docs/ADVANCED_LAYER_V214.md`（v214：进阶玩家层（一）规划师视角：数据/图层/体检/对照）
- `docs/ADVANCED_LAYER_V215.md`（v215：进阶玩家层（二）规划师工具：降级/拆掉重画/拆设施 + 单格读数）
- `docs/ZONE_SEPARATION_V216.md`（v216：住宅/商业区分开——暖沙住宅/冷蓝商业，区名/建筑/按钮同色系）
- `docs/BUILDING_VARIETY_V217.md`（v217：建筑不叠/多样——新档生成器 v2 + 留白/屋顶/形态/落位）
- `docs/METRO_SYSTEM_V218.md`（v218：独立地铁系统——线路/站点/覆盖/客流面板，点选画线/吸附/环线/延长/加删站/改名换色/拆线，可撤销）
- `docs/BUILDING_FORMS_V219.md`（v219：真实卫星描边 → gen3 新形态：回字/梳形/工字/T/大盒/三塔/蝶形/弧形/折线 + 每矩形局部旋转；01/gen2 兼容）
- `docs/SCALE_LAYERS_V220.md`（v220：小区/校园/商业业态——大住宅区里画小小区、学校医院校园（2 栋+操场/广场）、商业区混合商场/综合体/写字楼/商铺；gen4）
- `docs/PREP_ROAD_TERRAIN_V221.md`（v221：整地跟手（悬停=240m 块/拖动手画框+落块预览）、道路近似直线+圆角、T 修复临摹地图叠加+高分辨率真实高程层+图例）
- `docs/BLOCK_ZONING_V222.md`（v222：街区设区（新档默认：道路围街区→点街区设住宅/商业/公园/复合体；深街区可达；加小区/复合体）+ 城市目标/等级阶梯 + 2x 自动播放/成长加速 + 5 步教程；01/旧档保持旧画区）
- `docs/V230_ART_LANES_COM.md`（v230：内部道路重做——街区 BFS 林荫小路/回车头/分型，非方格环；商业 2D——写字楼玻璃方塔、商场 92.9×56.3/综合体 100.7×61、商铺招牌带、商业铺装+广场+停车+长条店；01 不变；F-19 仍过；验证 37/30/16；门禁 9/9）
- `docs/V229_F19_LONGRUN.md`（v229：F-19 长局复活——候选补种/加密波次 157tick/16波 + 新街区城 target=base×1.8；10h tick180→2160：198→256→382 栋、45,732→65,677 人；13 波；重载保留；perf 0 长任务；验证 37/9/29/16；门禁 8/8）
- `docs/V228_CAMPUS_01V2.md`（v228：学校/医院独立 240m 校园地块（不压住宅/商业，2 校园楼+场地，撤销）；01 v2 校医院独立校园 + 道路 47→43 去重 0 贴行；sim/rawNorm/seed 更新；验证 37/9/28/16；门禁 7/7）
- `docs/V227_OVERLAP_FIX.md`（v227：建筑重叠检查补全——fpBounds 网格替换 w/h 键与 3×3 门禁；旋转长条漏检复现/修复；84 存档 0 重叠；1000 栋洁净压力测试；验证 37/9/27/16；门禁 7/7）
- `docs/V226_Q8_SMOOTH_HIT.md`（v226：Q8 旧档弯道命中/吸附走平滑线（raw 不迁移）+ 旧档证据；离线 DEM z15 CORS 修复；验证 37/9/26/16；门禁 5/5）
- `docs/V225_DEADCODE_EVIDENCE.md`（v225：Q17 死代码清理 -159 行 / 664→653 函数；Q16 e16-prep-current + c14 重跑 FAIL 如实记录；Q8 说明；验证 37/9/24/16）
- `docs/V224_LONGRUN_PERF.md`（v224：10h 长局基线（F-19 实锤：tick180 长满、9 小时静止）+ 性能三件（Q13 checks 141→8–12ms/冷、Q14 elev 25→9ms、Q20 缓存）+ Electron/CSP 加固（Q37/Q38）；未修项与 v225 路线）
- `docs/REVIEW_RESPONSE_V223.md`（v223：独立审查 Q0–Q41 逐条回应与修复记录；Q0 规则采样/Q1 坏档保护/Q2 证据门禁/Q6 幽灵路/Q9–Q10 输入/Q11 空城 sim/Q12 01 只读锁/Q35 菜单/Q36 注入/Q39 写钩子/Q41 文档；未修项与 v224 路线）

## 代码

- `visual-prototype/`：唯一活动应用

## 规则

- 根目录只保留标准入口
- 新实验不进主仓库，用分支或临时目录
- 不再维护第二套 UI
