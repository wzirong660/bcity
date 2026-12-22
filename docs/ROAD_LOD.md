# 道路多尺度 LOD + 区域层（C10）

> 实现：2026-12-07 · 基线 `4315b24e`（B5+B8+E5+C9a）。
> 同一份 canonical 路网，按 zoom 选择显示集合；不按缩放重新生成路，也不把所有路压到 1.2px。

## 1. 语义 LOD

`roadLodAlpha(level)` 由当前 `cam.scale` 连续计算（阈值带淡入，缩放不跳变）：

| 等级 | 起始 scale | 200km(.008) | 50km(.032) | 5km(.32) | 2km(.8) |
|---|---|---|---|---|---|
| express 快速路 | 始终 | ✅ | ✅ | ✅ | ✅ |
| avenue 大道 | 0.014 | — | ✅ | ✅ | ✅ |
| street 主街 | 0.045 | — | — | ✅ | ✅ |
| lane 支路 | 0.045 | — | — | ✅ | ✅ |

- 淡入带：`alpha = (scale - min) / (min*0.7)`，clamp 0–1；无硬切。
- 显示宽度仍走 C8 的 symbol/hybrid 公式，但每级有**最小屏幕宽**：express 2.6px / avenue 2.0px / street·lane 1.1px；不再统一 clamp 到 1.2px。
- 中心线只在快速路/大道、且屏幕宽 ≥8px 时画；桥段不画。

## 2. 几何简化与裁剪

- `roadSegsFor(road)` 按 scale 取步长：<0.02 → 4，<0.05 → 2，其余 1；结果按 road 缓存（`roadSegCache`），`invalidateRoads()` 清空。
- `roadBB()` 缓存每条路 bbox；视口外扩 300m 直接跳过（culling）。
- `roadJunctions()` 按等级 alpha 过滤，路口圆盘不画隐藏等级。

## 3. 区域层（≤50km）

- `drawRoadRegion()`：只对 express/avenue 点做 20km 分桶，画**虚线城市轮廓 + 城市中心点**，不填充 → 不遮水、不遮地形。
- alpha：`scale≤0.02 → 1`；0.02–0.05 线性淡出；>0.05 关闭。
- 200km：区域高速（express）+ 城市点/轮廓 + 邻城连接；本地支路隐藏。
- 不写地名、不新增真实道路。

## 4. 调试与性能

- `?roadregion=1`：只读区域样张（6 城 + 6 条城际快速路 + 地方网格），不写存档。
- `window.__bcityPerf` 含 `roadCount / roadsDrawn / lod{express,avenue,street,lane} / scale / frameMs`（与 B8 的 `ms/avg/fps/tiles` 合并）。
- 实测（江汇，`?roadregion=1`，1600×900）：
  - 200km：roadCount 72 / roadsDrawn 6 / express 2.6px；
  - 50km：72 / 6（express+avenue+轮廓）；
  - 5km：72 / 13（四级）；
  - 2km：72 / 9（视口内核心）。

## 5. 已知限制

- 200km 城市点面较小（3.2px 点 + 虚线轮廓）；真实玩家世界若只有一座 5km 城，200km 只会看到一个点。
- 50km 主干环线在浅底上偏细；需要更粗可调 `ROAD_LOD_MIN`/最小宽。
- `frameMs` 主要来自 B8 地形瓦片（5km 首帧 500ms+），不是道路绘制；道路侧只做 culling/简化。
