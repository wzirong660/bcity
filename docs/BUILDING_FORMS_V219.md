# v219：真实建筑卫星描边 → 丰富建筑形态（gen3 新生成器）

- 时间：2026-12-21；触发：用户“去找一点真实建筑的卫星图像，然后描边划线丰富一下建筑形态”。
- 范围：用真实卫星图 + 真实建筑轮廓做参考，描边→抽象成 9 种新建筑平面形态（回字/梳形/工字/T/大盒商业/三塔/蝶形塔/弧形板楼/折线板楼），并给新档生成器 `buildingGen=3`；旧档（01=gen1、v217 gen2）保持原形态池与楼栋，只享受渲染升级（屋顶/留白/新局部对齐）。
- 证据：`00_总揽/验收/建筑形态真实描边-v219/`（`reference/` 卫星描边、`after/` 实测与截图、`accept/`、`restart/`、`scripts/`、`README.md`）。

## 1. 真实参考：卫星图 + 描边（只做形状研究）

- **5 个上海片区**：陆家嘴（商业综合体）、联洋/花木（住宅）、枫林（住宅/办公）、同济四平路（校园）、五角场（商业/办公）。
- **卫星底图**：Esri World Imagery，z18 拼接裁切（© Esri, Maxar, Earthstar Geographics, and the GIS User Community），2026-12-21 取图；20 栋建筑原始描边见 `reference/raw/*.png` 与 `reference/raw-contact.png`。
- **建筑轮廓**：OpenStreetMap 真实建筑 footprint（Overpass，2026-12-20 快照，© OpenStreetMap contributors, ODbL）；坐标居中归一化成局部米制，14 栋代表建筑见 `reference/traces.json`、`reference/traced/*.png`、`reference/traced-contact.png`。
- **参考不进入游戏**：游戏内不打包卫星图或 OSM 原始数据；模板是把真实轮廓抽象成“矩形组合”的原创形态。完整映射见 `reference/real-to-game.md`。

| 真实建筑（卫星实测） | 轮廓特征 | → 游戏形态 |
|---|---|---|
| 上海国金中心商场 201×174m（36 顶点） | 大盒+多翼+中庭，不规则 | `mall` |
| 上海合生汇 290×197m（86 顶点） | 大裙楼+多塔+中庭 | `triple` |
| 创智天地一、二号楼 138×125m | 两栋方塔共用裙楼 | `twin`（保留） |
| 上海证券交易所 89×120m / 联洋板式公寓 90×22m | 扇形/弧形长条 | `arc` |
| 联洋点式公寓 52×45m | 三翼/蝶形点式 | `butterfly` |
| 联洋公寓 73×42m | 折线/雁形 | `chevron` |
| 联洋联排住宅 89×28m / 别墅组团 100×67m | 联排 / 独栋+附房 | `row` / `garden`（保留，屋顶升级） |
| 同济西南一楼 123×171m / 陆家嘴学校 89×101m / 丁香国际 177×103m | 回字围合/缺口院落 | `quad` |
| 同济数学科学院 117×106m | 工字/双翼连廊 | `H` |
| 同济设计创意学院 121×152m | 梳形/多翼 | `comb` |
| 医院/办公楼多翼 | T/十字 | `T` |

## 2. 技术实现

### 2.1 每个矩形可带局部旋转（`rect.a`）
- 之前一栋楼内所有矩形只能同向；弧形板楼/折线/蝶形翼无法表达。
- 现在 `footprint.rects[i]` 增加可选 `a`（本地弧度），`fpRects` 输出 `ang=fp.ang+a`；道路退界、临路判定、地形、落区、SAT 重叠、包围盒、渲染/阴影/留白全部按旋转矩形计算；`serializeBuilding/sanitizeSavedBuilding` 保留 `a`（为 0 不写，01/旧档 raw 不带）。
- 屋顶面板/设备/退台改为按矩形自身朝向做局部偏移（`rLocal`），旋转翼上的屋顶也顺着楼翼方向；未旋转矩形与旧绘制等价。

### 2.2 9 种新形态（`_buildingTemplate`；矩形组合，真实轮廓抽象）
- `quad` 回字围合：四翼留角缝，中间真院落（学校/医院/围合住宅/商业）；
- `comb` 梳形：一条脊 + 三排翼（校园/医院/办公）；
- `H` 工字：双翼 + 连廊（教学/办公/医院）；
- `T` T 形：横翼 + 竖翼（医院/办公）；
- `mall` 大盒商业：主体 + 入口/中庭翼 + 侧附楼（商业综合体）；
- `triple` 三塔+裙楼（商业综合体/住宅组团）；
- `butterfly` 蝶形/三翼点式塔（高层住宅/办公，三片翼呈 Y 形）；
- `arc` 弧形板楼：5 段折线沿弧排布、逐段 14° 微转（住宅板楼/扇形公建）；
- `chevron` 折线/雁形板楼：两翼后掠 + 中间连接体。
- 形态池：住宅 L1 独栋/联排/回字/折线；L2 弧形/折线/回字/蝶形/花园/板楼；L3 蝶形/三塔/回字/双塔/点式；商业 L2 大盒/梳形/工字/T/弧形/蝶形；L3 大盒/三塔/蝶形/T/工字/双塔；学校/医院 梳形/工字/回字/T。新形态多票权重，新档常见；旧形态保留。

### 2.3 新档 gen3；旧档兼容
- `buildingGen`：新档写 **3**；v217 新档（写 2）继续 gen2（旧形态池、旧生成逻辑）；01/旧档（无字段）继续 gen1（155 栋逐个对齐，不重排）。`generateBuildings` 的 6m 间距/按地块中心落位/临街容量沿用。
- 01 候选池/形态/快照不变；gen2 存档形态/落位不变（实测 26 栋全为旧形态、`a` 0 个、重载一致）。

### 2.4 顺手修掉两个真实缺陷
- **读档形态/层数漂移**：派生中心（商业区→次中心）参与“中心高度提升”，但旧候选缓存与 `growthState` 未随中心签名失效 → 同一批楼在游玩中/存盘重载后可能换形态/层数。修复：① 候选缓存 key 加入派生中心签名；② `invalidateZones()` 立即把 `growthState.stale` 置真，下一 tick/防抖重算并把旧 active 对齐到最终候选。现在存盘前后 `sigSame=true`（地块+类型+形态+层数+落位+尺寸完全一致）、`a` 数量一致。
- **排屋小单元像白盒子**：小单元宽度低于屋顶绘制阈值；新增 `rowMini`（≥3.2px 宽即画屋顶），排屋整排有屋顶/换色。

## 3. 实测（`after/forms-v219.json`）

| 项 | 结果 |
|---|---|
| 01 只读 | gen=1、155 栋、checks ok、0 重叠、22 标签、候选 `exact 151 / candidates 254 / kept 4`；内容字段一致；形态仍为旧 8 种 |
| 新档默认（slot2，seed 默认） | **27 栋**（res 12 / com 12 / school 1 / hospital 1；L1×1 / L2×11 / L3×15）；**15 种形态**，含 8 种新形态：`arc×3, butterfly×4, chevron×1, H×2, T×2, mall×3, quad×1, triple×1`（`comb` 本局未抽到；同布局 `seed=211` 出现 `comb×3`，含学校）；旧形态 `U/garden/podium/slab/twin/rect/point` 保留 |
| 间距/C15 | **SAT 0 重叠**；两两最小净距 **6.5m**；<6m 近邻 0；checks ok（outsideZone/road/terrain/overlap/frontage/perCell/centerCap/scale 全 0） |
| 旋转矩形 | 新档 raw 含 `a` 的矩形 26 个（arc 12 / butterfly 12 / chevron 2）；存盘重载后 active `a` 数量与形态完全一致 |
| 存盘重载 | `buildingGen:3` 保留；27 栋；`sigSame=true`（完全一致）；tick 不变；checks ok；0 重叠；最小净距 6.5m |
| gen2 旧档 | 同地块 gen2 存档：26 栋、全部旧形态（`rect/twin/slab/podium/point/courtyard/L/U/garden`）、`a` 0 个、checks ok、重载形态一致 |
| 页面错误 | 0 pageerror |
| 证据截图 | `03-gen3-2km`（整体）、`04-gen3-res-1km`、`05-gen3-com-1km`、`06-gen3-mid-1km`；`07–15` 逐一形态特写（butterfly/arc/triple/quad/comb/H/chevron/mall/T）；`16-gen2-backward-2km`；`17-form-comb-seed211`（comb 补充） |

## 4. 说明 / 边界

- **旧档/01 不重画楼栋**：01 的 155 栋、候选、raw 不动；v217 的 gen2 新档仍是 gen2、不混入新形态。**新建档（gen3）** 才抽新形态；如要让 01 也换成新形态，需要单独做一次“01 重建/迁移”并重新验收（另议）。
- 形态是**真实轮廓的矩形组合抽象**，不是逐顶点复刻；比例/朝向会随地块与路网变化（真实城市也不是每栋都严格朝路）。
- 未做：曲面/斜顶/逐顶点多边形 footprint、立面/窗户层级、真实高度分层（仍按 L1/L2/L3）、按区指定形态风格、旧档 gen2→gen3 迁移、01 重排。
- 卫星图与 OSM 仅作研究证据（版权/许可见 `reference/real-to-game.md`）；游戏内不含任何卫星/OSM 数据。
