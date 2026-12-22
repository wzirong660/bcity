# Bcity 城市规则（CITY_RULES）

> v0.5（2026-12-08）：多聚落制度——`settlements[]`、每聚落 seed/UGB/connected、新城先建后接路、旧档迁移。

- 版本：0.5（2026-12-08；v0.4 为 P1 收口；v0.5 为 Q11=B 多聚落制度）
- 日期：2026-12-08
- 任务：D0b 多聚落制度 v0.5（上游 `ALIGNMENT.md` Q11=B、`SIM_MODEL.md` v1.1 §10/§13）
- 状态：**`done`（v0.5 条件通过；不写代码、不做 Git）**
- 性质：**规则与数据契约**。不写代码、不改 `world.js`、不设任务/胜负/评分/硬解锁。
- 本次修订范围：内容只改本文档与 `D_模拟与指标/FEEDBACK.md`；另更新 `TASK_QUEUE.md`/`CURRENT.md` 的 D0b 状态为 review；不碰 `world.js`/`world.html`/`world.css`、不碰 C9b/C7/D2 代码。
- 理论来源：`00_总揽/CITY_GROWTH_METHODOLOGY.md`（完整引用见该文件）
- 数据来源：`00_总揽/SIM_SCOPE.md`、`00_总揽/任务卡/B8-地形影响层.md`
- 适用尺度：每个聚落按 5km 精度设计/模拟；200km 世界可容纳多个聚落；50/200km 只做聚合/显示。

> 一句话：**玩家画骨架，系统按规则长；一个聚落内仍严，多个聚落可以“先建后接路”；统计按聚落，不排名、不设目标。**

> **v0.5 解决的四件事**
> 1. `ugb[]` 单数组 → `settlements[].ugb[]`，每个 patch 带 `settlementId`；
> 2. 全局 `SEED` → 每聚落 `settlement.seed`；旧全局 seed 作为首聚落 seed；
> 3. “新片必须 connected” → 同聚落扩片仍严；**新城成立例外**（显式 seed、首片 2km、可先建后接路）；
> 4. `road.connected` 全局 → 每聚落 `connectedLocalTo`；跨聚落 `interConnected` 单独记，不阻塞建城。
> 历史：v0.4 P1 收口；v0.3 QA P0；v0.2 契约修订；旧摘要不再堆在顶部，见 FEEDBACK。

---

## 0. 先看结论

| 项 | 结论 |
|---|---|
| 硬约束 | **4 条**（H1–H4）：物理可建、贴路、不跳点、增长边界 |
| 软约束 | **10 条**（S1–S10）：地形、可达性、路径依赖、局部生长、用途相容、服务容量、道路容量、财政、形态、规模 |
| 地形 | **S1 专条**：坡度/高程/水距/洪泛/地表（湿地）→ 可建/密度/地价/生长，完整矩阵见 §5.1 |
| 优先级 | 物理/合法 > 路网/邻接/边界 > 地形/可达性/地价 > 服务/容量/生长/财政 > 形态/多样性/规模 |
| 失败条件 | **无**。赤字、拥堵、低服务、低地价都只是数据 |
| 硬解锁 | **无**。不会出现“必须先有医院才能建高层” |
| 聚落 | 200km 内可多座；每座自己的 seed/UGB/stats；新城先建后接路；D2 MVP 单聚落 |
| 代码 | 本文件不写；实现按 §8 拆给 C/D |

---

## 1. 定位

### 1.1 规则要解决什么

完全自由会“乱画”，典型四种：

1. **跳点开发**：城市还没连过去，先在山那边刷一片住宅。
2. **空城大医院**：小城放大医院，没人用，维护照付。
3. **工业贴住宅**：污染不处理，住宅地价被拖垮。
4. **市中心全低密**：路网可达性最高，却全刷 1 级住宅，密度上不去。

规则不是为了“管住玩家”，是让每个位置**有代价、有理由**，城市看起来像长出来的。

> 注意：**“新建聚落”是显式行为，不算跳点**；跳点指同一聚落内越过已有城市/道路去开片。

### 1.2 五条设计原则

1. **硬约束少而硬**：只挡物理/合法，4 条，不轻易加。
2. **软约束多而软**：只改数据，不挡操作；玩家可以明知不划算还建。
3. **地形是第一输入**：坡度/高程/水距/洪泛/地表决定可建、密度、地价、生长方向，不是背景图。
4. **玩家画骨架，系统长细节**：玩家画整地/道路/用地/设施，系统只做数据与局部生长，不替玩家铺城。
5. **数据是镜子，不是考官**：不设目标/进度/评分/下一级/奖励，不 Game Over。

### 1.3 明确不做

- 不做任务、胜负、评分、通关、强制目标、进度条、成就；
- 不做硬解锁（“先有 A 才能建 B”）；
- 不自动生成整城，不自动铺满全图；
- 不复制真实城市的路网、地名、地标；
- 不做完整 UrbanSim，不做逐 agent 城市；
- 不做 3D/2.5D，不做 Python 拼图当验收图；
- 本文不碰 `world.js`/`world.html`/`world.css`，不登记 HANDOFF 锁，不做 Git。

---

## 2. 术语与尺度

| 术语 | 定义 |
|---|---|
| **世界** | 200×200km，可玩；40×40 个 5km 块；规则在聚落内按 5km 精度执行 |
| **5km 主设计尺度** | 每个聚落的主设计精度；不表示“全图只有一座城”或“聚落只能 5km” |
| **聚落 settlement** | 一座城：`id/seed/ugb[]/stats`；有本聚落 seed 和本地路网；200km 内可多座 |
| **120m 格** | 用地/地价/人口/服务/地形的最小数据格；键 `"i,j"`，中心 `(i+0.5)×120` |
| **60m 格** | 道路/整地笔刷/吸附的几何格；只用于几何，不用于地块统计 |
| **整地** | 玩家把自然地表变成可建设地；白/浅暖色，不是默认色 |
| **用地** | `res` 住宅 / `com` 商业 / `ind` 工业 / `park` 绿地 / `mixed` 混合 |
| **设施** | `school` 学校 / `hospital` 医院 / `park` 公园（后续 `metro` 站点） |
| **街区** | 道路围合的地块群，用于形态/多样性；不是行政单元 |
| **贴路** | 120m 格中心到最近可通行道路中心线 **≤90m**；设施入口 **≤60m**；所贴道路的 `connectedLocalTo` 必须含本格 `settlementId` |
| **邻接** | 120m 格与**本聚落**已有整地/建成格 **8 邻域相邻（含对角；格中心距 ≤约 170m）**，或到本聚落 `connectedLocalTo` 道路 **≤90m** |
| **种子** | 每聚落自己的 `settlement.seed:{x,y,source}`；旧全局 seed 迁为首聚落 seed；与地形 `worldSeed` 区分 |
| **UGB** | 每聚落自己的 patch 集合：patch 带 `settlementId`；首片 2km；同聚落接壤/重叠合并；**跨聚落默认不合并**；只由玩家编辑显式扩界，**模拟 tick 永不扩界** |
| **connectedLocal / interConnected** | `connectedLocal` = 接到**本聚落 seed** 的本地路网；`interConnected` = 跨聚落连接；后者不替代前者 |
| **可建** | `terrain.buildable=1`；水域/陡坡/极高/预设禁建/湿地（暂定）为 0 |
| **tick** | **1 游戏月**；墙钟 0.5–2s 调度一次（D3）；与渲染 60FPS 解耦 |

数据口径：

- **坡度采样统一 120m 因子网格**（B8）：`slope` 用**比值**，`0.14` 就是 14%；采样用 120m 中心差分/DEM 梯度。`DEV_REQUIREMENTS.md` §6 与 `KEEP.md` 现写 100m，是旧口径，B8 落地前由总揽同步（本文以 120m 为准，见 §7.5/§12）。
- 道路桥标记按**段**：`road.bridgeSegments[]`（长度 = `pts.length−1`）；现有代码 `roads[].br` 迁移到此名，兼容读旧 `br`。
- `landValue` 0–100 整数；
- `level` 0–3（0 未建，1 低层，2 中层，3 高层）；
- `coverage`/`demand`/`congestion`/`pollution`/`floodRisk`/`diversity` 均为 0–1；
- 坐标用世界米，不用 5km 画布坐标；
- 规则在**每个聚落**按 5km 精度跑；50/200km 读同一份 `terrainAt`，不按缩放重新生成。

> 5km 块是“设计范围”，UGB 是“城市生长范围”，两者不是一回事。

---

## 3. 规则总表

| ID | 规则 | 类型 | 优先级 | 实现层 | 一句话 |
|---|---|---|---|---|---|
| **H1** | 物理可建 | 硬 | 1 | B8 / C9 / C4（C11 已交付基础） | 水、陡坡、极高、湿地不能直接建；道路可桥/隧 |
| **H2** | 贴路 | 硬 | 2 | C7 / C4 / C9（本聚落 connectedLocal） | 用地/设施必须接本聚落的连通路 |
| **H3** | 不跳点 | 硬 | 2 | C7 / C9b / D6 | 同聚落不跳点；新城成立是显式例外 |
| **H4** | 增长边界 | 硬 | 2 | C9b / E8（拟新增）/ D6 | 系统不在任何聚落 UGB 外自己长 |
| **S1** | 地形四因子 | 软 | 3 | B8 / C9 / D2 / D6 | 坡/高程/水距/洪泛 → 密度/地价/生长 |
| **S2** | 可达性 → 地价 | 软 | 3 | D2 / D5 | 路越通，地价/密度/商业越高 |
| **S3** | 路径依赖 | 软 | 3 | D2 / D6 | 早修的路/桥长期影响地价 |
| **S4** | 局部生长 | 软 | 4 | D6 | 先填空地，再从边上长，不随机撒色 |
| **S5** | 用途相容性 | 软 | 4 | D5 | 工业贴住宅掉价，公园/学校抬价 |
| **S6** | 服务覆盖/容量 | 软 | 4 | C4 / D5 | 空城大医院没人用，但不失败 |
| **S7** | 道路容量/拥堵 | 软 | 4 | D5 / D2 | 高密压支路会堵，不拦你建 |
| **S8** | 财政/维护 | 软 | 4 | D5 / E7 | 赤字是数据，不是失败 |
| **S9** | 形态/多样性 | 软 | 5 | C9 / E7 / D5 | 短街区、混合用途、中心密边缘疏 |
| **S10** | 规模/等级 | 软 | 5 | D4 / D5 / E7 | 规模非线性；等级只描述现状 |

优先级说明：1 物理/合法；2 路网/邻接/边界；3 地形/可达性/地价；4 服务/容量/生长/财政；5 形态/多样性/规模。数字越小越先判。

---

## 4. 硬约束（H1–H4）

> 硬约束 = 操作被拒绝或系统生长权重为 0。只保留 4 条，避免“什么都不让建”。

### H1 物理可建

- **类型**：硬
- **规则**
  1. `terrain.buildable=0` 的格不能整地、不能刷用地、不能放设施。`buildable=0` 包括：水域（水系遮罩）、预设禁建地、坡度 >14%（120m 因子网格）、高程 >700m（暂定，B8 拍板）、**湿地**（`landcover=wetland`，不可直接整地、可排水；**B8 landcover 已 descope，当前不启用，后续任务补**）。
  2. 整地只能在平坦陆地：`canPrep` 需 `buildable=1`，且 **120m 因子网格中心差分坡度 ≤14%**（统一 120m 口径，见 §2/§7.5）。
  3. **道路例外**：道路可跨水成桥、可穿山/盘山/高架，不因水或坡度被硬拒；桥/隧道口要落在道路或可建地上，不能悬空。
  4. 整地被拒时给红边/提示，不是“先建后拆”。
- **理论**：SLEUTH 的 slope/excluded 层（Clarke et al. 1997）；`DEV_REQUIREMENTS.md` §6；B8 §2.2。
- **玩家效果**：江、山、陡坡是城市骨架；过江要桥，上山要盘山/隧道；坡地只能整出小块台地。
- **数据字段**：`terrain.{buildable,slope,elev,waterDist,landcover}`、`prep[]`、`roads[].bridgeSegments`、`land.use`（水域本体用 `waterDist=0`/`buildable=0` 表示）。
- **实现层**：B8 提供 `terrainAt`（slope/elev/landcover/buildable）；C11 已交付 `canPrep`（水域/预设/坡 14%/高程≥1）与 `canBuild`（水域/预设/高程，不含坡度/湿地门槛）；C9 刷用地前校验、C4 设施校验，二者补 `terrain.buildable` 门槛（P1）。
- **验收**：水域/陡坡（14% 临界）/极高整地拒绝；湿地门槛标 **descope**（B8 landcover 未交付，不阻塞 D2）；同一处道路可跨水且对应段 `bridgeSegments=true`；`buildable=0` 上不存在 `prep`/`use`；截图红边。

### H2 贴路

- **类型**：硬
- **规则**
  1. 用地格中心到最近可通行道路中心线 **≤90m**；设施入口 **≤60m**。
  2. 所贴道路的 `connectedLocalTo` 必须包含本格 `settlementId`；孤路不算；断头路若是本聚落连通网络的一部分，可以贴，但可达性低（S2），不额外硬拒。
  3. 桥面/隧道口按道路算；水面上的“路”只在对应段 `bridgeSegments[段]=true` 时有效。
  4. 整地本身不要求贴路（可以先把地整好），但**刷用地/放设施必须贴路**。
  5. **连通按聚落**：第一条路从本聚落 seed/首片起笔记 `connectedLocalTo=[sid]`；跨聚落道路另记 `interConnected`，不替代本聚落内部连通。
  6. 兼容：`road.connected` 只作为“任一本地连通”的只读别名；H2 以 `connectedLocalTo` 为准。
- **理论**：Alonso 1964（可达性）；Hillier & Hanson 1984（街道网络）；制度边界（Q11=B）。
- **玩家效果**：先修本聚落的路，再刷用地；不能拿别聚落的路满足本地贴路；新城先修内部路，跨城连接后接。
- **数据字段**：`accessibility.roadDist`、`road.connectedLocalTo`、`road.settlementId`、`road.interConnected`、`roadNetwork.localComponents`。
- **实现层**：C7 路网图/每聚落局部连通 + 90m 贴路；C4 设施入口；C9 刷用地前校验（P1）。
- **验收**：本聚落 `connectedLocalTo` 90m 内收/外拒；别聚落路不满足；孤路拒；桥面段收。

### H3 不跳点（同聚落严，新城例外）

- **类型**：硬
- **规则**
  1. **同聚落扩片/扩界**：新整地/新用地格与操作开始前已有整地/建成格 **8 邻域相邻（含对角）**，或距本聚落 `connectedLocalTo` 道路中心线 **≤90m**；同一操作内新增格不能互为邻接依据（操作前快照）；单次扩展 ≤120m。
  2. **首片启动例外（每聚落各一次）**：首块整地/首个设施/首条路从本聚落 seed/首片 **2km** 内起笔，免 H3.1 邻接；首条路记 `connectedLocalTo=[sid]`；首块整地/用地仍须在首片 2km 内。
  3. **新城成立（Q11=B）**：玩家显式选择可建 seed，新建聚落；新城首片免“必须接已有网络”，但必须 **H1 + seed 2km**；不要求先有跨聚落道路；系统不自动建城/不自动扩界。
  4. **同聚落新片**：首片之外的新 UGB 片仍须由本聚落 `connectedLocalTo` 道路接到本聚落网络；无本聚落连通路 → 拒绝；不能拿别聚落的 connected 路当本聚落内部连通。
  5. **跨聚落连接**：道路可连接两聚落，记 `interConnected`；它不改变各聚落内部 `connectedLocalTo`，不替代 H3.1/H3.4 的本聚落连通，也不产生 UGB。
  6. 孤路不算；跳点硬拒；满足硬条件后优先可建/低坡/非洪泛/可达。
- **理论**：CA 邻域/路径依赖/制度边界（Clarke 1997；Arthur 1989；Batty 2005）。
- **玩家效果**：同一座城里不能跳点；想开发远处先修本聚落的路；想另起一座城，用“新建聚落”显式选 seed，先建后接路；不能拿邻城的路绕过本地邻接。
- **数据字段**：`settlementId`、`seedDist`、`adjacentBuilt`、`road.connectedLocalTo`、`road.interConnected`、`insideUGB`。
- **实现层**：C7 每聚落局部连通 + 邻接判定；C9b 多聚落/UGB 开片/合并；D6 每聚落生长（P3）。C11 已 done，不负责跳点硬拒。
- **验收**：新城无跨聚落路可成立；同聚落无本地连通路开新片拒；8 邻域（含对角）收；2km 首片；别聚落 connected 路不作本地数；旧档迁移。

### H4 城市增长边界（每聚落一套 UGB）

- **类型**：硬
- **规则**
  1. UGB = `settlement.ugb[]`，每个 patch 必带 `settlementId`；每个聚落有自己的 patch 集合；首片由本聚落首次整地/用地/设施建立，必须在本聚落 seed **2km** 内；只由玩家编辑显式扩界，**模拟 tick 永不扩界**。
  2. 系统生长（D6）只在**本聚落 UGB 并集**内、已整地、可建、贴本聚落路的空格发生；UGB 外 `growthWeight=0`；跨聚落连接不产生生长。
  3. **扩界方式**：成功操作覆盖的 120m 格并集外扩 **120m** 并入本聚落 UGB；**同聚落** patch 接壤/重叠合并；**跨聚落默认不合并**，只有玩家显式“合并聚落”才合并 UGB/stats；单次扩展 ≤120m。
  4. **新城成立**：见 H3.3；新城首片免接已有网络，但 H1 + 2km 仍硬；新城内部 H2 仍要本聚落路。
  5. 道路/桥/隧道/跨聚落 connector 可以画出 UGB，但道路本身不扩界、不产生生长；跨聚落 connector 不改变各聚落 UGB。
  6. 统计按聚落；全图汇总只做总数/最大聚落，不排名、不做全球等级。
  7. **跨聚落 patch 重叠**：默认拒绝开片并提示“先显式合并聚落”；同一 120m 格不得同时属于两个聚落；显式合并后才归一个。
- **理论**：SLEUTH urban extent（Clarke 1997）；制度边界（Q11=B）；CAS（Batty 2005）。
- **玩家效果**：每座城有自己的边界；系统不在任何城的边界外偷偷长；想扩，先整地/修本城的路；跨城连接不会把两座城合并。
- **数据字段**：`settlements[]`、`settlement.ugb[]`（patch：`id/settlementId/cells/seedDist/connectedLocal/interConnected/createdAt`）、`insideUGB`（按本聚落）、`growthWeight`。
- **实现层**：C9b 多聚落 UGB（开片/扩片/合并/迁移）；C7 每聚落本地连通；E8（拟新增）多聚落 UGB/连通显示；D6 按聚落生长（P3）；F1A 存档。
- **验收**：新城无跨聚落路可成立；同聚落无本地路开新片拒；两城各自生长；跨聚落 connector 不自动合并；显式合并才合并；旧档迁移。

---

## 5. 软约束（S1–S10）

> 软约束 = 不挡操作，只改数据。玩家可以违反，后果体现在密度/地价/生长/服务/拥堵/财政上，不失败。

### 5.1 S1 地形四因子：坡度 / 高程 / 水距 / 洪泛

- **类型**：软（`buildable=0` 的硬门槛由 H1 执行）
- **规则**：地形不是背景，是**密度上限、地价、生长权重、用途倾向**的输入。谷地/平原密，山地疏；水岸溢价；山脊低密/景观但不额外加地价；洪泛区住宅折减、公园/蓄水优先；坡地整地/维护更贵；湿地只进 H1 整地门槛。
- **理论**：SLEUTH slope/excluded（Clarke et al. 1997）；竞租的地形折减（Alonso 1964）；B8 地形影响层；Batty 2005。
- **玩家效果**：同一条路、同样的服务，平地长成密网格，坡地长成低密台地，江边长成线性高值街区，洪泛区留公园/低密——数据不同，但都能建。
- **数据字段**：`terrain.{elev,slope,waterDist,floodRisk,landcover,scenic}`、`terrainCap`、`terrainValue`、`terrainGrowth`。
- **实现层**：B8 `terrainAt`（120m 因子网格）；C9 密度/形态；D2 地价；D6 生长。
- **验收**：平地/坡地/水岸/洪泛四组固定夹具的单调断言；山脊 vs 同高程非山脊不高于平地地价；5km 三地形截图；200km 与 5km 同点 `terrainAt` 一致。

#### 地形矩阵（核心）

> 密度上限是相对值（1.00 = 平地基准），不是绝对层数；地价系数是乘数；生长权重是相对值。`buildable=0` 的格全部为 0，由 H1 拒。

| 因子 | 分档 | 可建（硬/软） | 密度上限 | 地价系数 | 生长权重 | 说明 |
|---|---|---|---|---|---|---|
| **坡度** `slope` | 0–2% | 可建 | 1.00 | 1.00 | 1.00 | 最省整地/道路成本 |
| | 2–5% | 可建 | 0.85 | 0.95 | 0.85 | 缓坡，仍可密 |
| | 5–8% | 可建（成本 +30%） | 0.65 | 0.85 | 0.55 | 台地/梯田式 |
| | 8–14% | 可建（成本 +80%） | 0.40 | 0.70 | 0.25 | 低密、小街区 |
| | >14% | **硬拒（H1）** | 0 | — | 0 | 整地/用地/设施都不行；道路可过 |
| **高程** `elev` | 1–50m | 可建 | 1.00 | 1.00 | 1.00 | 河谷/低地，注意洪泛 |
| | 50–200m | 可建 | 0.95 | 1.00 | 0.95 | 平原/台地，主力可建区 |
| | 200–400m | 可建 | 0.75 | 0.90 | 0.65 | 丘陵，低密、盘山路 |
| | 400–700m | 可建（成本 +50%） | 0.50 | 0.80 | 0.35 | 山地，稀疏/景观 |
| | >700m | **硬拒（H1，暂定）** | 0 | — | 0 | 极高，不建 |
| **水距** `waterDist` | 水域 | **硬拒（H1）** | 0 | — | 0 | 只能桥/隧道跨过 |
| | 0–30m | 可建（防洪退让，成本 +20%） | 0.60 | 0.85 | 0.50 | 近岸风险带，公园/步道优先 |
| | 30–150m | 可建 | 1.00 | 1.20 | 1.00 | 滨水溢价带，中高密 |
| | 150–500m | 可建 | 0.95 | 1.00 | 0.90 | 近水，宜居 |
| | 500–1500m | 可建 | 0.90 | 0.90 | 0.80 | 一般城区 |
| | >1500m | 可建 | 0.90 | 0.85 | 0.75 | 内陆，无滨水溢价 |
| **洪泛** `floodRisk` | 0–0.2 | 可建 | 1.00 | 1.00 | 1.00 | 低风险 |
| | 0.2–0.5 | 可建 | 0.85 | 0.85 | 0.70 | 中风险，住宅折减 |
| | 0.5–0.8 | 可建（提示） | 0.65 | 0.70 | 0.35 | 高风险，公园/蓄水优先 |
| | 0.8–1.0 | 可建（强提示） | 0.40 | 0.52 | 0.15 | 极高风险，默认不建议住宅 |

补充：

- `terrainCap = min(坡度上限, 高程上限, 水距上限, 洪泛上限)`；`terrainValue = 坡度系数 × 高程系数 × 水距系数`；`terrainGrowth = 坡度权重 × 高程权重 × 水距权重 × 洪泛权重`。
- `floodF`：住宅 `1 − 0.6×floodRisk`，其他用途 `1 − 0.3×floodRisk`；矩阵里的洪泛地价系数是住宅的档位代表值，非住宅约 0.94/0.85/0.76/0.70。
- `scenic`（山脊/观景水岸，非洪泛带）：只加 **密度上限 ×0.8、生长权重 ×0.7**；**不额外加地价**——山脊通常高高程、远离水，地价已被高程/水距系数折减，再加价会重复。若未来要景观溢价，必须显式加系数并在 §9 加“山脊 vs 同高程非山脊”对照断言。
- `landcover`（B8 第六因子）：湿地/水面等进 **H1 整地门槛与整地成本**（暂定：湿地不可直接整地、可排水，B8 定）；本矩阵密度/地价/生长暂不含 landcover，后续按 B8/TERRAIN_RULES 扩展。
- `levelCap = clamp(max(1, round(terrainCap × roadCap)), 0, 3)`（`terrainCap=0` 时取 0）；`roadCap`：支路 1 / 主街 2 / 大道 3 / 快速路 3。地形先设上限，道路再决定能到几层；任何可建地形至少能到 1 级。
- **地形对四件事的落点**：可建 → H1 + 矩阵“可建”列；密度 → `terrainCap`；地价 → `terrainValue × floodF`；生长 → `terrainGrowth`。四列都有值，不存在“地形只影响画面”。

### 5.2 S2 可达性 → 地价 → 密度/用途

- **类型**：软
- **规则**：可达性 = 路网整合度 + 选择度 + 道路等级/连通性。可达性越高，地价越高，商业需求和密度倾向越高；断头路、孤路、低等级路可达性低。
- **口径**：`access = 0.5×integration + 0.3×betweenness + 0.2×roadLevelScore`（0–1）。`roadLevelScore`：支路 0.25 / 主街 0.5 / 大道 0.8 / 快速路 1.0。中心/服务项 `centerService = 0.5×中心邻近 + 0.5×服务覆盖`。
- **理论**：Alonso 1964（竞租）；Hillier & Hanson 1984（space syntax）；Waddell 2002（选址）。
- **玩家效果**：一条大道穿过空地，沿线 300m 地价/商业需求上升；断头路尽头的价值明显低于穿行路。
- **数据字段**：`accessibility.{integration,betweenness,roadDist,roadLevel}`、`landValue`、`demand.com`、`levelCap`。
- **实现层**：D2 路网图/可达性；D5 地价/需求；C9 用它决定成片密度与用途倾向。
- **验收**：同地形下，修大道前后 300m 内地价上升；随距离单调衰减；穿行路 > 断头路。

### 5.3 S3 路径依赖

- **类型**：软
- **规则**：早期道路/桥/中心会影响后续地价；**D2 MVP 只做短期记忆**（最近 12 tick 的 A/V/growth 环形缓存），不做 10 年历史；长期路径依赖留 D5/D6 校准。已建用途不自动频繁切换。
- **口径**：`memory12` 是最近 12 tick 的环；`A_eff = 0.85×A + 0.15×mean12(A)`；D2 用 `A_eff` 参与地价/入住；`memory12` 运行态、不长期持久；F1 只存 `roads[].builtAt`/`land[].builtAt`，读档可重建空环。
- **理论**：Arthur 1989（路径依赖）；Batty 2005（历史与反馈）。
- **玩家效果**：先修的路短期影响仍在，但不会按“10 年半衰期”锁死；改路/拆路后 12 tick 左右回归新常态。
- **数据字段**：`memory12`（运行态）、`roads[].builtAt`（持久）、`land[].builtAt`（持久）、`road.{level,bridgeSegments}`、`use`、`age`。
- **实现层**：D2 短期 memory；D5/D6 长期历史/转换。
- **验收**：拆路当 tick 地价降幅 <50%；**12 tick 后接近新基线**；读档不要求恢复 12-tick 环，但 `builtAt` 不丢；不会瞬间重置。

### 5.4 S4 局部生长

- **类型**：软
- **规则**：只在 **UGB 内、已整地、贴路、可建** 的空格上长；先填充（infill）后扩边；每 tick 生长不超过已整地格的 **1%**；用途/等级由邻域、可达性、服务、地形、需求共同决定，不随机撒色。
- **口径**：`growthWeight = demand.use × accessWeight × serviceWeight × terrainGrowth × (1 − 0.5×congestion) × infillFactor`。`infillFactor`：周围 8 格 ≥5 格已建时 ×2.0；内部空置率 >30% 时边缘格 ×0.3。任何硬门槛失败 → 0。
- **理论**：SLEUTH/CA（Clarke et al. 1997）；Waddell 2002（开发商/选址）；Batty 2005（涌现）。
- **玩家效果**：城市从路边和已有边缘长，不会凭空出现；空地多时先填空地，不会先摊大饼。
- **数据字段**：`use`、`level`、`demand`、`growthWeight`、`insideUGB`（地块）/ `settlement.ugb`（聚落）、`prep`、`roadDist`、`road.connectedLocalTo`。
- **实现层**：D6 生长；D4 需求；C9 整地/街区。
- **验收**：20 tick 内无孤立生长；内部空地先被填；水/陡坡/无路/UGB 外均无生长；每 tick 生长量 ≤1%。

### 5.5 S5 用途相容性

- **类型**：软
- **规则**：工业对 300m 内住宅产生污染折减；公园/学校对周边产生正溢价；不禁止混放，只让数据变差。重污染贴住宅可以建，但住宅地价/需求下降。
- **口径**：`ind` 污染源强度按等级 0.25/0.45/0.65，300m 内衰减；住宅地价 `×(1 − 0.6×pollution)`，住宅需求 `×(1 − 0.5×pollution)`。公园 300m 内 amenity +0.1–0.3；学校 800m 内 amenity +0.1。商业对工业容忍度高于住宅；工业对工业有轻微集聚加成。
- **理论**：Alonso 1964（竞租分异）；Jacobs 1961（混合用途/多样性）；外部性。
- **玩家效果**：工业贴住宅，地价掉、住宅需求掉；公园/学校周边涨；混合用途有加成，但重污染混合不划算。
- **数据字段**：`pollution`、`amenity`、`use`、`landValue`、`demand.res`。
- **实现层**：D5 污染/amenity；C9 成片时可用作提示，但不硬拦。
- **验收**：工业 120m 外住宅地价低于无工业对照；公园 120m 内高于对照；操作不被拒绝。

### 5.6 S6 服务覆盖/容量

- **类型**：软
- **规则**：学校/医院按距离衰减覆盖（MVP 用 C4 欧氏半径；D5 再换路网距离），有容量；覆盖不足/容量过载影响等级成长和地价；空城大医院利用率低、维护照付，但**不失败**。
- **MVP 唯一口径（C4 现值；容量按 v223 对齐：学校 9000 / 医院 30000；旧档 1800/5000 由 `FACILITY_LEGACY_CAP` 迁移）**
  - 学校：半径 800m，容量 **9000** 需求单位（需求 = population）。〔v223 对齐；旧 1800 仅旧档迁移〕
  - 医院：半径 1500m，容量 **30000** 需求单位（需求 = population + 0.5×jobs）。〔v223 对齐；旧 5000 仅旧档迁移〕
  - 覆盖：`raw = max(0, 1 − d/r)`；多设施取 `max`；超容量覆盖 ×0.7。
  - 利用率：需求/容量；<0.4 记 `underused`；>0.9 记 `overcrowded`。
  - 公园（600m）/地铁（800m）MVP **descope**：公园归 S9/C4 后续，地铁归 C5；不进 D2 MVP 公式。
- **D5 统一目标（非 MVP）**：学校 600 学生、医院 200 床、0.6R 平台、`1−Π(1−ci)` 多设施合成；D5 再评估，不现在混用。
- **理论**：Waddell 2002；Bettencourt et al. 2007；GDD §6.4。
- **玩家效果**：服务覆盖高，地价/等级成长快；空城大医院利用率低、财政压力大；学校不够，覆盖低。系统不会禁止你建。
- **数据字段**：`service.{school,hospital,park,metro}`、`utilization`、`coverage`、`amenity`。
- **实现层**：C4 设施（半径/容量/接路）；D5 覆盖/利用率；E7 展示。
- **验收**：1 千人城市放 1 医院 → 利用率 <0.4（underused）；半径外覆盖 0；过载覆盖 ×0.7；无失败状态。

### 5.7 S7 道路容量/拥堵

- **类型**：软
- **规则**：不同等级道路容量不同；高密压在主街/支路上会拥堵；拥堵降低可达性/地价/生长，但**不禁止**。
- **口径（占位参数，D5 校准；不写进当前硬验收）**
  - 每 100m 路段容量（人当量/日，双向共享）：支路 80 / 主街 240 / 大道 640 / 快速路 1,600；与 §7.3 `road.capacity`（每 100m）同一口径。
  - 交通产生：住宅人口 ×0.7 + 就业 ×0.8（人当量/日），分配到 200m 内最近路段。
  - 拥堵 `c = min(1, 流量/容量)`；对地块取相邻路段最大值。
  - 影响：`access ×(1 − 0.5c)`；`landValue −10c`；`growthWeight ×(1 − 0.6c)`。
- **理论**：Hillier & Hanson 1984（网络流量）；Alonso 1964（可达性折减）；GDD §6.3（街道/大道容量差异）。
- **玩家效果**：高密贴支路会堵，地价/可达性掉；升级道路、加平行路、分散中心可缓解；不拦你建。
- **数据字段**：`capacity.{roadLevel,congestion}`、`traffic`、`accessibility`、`landValue`。
- **实现层**：D5 交通/拥堵；D2 可达性折减；D6 生长折减。
- **验收**：D5 校准后断言“支路边高密拥堵、地价低于同条件大道”；当前只验字段存在、方向（支路拥堵高于大道；拥堵↑→可达性/地价↓）、升级后下降、操作不被拒绝、无 fail。

### 5.8 S8 财政/维护

- **类型**：软
- **规则**：道路/设施有维护成本，人口/就业/地价有税收；财政是**数据**，不是失败；**不做硬解锁**。
- **口径**（相对单位，**占位参数**，D5 校准；单位与数值不能当已定断言）
  - 收入：人口 ×1.0 + 就业 ×1.5 + 地价/100 × 面积 ×0.5。
  - 支出：道路 km × 等级系数（支路 1 / 主街 2 / 大道 4 / 快速路 8）；设施维护（公园 0.5 / 学校 1 / 医院 3 / 地铁 5）；地形附加（坡度 >5% +30%，洪泛 >0.5 +20%）。
  - `balance = revenue − cost`，允许为负；`backlog` 只记录，不 Game Over。
  - 维护积压的轻微折减（覆盖 ×0.9、容量 ×0.95）作为第三批可选项，先只做数据。
- **理论**：Bettencourt et al. 2007（基础设施亚线性）；Batty 2005（反馈）；公共财政。
- **玩家效果**：路网太长、空城大医院 → 赤字；赤字只是报表，不拦建设、不结束游戏。
- **数据字段**：`fiscal.{revenue,cost,balance,backlog}`、`maintenance`。
- **实现层**：D5 财政；E7 报告（只显示现状，不显示“目标/盈亏评分”）。
- **验收**：D5 校准后断言“10km 支路 + 空城医院 → balance 为负”；当前只验 fiscal 字段齐全、允许负值、仍可继续建、无 fail 标志。

### 5.9 S9 形态/多样性

- **类型**：软
- **规则**：街区 100–300m、中心密边缘疏（2.5–4:1）、混合用途（Jacobs）、地形决定形态；这些是**设计质量指标**，不是评分/目标/任务。
- **口径**
  - 街区最长边：100–300m 为佳；300–500m 适合工业/郊区；>500m 记 `longBlock`（步行/多样性折减）；<80m 老城肌理可以，但工程效率低。
  - 密度梯度：中心 500m 环与边缘 500m 环的密度比 2.5–4:1 为参考，不强制。
  - 混合用途：300m 步行范围 ≥2 种主用途（res/com/park）；`diversity` 0–1，由用途熵、街区长度、密度共同构成；年代/老城肌理（第 4 生成器）后续可选。
  - 地形形态：谷地/平原 → 网格、高密；丘陵/山地 → 等高线/台地、小街区、低密；水岸 → 线性 + 公园边；湿地/洪泛 → 公园/蓄水、低密；山脊 → 景观低密。
  - `diversity` 对地价 +0–10、amenity 正向，但不做“评分”。
- **理论**：Jacobs 1961（四生成器）；Burgess 1925 / Hoyt 1939 / Harris & Ullman 1945（形态原型）；`ROAD_SCALE_DENSITY.md`（街区/密度）。
- **玩家效果**：长街区、全单一用途、全图同密 → 多样性指标低、地价/步行便利略低；仍可建。地形会自然把城市分成不同形态。
- **数据字段**：`form.{blockLength,diversity,densityGradient}`、`use` 混合、`amenity`。
- **实现层**：C9 成片/街区；D5 amenity；E7 描述性展示。
- **验收**：500m 街区 vs 200m 街区，diversity 更低；样例城市中心:边缘密度比 2.5–4:1；无评分 UI。

### 5.10 S10 规模/等级

- **类型**：软
- **规则**：人口/就业/基础设施按非线性曲线；城市等级只是**描述现状**，不显示目标/下一级/还差多少/奖励。
- **口径**
  - 就业随人口略超线性：规模翻倍，就业 ×2.05–2.2（指数 1.05–1.12）。
  - 基础设施人均略亚线性：规模翻倍，人均道路 km ×0.90–0.93（指数 0.85–0.90，约降 5–10%）。
  - 地价分布随规模变宽（高值更高、低值仍在）；服务容量阈值按人口非线性。
  - 等级沿用现有描述性六档（空地/聚落/村镇/小城/城市/大都市），阈值是描述口径，不是任务。
- **理论**：Bettencourt et al. 2007（规模法则）；Burgess/Hoyt/Harris & Ullman（规模与形态）。
- **玩家效果**：城市越大，就业/地价分布越不均，服务门槛越高；没有“升级任务/奖励”。
- **数据字段**：`population`、`jobs`、`avgLandValue`、`tier`、`scaling`。
- **实现层**：D4/D5 曲线；E7 描述性等级。
- **验收**：10k vs 20k 人口城市，就业比 2.05–2.2；人均道路下降 5–10%；HUD 无目标/进度/下一级。

---

## 6. 优先级与冲突处理

### 6.1 每 tick 的判定顺序

1. **H1 物理可建**：`buildable=0` → 直接拒绝/权重 0。
2. **H2 贴路**：不贴路 → 拒绝/权重 0。
3. **H3 不跳点**：不邻接 → 拒绝/权重 0。
4. **H4 UGB**：UGB 外 → 生长权重 0（玩家编辑先扩片/开片，系统不扩界）。
5. **S1 地形**：算 `terrainCap/terrainValue/terrainGrowth`，设密度上限。
6. **S2/S3 可达性/记忆**：算 `access`、`landValue`、需求。
7. **S5/S6/S7 相容/服务/拥堵**：加污染/amenity/覆盖/拥堵修正。
8. **S4 生长**：在合格格里按权重选，先 infill 后边缘。
9. **S8/S9/S10 财政/形态/规模**：只更新数据/描述，不反向改硬约束。

### 6.2 冲突处理

| 冲突 | 处理 |
|---|---|
| 陡坡 + 高可达性 | 地形先设上限：可建但低密（`levelCap` 低）；地价可以中高，但不允许高密 |
| 滨水 + 洪泛 | 先算滨水溢价（水距），再乘洪泛折减（`floodF`）；净值为准，不做“二选一” |
| 高密 + 支路 | 不禁止；拥堵折减可达性/地价/生长；玩家可升级道路或降密 |
| 服务不足 + 高需求 | 需求高但等级成长慢；不硬锁、不拒绝建设 |
| 同聚落新片 + 无本地连通 | 拒（H3.4）；必须接本聚落 `connectedLocalTo` 路 |
| 新城 + 无跨聚落路 | 允许（H3.3）；内部 H2 仍要本聚落内部路 |
| 跨聚落 connector + 本地连通 | `interConnected` 只记连接，不替代本聚落 `connectedLocalTo` |
| 跨聚落 UGB 接壤 | 默认不合并；只有显式“合并聚落”才合并 UGB/stats |
| UGB 外 + 已整地 | 按本聚落；仅 debug/未来缩界可构造；生长权重 0，玩家显式扩界/开片后才长 |
| 旧档 + 无 settlements | 迁为 s1；旧全局 seed 作 s1.seed；不追溯惩罚 |
| 工业 + 住宅 | 不禁止；污染折减住宅地价/需求；玩家可保留 |
| 财政赤字 + 继续建设 | 不拦；只更新报表；不做失败/解锁 |
| 两条软规则给出不同密度 | 取**更保守的密度上限**（min），地价按固定顺序合成 |
| 玩家手刷等级 > `levelCap` | 允许；数据按实际等级算，拥堵/地价变差；系统生长不超 `levelCap` |

### 6.3 数值合成规则

- **先门槛，后数值**：H1–H4 是 0/1；S1–S10 只作用于门槛内的格。
- **上限取 min**：`terrainCap`、`roadCap` → `levelCap`；服务/可达性只影响目标等级与生长权重，不做硬上限（避免变成硬解锁）。
- **地价顺序固定**：
  `landValue = clamp(0, 100, (20 + 30×access + 20×centerService) × slopeF × elevF × waterF × floodF × (1 − 0.6×pollution) − 10×congestion + 10×diversity)`
  其中 `access/centerService/pollution/congestion/diversity` 均为 0–1；`floodF` 见 S1。
- **生长权重相乘**：`demand × accessWeight × serviceWeight × terrainGrowth × (1−0.5c) × infillFactor`；任一硬门槛失败 = 0。
- **取整**：`landValue` 整数 0–100；覆盖/需求/拥堵保留 2 位小数；`level` 0–3 整数。
- **不做负反馈自杀**：拥堵/污染/赤字只折减，不触发拆除、不触发失败、不自动降级；玩家自己决定改不改。

---

## 7. 数据契约

> 字段名以本文件为准；现有代码的 `type` 迁移到 `use`（C9）。派生字段不写进存档，读档后重算。

### 7.1 地块（120m 格）

```js
{
  id: "12,7",                 // 120m 格 i,j
  settlementId: "s1",         // 所属聚落；由本聚落 UGB 派生
  x: 1500, y: 900,            // 世界米，格中心
  cell: 120,
  use: "res",                 // null | res | com | ind | park | mixed
  level: 1,                   // 0..3，现状等级
  levelCap: 2,                // 地形×道路推得，系统生长上限；玩家手刷可超过
  landValue: 42,              // 0..100
  memory12: 0.55,             // 最近 12 tick A 均；运行态
  capacityPop: 480,           // 容量（C9 280/480/1150）；不是实际人口
  capacityJobs: 0,            // 容量（C9 120/300/900）
  population: 230,            // 实际 = capacityPop × occupancy
  jobs: 0,                    // 实际
  service: {                  // 0..1 覆盖
    school: 0.8, park: 0.4, hospital: 0.2, metro: 0
  },
  accessibility: {            // 0..1 / 米
    integration: 0.62, betweenness: 0.31, // 短期 memory12 在格顶层（S3）
    roadDist: 48, roadLevel: "street"
  },
  demand: { res: 0.7, com: 0.3, ind: 0.1 },   // 0..1
  terrain: {                  // B8 terrainAt 快照
    elev: 32, slope: 0.03, waterDist: 180,
    floodRisk: 0.12, landcover: "grass", buildable: 1, scenic: 1
  },
  capacity: {                 // 道路容量
    roadLevel: "street", congestion: 0.35
  },
  pollution: 0.05,            // 0..1
  amenity: 0.22,              // 0..1
  form: { blockLength: 180, diversity: 0.55 }, // 0..1 / 米
  insideUGB: true,            // 是否在本聚落 UGB 内（派生）
  age: 12                     // 游戏年，可选
}
```

约定：

- `capacityPop`：住宅 level 1/2/3 = **280/480/1150 容量人/格**（C9/D2）；`capacityJobs`：商业 **120/300/900 容量岗位/格**；`population = capacityPop × occupancy`，`jobs` 同理。115/230/400、100/200/350 是旧示例，**废弃**。
- `jobs`：实际岗位；容量见 `capacityJobs`；商业 level 1/2/3 容量 120/300/900；工业另计。
- `use="park"` 同时提供 `amenity`；点状公园用 `facility.type="park"`，两者不重复计覆盖。
- `level` 是现状，`levelCap` 是系统生长上限；玩家手刷可以超过 `levelCap`，但拥堵/地价/服务数据会变差（软约束允许违反）。
- 首片编辑时 `settlementId` 由当前聚落/seed 分配；之后由本聚落 UGB 并集派生。同一 120m 格不得属于两个聚落；跨聚落重叠默认拒绝。

### 7.2 世界 / 聚落

```js
world = {
  worldSeed: 123456,          // 地形/世界随机；不是城市 seed
  time: { year: 1, month: 3 },
  settlements: [ settlement, ... ],
  worldStats: {
    population, jobs, settlementCount, activeSettlements,
    largestSettlement: "s1",  // 仅描述；不排名
    staleSettlements: ["s2"]
  }
}

settlement = {
  id: "s1",
  seed: { x: 2500, y: 2500, source: "preset" }, // preset | generated | save
  name: null,
  ugb: [ patch, ... ],        // 每 patch 见 §7.3；带 settlementId
  active: true, visible: true,
  stats: { /* SIM_MODEL §3.2 唯一 schema；F1A 只存 statsRef，pre-D2 用 Σ ugbPiece.stats */ }
  // tier/roadKm 是 E/C 展示口径，不塞进 D2 stats
}
```

约定：

- `settlements[]` 是顶层；`stats` schema 以 SIM_MODEL §3.2 为唯一来源，D0b 不复制；旧“单城市”字段迁入该 schema。
- `seed` 是**聚落 seed**；`worldSeed` 是地形/世界随机。旧全局 seed 迁为 `s1.seed`。
- `ugb` 嵌在 settlement 内；flat `ugb[]` 只可作派生索引，不是持久真源。
- `tier` 按聚落；全图没有全球等级；`worldStats.largestSettlement` 仅用于显示，不排名、不做排行榜。
- 跨聚落合并是**显式操作**：保留玩家选择的目标 settlement id，合并 UGB/stats；源 settlement 移除；不自动合并。
- `roadKm = {city, region, total}` 按聚落统计；`city` = 本聚落 UGB 并集内，`region` = 本聚落规划/区域路，`total` 用于维护费；跨聚落 connector 按中点归属/拆分，避免双计。
- `fiscal` 按聚落；全图只是汇总。

### 7.3 道路 / 设施 / UGB

```js
road = {
  id: "r12",
  level: "lane",              // lane | street | avenue | express
  pts: [{ x: 1200, y: 900 }], // 世界米折线
  bridgeSegments: [false],    // 每段桥/隧/高架；长度 = pts.length−1；兼容旧 br
  settlementId: "s1",         // 归属聚落；跨聚落 connector 可为 null
  connectedLocalTo: ["s1"],   // 本聚落局部连通；connector 可 ["s1","s2"]
  interConnected: false,      // 跨聚落连接；不替代 connectedLocalTo
  componentId: "c0",          // 全局几何分量
  localComponentId: "s1:c0",  // 每聚落局部连通分量
  capacity: 80,               // 人当量/日/100m；不是整条路容量
  builtAt: { year: 1, month: 3 }, // 持久：S3 记忆/路径依赖
  traffic: 0, congestion: 0   // 派生
}

roadNetwork = {              // 派生，不存档；C7 提供
  nodes: [{ id: "n1", x: 1200, y: 900, roads: ["r12"] }],
  segments: [{ id: "s1", roadId: "r12", i: 0, from: "n1", to: "n2", level: "lane", length: 100, capacity: 80, connectedLocalTo: ["s1"] }],
  localComponents: [{ settlementId: "s1", id: "s1:c0", roads: ["r12"], connectedToSeed: true }]
}

facility = {
  id: "f3",
  type: "school",             // school | hospital | park | metro（C5 后）
  x: 1400, y: 1000,
  radius: 800,                // 米
  capacity: 9000,             // C4 学校需求单位（医院 30000；v223 对齐；旧档 1800/5000 迁移）
  utilization: 0.7            // 派生 0..1
}

ugbPatch = {
  id: "u1",
  settlementId: "s1",         // 必填；patch 归属
  cells: ["20,20"],           // 120m 格并集；边界由格边生成
  seedDist: 0,                // 到本聚落 seed 的距离
  connectedLocal: true,       // 本聚落首片/扩片= true；同聚落新片必须 true
  interConnected: false,      // 跨聚落连接；不改变 connectedLocal
  source: "prep",             // seed | prep | use | facility
  createdAt: 0                // epoch ms；与 F1A 统一
}
```

约定：

- `road.connectedLocalTo` 是 H2/H3 的权威字段；`road.connected` 只作为 `connectedLocalTo.length>0` 的兼容别名。
- `interConnected=true` 不把别聚落的路变成“本聚落内部连通”；H2/H3.4 仍按本聚落 `connectedLocalTo`。
- `settlementId` 归属：普通路 = 所属聚落；跨聚落 connector = `null`，`connectedLocalTo` 可含两端聚落，`interConnected=true`。
- `ugbPatch.settlementId` 必填；同聚落 patch 可合并；跨聚落默认不合并，只有显式合并聚落才合并。
- `ugbPatch.connectedLocal`：首片/根片为 true（新城首片例外，不要求路）；同聚落新片必须由本聚落 `connectedLocalTo` 道路接入才 true；跨聚落 connector 不改变它。
- `ugbPatch.interConnected`：与另一聚落 patch 接壤/重叠时只记关系，不合并；同一 120m 格不得双属。
- `seedDist` 相对本聚落 seed；`insideUGB` 按本聚落 patch 并集派生。
- `worldStats` 只做求和/数量/最大聚落，不排名、不做全球等级/目标。

### 7.4 持久 vs 派生

| 数据 | 是否持久 | 说明 |
|---|---|---|
| `prep[]`、`roads[]`、`metro[]`、`amenities[]` | **持久** | 玩家画的东西 |
| `roads[].bridgeSegments`、`roads[].builtAt` | **持久** | 桥段与建造时间；S3 记忆/路径依赖重算依据 |
| `land[].use`、`land[].level` | **持久** | 玩家刷的用途/等级 |
| `settlements[]`、`settlement.ugb[]`、`ugbPatch.settlementId` | **持久** | 多聚落、多片；开片/扩片/合并/显式合并 |
| `settlement.seed`、`worldSeed`、`time`、`schemaVersion` | **持久** | F1 负责版本/迁移；旧全局 seed 迁 s1.seed |
| `roads[].builtAt` / `land[].builtAt` | **持久** | S3 短期记忆锚点；D2 12-tick memory 运行态，不持久 |
| `memory12` | 派生/运行态 | 最近 12 tick；不长期持久 |
| `terrain.*`、`insideUGB`、`seedDist`、`adjacentBuilt`、`ugbDist` | 派生 | 由 DEM/水系/道路/整地重算；按聚落 |
| `road.connectedLocalTo`、`road.interConnected`、`localComponentId`、`roadNetwork.*` | 派生 | C7 每聚落局部连通/全局图 |
| `accessibility.{integration,betweenness,roadDist,roadLevel}`、`landValue`、`population`、`jobs`、`service` | 派生 | 读档后重算 |
| `demand`、`capacity`、`pollution`、`amenity`、`form`、`growthWeight` | 派生 | 读档后重算 |
| `utilization`、`congestion`、`tier`、`traffic`、`worldStats` | 派生 | 展示用；`tier` 按聚落 |
派生字段一览与重算顺序：`terrain → roadNetwork（nodes/segments/localComponents、connectedLocalTo）→ adjacency（按聚落：adjacentBuilt/seedDist/insideUGB/ugbDist）→ accessibility（integration/betweenness/roadDist/roadLevel）→ memory12（运行态；builtAt 持久）→ landValue → demand/服务/拥堵 → growthWeight`。
建议：读档按上述顺序重算；可选 `derivedSnapshot` 只用于快速 HUD，带 `derivedVersion`，版本不符即丢弃。不要把派生值当事实源写回存档；`builtAt` 例外（持久），`memory12` 不要求恢复。

### 7.5 与现有代码的迁移（不写代码，只约定）

- `land` 现在是 `Map<"i,j", {color,type}>`：C9 改成 `{use, level}`；颜色由 `use+level` 查色板派生，**颜色不作为数据持久化**。
- `paintLand` 现在只要求 `roads.length>0`：C7 加 H2 的 90m 贴路 + 本聚落 `connectedLocalTo` 判定；C9 加 H1/H3 校验。
- `canPrep` 现在按 100m 步长判坡度 >0.14：B8 统一到 **120m 因子网格**（中心差分/梯度）；阈值仍 14%。
- `canBuild` 现在只查水/预设/高程≥1（不含坡度/700m/湿地）：B8 输出 `buildable`，C9/C4 在刷用地/放设施前纳入 `buildable` 校验（P1 迁移项）。
- `canRoad` 已定义但未调用、道路可任意起笔：C7 接管“首条路从本聚落 seed/首片起笔 + 之后从本聚落连通节点延伸”的连通性规则。
- `amenities` 现在只有 `{x,y,type}`：C4 加 `radius/capacity`；`utilization` 派生不持久化。
- `roads[].br` 是每段桥标记：迁移为 `roads[].bridgeSegments`（兼容读 `br`），H1 的道路例外直接用它；不要把桥当成“可建地”。
- 存档现在无版本号：F1 加 `schemaVersion` + `settlements[]`、`worldSeed`/`seed`、`settlement.ugb[]`、`roads[].connectedLocalTo/bridgeSegments/builtAt`、`land[].builtAt`；D0 不要求改存档格式。
- 既有编辑器手感保持：**MVP 保留全局 7.8km² 整地上限**（多聚落每聚落上限留 D5/后续）；60m 网格吸附、多矩形并集（C11/C12 done）不属于本规则改动，C9/C7 不得顺手删；D2 工程护栏（5 万/20 万格）不是规则上限。
- v206 仅改整地**操作与呈现**（框选拖框/点一下→自动对齐/修边/圆角成块；移除角柄/旋转/确认；笔刷缩小），**7.8km² 上限、60m 网格、多矩形并集、UGB 吸收/新片≤120m、地形成本/水面/陡坡拒绝、设施需整地、画区矩形=整地+画区一次撤销等规则全部不变**；详见 `docs/PREP_V206.md`。
- `ugb` 迁移（v0.5）：旧 `ugb[]` 全部归入 `s1.ugb`，patch 补 `settlementId:"s1"`，旧 patch `connected` → `connectedLocal`；旧全局 `SEED=(2500,2500)` 作 `s1.seed`；旧 land/amenities 归 s1。**不追溯拒绝、不删数据**。
- 旧 `roads[].connected`：true → `connectedLocalTo:["s1"]`；false → `connectedLocalTo:[]`；`interConnected:false`；不把旧孤路洗成本地连通。
- `settlements[]` 缺失时：创建 `s1`，seed 取旧 `seed`/起点卡中心；`ugb` 为空则按现有 prep/land/amenities 推断首片（C9b 现有逻辑），仍以 2km 为界。
- 旧档无 `worldSeed`：用 preset/默认 0 补齐；`worldSeed` 只影响地形/随机，不参与城市规则，不改旧数据。
- C7 全局 `SEED`/`connectedRoadDist` 改为每聚落 seed/局部连通；C9b 的 `ugb` 从全局数组改为 `settlement.ugb`；E8 显示多聚落边界。
- 新城“先建后接路”在 C 层落 follow-up；D0 只定制度，不要求现有 C9b 已实现。
- **100m/120m 待同步**：`DEV_REQUIREMENTS.md` §6 与 `KEEP.md` 的 100m 是旧口径，B8 落地前由总揽改文档；D0 写作用域不含这两份文件。

---

## 8. 实现分期

> 顺序原则：先硬后软，先数据后生长；`world.js` 同一时间只允许一个对话写。
> C9 建议拆 **C9a 成片/字段**（D0+B8）与 **C9b H1/H2/H3+UGB**（C7/C4 后）；拆分后由总揽落表。

| 批次 | 内容 | 规则 | 任务 | 依赖 | 出口标准 |
|---|---|---|---|---|---|
| **P1 硬约束** | 整地/道路/用地/设施门槛；贴路；同聚落不跳点；多聚落/多片 UGB；旧档迁移 | H1–H4 | C7、C9b、C4、E8（拟新增）、F1A（迁移）；C11 已完成基础 | D0b v0.5；B8（terrainAt）；C7↔C9b 串行（`world.js` 单写者） | 新城可先建后接路；同聚落无本地路开新片拒；跨聚落 connector 不替代本地；多聚落 UGB/统计；旧档迁 s1；`check.py` 5/5 |
| **P2 地形/可达性/地价** | `terrainAt`、密度上限、可达性图、地价、短期记忆 | S1、S2、S3 | B8、D2A（设计 v1.1；代码等 B8）、C9 | B5 → B8；P1；D0 修订 | 平地/坡地/水岸数据+截图；拆路不瞬间归零；`builtAt` 读档保留；同点 5/200km `terrainAt` 一致 |
| **P3 服务/容量/生长**（深数据；MVP 后） | 需求、人口/就业、服务覆盖/容量、污染、拥堵、财政、生长 | S4–S8、S10 | D4、D5、D6、C4 | P2 | D6 默认关；20 tick 无跳点生长（开生长后）；空城医院低利用；支路高密拥堵；赤字不失败 |
| **P4 形态/多样性** | 成片/街区、形态指标、描述性等级展示 | S9、S10（展示） | C9、C5；E7 已交付描述性基础（新增形态/多样性 UI 另拆 E 任务） | P3 | 短/长街区对比；中心:边缘 2.5–4:1；无目标/进度 UI |

补充：

- **任务归属（QA F2 / v0.5）**：H1 = B8 + C9/C4（C11 已交付 canPrep 坡 14% 基础；canBuild 不含坡/湿地）；H2 = C7 + C4 + C9；H3 = C7 + C9b + D6；H4 = C9b 多聚落/多片维护 + C7 本地连通 + E8（拟新增，多聚落显示）+ D6（按聚落生长）。C11、C12、E7 已 done，只作为既有基础，不再挂未实现项；新任务编号/状态由总揽在 `TASK_QUEUE.md` 落表。统计按聚落 + 全图汇总（§7.2），不做每片/每聚落等级排名。
- **C9 建议拆两段**（QA F11，拆分由总揽定）：C9a 成片/街区/`use+level` 字段（等 B8）；C9b H1/H2/H3 硬校验 + UGB 维护（等 C7/C4）。C9a 不要等 C7，否则被 H2 卡死。
- **v0.5 多聚落 follow-up**：C9b 改 `settlements[].ugb`/`settlementId`/新城成立/显式合并；C7 改 per-settlement `connectedLocalTo`/`interConnected`；F1A 做旧档迁移。D2A §10 的冲突由本文件回答；D2 薄实现仍先单聚落。
- B8 是 S1 的数据前置；B8 未完成时，C9/D2 先用 `terrainAt` 的占位实现（平地/水/坡三档），不要跳过接口。
- C7 与 C9 都写 `world.js`，按队列顺序串行，不并行。
- D2 依赖＝D0 修订 + B8 `terrainAt`；先设计卡，不写代码（QA F11）。D2 起是新增目录/数据层，不和 `world.js` 抢锁；快照口要为测试提供只读数据。
- S4/D6 属 P3 深数据、默认关；`SIM_SCOPE.md` MVP 不做建筑生长，D6 等用户门后再开（QA F15）。
- 每批交付都要：`python3 tools/check.py` 5/5、0 pageerror、截图 + manifest、更新对应文档/FEEDBACK。

---

## 9. 测试矩阵

> 原则：能用 JSON 断言的不用截图；必须看形态的用固定相机无头截图；每条规则至少一个可复跑的夹具。

通用门槛：

- `python3 tools/check.py` 5/5；页面 0 `pageerror`；
- 固定 5km 场景 + 两聚落 fixture；相机只用于截图，不参与规则判定；前后对比图同视角；
- 批次：H1–H3、S1/S2 在 P1/P2 可执行；H4/S3/S4/S6–S8 的 tick/校准断言属 P3（D3/D5/D6 后），当前只验“字段+方向+不 fail”。
- “UGB 外已整地”用 debug 测试口构造（`?debug=1` 下把已整地格 `insideUGB=false`；dev-only，不进正式版；正常玩法整地即扩界/开片，该状态不可达），不靠改存档。
- D2 提供只读快照口（`?debug=1` 下 `window.__bcitySim.snapshot()`，dev-only，不进正式版）；
- 不为了测试改存档格式；测试数据放临时槽，不污染玩家存档。

| 规则 | 测试方法 | 夹具 | 通过标准 |
|---|---|---|---|
| **H1** | JSON 断言 + 截图 | 水域/14% 临界坡（13.9% 收、14.1% 拒）/700m+/湿地各一处；同一水面对应桥位 | 整地/用地/设施全拒；桥路成功且对应段 `bridgeSegments=true`；`buildable=0` 无 `prep/use` |
| **H2** | JSON 断言 | 本聚落 `connectedLocalTo` 路 + 90m 内/外；别聚落的路；孤路；桥面段 | 本聚落路 ≤90m 收/>90m 拒；别聚落路不满足；孤路拒；桥面段收 |
| **H3** | JSON 断言 | 新城 seed + 首片 2km 内/外首块；同聚落无本地路新片；跨聚落 connector；8 邻域（正交/对角）；旧档 | 新城无跨聚落路可成立；同聚落无本地路新片拒；8 邻域收；别聚落路不作本地数；旧档迁 s1 |
| **H4** | JSON 断言 + 截图（P3，D6 后） | 两聚落各自 UGB；跨聚落 connector；跨聚落 UGB 接壤；显式合并；debug 边界外 | 各城只在自片生长；connector 不自动合并；显式合并才合并；UGB 外 50 tick 无生长；stats 按聚落 |
| **迁移** | JSON 读档 | 旧 `ugb[]` + 全局 seed + 旧 `connected` | 归 s1；seed/UGB/road 归属正确；不追溯拒绝；stats 不丢 |
| **S1** | JSON 单调断言 + 三地形截图 | 平地/10% 坡/滨水 80m/洪泛 0.7/山脊（同高程非滨水） | `landValue(平地)>坡地`；`densityCap(平地)>坡地`；滨水>内陆；洪泛<平地；山脊地价≤平地（不加景观溢价）；生长权重同序 |
| **S2** | JSON 断言 + 截图 | 空地 + 一条大道穿过；断头路对照 | 大道 300m 内地价上升；随距离衰减；穿行路>断头路 |
| **S3** | JSON 时间序列 | 修路→记录地价→拆路→1 tick/12 tick；reload 对照 | 1 tick 降幅 <50%；12 tick 后接近新基线；`builtAt` 读档不丢；不要求恢复 12-tick 环 |
| **S4** | JSON 20 tick | 已整地+贴路+UGB 内；含内部空地与边缘 | 无孤立生长；内部空地先填；水/坡/无路/UGB 外零生长；单 tick ≤1% |
| **S5** | JSON 对照 | 工业 120m 外住宅 vs 无工业；公园 120m 内 vs 无公园 | 工业组住宅地价低；公园组高；操作不被拒 |
| **S6** | JSON 断言 | 1k 人口 + 1 医院（C4 5000 容量）；半径外住宅；过载医院 | 利用率 <0.4；半径外覆盖 0；过载覆盖 ×0.7；无 fail |
| **S7** | JSON 断言（D5 校准后） | 支路旁 3 级住宅 vs 大道旁 3 级；升级前后 | 当前只验：拥堵/地价字段存在、支路方向更高拥堵、升级后拥堵下降、操作不被拒；数值阈值 D5 定 |
| **S8** | JSON 报表（D5 校准后） | 10km 支路 + 空城医院 + 低人口 | 当前只验：`fiscal.{revenue,cost,balance,backlog}` 齐全、允许负值、仍可继续建、无 fail；`balance<0` 数值断言待 D5 |
| **S9** | 截图 + JSON | 500m 街区 vs 200m 街区；中心/边缘密度 | 长街区 diversity 更低；密度比 2.5–4:1；无评分 UI |
| **S10** | JSON 对比 | 10k vs 20k 人口两城 | 就业比 2.05–2.2；人均道路降 5–10%；HUD 无目标/进度/下一级 |

---

## 10. 玩家可见的一页

> 可以直接放进游戏帮助/新手提示；不写公式。

### 10.1 能做什么

- 在平地、缓坡、干地整地、修路、刷用地、放设施。
- 道路可以过江（桥）、穿山（隧道/盘山），不用先把地形整平。
- 可以在“不划算”的地方建：陡坡、洪泛区、远离服务、支路旁高密——都能建，只是数据会差。
- 可以画网格城、沿江线性城、山坡台地城、水网城，系统不强制一种形态。
- 可以在 200km 里找一块可建地新建另一座聚落；先建后接路，两座城各自统计。

### 10.2 不能做什么

- 不能在水里、14% 以上陡坡、700m 以上极高山上整地/刷用地/放设施（14%/700m 为 B8 暂定阈值）；湿地不能直接整地，需先排水（暂定）。
- 不能把用地/设施放在离路太远的地方：用地离路 >90m、设施入口 >60m 不行。
- 同一座城里，不能在离现有城市/道路很远的地方突然开一片（不跳点）；先修路、先整地接过去。想另起一座城，用“新建聚落”显式选 seed，先建后接路。
- 不能让系统在你的城市增长边界外自己长房子；道路可以画出去，但开发要你显式整地扩界。
- 新城可以暂时不接别的城，但聚落内部仍要自己的路；不能拿别城的路满足本地贴路。

### 10.3 违反软约束会怎样

| 你这么做 | 数据会怎样 |
|---|---|
| 住宅/商业放陡坡 | 密度上限低、整地/维护贵、地价折减、生长慢 |
| 住宅放洪泛区 | 住宅地价/需求折减、维护贵；公园/蓄水更合适 |
| 滨水建低密 | 水岸溢价，地价高；但洪泛会抵消 |
| 山脊建低密 | 密度低、景观好；地价不额外加（高程/水距已计） |
| 工业贴住宅 | 污染折减住宅地价/需求；不拦你建 |
| 学校/医院放空地 | 覆盖率低、利用率低、维护照付；财政变差 |
| 高密压在支路/主街 | 拥堵、可达性/地价/生长下降；升级道路可缓解 |
| 路网太长太稀 | 维护费高、财政赤字；赤字只是数据 |
| 全图同一密度、长街区、单一用途 | 形态/多样性指标低、地价/步行便利略低 |

### 10.4 不会发生什么

- 没有任务、通关、失败、评分、进度条、下一级、奖励；
- 赤字、低服务、拥堵、低地价都不是失败，游戏不会结束；
- 没有“必须先有 A 才能建 B”的硬解锁；
- 系统不会替你自动建城、自动铺满、自动跳点。
- 系统不会自动开城/自动合并聚落；跨城合并要你显式操作；统计按聚落，不排名、不做全球等级。

---

## 11. 给用户的一页：城市为什么不能乱长

1. **水、陡坡、高山是骨架，不是空地。** 城市得绕开它们，过江要桥，上山要盘山。能建的地方本来就有限，所以城市才会长成沿江、沿谷、沿台地的样子。
2. **路决定哪里值钱。** 贴路才有可达性，可达性决定地价、商业和密度。没有路的地方，不是“不能建”，是“建了也没人去”。
3. **同一座城得连成片。** 新开发必须挨着本聚落已有城市或道路；想开发远处，先把本聚落的路修过去、把地整过去。这样城市是长出来的，不是凭空撒出来的。
4. **系统不越界。** 你可以把路画到很远，但系统只在你整好的、边界内的地上长；边界外不会自己冒房子。要扩，得你显式整地扩界。
5. **地形决定密度和长相。** 谷地/平原密，山地疏；江边地价高、山脊低密景观好但地价不额外加；洪泛区留公园/低密；湿地留水塘。同一套路网，放在不同地形上，城市不一样。
6. **配套要匹配。** 小城放大医院，没人用，维护照付；高密压在小支路上，会堵；工业贴住宅，地价掉。不是不让你建，是建了数据会难看。
7. **早期选择会锁定。** 先修的桥、主路、中心，会长期影响地价；拆了也不会立刻归零。这就是路径依赖，也是这座城的历史。
8. **200km 里可以有好几座城。** 每座城有自己的种子和边界；可以先建、后接路；统计按城，不排名。
9. **你仍然可以乱画。** 系统只给数据和反馈，不判输赢、不给任务、不设目标。你想建一座“不合理但好看”的城，也可以。

---

## 12. 与现有文档的关系

| 文档 | 关系 |
|---|---|
| `00_总揽/CITY_GROWTH_METHODOLOGY.md` | 理论来源；本文件把方法论各节（实际 8 个小节）落成 14 条可执行规则 |
| `00_总揽/SIM_SCOPE.md` | 数据层/不设目标的总口径；本文件扩展 `terrain/accessibility/demand/capacity` 字段；城市契约 `budget` 在本文件落为 `fiscal.balance`（待 SIM_SCOPE 回写） |
| `项目文件夹/docs/DEV_REQUIREMENTS.md` | 唯一开发者需求事实源；H1 与 §6 地形规则一致；但 §6 的“100m 坡度采样”是旧口径，B8 前由总揽同步为 120m（本文以 120m 为准）；如冲突，先改需求再改代码 |
| `00_总揽/任务卡/B8-地形影响层.md` | `terrainAt` 的提供方；S1 消费其 `elev/slope/waterDist/floodRisk/landcover/buildable/scenic`；六因子含 `landcover`（湿地硬门槛）、坡度 **120m 因子网格**；14%/700m 为暂定阈值 |
| `00_总揽/ROAD_SCALE_DENSITY.md` | 街区 100–300m、中心:边缘 2.5–4:1 的来源；S9 使用 |
| `项目文件夹/docs/KEEP.md` | 整地/水/陡坡/多矩形并集等既有手感不因规则改动而丢；KEEP 的 100m 坡度口径同属旧值，待总揽同步 |
| `项目文件夹/docs/GDD.md` §6–7 | §6 的覆盖/容量思路可用；§7 的“阶段目标/评分/解锁”是旧口径，与本文件冲突处**不以它为准**；是否改写由总揽另开文档任务 |
| `00_总揽/TASK_QUEUE.md` | 本文件只做 D0 文档；P1 owner = C7/C9b/C4/E8（拟新增）/F1A（迁移），C11/E7 已完成不挂未实现项；D2/D4–D6 按 §8 领取，不在此登记锁 |
| `00_总揽/ALIGNMENT.md` Q11=B | 多聚落/新城；本文件 §13 决策 3 落地 |
| `00_总揽/SIM_MODEL.md` v1.1 §10/§13 | D2A 的多聚落冲突由本文件回答；D2 MVP 仍单聚落；D2A 的 `settlements[]` 与本文件 §7.2 对齐 |
| `00_总揽/任务卡/C9b-UGB硬约束提示词.md` | C9b v0.5 follow-up：`settlement.ugb`/`settlementId`/新城成立/显式合并 |
| `00_总揽/任务卡/C7-用地邻接道路提示词.md` | C7 v0.5 follow-up：per-settlement `connectedLocalTo`/`interConnected` |
| `00_总揽/任务卡/F1A-世界流式与存档设计提示词.md` | F1A：旧档迁移 `ugb[]`→s1、seed、`connectedLocalTo` |

---

## 13. 已拍板与制度口径（2026-12-08）

> 用户已拍板：D0 **1A**（玩家显式扩界）、**2B**（每聚落内多片 UGB）、**Q11=B**（多聚落/新城）。以下为 v0.5 落地口径，不再作为待拍板项；产品若再改需回写本节。

### 决策 1（1A）：UGB 扩界 = 玩家显式扩界

- 玩家成功整地/刷用地/放设施时，把本次操作覆盖的 120m 格并集外扩 **120m** 并入**本聚落** UGB；系统 tick 永不扩界；拆除不缩界。
- 不采用“独立扩界工具”（原备选 B 作废）。

### 决策 2（2B）：每聚落内允许多片 UGB

- 每个聚落有自己的 `settlement.ugb[]`；首片 = 本聚落 seed 半径 **2km**（参数）。
- 首片之外的新片不受 2km 限制，但必须由本聚落 `connectedLocalTo` 道路接到**本聚落**网络；不能拿别聚落的路当本地连通。
- 同聚落 patch 接壤/重叠合并；每片系统只在片内生长、不自动扩界。
- 统计按本聚落 UGB 并集；不设目标/胜负。

### 决策 3（Q11=B）：200km 内允许多个聚落/新城

- 玩家**显式**在可建位置选择 seed，新建聚落；首片 2km；必须过 H1。
- **新城不要求先接已有网络**；可以“先建城、后接路”；但聚落内部仍要本聚落的路才能刷用地/放设施（H2）。
- 跨聚落道路记 `interConnected`；它不替代各聚落内部 `connectedLocalTo`，不产生 UGB，不自动合并 stats。
- 跨聚落 UGB 默认**不合并**；只有玩家显式“合并聚落”才合并 UGB/stats。
- 城市等级/统计按聚落；全图只做汇总/最大聚落，不排名、不做全球等级；无目标/进度/评分。
- 旧档：旧 `ugb[]` 归 s1；旧全局 seed 作 s1.seed；旧 `connected=true` 归 s1 本地，`false` 保持孤路；**不追溯惩罚、不删数据**。
- 系统不自动建城、不自动开片、不自动合并聚落。

### 参数（总揽可调）

- 每个聚落首片半径/首块整地距其 seed **≤2km**（`seedAnchorKm=2`；按聚落，不是全局）。
- 同聚落单次扩展上限 **120m**；8 邻域含对角；H2 90m/60m 不变。
- C5 地铁/公交是否算本地/跨聚落“交通”，C5 前定；MVP 只认道路。

### 待确认（非用户门，实现前定）

- 显式“合并聚落”的 UI/入口（E 层）与合并后 id/stats 保留规则；
- C9b/C7/F1A 的 v0.5 follow-up 排期与验收；
- E8/E10 的多聚落显示、聚落切换与全图汇总；
- D2A 多聚落阶段（D2 MVP 仍单聚落）；
- C5 后交通连通判定。

### 已定不再问用户

- 洪泛区住宅 = 软折减 + 强提示，不硬拒（v0.3 已定；与当前多聚落无关）。

---

## 14. 与 C9b / C7 / D2A / F1A 的接口变化（一页）

| 模块 | 必须变化 | 不能变/边界 | 验收 |
|---|---|---|---|
| **C9b** | `settlements[]` + `settlement.ugb[]`；patch 带 `settlementId`；每聚落 `seed`；`foundSettlement(seed)`/`mergeSettlements(target,source)`；同聚落合并/显式跨聚落合并；旧档迁 s1 | H1/H2/H3/H4 不放宽；系统不自动开城/扩界；不改 D2 公式 | 新城无跨聚落路可成立；同聚落无本地路开片拒；跨聚落不自动合并；旧档迁移；stats 按聚落 |
| **C7** | 全局 `SEED` → per-settlement seed；`connected` → `connectedLocalTo`（数组）+ `interConnected`；每聚落局部 component；H2 用本地连通；`connected` 只留兼容别名 | 不重写 H2 90m/60m；不改变桥/路几何；不把 connector 当本地连通 | 本聚落路 90m 收/外拒；别聚落路不满足；孤路拒；connector 记 `interConnected` 且不替代本地 |
| **D2A** | `settlements[]`/`settlementId`；活动域按聚落；D2A §10 的多聚落冲突按本文件回答；D2 MVP 仍单聚落 | 不改 D2 公式/参数；不做多聚落 MVP；AI 不参与制度判定 | 单聚落 MVP 可先跑；多聚落阶段等 C9b/C7/F1A；hash/活动域契约不变 |
| **F1A** | 存 `settlements[]`、`settlement.ugb[]`、`worldSeed`/`seed`、`roads.connectedLocalTo`；旧档迁移/备份；不存 derived | 不把 `insideUGB`/`connectedLocalTo` 当持久真源；不删旧档 | 旧 `ugb[]`→s1；旧 seed→s1.seed；读档不追溯拒绝；stats/UGB 不丢 |

### 实施顺序（v0.5 后）

1. D0b v0.5 复核通过（本文档）；
2. C9b follow-up：多聚落/UGB/新城成立/显式合并 + 迁移；
3. C7 follow-up：per-settlement 连通/`interConnected`；
4. F1A：存档 schema/迁移；
5. D2A 多聚落阶段（D2 单聚落 MVP 可先并行，不依赖多聚落）；
6. E8/E10 显示；C5 后交通连通。

> 本文只定义规则与数据契约。实现按 §8 拆给 C7/C9b/C4/E8/F1A/D2A/D4–D6；§13 已拍板，不再有用户门（仅参数/实现前确认）。
