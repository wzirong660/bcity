# 文档索引（公开仓）

> 文档分两类：**当前生效**（v221–v223）与**历史设计记录**（保留供追溯，可能与现状冲突）。冲突时以当前生效文档 + 实际代码/证据为准；`review/` 整理了现状与开放问题。

## 当前生效（先读）

| 文档 | 内容 |
|---|---|
| [`V230_ART_LANES_COM.md`](V230_ART_LANES_COM.md) | **v230**：内部道路重做（街区 BFS 林荫小路/回车头；非方格环）+ 商业 2D（写字楼玻璃方塔、商场 92.9×56.3/综合体 100.7×61、铺装广场+长条店）+ 01 不变 + F-19 仍过；当前生效 |
| [`V229_F19_LONGRUN.md`](V229_F19_LONGRUN.md) | **v229**：F-19 长局复活（候选补种/加密波次 157tick/16波 + 新街区城目标容量×1.8；198→382 栋、45,732→65,677 人；重载保留）；当前生效 |
| [`V228_CAMPUS_01V2.md`](V228_CAMPUS_01V2.md) | **v228**：学校/医院独立 240m 校园地块（不叠住宅/商业、2 校园楼+场地、撤销）+ 01 v2 清理（校医院独立校园、道路 47→43 去重）；当前生效 |
| [`V227_OVERLAP_FIX.md`](V227_OVERLAP_FIX.md) | **v227**：建筑重叠检查补全（`fpBounds`+250m 网格+SAT 替换 w/h 键与 3×3 格）；旋转长条漏检复现/修复；84 存档 0 重叠；1000 栋洁净压力测试（当前生效） |
| [`V226_Q8_SMOOTH_HIT.md`](V226_Q8_SMOOTH_HIT.md) | **v226**：Q8 旧档弯道命中/吸附统一走平滑线（raw 不迁移）+ 离线 DEM z15 CORS 修复（当前生效） |
| [`V225_DEADCODE_EVIDENCE.md`](V225_DEADCODE_EVIDENCE.md) | **v225**：Q17 死代码清理（-159 行）、Q16 e16-prep-current + c14 重跑 FAIL 记录、Q8 owner 说明（当前生效） |
| [`V224_LONGRUN_PERF.md`](V224_LONGRUN_PERF.md) | **v224**：10h 长局基线（F-19 实锤：tick180 长满、9h 静止）、性能三件（Q13/Q14/Q20）、Electron/CSP 加固（Q37/Q38）、未修项与 v225 路线（当前生效） |
| [`REVIEW_RESPONSE_V223.md`](REVIEW_RESPONSE_V223.md) | **v223**：独立审查 Q0–Q41 逐条回应、修复证据、保留项与 v224 路线（当前生效） |
| [`BLOCK_ZONING_V222.md`](BLOCK_ZONING_V222.md) | **v222**：街区设区/复合体/深街区/目标卡/快节奏的设计、规则、原型自评、边界、函数清单 |
| [`PREP_ROAD_TERRAIN_V221.md`](PREP_ROAD_TERRAIN_V221.md) | v221：整地跟手、道路近似直线+圆角、T 地形图层与 16m 真实高程 |
| [`KEEP.md`](KEEP.md) | 必须保留的手感/视觉/功能红线（含 v221/v222 增量） |
| [`ORDINARY_FIRST.md`](ORDINARY_FIRST.md) | 普通玩家优先路线、历版交付表（v212–v222）与后续路线 |
| [`DEV_REQUIREMENTS.md`](DEV_REQUIREMENTS.md) | 产品/体验需求（顶部有 v222 增量与覆盖说明） |
| [`WORKFLOW.md`](WORKFLOW.md) | 改东西的流程（截图→小步→对照 KEEP→证据→提交） |
| [`REAL_BASE.md`](REAL_BASE.md) / [`TERRAIN_RULES.md`](TERRAIN_RULES.md) | 真实底图/DEM 与地形规则 |
| [`CITY_RULES.md`](CITY_RULES.md) | 城市/用地/设施/地铁等规则总览（部分为早期口径，以 v222 代码/文档为准） |
| `PLAYER_LAYER_V212/V213`、`ADVANCED_LAYER_V214/V215`、`ZONE_SEPARATION_V216`、`BUILDING_VARIETY_V217`、`METRO_SYSTEM_V218`、`BUILDING_FORMS_V219`、`SCALE_LAYERS_V220` | v212–v220 各版实施记录 |

## 历史设计记录（会与现状冲突，仅作追溯）

`GDD.md`、`ART_BIBLE.md`、`ART_DIRECTION_5KM.md`、`WORLD_SCALE.md`、`ROAD_SYSTEM.md`、`INTUITION_V210.md`、`STEP_ZONE_BUBBLE_V211.md` 等早期文档中仍可能写到 Unity/2.5D、旧 5km、无目标/无进度、旧整地 220m 等旧口径；这些已被后续版本覆盖（见 `KEEP.md` 顶部增量与 `CHANGELOG.md`）。欢迎在 Issue/PR 中帮我们继续清理。

## 仓库外/公开仓不含

- `evidence/`：v222 验收证据（可公开部分）；更早版本的验收数据与 10h 生命周期原始记录不在公开仓。
- 本地验收台脚本/私有 fixture（01 演示档、Player 10 组等）；`accept/restart` 结果留档在 `evidence/v222/`。
