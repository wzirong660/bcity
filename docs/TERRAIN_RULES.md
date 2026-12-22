# 地形影响层（B8 · 地形是玩法数据，不是背景）

- 状态：B8 实现完成，等 QA/总揽验收（2026-12-07）
- 负责人：B 世界与地形
- 代码：`visual-prototype/world.js`（B8 时 BUILD `v20`；已随主线演进到 `v27` / `?v=136`）
- 变更：**J2 收编（2026-12-11）把坡度硬口径从 14% 改为 50%**（`TERRAIN_SLOPE_MAX=0.50`；E19 决策），本文 §3/§4/§6 已同步
- 上游：`CITY_GROWTH_METHODOLOGY.md` §1.0（地形是第一约束）、`SIM_SCOPE.md`、`DEV_REQUIREMENTS.md` §6、`ART_BIBLE.md`
- 下游：C9 用地、D2 地价、D6 生长、C4 设施、C10 LOD

---

## 1. 原则

1. **地形是数据层**：可建、成本、密度、地价、生长方向都要读它；不是背景贴图。
2. **视觉可 LOD，玩法数据不能 LOD 掉**：200km 画面可简化，但同一世界点的 `terrainAt` 结果不变。
3. **道路不硬堵**：道路可跨坡、跨水（自动记桥段），地形只影响摩擦/成本/速度，不挡玩家。
4. **硬约束只保留**：水域/不可建不能整地；整地只在平坦陆地；陡坡不能用地/设施。
5. 不设任务/胜负/评分；地形只给数据与反馈。不做 3D。

## 2. 数据源与网格

| 项 | 取值 | 说明 |
|---|---|---|
| 高程源 | **固定 DEM z11**（terrarium，降采样 128²/瓦片，约 132m/像素） | 与画面 DEM LOD（z10–z14）**解耦**，保证同点跨尺度一致 |
| 水距源 | B5 水系遮罩 2048²/200km 的距离场（一格≈97.7m） | 水面→岸、陆地→水 两个方向各一张距离场 |
| 因子网格 | **120m** | `terrainAt` 以 120m 格中心计算并缓存；同格内返回同一结果 |
| 缓存 | `Map` 上限 80000 格 | 地形 DEM 瓦片到位按 bbox 失效；水遮罩加载时整体清空 |
| 更新 | 后台加载，不阻塞渲染 | 未到位时 `elev=null`（不臆测），到位后自动重算受影响格 |

> 注：`terrainAt` 的 `elev/slope` 来自固定 z11 数据，**不随当前缩放变化**；画面 DEM 的 z10–z14 只影响视觉。

## 3. `terrainAt(x, y)` 字段

返回 `{elev, slope, waterDist, floodRisk, buildable, scenic}`；坐标为世界米（`[-100000, 100000]`）。

| 字段 | 单位/范围 | 公式 / 规则 |
|---|---|---|
| `elev` | m，或 `null` | 固定 z11 高程；未加载时 `null` |
| `slope` | 无量纲（m/m） | 中心差分：`hypot((E-W)/(2·120), (N-S)/(2·120))`，四邻任缺则 `null` |
| `waterDist` | m | 陆地为到最近水的距离；水面上为到岸距离；来自水遮罩距离场 × 97.7m |
| `floodRisk` | 0–1 | `(1 - clamp((elev-5)/45)) × (1 - clamp(waterDist/600))`；`elev` 未知时记 0（不臆测） |
| `buildable` | bool | `!water && elev≥1 && elev≤700 && slope≤0.50`（J2；DEM 未知时 false） |
| `scenic` | 0–1 | `max(水岸 1-waterDist/500, 山脊 clamp((slope-0.15)/0.25)×0.9)` |

## 4. 硬约束（行为不变）

- **水域/不可建**：`canBuild` 继续拒绝（水系遮罩 + 预设禁建 + DEM<1）。
- **整地**：`canPrep` 拒绝水域与陡坡（数据层 `buildable` + 100m 邻域坡度 >50% 两侧都查；J2 口径）。数据层高程未就绪时跳过数据层门槛、沿用画面 DEM 局部检查（避免冷加载卡操作）。
- **用地/设施**：落在整地上，因此继承整地的平坦约束（陡坡不能用地）。
- **道路**：`roadSegmentOk` 始终 `{ok:true}`，跨坡/跨水只记桥段（`br`），不硬拒——B8 未改。
- `terrainAt.buildable` 与上述规则同源；C9 等下游用它做“可建”判断时，与整地/用地规则一致。

## 5. 软约束映射 `terrainBias(x, y)`

给 C9/D2/D6 的 MVP 系数（可在本文件校准，不写死进代码语义）：

| 字段 | 公式（MVP） | 用途 |
|---|---|---|
| `density` | `max(0.15, 1 - 2.6·slope - 0.55·floodRisk)` | C9 密度上限、D6 生长概率 |
| `prepCost` | `1 + min(4, 14·slope)` | 整地成本/效率（经营模式） |
| `roadFriction` | `1 + min(3, 10·slope)` | 道路成本/速度（不挡画路） |
| `landValue` | `(1-0.75·floodRisk)(1-0.6·slope) + 0.35·scenic` | D2 地价基数、D6 竞租 |
| `flood` / `scenic` | 同 `terrainAt` | 住宅折减 / 公园优先 / 景观溢价 |

- `elev===null`（DEM 未到位）时 `density=0`、`landValue=0`，避免下游误判。
- 下游不得把 `terrainBias` 当硬门槛；硬门槛只认 `buildable`。

## 6. 视觉图层（默认关，分析用）

| 参数 | 图层 | 说明 |
|---|---|---|
| `?terrain=elev` | 高程 | 100m 色带 + 200m 加深带 |
| `?terrain=slope` | 坡度 | ≤2% / 8% / 20% / 35% / 50% / >50% 六档（J2 后） |
| `?terrain=water` | 水距 | 0 / 120 / 360 / 800 / 1500m 五档 |
| `?terrain=flood` | 洪泛 | 0.15–0.75+ 四档 |
| `?terrain=shade` | 山影 | z11 高程梯度 + NW 光的简化山影 |
| `?terrain=contour` | 等高线 | 50m 等高线（120m 网格分辨率） |

- 键盘 `T` 循环切换，`T` 到“关”恢复默认地图。
- 图层叠加在地形之上、道路/整地/用地之下；**默认画面仍平涂无阴影/无等高线**（不违反 `ART_BIBLE`）。
- 200km 可简化视觉；`terrainAt` 数据不随缩放变化。

## 7. 接口

```js
window.__bcityTerrain.at(x, y)          // → {elev, slope, waterDist, floodRisk, buildable, scenic}
window.__bcityTerrain.bias(x, y)        // → {density, prepCost, roadFriction, landValue, flood, scenic}
window.__bcityTerrain.probe([[x,y], …]) // → 上述合并，带 x/y（QA/断言用）
window.__bcityTerrain.setLayer("slope") // 图层；"" 关闭
window.__bcityTerrain.canBuild(x,y)     // 只读探针（现有规则）
window.__bcityTerrain.canPrep(x,y)      // 只读探针（现有规则）
window.__bcityTerrain.roadSegment(ax,ay,bx,by) // → {ok, br}（道路不硬拒的断言用）
window.__bcityTerrain.version()         // 地形缓存版本
```

## 8. 验收

- **跨尺度一致**：同一点在 5km/20km/200km 页面 `terrainAt` JSON 完全相同（固定 z11 源）；证据 `preview/b8-terrain/terrain-probe.json`（B8 时）、`preview/audit-20261213/terrain-cross-scale.json`（2026-12-13 复核）。**注意**：z11 瓦片冷加载慢（本机实测 ~6s/瓦片），自动化断言需等 `terrainAt(x,y).elev !== null` 再取值。
- **C9 密度差异**：平地 `density≈0.98`、水岸 `≈0.89`、陡坡 `0.15`（同城三点）。
- **硬约束不变**：水域点 `canBuild=false/canPrep=false`；陡坡点 `buildable=false/canPrep=false`。
- **道路不硬堵**：跨陡坡线段 `roadSegment(...)={ok:true}`；跨水 `br=true`。
- `python3 tools/check.py` 通过（2026-12-13 复核时仓库整体为 5/6，FAIL 项为 E16/C14 旧 manifest 版本，非 B）；0 pageerror；截图 `preview/b8-terrain/`。

## 9. 已知限制

- z11 高程 ≈66m/像素、降采样后 ≈132m/像素；120m 因子网格内是常数，坡度为 120m 差分近似。
- 洪泛是“低洼 + 近水”的简化模型，不含真实水文/防洪工程。
- 水距精度受 2048²/200km 遮罩限制（一格≈97.7m）。
- DEM 未加载区域 `elev=null`、`buildable=false`（不猜）；画面用现有兜底地形，数据层不臆测。
- 不涉及地表（林/草/湿地）分类；`landcover` 留待后续（需新数据源）。
- **冷加载**：z11 DEM 瓦片按需加载（本机 ~6s/瓦片）；`preheatTerrainDem` 超时 4.5s、boot 总超时 8s，慢网时启动会提示“部分地形高程未就绪”并降级进入；数据随后补齐。headless（`navigator.webdriver=true`）会跳过 boot 预热，证据脚本需自行等待。
- **提示文案**：`prepWhy` 在 z11 未就绪而整地实际可用时仍显示“DEM 未加载”（J2/E19 文案问题，待 UX 修）。

## 10. 变更记录

| 日期 | 变更 |
|---|---|
| 2026-12-07 | B8 初版：terrainAt/terrainBias、120m 网格、固定 z11、6 图层、硬门槛接数据层（坡度 14%） |
| 2026-12-11 | J2 收编：坡度硬口径 14% → 50%（E19），起点可整地；图层坡度档位改为 2/8/20/35/50% |
| 2026-12-13 | B 自检：补 J2 同步、冷加载/文案限制、跨尺度复核证据；见 `B_世界与地形/AUDIT-20261213.md` |
