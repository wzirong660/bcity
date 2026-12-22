# Bcity sim-core (D2 MVP + v197 骨架封顶 + v198 built 联动)

单聚落、5km、纯数据。设计真源：`00_总揽/SIM_MODEL.md` v1.1；v197 增量见下（交通拥堵 / 地铁 / 需求 / 财政地铁成本 / 性能缓存）；v198 增量：**built（建成度）联动**（pop/jobs 随已建楼栋比例缩放 + `setBuilt` + adapter 接线）。
**不接 DOM/UI/AI/Worker**；无 `Math.random()` / `Date.now()` / localStorage。

## 用法

```js
import { createSim, makeRiverside, makeMetroRiverside } from "./sim-core/index.js";

const sim = createSim(makeRiverside());
const snap0 = sim.snapshot();       // tick 0，raw snapshot + hash（懒构造：首次 snapshot() 才生成）
sim.tick(12);                       // 1 tick = 1 游戏月
const snap12 = sim.snapshot();
const save = sim.exportSave();      // 内存 simSave stub
const loaded = loadSim(save, makeRiverside()); // 从 tick 0 replay，hash 与存前一致

// v198：可选 built（建成度 0..1；缺省/缺格 = 1 → 旧行为逐位不变）
const builtMap = { "20,20": 0.5, "20,21": 0 }; // { "i,j": 0..1 }；也兼容 Map / 数组
const simB = createSim({ ...makeRiverside(), built: builtMap });
simB.tick(12);
simB.snapshot().settlements[0].stats.builtRatioAvg; // 0..1（按容量加权，round3）
simB.snapshot().cells["20,20"].builtRatio;          // 0.5
// 增量更新（不重跑 V/A/occ/道路/center；tick0 复位重建；adapter 每 tick 用它同步已建楼栋）
simB.setBuilt({ "20,20": 0.8 });
simB.setBuilt({ "20,20": 0.3 }, { replace: true }); // 整表替换：未给出的格 = 1
simB.snapshot();
```

v197 输入加 `metro`，输出在 `stats` 里加 `traffic / metro / demand` 并扩展 `cells`：

```js
const input = {
  ...makeMetroRiverside(), // 自带 metro: [{ id, pts, stations }]
};
// 或在任意 input 上加：
// input.metro = [{ id: "m1", pts: [{x,y},...], stations: [{x,y,name?},...] }];
const sim = createSim(input);
sim.tick(24);
const stats = sim.snapshot().settlements[0].stats;
stats.traffic; // { avgCongestion, maxCongestion, roadKm }
stats.metro;   // { lines, stations, coverage, share, ridership }
stats.demand;  // { res, com }
stats.fiscal;  // { revenue, cost, balance }（cost 含地铁）
```

## API

- `createSim(input, { params?, save? })`：输入 C 层形状（`land/roads/facilities/metro/settlements` + `terrainAt` + 可选 `built`），返回 `SimCore`。
  构造时只建实例内静态缓存（见「性能」），不再立刻生成 snapshot。
- `sim.tick(n=1)`：前进 n 月；只推进一次模型循环，**末尾只构造一次 snapshot**；`tick(0)` 不改变状态；返回最新 snapshot。同输入/params/tick 同 hash。
- `sim.snapshot()`：返回 SIM_MODEL §9.2 raw snapshot（`v/hash/tick/time/focus/active/settlements/worldStats/cells`）；按需懒构造并缓存（同一状态重复调用返回同一对象）。
- `sim.setBuilt(map, { replace? })`（v198 新增）：增量更新建成度（缺省 patch：只更新给出的格，值 1 等价恢复默认；`replace:true` 整表替换，未给出=1；`map=null` 无 patch 时 no-op）。返回 `this`；**不强制构造 snapshot**（懒 snapshot 失效，按需 `sim.snapshot()`）。
  - `tickCount === 0`：复位运行态（prev/memory）后干净 rebuild → 与 `createSim({...input, built})` **hash 逐位一致**。
  - `tickCount > 0`：不重跑 V/A/occ/道路/center 与静态服务索引；按当前 `occPop/occJobs × 新 builtRatio` 重算每格 pop/jobs 并同步 `prev.pop/jobs`，再用更新后的 prev 重算 service/metro/traffic 聚合与 `stats`（serviceDemand/traffic/metro/demand/fiscal）。每格 A/V/S/congestion 保持上次 rebuild 值，下一 tick 完整 rebuild 时统一刷新。
  - 性能：riverside 1764 格 p95：tick0 ≈1.0–1.1ms、tick>0 ≈0.13–0.17ms（均 <2ms）。
- `sim.explainCell(key)`：只读因子/路距/中心距/occupancy（旧字段全保留），v197 追加：
  `congestion`、`metro: { coverage, access, share }`、`demand: { res, com }`、`roadAccess`（原始距离衰减）、`roadAccessEff`（拥堵折减后）；v198 追加 `builtRatio`（round3）。
  `factors` 仍 6 键：`road, center, terrain, service, hazard, congestion`（`factors.congestion` 现在是真实拥堵值；`factors.road` 保持原始 `exp(-rd/D_road)`）。
- `sim.explainSettlement(id)`：旧字段 `deltas:null`、`flags.hasDeltas:false` 保留；v197 追加顶层 `traffic`/`metro`/`demand`（与 `stats` 同步）。
- `sim.exportSave()`：`sim/1` 元数据 + `settlementStats`（含 v197/v198 新字段）+ `built`（当前 built 表的非默认项，按 key 排序；空对象 = 全 1）；不含 derived cells。
- `loadSim(save, input)`：恢复 tick/focus/worldRev/params/built 后从 tick 0 replay 重算；hash 与存前一致（含 metro、自定义 params 与 built）。`save.built` 存在（含 `{}`）时优先于 `input.built`；旧存档无 `built` 字段 → 沿用 `input.built`。
- `setFocus(id)`：切换聚落；会使该聚落相关的实例缓存（centers/roadDistances/服务 raw/地铁覆盖/拥堵路段索引）与运行态历史失效重算；同 id 返回当前 snapshot。`this.built` 表保留，按新聚落格 key 生效。
- `computeDemand(input, params?)`：需求纯函数（见下），可由 snapshot `stats` 直接复算 `stats.demand`。
- 其它导出：`DEFAULT_PARAMS`、`PARAM_VERSION`（v197 起 `"sim-params/2"`）、`DEFAULT_GROWTH_WEIGHTS`、`DEFAULT_GROWTH_OPTIONS`、`DEFAULT_DEMAND_WEIGHT`、`mulberry32`、`scoreGrowthCandidate`、`selectGrowthCandidates`、`makeFixture`、`makeRiverside/makeHillside/makeWaterNet/makeTinyTown/makeSynthetic5k/makeMetroRiverside`、`FIXTURE_NAMES`、`canonicalJson/fnv1a32/fnv1a64/hashObject`。

## 输入形状

```js
{
  focus: "s1",
  worldRevision: 1,
  seed: { x: 2500, y: 2500 },
  settlements: [{ id: "s1", seed: { x, y }, ugb: [{ id, settlementId, cells, ... }] }],
  land: [{ i, j, use, level, builtAt? }],        // 或 Map / "i,j" 对象
  roads: [{ id, level: "lane"|"street"|"avenue"|"express", pts: [{x,y}], connectedLocalTo: ["s1"], builtAt? }],
  facilities: [{ id, type: "school"|"hospital"|"metro", x, y, radius?, capacity? }],
  metro: [{ id, pts: [{x,y},...], stations: [{x,y,name?},...] }],  // v197；缺省/[] 时 metro 全 0
  built: { "i,j": 0..1 },                        // v198 可选建成度；缺省/缺格 = 1；Map/数组也兼容
  terrainAt: (x, y) => ({ elev, slope, waterDist, floodRisk, scenic, density, buildable })
}
```

v198 `built` 归一化约定（`normalize.js`）：
- 支持 `{ "i,j": ratio }`、`Map`、`[[key, ratio], ...]`、`[{ key|cell|i,j, built|ratio|coverage|value }, ...]`；数字字符串可解析。
- key 归一化到 `${i},${j}`（与 `land`/`cells` key 一致；如 `" 20,20 "` → `"20,20"`）；非法 key / 非数值 / NaN / null 忽略。
- ratio `clamp(0,1)`；缺省或未给出的格 = **1**（旧行为）；只存非默认项（值为 1 等价缺省，`exportSave().built` 不含 1）。
- 未知 cell key（不在 `land` 中）不参与任何格计算（等价忽略）。
- adapter 侧：`view.buildCoverage()` 只需返回有候选的格；**未列出的 land 格由 adapter 显式补 0**（否则 sim-core 缺格=1 会把未建区算满）。

v197 `metro` 归一化约定（`normalize.js`）：
- `pts` 至少 2 个有限点，否则该线忽略；`id` 缺省 `m1, m2, ...`。
- `stations` 缺省/空时按 `params.metro.stationSpacingM`（默认 900m）沿折线均布 + 首末端点兜底成站（`name:null`）。`adapter` 正常会显式传站；这是直接调用 sim-core 的容错。
- 同线站点 1m 内去重（避免端点兜底与既有站重合）；不同线可共用坐标。
- 旧 `facilities` 中的 `type:"metro"` 仍被接受，仅用于财政旧口径 `fiscal.facility.metro`（默认 5/个）。

## 输出新增字段（`snap.settlements[0].stats`）

| 字段 | 形状 | 说明 |
|---|---|---|
| `traffic` | `{ avgCongestion, maxCongestion, roadKm }` | 0..1（round3）；`avg` 为连通路段**长度加权**平均拥堵，`max` 为单段峰值；`roadKm` 与 `worldStats.roadKm` 同源（round2） |
| `metro` | `{ lines, stations, coverage, share, ridership }` | `lines/stations` 整数；`coverage/share` 0..1（round3）；`ridership` 整数（覆盖需求×share） |
| `demand` | `{ res, com }` | 0..1（round3）；住房/商业需求指数 |
| `fiscal` | `{ revenue, cost, balance }` | 保留；`cost` 含地铁；`balance = round2(revenue - cost)`，三者 round2 |
| `cells[key].congestion` | 0..1（round3） | 该格局部拥堵；与 `cells[key].factors.congestion` 相同 |
| `cells[key].metro` | 0..1（round3） | 该格的站点覆盖度（不是 share；`0..1` 线性覆盖） |
| `stats.builtRatioAvg` | 0..1（round3） | v198：按容量（capPop+capJobs）加权的平均建成度；无 built 时 = 1；0 栋 = 0 |
| `cells[key].builtRatio` | 0..1（round3） | v198：该格建成度（缺省 1）；`pop/jobs` 已乘它 |
| `worldStats.builtRatioAvg` | 0..1 | v198：与 `stats.builtRatioAvg` 同步 |

`factors` 仍严格 6 键（`road, center, terrain, service, hazard, congestion`）；`congestion` / `metro` 不新增 factors 键（`factors.congestion` 沿用旧键名填真实拥堵）。`_roadKm` 仍为内部字段，不泄漏到 snapshot stats。

## v197 公式（初值已校准，全部在 `params.js`）

时序与 SIM_MODEL 一致：服务/地铁加权/拥堵负荷用**上一 tick** 的人口/就业（首 tick 用 `capacity×0.5` 代理），避免同帧循环；随后算 A → V → occupancy → pop/jobs → stats。

### 1. 道路拥堵（`traffic`）

```text
路段切分：每条连通路按 pts 切段；每段再等分到 <= pieceM(120m)。
  路段容量 cap_p = roadCapacity[level] × max(len_p, minPieceM)/pieceM / slack
     roadCapacity = { lane:1600, street:4200, avenue:7400, express:12500 }（每 120m 人当量）
     slack = 1.35（容量裕度）；minPieceM = 120（短连接段容量有下限，避免 10–40m 曲线段被高估）

格负荷 demand_i = (pop_{i,t-1} + jobsWeight × jobs_{i,t-1}) × (1 − metroRelief × cellMetroShare_i)
     jobsWeight = 1.0；metroRelief = 0.55

falloff：格中心到路段距离 d < falloffM(210m) 时 w_ip = 1 − d/falloffM
路段负荷 load_p = Σ_i w_ip × demand_i
路段拥堵 pieceCong_p = clamp01( load_p / cap_p )

统计：
  avgCongestion = Σ_p len_p × pieceCong_p / Σ_p len_p     （长度加权平均；无路 = 0）
  maxCongestion = max_p pieceCong_p
格拥堵 congestion_i = Σ_{p∈N(i)} w_ip × pieceCong_p / Σ_{p∈N(i)} w_ip   （无邻近路段 = 0）
```

- 地铁降低道路负荷：`cellMetroShare_i = share × cellCoverage_i`（该格需求中走地铁的比例）；`share` 见下。
- 模型是「邻近负荷 / 路段容量」的简化分配，不做路径重分配：加平行道路不减少既有路段负荷，但加容量/扩等级/加外围道路会降低全网平均；本仓测试用「沿干道加 express 扩容 → avg 下降；全城升 level 3 → avg 上升」覆盖。

### 2. 地铁（`metro`）

```text
站点覆盖（静态）：cover_i = max_s max(0, 1 − dist(i, station_s) / coverageM)   coverageM = 800m
加权覆盖/需求（t-1 权重 w_i = pop_i + jobsWeight × jobs_i，jobsWeight = 1.0）：
  coverage = Σ w_i × cover_i / Σ w_i                      （0..1，round3）
  coverDemand = Σ w_i × cover_i                           （覆盖到的人口+就业当量）
  capacity = stations × stationCapacity                    （stationCapacity = 12000 / 站·月）
  supplyRatio = coverDemand > 0 ? clamp01(capacity / coverDemand) : 0
  share = coverDemand > 0 ? clamp01(shareMax × supplyRatio) : 0   （shareMax = 0.55；覆盖人群中的分担率）
  ridership = round(coverDemand × share)                  （整数；全网客运量当量）
  cellMetroShare_i = clamp01(share × cover_i)             （同时作为 A 的地铁可达性项）
```

- 无地铁输入：`lines=stations=coverage=share=ridership=0`，`cellMetroShare=0`，不影响拥堵/财政（除下述 V 拥堵等模型升级）。
- 运力不足（`stations×stationCapacity < coverDemand`）时 `share` 与 `ridership` 下降；`coverage` 不变（测试覆盖该参数化）。
- `cells[key].metro = round3(cover_i)`；`share` 是「覆盖人群中的分担率」，全网分担 ≈ `coverage × share`。

### 3. 可达性 A、地价 V、入住率（v197 改动）

```text
roadAccessRaw_i = exp(−roadDist_i / D_road)                     // factors.road 保留此原始值
roadAccessEff_i = roadAccessRaw_i × (1 − roadPenalty × congestion_i)   // roadPenalty = 0.35
centerAccess_i  = Σ_c share_c × exp(−d_ic / D_center)           // 同旧
S_i             = 服务覆盖（同旧）
A_i = clamp01( w_road×roadAccessEff + w_center×centerAccess + w_service×S + w_metro×cellMetroShare )
      w_road=0.50, w_center=0.35, w_service=0.15（旧权重不变）, w_metro=0.15；和 >1 时最终 clamp01
Aeff_i = 0.85×A_i + 0.15×memory12_i                              // 同旧

V_raw_i = clamp(0,100,
  (V0 + αA×Aeff + αC×C) × terrainValue × (1 − αP×pollution)
  − αCong×congestion_i                // αCong=10，v197 起生效（原写死 0）
  + αMetro×cellMetroShare_i           // αMetro=3（v197 新增；0 可关闭）
  + αDiv×0.5 )
V_i = EMA(V_raw, λV=0.35)                                        // 同旧

occPop_i  = clamp(min, maxPop, 旧式 + ... − occPop.congestion×congestion_i)   // occPop.congestion = 0.10
occJobs_i = clamp(min, maxJobs, 旧式 + ... − occJobs.congestion×congestion_i) // occJobs.congestion = 0.10
```

- **选型说明**：Brief 允许「A 里体现」或把 `roadAccess` 直接改写；本实现选 **A 里体现**：`factors.road` 仍为原始 `exp(-rd/D_road)`，A 用 `roadAccessEff`，V 用 Aeff + 显式 `−αCong×congestion` 与 `+αMetro×cellMetroShare`。
- 与 world 接线：`world.js` 的 `growthCandidate()` 已经用 `factors.road × (1−0.35×congestion)` 做生长特征折减（与 `roadPenalty=0.35` 同系数），因此 `factors.road` 保持原始值正好**单次**折减；world 侧不需要改，也不应再叠加折减。`features.landValue` 来自受拥堵影响的地价 `V`，所以拥堵同时进入地价与生长特征。
- 旧 snapshot hash 会变化（拥堵/需求接入 + V/入住率变化是新模型的一部分）；同输入确定性、`tick(n)` 与逐次 `tick()`、`loadSim` 往返一致均已测试。

### 4. 需求（`demand` / `computeDemand`）

```text
jobsPerPop = jobs / max(1, population)
rel = clamp((jobsPerPop − jobsPerPopRef) / jobsPerPopSpan, −1, 1)      // ref=0.35, span=0.35
occPop = population / max(1, capacityPop)
svc = 0.6×serviceCoverage.school + 0.4×serviceCoverage.hospital
res = clamp01(resBase + resJobs×rel + resOcc×(occPop−occRef) + resService×(svc−serviceRef) − resCongestion×avgCongestion)
com = clamp01(comBase − comJobs×rel + comPopOcc×(occPop−occRef) + comService×(svc−serviceRef) − comCongestion×avgCongestion)
默认：resBase/comBase=0.55, resJobs=0.25, resOcc=0.35, resService=0.15, resCongestion=0.15,
      comJobs=0.35, comPopOcc=0.35, comService=0.15, comCongestion=0.15, occRef=0.5, serviceRef=0.5
```

语义与性质：
- `res`（住房需求）：岗位相对人口越多（`jobs/pop` 高）越高；住宅入住率越高（房源紧）越高；服务越好、拥堵越低越高。
- `com`（商业需求）：人口相对岗位越多（`jobs/pop` 低）越高；住宅入住率越高（实际居民多）越高；服务越好、拥堵越低越高。
- 非退化：01 城（bench，flat terrain）`res=0.410, com=0.550`；riverside 0.420/0.433；metro fixture 0.434/0.426（均 0.2–0.8）。
- 单调性（单测证明）：jobs↑（pop 固定）→ res↑、com↓；pop↑（jobs 固定）→ com↑；拥堵↑ → 两者↓；服务↑ → 两者↑；sim 级 jobs-rich（res→com）res 更高、pop-rich（com→res）com 更高。
- `stats.demand` 可由 `stats` 直接复算（`computeDemand({population, jobs, capacityPop, capacityJobs, avgCongestion: stats.traffic.avgCongestion, serviceCoverage: stats.serviceCoverage}, params)` 与 `stats.demand` 逐位相等）。
- `capacityJobs` 仅为输入契约保留；商业去化由 growth 侧决定，当前公式不直接使用。

### 5. 财政（`fiscal`）

```text
revenue = population/1000×taxPop + jobs/1000×taxJob + builtKm2×(avgLandValue/100)×taxLand
cost    = Σ roadKm[level]×roadCost[level]
        + school×1 + hospital×3 + park×0.5 + metroFacilityCount×facility.metro(5)
        + metroLines×metroLine(2.5) + metroStations×metroStation(0.6)
revenueR = round2(revenue); costR = round2(cost); balance = round2(revenueR − costR)
```

- 地铁成本按「线 + 站」参数化（`fiscal.metroLine` / `fiscal.metroStation`）；`fiscal.facility.metro` 保留给旧「单设施」输入（`facilities` 里 `type:"metro"`）。
- 01 城（bench）：无地铁 cost 135.52、余 −21.49；有地铁（1 线 4 站，+4.9）cost 140.42、余 −23.99。余额为负是允许的（SIM_MODEL：不触发失败/解锁）；01 城 baseline 本就是负余额（−7.00）。

### 6. 生长 demand 权重（`growth.js`）

```js
import { selectGrowthCandidates, DEFAULT_GROWTH_WEIGHTS, DEFAULT_DEMAND_WEIGHT } from "./sim-core/index.js";

// world 侧：候选带 type 与 features.demand（res/com/park 由调用方填）
const weights = { ...DEFAULT_GROWTH_WEIGHTS, demand: DEFAULT_DEMAND_WEIGHT }; // 0.12
const { picked, ranked, weights: used } = selectGrowthCandidates(candidates, {
  seed, tick, k, topK: 12, temperature: 0.18, maxPerCell: 1, maxPerZone: 1,
  weights, // 可选；与 DEFAULT_GROWTH_WEIGHTS 合并（含 demand）
});
```

- `DEFAULT_GROWTH_WEIGHTS` 保持 6 键不变；`scoreGrowthCandidate(candidate, weights)` 的 `weights.demand` 缺省/0 时**完全跳过**（旧行为/旧得分/旧排序不变）。
- `selectGrowthCandidates(candidates, options)` 签名向后兼容；`options.weights` 可选，合并规则：`{ ...DEFAULT_GROWTH_WEIGHTS, ...options.weights }`；不传 `weights` 等价于旧行为。
- 候选的 `type` 与 `features.demand` 原样保留在 `picked` / `ranked`；缺 `features` / 缺 `demand` 不产生 NaN。
- world.js 当前传 `weights:{...picker.weights, demand:0.12}` 与 `features.demand` 即可；`__bcityGrowth.weights` 仍为 `DEFAULT_GROWTH_WEIGHTS`。

## v198 built（建成度）联动

玩家实测问题：人口/就业只看用地容量×入住率（20→40 栋人口 15,079→15,161；8 栋就有 27,863 人），与已建楼栋脱节。
v198 让每个格按 `builtRatio`（0..1，默认 1）缩放人口/就业，**0 栋 → pop/jobs = 0**；缺省 built 时旧行为逐位不变。

### 语义（全部在 `model.js`；不改 `params.js` 默认值）

```text
builtRatio_i    = built[cellKey]（缺省 1；0..1）
pop_i           = capPop_i  × occPop_i  × builtRatio_i
jobs_i          = capJobs_i × occJobs_i × builtRatio_i
首 tick 代理（prev 为空；服务/地铁/拥堵的 t-1 权重）：
  pop_proxy_i  = capPop_i  × 0.5 × builtRatio_i
  jobs_proxy_i = capJobs_i × 0.5 × builtRatio_i
  → 0 栋时 serviceDemand = 0、traffic = 0、metro coverage/share/ridership = 0
后续 tick：t-1 权重 = 上一 tick 已乘 built 的 pop/jobs（自然随 built 缩放）

不受 built 影响（仍按用地/规划）：
  capacityPop/capacityJobs（规划容量，不乘 built）、builtCells、avgLandValue（V 仍按用地计算）、
  centers（按规划 capJobs）、service raw/capacity、道路/拥堵路段容量、地价 V 公式本身

受 built 影响：
  population/jobs（各格之和）、serviceDemand/coverage/utilization、traffic（负荷 ↓）、metro（加权需求 ↓）、
  demand（见下）、fiscal.revenue（pop/jobs 税基 ↓；地税仍按用地；cost 不变）
```

- `stats.builtRatioAvg` = 按容量加权的平均建成度：`Σ w_i×builtRatio_i / Σ w_i`，`w_i = capPop_i + capJobs_i`（0 容量格如 park/ind 不参与；全 0 容量时 = 0）；round3。
- `cells[key].builtRatio` = round3；`worldStats.builtRatioAvg` 同步；`explainCell(key).builtRatio` = round3。
- 0 栋：`population=0, jobs=0, builtRatioAvg=0`；`serviceDemand={0,0}`、`serviceCoverage={0,0}`（按 t-1 权重加权，权重为 0）、`traffic.avg/max=0`（roadKm/cost 不变）、`metro` 保留 lines/stations 但 coverage/share/ridership=0、`fiscal.revenue` 降为地税（>0）、`capacity/builtCells/avgLandValue` 仍按用地；`demand` 仍有限且在 0..1。
- `demand`（`computeDemand`）：仍由 `stats` 直接复算。`occPop = population / max(1, capacityPop)`（**有效入住率**，随 built 等比缩放）；`jobs/pop` 比在统一 built 下不变；非均匀 built 会改变 jobs/pop（如只有商业楼 → com 需求降、res 需求升）。
  0 栋（population=jobs=0）时 `jobsPerPop` 取中性 `jobsPerPopRef`（rel=0），避免 0/0 导致“空城商业需求虚高”；`occPop=0` → 需求由 base/服务/拥堵决定，仍有限。
- 需求/服务/拥堵/地铁时序保持 v197：每 tick 用上一 tick 的 pop/jobs；首 tick 用 `capacity×0.5×builtRatio` 代理。

### `setBuilt` 一致性与限制（重要）

- **tick 0**：`createSim(input).setBuilt(built)` 与 `createSim({...input, built})` **snapshot hash 逐位一致**；之后 `tick(n)` 仍一致（测试覆盖非均匀 built、Map/数组/连续/replace、tick 后保留）。
- **tick > 0**：不重放历史；不重跑 V/A/occ/每格 S/congestion（保持上次 rebuild 值），只更新 builtRatio → pop/jobs、`prev.pop/jobs`、service/metro/traffic 聚合与 stats。因此：
  - 同一 tick 内 `setBuilt(all0)` → `setBuilt(all1)` 可精确恢复 pop/jobs（all0→all1 再 all0→all1 为固定点，hash 相同）；
  - 与「全程从 tick 0 用同一 built 重建」相比：tick>0 突然改 built 会有历史路径差异（riverside tick12 直接 `setBuilt(0.5)` vs 全程 0.5：pop ≈ −3.4%、jobs ≈ −4.5%、traffic +0.005；hash 不同）；**适配器式**每 tick 小幅增长（0.2→0.5）与全程 0.5 仅差 pop 0.09%、jobs 0.11%、avgV 0.1；
  - adapter `refresh`（输入/built 变化时）会 `createSim(input)` + `tick(tick)` 从 0 重建 → 与当前 built 精确一致；仅纯时间推进走 `setBuilt`+`tick` 快路径。
- `exportSave().built` 保存当时 built 表；`loadSim` 以 save.built 从 tick 0 重放 → 等价于「最终 built 全程恒定」重建（增量历史仍非逐位，同上）。

### 01 城 / G1 实测（v198，2026-12-18，world.js 当前统一口径）

> 玩家实测问题：01 档案 20→40 栋人口 15,079→15,161；G1 仅 8 栋（全 com）时人口 27,863、就业 8,034。
> **lead 决策**：`world.js` 的 `buildCoverage()` 采用全城统一建成度（`growthBuiltRatio()` = Σ活跃 capacity / Σ候选 capacity；对全部 res/com 用地格返回同一 R，active 但无候选的格返回 1），adapter 仍按每格 `builtRatio` 传给 sim-core（无需改动）。
> 下表为 8812 真实 world（独立 context + slot=3 注入存档；真实地形/道路/设施/地铁）实测（2026-12-18 02:30 版 world.js；初始/ready/`?notutorial=1` 三路径一致）。

| 场景 | builtRatioAvg | pop | jobs | serviceDemand（school+hospital） | traffic avg | fiscal revenue |
|---|---|---|---|---|---|---|
| 01 旧行为（移除 buildCoverage / built=1） | 1 | 77,336 | 20,501 | 15,580.5 + 29,452.7 | 0.230 | 109.21 |
| 01 早期逐格 built（已弃用；70 候选格） | 0.147 | 9,203 | 6,798 | 1,509.4 + 5,317.8 | 0.040 | 20.62 |
| **01 当前统一容量比 R=0.711（364 格 res/com + active-only 格=1）** | **0.712** | **56,688** | **15,059** | 11,392 + 21,598 | 0.169 | 80.35 |
| 01 若改用统一栋数比 155/254 = 0.6102（全 land 格） | 0.610 | 49,168 | 13,008 | 9,871.3 + 18,733.7 | 0.147 | 69.84 |
| G1 旧行为（8 栋，移除 buildCoverage） | 1 | 27,863 | 8,034 | 14,630.3 + 12,928.7 | 0.227 | 40.35 |
| **G1 当前（8 栋；统一容量比 0.189 + 2 个 active-only 格=1）** | **0.210** | **5,988** | **2,686** | 3,216 + 2,839 | 0.049 | 9.14 |
| G1 若纯统一容量比 640/3,384=0.189（全 land 格，无 active-only=1） | 0.189 | 5,989 | 1,782 | 3,216 + 2,839 | 0.049 | 9.14 |
| G1 若改用统一栋数比 8/85=0.0941（全 land 格） | 0.094 | 3,005 | 899 | 1,614.6 + 1,426.7 | 0.025 | 4.84 |

- 01 城：活跃 155 栋（容量 7,208）/ 候选 254 栋（容量 10,134；非 park 候选格 70）→ `growthBuiltRatio()` = 7,208/10,134 = **0.7113**；`buildCoverage()` 对 314 res + 50 com = 364 格给 0.7113，对 2 个 active-only 格（无候选但已建）给 1（合计 366 格中 364 个覆盖；park 50 格不返回）。sim 输出 pop **56,688** / jobs **15,059** / bra **0.712**（旧行为 77,336/20,501）。**lead 预估的 4.5–5 万 / 1.2–1.4 万对应「栋数比 0.610」→ 49.2k/13.0k**；当前 world 用容量比 0.711 → 56.7k/15.1k（高约 15%）。如需贴近 45–50k，可把 `growthBuiltRatio()` 改为 `active.length / candidates.length`（或按容量比乘 0.86 校准）。
- G1：活跃 8 栋（容量 640）/ 候选 85 栋（容量 3,384）→ R = **0.1891**；`buildCoverage()` 对 106 res + 15 com = 121 格给 0.1891，另有 2 个 active-only com 格（18,21 / 18,22）给 1 → sim 输出 pop **5,988** / jobs **2,686** / bra **0.210**（旧行为 27,863/8,034）。**lead 预估的 2.6k 对应栋数比 8/85=0.094 → 3,005/899**；当前容量比口径为 5,988/2,686（其中 2 个 active-only=1 格贡献约 +900 jobs、+0.02 bra；纯统一容量比 5,989/1,782）。
- G1 随楼栋长出（8812 实测，每 tick +~2 栋，统一容量比 R 随活跃容量上升）：8 栋 5,988/2,686（R 0.189，bra 0.21）→ 10 栋 7,003 → 12 栋 8,060 → 14 栋 9,105 → 16 栋 10,107 → 18 栋 10,783 → 20 栋 10,980 → 22 栋 11,177 → 24 栋 **11,677 / 4,080**（R 0.414，bra 0.414）。按活跃容量线性外推，40–50 栋时约 1.8–2.2 万人，符合 lead 预期。
- 01 随楼栋长出：155 栋 56,688/15,059（bra 0.712）→ 161 栋 57,243 → 164 栋 **57,679 / 15,320**（bra 0.725）。
- **保存/重载**：`exportSave().sim` digest 与重载后 `builtRatioAvg` 一致；pop 差 01 0%、G1 −0.18%（增量历史 vs 从 0 重放，属历史路径差异）。
- **性能**（8812 真实 01/G1，tick 推进）：`setBuilt` 0.1–0.6ms；`advanceTo` 每 tick 1–5ms（偶发 ~130ms 为候选/DEM 缓存刷新，非 sim-core；首次长任务同理）。
- **接线状态**（FIX-A/lead 已加，我在 8812 验证通过）：
  - `refreshGrowthCandidates` 末尾 `scheduleSimAfterGrowthChange()`（→ `adapter.scheduleRefresh()`，400ms 防抖）+ `scheduleGrowthDemRetry()` 重试链；`?boot=1` 与 `?notutorial=1` 两条路径在 candidates 就绪后 ~2s 内自动重建到正确 built 值（实测三处读取一致：01 56,688 / G1 5,988）。
  - 冷启动前 ~3–4s（DEM/candidates 未就绪、R=null→0）：01 暂时 pop≈13,097（仅 active-only 格=1），G1 暂时 pop=0 / jobs≈2,541；candidates 就绪并自动 refresh 后跳到正确值。若想缩短此窗口可让 `buildCoverage()` 在 candidates 为空时返回 `null`（adapter 退回旧行为；会先显示旧人口再跳变，不推荐）或等待候选就绪再首刷新。
  - 若 `buildCoverage()` 只对「有候选（full>0）」的格返回统一 R（早期实现），其余 land 格会被 adapter 补 0 → 01 pop≈9.5k、G1≈0.9k，**达不到统一口径效果**；当前 world.js 已对全部 res/com 格返回 R，正确。

### 离线 bench 场景（`01city-built`）

`sim-bench.mjs` 新增 `01city-built`（flat terrain，由存档 buildings 离线估算每格建成度或 `--built-ratio` 统一建成度；未建 land 格显式补 0）。flat 下：

| 场景 | builtRatioAvg | pop | jobs | serviceDemand | fiscal revenue |
|---|---|---|---|---|---|
| 01city（旧行为，含地铁） | 1 | 82,027 | 22,006 | 16,667.4 + 31,523.9 | 116.43 |
| 01city-built（逐格 capacity 近似） | 0.180 | 13,050 | 7,484 | 2,089.5 + 6,785.4 | 25.78 |
| 01city-built `--built-ratio 0.6102`（统一栋数比） | 0.610 | 52,365 | 14,127 | 10,580.2 + 20,091.6 | 75.00 |
| 01city-built `--built-ratio 0.7113`（统一容量比） | 0.711 | 60,350 | 16,288 | 12,204.3 + 23,150.8 | 86.21 |

（flat 与真实地形差异约 −5~−6%；`--built-mode slots/occupied` 逐格口径：0.173/12,419/7,385、0.195/13,255/8,932。）

## 参数（v197 新增/变更，详见 `params.js`）

| 组 | 参数 | 默认 | 说明 |
|---|---|---|---|
| A | `w_metro` | 0.15 | A 的地铁权重（原三权重不变；clamp01） |
| V | `alphaCong` | 10 | 旧参数，v197 起真正生效 |
| V | `alphaMetro` | 3 | 地价的地铁可达性加成 |
| 入住 | `occPop.congestion` / `occJobs.congestion` | 0.10 | 拥堵对入住率/就业率的折减（SIM_MODEL §5.4） |
| 交通 | `traffic.falloffM / pieceM / minPieceM` | 210 / 120 / 120 | 负荷 falloff 半径、路段切分、短段容量下限 |
| 交通 | `traffic.jobsWeight / slack` | 1.0 / 1.35 | 负荷权重、容量裕度 |
| 交通 | `traffic.roadCapacity` | lane 1600 / street 4200 / avenue 7400 / express 12500 | 每 120m 路段容量 |
| 交通 | `traffic.roadPenalty` | 0.35 | A 的 road 项折减系数 |
| 交通 | `traffic.metroRelief` | 0.55 | 地铁对道路负荷的最大分担 |
| 地铁 | `metro.coverageM / jobsWeight` | 800 / 1.0 | 覆盖半径、加权口径 |
| 地铁 | `metro.stationSpacingM` | 900 | 无 stations 时兜底站距 |
| 地铁 | `metro.stationCapacity / shareMax` | 12000 / 0.55 | 站运力、覆盖人群分担率上限 |
| 需求 | `demand.*` | 见上 | 平衡参考、入住率/服务/拥堵系数 |
| 财政 | `fiscal.metroLine / metroStation` | 2.5 / 0.6 | 每线 / 每站每月成本 |
| 财政 | `fiscal.facility.metro` | 5 | 旧单设施口径兼容（仅 `type:"metro"` 设施） |

参数均可经 `createSim(input, { params })` 或 `exportSave().params` 覆盖（`mergeParams` 深合并，旧覆盖值不因新增参数失效）。

## 确定性、hash 与缓存

- 同输入 + 同 params + 同 focus + 同 tick 序列 → 同 snapshot hash（canonical JSON + FNV-1a 32）。
- 排序固定：settlements 按输入顺序、cells 按 `(i,j)`、roads 按 id、facilities 按 id、路段按 road 顺序/折线顺序、站按线路/输入顺序；不依赖对象键遍历顺序。
- **旧 hash 变化**：v197 接入拥堵（A/V/occ 折减）与需求/地铁后，相同旧输入得到的 A/V/pop/hash 与 v196 不同；这是模型升级，不是不确定。`sim/1` 存档结构/`params` 覆盖兼容旧档，`loadSim` 用新模型重算。v198 无 built 输入时既有数值逐位不变，但 snapshot 新增 `cells[key].builtRatio` / `builtRatioAvg` 字段 → hash 相对 v197 变化（属 schema 增量）。
- 缓存（实例内；`setFocus` 切换聚落时失效重建）：
  - `this.built`（v198）：`Map<cellKey, 0..1>`，只存非默认项；`rebuild()`/`applyBuiltIncremental()` 按 focus cells 查表（缺省 1），不缓存到静态 cache，故 `setBuilt` 无需重建静态缓存。
  - 静态：`cells` 基础量（容量/地形乘数）、`centers`、`roadDistances`、服务 raw 覆盖（每设施每格）、地铁逐格覆盖、拥堵路段索引（路段容量 + 邻近格权重 + 格→路段邻接）、财政路网/设施基数。
  - 每 tick 变化：服务（t-1 权重）、地铁加权、拥堵负荷、A/V/occ/pop/jobs、memory12、prev。
  - 运行态历史 `prev`/`memory` 用按格索引的 typed array / 环，避免每 tick 重建 Map。
- 懒 snapshot：`rebuild()` 只标脏；`tick(n)` 末尾构造一次；`snapshot()` 按需构造并缓存；`setFocus()` 返回 `snapshot()`。

## 性能（Node，8 核 Mac；`tools/qa/sim-bench.mjs`）

```bash
node tools/qa/sim-bench.mjs            # 默认 3 次取中位数：01city / 01city-nometro / 01city-built / synthetic5k / riverside
node tools/qa/sim-bench.mjs --check    # 断言：01 tick79 ≤150ms；5k tick79 ≤900ms；01 demand 0.2–0.8；地铁生效/降拥堵/计成本；built 场景生效
node tools/qa/sim-bench.mjs --built-ratio 0.6102   # 01city-built 用全城统一建成度（所有 land 格 = ratio）
node tools/qa/sim-bench.mjs --built-mode capacity|slots|occupied  # 逐格近似口径（默认 capacity）
node tools/qa/sim-bench.mjs --core /tmp/head/sim-core/index.js   # 同一脚本跑 HEAD 导出做前后对比
```

01 城输入：`00_总揽/验收/玩家新档-2026-12-16/save-slot01-江湾云台-v5-修复生长-2026-12-17.json`；flat terrain；47 条路全连通（45m 邻接校验为同一连通分量）；3 校 + 1 医院；1 线 4 站（`metroStations` 归最近线路，与 adapter 一致）。

实测（2026-12-18 复跑，本机；中位数 3 次；v197 HEAD 对比数据保留）：

| 场景 | 指标 | v197 HEAD | v197 本版 | v198 本版（复跑） | 目标 |
|---|---|---|---|---|---|
| 01 城（414 格 / 47 路 / 4 站） | `createSim` | 5.4ms | 6.3ms | 6.4ms | — |
| 01 城 | `tick(79)`（含末尾 snapshot） | **367.1ms** | **17.8ms** | **19.8–20.5ms** | ≤150ms |
| 01 城 | `create+tick(79)` | 372.5ms | 23.4ms | 26.5ms | — |
| 01 城 built（统一容量比 0.7113） | `tick(79)` | — | — | 19.7ms | ≤150ms |
| 01 城 built（统一栋数比 0.6102） | `tick(79)` | — | — | 17.2ms | ≤150ms |
| 01 城 built（逐格 capacity 近似） | `tick(79)` | — | — | 12.5ms | ≤150ms |
| synthetic5k（5041 格 / 16 路） | `tick(79)` | **2121.3ms** | **251.8ms** | **256–259ms** | ≤900ms |
| riverside（1764 格） | `tick(79)` | 606.0ms | 61.7ms | 59.7–60.4ms | — |
| 单 tick p95（测试内） | 1.7k | — | 7.3ms | 6.8–7.0ms | ≤16ms |
| 单 tick p95（测试内） | 5k | — | 22.6ms | 22.9ms | ≤100ms |
| `setBuilt` p95（测试内） | 1.7k tick0 / tick>0 | — | — | 1.0–1.1ms / 0.13–0.17ms | <2ms |

01 城输出（无 built，flat terrain，与 v197 逐位一致）：pop 82027 / jobs 22006 / avgV 46.7 / traffic 0.246·0.837 / metro 1 线 4 站 coverage 0.233 share 0.55 ridership 13387 / demand res 0.410 com 0.550 / fiscal 收 116.43 支 140.42 余 −23.99（无地铁：pop 81240 / jobs 20950 / traffic 0.260·0.873 / 余 −21.49）。`builtRatioAvg=1`。
（v197 HEAD 同输入：pop 91412 / jobs 23737 / avgV 50.3 / fiscal 收 128.52 支 135.52 余 −7.00。）
注：真实 App 里 adapter 传 `terrainAt`（山地/滨江），人口/拥堵与 flat bench 略有差异；revenue 与 01 档历史数字不可直接对比（模型升级）；v198 新增 snapshot 字段（builtRatio/builtRatioAvg）使 hash 与 v197 不同，旧数值字段逐位不变。

## 测试

```bash
node --test tools/qa/sim-core-test.mjs   # 23：旧 6 + v197 9 + v198 8
node --test tools/qa/d6-growth-test.mjs  # 5（D6 回归）
node tools/qa/sim-bench.mjs --check
```

旧 6 + v197 9 测试原样保留并通过（未改旧断言）；新增 8 项（v198 built）覆盖：
1. 无 built 兼容：旧 fixture 既有数值与 HEAD `a103013` 逐位一致（内嵌 golden 基线：riverside/hillside/waternet/metro/tiny 的 pop/jobs/cap/avgV/traffic/metro/demand/fiscal/serviceDemand/coverage/utilization）；built 全 1 / 空 / null / 非法值 / 未知 key 与无 built 同 hash；新字段默认 builtRatio=1、builtRatioAvg=1；
2. built 归一化：对象/Map/数组/项对象等价；key 归一化、clamp 0..1、NaN/null/非法值/未知 key 忽略；
3. 受控 fixture 逐格精确缩放（res/com/mixed；固定 occ=0.5、无路无设施）：全 1=140/240/84 与 60/24；全 0=0；全 0.5=70/120/42 与 30/12；部分 0/1/0.5/0.25=0/240/21 与 30/6；`builtRatioAvg` 0/0.5/0.542；tick(12) 后仍精确；capacity/builtCells 不乘 built；
4. 联动统计（riverside）：0 栋 → pop/jobs=0、serviceDemand/serviceCoverage=0、traffic=0、metro=0（保留 lines/stations）、fiscal.revenue 降为地税、capacity/builtCells/avgLandValue 按用地；0→0.25→0.5→0.75→1 时 pop/jobs/serviceDemand/traffic/revenue 严格单调；demand 可由 stats 复算；无路下 0.5 逐格 ≈ 一半（round1 误差 ≤0.1）；部分格 0/1 逐格精确；metro ridership 随 built 降；
5. `setBuilt` tick0 == `createSim(input+built)`：hash / 全部 stats 逐位一致；Map/[key,val]/连续 setBuilt/replace/未知 key/clamp；tick 后 built 保留且与 fresh 继续一致；
6. `setBuilt` tick>0 增量：all0 立即 pop/jobs=0、serviceDemand/traffic=0、fiscal 降、V/A 不变（不重跑 V/A）；all1 精确恢复；all0→all1 固定点 hash；稀疏 built 经 tick 后保留；从全 0 起 5 步加楼 tick>0 pop 严格单调、未建格保持 0；
7. `loadSim`/`exportSave` roundtrip 含 built（raw+built / raw 无 built / 旧 save 无 built 字段 / plain save 覆盖 raw built / setBuilt 后 save 重放 / metro+built）；确定性、`tick(12)`==12×`tick()`；适配器式每 tick 微调与全程 built 偏差 <1%；tick>0 直接改 built vs 全程 built 允许历史差异（pop ≈ −3.4%，不要求 hash 同）；
8. `setBuilt` 性能：riverside 1764 格 p95 tick0 ≤2ms、tick>0 ≤2ms（实测 ~1.0ms / ~0.15ms）。

## Fixtures

- `riverside / hillside / waternet`：42×42=1764 格，旧 3 城（`FIXTURE_NAMES` 现为 4 项）。
- `metro`（`makeMetroRiverside`）：与 riverside 同城同路同设施 + 2 条十字地铁线（12 站）；用于「有/无地铁」对照。
- `tiny`：2×2；`synthetic5k`：71×71=5041 格压测。

## 已知边界 / 未做（v197/v198）

- 交通是「邻近负荷 / 路段容量」的简化模型，不做 OD/路径分配；路段容量按等级与长度，地铁只做负荷分担与可达性加成。
- 地铁 `share` 对运力敏感（运力不足时下降）；不模拟换乘、拥挤成本、票价。
- 需求是城市级 `res/com` 指数（由 stats 复算）；不预测分区去化，生长选址仍由 D6 候选效用 + 硬约束决定。
- 旧档 `sim/1` 的 `params` 覆盖继续生效；`PARAM_VERSION` 保持 `sim-params/2`（v198 无新参数，仅新增输入 built 与统计字段）。
- `tools/qa/sim-bench.mjs` 的 01 城用 flat terrain；真实 App 以 adapter 的 `terrainAt` 为准。
- v198 built：
  - `builtRatio` 是**外部输入的建成度**（world 侧决定口径：逐格或全城统一）；sim-core 不做楼栋几何/容量一致性校验，只按比例缩放。
  - `builtRatioAvg` 按 `capPop+capJobs` 加权；若某城全为 park（容量 0）则为 0。`builtRatio` 只影响人口/就业及其派生统计，不影响规划容量/地价公式/中心/道路/设施容量。
  - `setBuilt` tick>0 不重放历史、不重跑 V/A/occ（见「一致性与限制」）；若要“改 built 后与全程 built 完全一致”，需 `createSim(input+built)` 重建（adapter.refresh 在输入/built 变化时即如此）。
  - `demand` 的 `occPop` 使用有效入住率（随 built 缩放）；0 栋时 `jobs/pop` 取中性 rel=0；非均匀 built 会改变 jobs/pop 比，从而改变 res/com 需求（如只有商业楼时 com 需求下降）。
  - 0 栋时 `serviceCoverage` 按 t-1 权重加权为 0（设施容量与 raw 覆盖仍在）；`avgLandValue` 仍按用地 V 计算（因拥堵消失可能略升）。
  - 真实 App 接线（world.js，非 sim-core）：`buildCoverage()` 依赖 `growthState.candidates`（候选就绪前为空/ R=null）；FIX-A 已加 `scheduleSimAfterGrowthChange()`（`refreshGrowthCandidates` 末尾 → `adapter.scheduleRefresh()`）与 `scheduleGrowthDemRetry()` 重试链；2026-12-18 实测 `?boot=1` 与 `?notutorial=1` 均在 candidates 就绪后 ~2s 内自动重建到正确 built 值（详见「01 城 / G1 实测」）。adapter 的 `advanceTo` 每 tick 仍负责播放中加楼的增量同步。
