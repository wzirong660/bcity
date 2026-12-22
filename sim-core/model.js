// D2 sim-core: single-settlement, deterministic, pure data.
// Design authority: 00_总揽/SIM_MODEL.md v1.1 §2/§3/§5/§9/§11 + v197 交通/地铁/需求/财政.
// No DOM, no Math.random(), no Date.now(), no localStorage.
//
// v197 模型增量（不破坏旧字段；旧 snapshot hash 会因拥堵/V/入住率变化而改变，属模型升级）：
//   - 拥堵：连通路段按等级容量 + 邻近格 (pop + jobsWeight×jobs) 负荷（falloff 210m）；
//           地铁按 cellShare 分担道路负荷；cell.congestion / factors.congestion / stats.traffic。
//   - 地铁：站点 800m 线性覆盖；coverage 按人口/就业加权；share 由运力/覆盖需求推导；
//           ridership = 覆盖需求 × share；进入 A（w_metro × cellAccess）、V（alphaMetro × cellAccess）与拥堵折减。
//   - 需求：jobs/pop 平衡 + 住宅入住率 + 服务 + 拥堵 → stats.demand.res/com。
//   - 财政：成本含 road/facility/metro（metroLine/metroStation；旧 facility.metro 兼容）；balance = revenue - cost。
//   - 性能：实例内缓存 centers/roadDistances/服务 raw/地铁覆盖/拥堵路段索引；snapshot 懒构造。
// 时序：拥堵/服务/地铁加权用上一 tick 的人口/就业（首 tick 用 capacity×0.5 代理），避免同帧循环。
//
// v198 built（建成度）联动（缺省 = 全 1，旧输入/旧测试数值逐位不变；snapshot 新增 builtRatio 字段）：
//   - 输入可选 built: { "i,j": 0..1 }（Map/数组也兼容；缺格 = 1；未知 key 忽略）。
//   - 每格 pop = capPop × occPop × builtRatio；jobs = capJobs × occJobs × builtRatio。
//   - 首 tick 代理（prev 为空）同样乘 builtRatio：0 栋 → serviceDemand/traffic/metro = 0；
//     之后各 tick 的 t-1 权重来自上一 tick 已乘 built 的 pop/jobs。
//   - capacityPop/capacityJobs/avgLandValue/centers/service raw 仍按用地（不乘 built）；
//     fiscal 收入随 pop/jobs 税基变化（地税仍按用地）。
//   - stats.builtRatioAvg = 按容量 (capPop+capJobs) 加权的平均建成度（0..1 round3）；
//     cells[key].builtRatio = round3；worldStats.builtRatioAvg 同步。
//   - demand：jobs/pop 比在统一 built 下不变；occ 用有效入住率 (population/capacityPop)；
//     pop=jobs=0（0 栋）时 rel 取中性 0，避免 0/0 造成“商业需求虚高”，仍可仅由 stats 复算。
//   - sim.setBuilt(map)：tick 0 复位重建（与 createSim(input+built) hash 一致）；tick>0 不重跑 V/A/
//     服务静态索引/道路/center，只更新 builtRatio → pop/jobs（prev 同步）→ 重算 service/metro/traffic
//     聚合与 stats/fiscal；每格 A/V/occ 保持上次 rebuild 值，下一 tick 完整刷新。

import { DEFAULT_PARAMS, PARAM_VERSION, mergeParams, mergeParamOverrides } from "./params.js";
import {
  clamp,
  clamp01,
  distance,
  hashObject,
  isFiniteNumber,
  mean,
  pointSegmentDistance,
  polylineLength,
  round1,
  round2,
  round3,
} from "./geometry.js";
import { normalizeBuilt, normalizeInput } from "./normalize.js";

const TYPES = ["school", "hospital"];
const ROAD_LEVELS = ["lane", "street", "avenue", "express"];

const EMPTY_STATS = () => ({
  population: 0,
  jobs: 0,
  builtCells: 0,
  builtRatioAvg: 0,
  capacityPop: 0,
  capacityJobs: 0,
  avgLandValue: 0,
  serviceCoverage: { school: 0, hospital: 0 },
  serviceCapacity: { school: 0, hospital: 0 },
  serviceDemand: { school: 0, hospital: 0 },
  utilization: { school: 0, hospital: 0 },
  underused: { school: false, hospital: false },
  overcrowded: { school: false, hospital: false },
  traffic: { avgCongestion: 0, maxCongestion: 0, roadKm: 0 },
  metro: { lines: 0, stations: 0, coverage: 0, share: 0, ridership: 0 },
  demand: { res: 0, com: 0 },
  fiscal: { revenue: 0, cost: 0, balance: 0 },
  asOfTick: 0,
});

function cloneStats(stats) {
  const { _roadKm, ...publicStats } = stats;
  return {
    ...publicStats,
    serviceCoverage: { ...stats.serviceCoverage },
    serviceCapacity: { ...stats.serviceCapacity },
    serviceDemand: { ...stats.serviceDemand },
    utilization: { ...stats.utilization },
    underused: { ...stats.underused },
    overcrowded: { ...stats.overcrowded },
    traffic: { ...stats.traffic },
    metro: { ...stats.metro },
    demand: { ...stats.demand },
    fiscal: { ...stats.fiscal },
  };
}

function timeOf(tick) {
  return { year: Math.floor(tick / 12) + 1, month: (tick % 12) + 1 };
}

function cellCapacities(cell, params) {
  const level = clamp(Math.round(cell.level), 1, 3);
  const density = clamp(isFiniteNumber(cell.terrain?.density) ? cell.terrain.density : 1, 0.15, 1);
  const terrainCap = 0.75 + params.terrainCapWeight * density;
  if (cell.use === "res") {
    return { capPop: params.basePop[level] * terrainCap, capJobs: 0 };
  }
  if (cell.use === "com") {
    return { capPop: 0, capJobs: params.baseJobs[level] * terrainCap };
  }
  if (cell.use === "mixed") {
    return {
      capPop: 0.6 * params.basePop[level] * terrainCap,
      capJobs: 0.4 * params.baseJobs[level] * terrainCap,
    };
  }
  return { capPop: 0, capJobs: 0 };
}

function terrainMultipliers(terrain, use) {
  const slope = isFiniteNumber(terrain.slope) ? terrain.slope : null;
  const elev = isFiniteNumber(terrain.elev) ? terrain.elev : null;
  const water = isFiniteNumber(terrain.waterDist) ? terrain.waterDist : null;
  const flood = clamp01(isFiniteNumber(terrain.floodRisk) ? terrain.floodRisk : 0);

  let slopeF = 1;
  if (slope !== null) {
    if (slope <= 0.02) slopeF = 1;
    else if (slope <= 0.05) slopeF = 0.95;
    else if (slope <= 0.08) slopeF = 0.85;
    else if (slope <= 0.14) slopeF = 0.7;
    else slopeF = 0;
  }

  let elevF = 1;
  if (elev !== null) {
    if (elev < 1) elevF = 0;
    else if (elev <= 200) elevF = 1;
    else if (elev <= 400) elevF = 0.9;
    else if (elev <= 700) elevF = 0.8;
    else elevF = 0;
  }

  let waterF = 1;
  if (water !== null) {
    if (water <= 30) waterF = 0.85;
    else if (water <= 150) waterF = 1.2;
    else if (water <= 500) waterF = 1;
    else if (water <= 1500) waterF = 0.9;
    else waterF = 0.85;
  }

  const floodF = use === "res" ? 1 - 0.6 * flood : 1 - 0.3 * flood;
  const terrainValue = slopeF * elevF * waterF * floodF;
  const hazard = clamp01(flood * 0.7 + Math.max(0, (slope ?? 0) - 0.02) / 0.12 * 0.3);
  return { terrainValue, hazard };
}

function connectedRoadsFor(focus, roads) {
  return roads.filter((road) => Array.isArray(road.connectedLocalTo) && road.connectedLocalTo.includes(focus));
}

function computeCenters(cells, seed, params) {
  const com = cells
    .filter((c) => c.use === "com" && c.capJobs > 0)
    .sort((a, b) => (a.i - b.i) || (a.j - b.j));
  if (!com.length) return [{ x: seed.x, y: seed.y, share: 1 }];

  const byKey = new Map(com.map((c) => [c.key, c]));
  const seen = new Set();
  const comps = [];
  for (const start of com) {
    if (seen.has(start.key)) continue;
    const stack = [start];
    const comp = [];
    seen.add(start.key);
    while (stack.length) {
      const cur = stack.pop();
      comp.push(cur);
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (di === 0 && dj === 0) continue;
          const key = `${cur.i + di},${cur.j + dj}`;
          if (seen.has(key)) continue;
          const next = byKey.get(key);
          if (next) {
            seen.add(key);
            stack.push(next);
          }
        }
      }
    }
    const total = comp.reduce((sum, c) => sum + c.capJobs, 0);
    if (total <= 0) continue;
    let x = 0;
    let y = 0;
    for (const c of comp) {
      x += c.x * (c.capJobs / total);
      y += c.y * (c.capJobs / total);
    }
    comps.push({ x: round1(x), y: round1(y), total });
  }

  const allJobs = comps.reduce((sum, c) => sum + c.total, 0);
  const centers = comps
    .sort((a, b) => (b.total - a.total) || (a.x - b.x) || (a.y - b.y))
    .slice(0, params.maxCenters)
    .map((c) => ({ x: c.x, y: c.y, share: allJobs > 0 ? c.total / allJobs : 0 }));
  return centers.length ? centers : [{ x: seed.x, y: seed.y, share: 1 }];
}

// ---------------------------------------------------------------------------
// 服务：静态索引（raw 覆盖只与 cells/facilities 有关，实例内缓存）+ 每 tick 评估（t-1 权重）
// ---------------------------------------------------------------------------

function buildServiceIndex(cells, facilities, focus, params) {
  const byType = {};
  for (const type of TYPES) {
    const list = facilities
      .filter((f) => f.type === type && (!f.settlementId || f.settlementId === focus))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((f) => {
        const raw = new Float64Array(cells.length);
        for (let i = 0; i < cells.length; i++) raw[i] = Math.max(0, 1 - distance(cells[i], f) / f.radius);
        return { id: f.id, capacity: f.capacity, radius: f.radius, raw };
      });
    byType[type] = {
      list,
      has: list.length > 0,
      totalCapacity: list.reduce((sum, f) => sum + f.capacity, 0),
    };
  }
  return {
    byType,
    typeWeight: { school: params.service.school.weight, hospital: params.service.hospital.weight },
  };
}

function evaluateService(index, cells, prev, params, builtRatios) {
  const n = cells.length;
  const perCell = {
    school: new Float64Array(n),
    hospital: new Float64Array(n),
    S: new Float64Array(n),
  };
  const capacity = { school: 0, hospital: 0 };
  const demand = { school: 0, hospital: 0 };
  const coverage = { school: 0, hospital: 0 };
  const utilization = { school: 0, hospital: 0 };
  const has = { school: false, hospital: false };

  // 服务需求权重用 t-1 人口/就业（首 tick 用 capacity×0.5×builtRatio 代理）；school 只用 pop，hospital 用 pop+0.5×jobs。
  const wSchool = new Float64Array(n);
  const wHospital = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const cell = cells[i];
    const b = builtRatios ? builtRatios[i] : 1;
    const pop = prev ? prev.pop[i] : cell.capPop * 0.5 * b;
    const jobs = prev ? prev.jobs[i] : cell.capJobs * 0.5 * b;
    wSchool[i] = pop;
    wHospital[i] = pop + 0.5 * jobs;
  }
  const weightsByType = { school: wSchool, hospital: wHospital };

  for (const type of TYPES) {
    const info = index.byType[type];
    if (!info.has) {
      demand[type] = 0;
      utilization[type] = 0;
      coverage[type] = 0;
      continue;
    }
    has[type] = true;
    const weights = weightsByType[type];
    const svc = perCell[type];
    let totalWeight = 0;
    for (let i = 0; i < n; i++) totalWeight += weights[i];
    let totalDemand = 0;
    for (const facility of info.list) {
      const raw = facility.raw;
      let facilityDemand = 0;
      for (let i = 0; i < n; i++) facilityDemand += weights[i] * raw[i];
      totalDemand += facilityDemand;
      const factor = facility.capacity > 0
        ? (facilityDemand > facility.capacity ? params.service.overloadFactor : 1)
        : 0;
      for (let i = 0; i < n; i++) {
        const value = raw[i] * factor;
        if (value > svc[i]) svc[i] = value;
      }
    }
    capacity[type] = info.totalCapacity;
    demand[type] = totalDemand;
    utilization[type] = info.totalCapacity > 0 ? totalDemand / info.totalCapacity : 0;
    if (totalWeight > 0) {
      let weightedService = 0;
      for (let i = 0; i < n; i++) weightedService += weights[i] * svc[i];
      coverage[type] = weightedService / totalWeight;
    }
  }

  const hasAny = has.school || has.hospital;
  if (hasAny) {
    const tw = index.typeWeight;
    const denom = (has.school ? tw.school : 0) + (has.hospital ? tw.hospital : 0);
    for (let i = 0; i < n; i++) {
      let numerator = 0;
      if (has.school) numerator += tw.school * perCell.school[i];
      if (has.hospital) numerator += tw.hospital * perCell.hospital[i];
      perCell.S[i] = denom > 0 ? clamp01(numerator / denom) : 0;
    }
  }

  const underused = {};
  const overcrowded = {};
  for (const type of TYPES) {
    underused[type] = has[type] && utilization[type] < params.service.underused;
    overcrowded[type] = has[type] && utilization[type] > params.service.overcrowded;
  }

  return {
    perCell,
    has,
    coverage: { school: round3(coverage.school), hospital: round3(coverage.hospital) },
    capacity: { school: Math.round(capacity.school), hospital: Math.round(capacity.hospital) },
    demand: { school: round1(demand.school), hospital: round1(demand.hospital) },
    utilization: { school: round3(utilization.school), hospital: round3(utilization.hospital) },
    underused,
    overcrowded,
  };
}

// ---------------------------------------------------------------------------
// 路距：到最近 connectedLocalTo 道路中心线（上限 1500m），只与 cells/roads 有关，实例内缓存
// ---------------------------------------------------------------------------

function roadDistances(cells, roads) {
  const out = new Float64Array(cells.length);
  const segments = [];
  for (const road of roads) {
    for (let i = 1; i < road.pts.length; i++) segments.push([road.pts[i - 1], road.pts[i]]);
  }
  if (!segments.length) {
    out.fill(1500);
    return out;
  }
  for (let ci = 0; ci < cells.length; ci++) {
    const cell = cells[ci];
    let best = 1500;
    for (const [a, b] of segments) {
      const d = pointSegmentDistance(cell, a, b);
      if (d < best) best = d;
    }
    out[ci] = Math.min(1500, best);
  }
  return out;
}

// ---------------------------------------------------------------------------
// 地铁：站点覆盖（静态）+ 每 tick 按 t-1 人口/就业加权 coverage/share/ridership
// ---------------------------------------------------------------------------

function buildMetroIndex(cells, metro, params) {
  const lines = metro.length;
  const stations = [];
  for (const line of metro) for (const st of line.stations) stations.push(st);
  const cover = new Float64Array(cells.length);
  const coverageM = params.metro.coverageM;
  if (stations.length && coverageM > 0) {
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      let best = 0;
      for (const st of stations) {
        const raw = 1 - distance(cell, st) / coverageM;
        if (raw > best) best = raw;
      }
      cover[i] = clamp01(best);
    }
  }
  return {
    lines,
    stations: stations.length,
    capacity: stations.length * params.metro.stationCapacity,
    cover,
  };
}

function evaluateMetro(index, cells, prev, params, builtRatios) {
  const n = cells.length;
  const out = {
    lines: index.lines,
    stations: index.stations,
    capacity: index.capacity,
    coverage: 0,
    share: 0,
    ridership: 0,
    cover: index.cover,
    coverDemand: 0,
    cellShare: null,
    cellAccess: null,
  };
  if (!index.stations) return out;

  // 加权覆盖/覆盖需求：权重 = pop + jobsWeight × jobs（t-1；首 tick capacity×0.5×builtRatio 代理）
  const jobsWeight = params.metro.jobsWeight;
  let totalWeight = 0;
  let coverDemand = 0;
  for (let i = 0; i < n; i++) {
    const cell = cells[i];
    const b = builtRatios ? builtRatios[i] : 1;
    const pop = prev ? prev.pop[i] : cell.capPop * 0.5 * b;
    const jobs = prev ? prev.jobs[i] : cell.capJobs * 0.5 * b;
    const w = pop + jobsWeight * jobs;
    totalWeight += w;
    coverDemand += w * index.cover[i];
  }
  const coverage = totalWeight > 0 ? coverDemand / totalWeight : 0;
  // 运力：每站每月 stationCapacity；share = 覆盖人群中的分担率 = shareMax × min(1, 运力/覆盖需求)
  const supplyRatio = coverDemand > 0 ? clamp01(index.capacity / coverDemand) : 0;
  const share = coverDemand > 0 ? clamp01(params.metro.shareMax * supplyRatio) : 0;
  // cellMetroShare = 该格需求中走地铁的比例 = share × 该格覆盖；同时作为 A 的地铁可达性项
  const cellShare = new Float64Array(n);
  for (let i = 0; i < n; i++) cellShare[i] = clamp01(share * index.cover[i]);

  out.coverage = round3(coverage);
  out.share = round3(share);
  out.ridership = Math.round(coverDemand * share);
  out.coverDemand = coverDemand;
  out.cellShare = cellShare;
  out.cellAccess = cellShare;
  return out;
}

// ---------------------------------------------------------------------------
// 拥堵：路段容量（等级×长度）+ 邻近格负荷（falloff 210m）；地铁按 cellShare 分担
// ---------------------------------------------------------------------------

function buildTrafficIndex(cells, roads, params) {
  const t = params.traffic;
  const pieceM = t.pieceM;
  const minPieceM = t.minPieceM ?? pieceM;
  const falloffM = t.falloffM;
  const pieces = [];

  for (const road of roads) {
    const level = ROAD_LEVELS.includes(road.level) ? road.level : "street";
    const capPerM = (t.roadCapacity[level] ?? t.roadCapacity.street) / pieceM;
    for (let i = 1; i < road.pts.length; i++) {
      const a = road.pts[i - 1];
      const b = road.pts[i];
      const len = distance(a, b);
      if (len <= 0) continue;
      const parts = Math.max(1, Math.ceil(len / pieceM));
      for (let k = 0; k < parts; k++) {
        const t0 = k / parts;
        const t1 = (k + 1) / parts;
        const pa = { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 };
        const pb = { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 };
        const pieceLen = len * (t1 - t0);
        pieces.push({
          a: pa,
          b: pb,
          len: pieceLen,
          level,
          // 容量 = 每 120m 容量 × max(len, minPieceM)/120 / slack；短路段容量有下限，避免被高估
          capacity: capPerM * Math.max(pieceLen, minPieceM) / t.slack,
          nearby: null,
        });
      }
    }
  }

  const cellIndex = new Map();
  for (let i = 0; i < cells.length; i++) cellIndex.set(`${cells[i].i},${cells[i].j}`, i);
  const cellPieces = cells.map(() => []);
  for (let pi = 0; pi < pieces.length; pi++) {
    const pc = pieces[pi];
    const x0 = Math.floor((Math.min(pc.a.x, pc.b.x) - falloffM) / 120);
    const x1 = Math.floor((Math.max(pc.a.x, pc.b.x) + falloffM) / 120);
    const y0 = Math.floor((Math.min(pc.a.y, pc.b.y) - falloffM) / 120);
    const y1 = Math.floor((Math.max(pc.a.y, pc.b.y) + falloffM) / 120);
    const nearby = [];
    for (let i = x0; i <= x1; i++) {
      for (let j = y0; j <= y1; j++) {
        const ci = cellIndex.get(`${i},${j}`);
        if (ci === undefined) continue;
        const d = pointSegmentDistance(cells[ci], pc.a, pc.b);
        if (d < falloffM) {
          const w = 1 - d / falloffM;
          nearby.push(ci, w);
          cellPieces[ci].push(pi, w);
        }
      }
    }
    pc.nearby = nearby;
  }
  let totalLen = 0;
  for (const pc of pieces) totalLen += pc.len;
  return { pieces, cellPieces, totalLen };
}

function evaluateTraffic(index, cells, prev, metroEval, params, builtRatios) {
  const t = params.traffic;
  const n = cells.length;
  const cellShare = metroEval.cellShare;
  const effDemand = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const cell = cells[i];
    const b = builtRatios ? builtRatios[i] : 1;
    const pop = prev ? prev.pop[i] : cell.capPop * 0.5 * b;
    const jobs = prev ? prev.jobs[i] : cell.capJobs * 0.5 * b;
    let load = pop + t.jobsWeight * jobs;
    if (cellShare) load *= 1 - t.metroRelief * cellShare[i];
    effDemand[i] = load > 0 ? load : 0;
  }

  const pieces = index.pieces;
  const pieceCong = new Float64Array(pieces.length);
  let lenWeighted = 0;
  let maxCong = 0;
  for (let pi = 0; pi < pieces.length; pi++) {
    const pc = pieces[pi];
    const nearby = pc.nearby;
    let load = 0;
    for (let k = 0; k < nearby.length; k += 2) load += nearby[k + 1] * effDemand[nearby[k]];
    const cong = pc.capacity > 0 ? clamp01(load / pc.capacity) : 0;
    pieceCong[pi] = cong;
    lenWeighted += pc.len * cong;
    if (cong > maxCong) maxCong = cong;
  }
  const avg = index.totalLen > 0 ? lenWeighted / index.totalLen : 0;

  // 格拥堵 = 邻近路段拥堵按距离权重加权平均（无邻近路段 = 0）
  const cellCongestion = new Float64Array(n);
  for (let ci = 0; ci < n; ci++) {
    const list = index.cellPieces[ci];
    let sum = 0;
    let weightSum = 0;
    for (let k = 0; k < list.length; k += 2) {
      weightSum += list[k + 1];
      sum += list[k + 1] * pieceCong[list[k]];
    }
    cellCongestion[ci] = weightSum > 0 ? clamp01(sum / weightSum) : 0;
  }

  return {
    avgCongestion: round3(avg),
    maxCongestion: round3(maxCong),
    cellCongestion,
    pieceCong,
    pieceCount: pieces.length,
  };
}

// ---------------------------------------------------------------------------
// 财政：收入 + 道路/设施/地铁成本；balance = 已取整 revenue - 已取整 cost
// ---------------------------------------------------------------------------

function buildFiscalBase(roads, facilities, focus, params) {
  const byLevel = { lane: 0, street: 0, avenue: 0, express: 0 };
  for (const road of roads) {
    const level = byLevel[road.level] !== undefined ? road.level : "street";
    const length = isFiniteNumber(road.lengthM) ? road.lengthM : polylineLength(road.pts);
    byLevel[level] += length / 1000;
  }
  const roadKm = round2(Object.values(byLevel).reduce((sum, v) => sum + v, 0));
  let roadCost = 0;
  for (const [level, km] of Object.entries(byLevel)) roadCost += km * (params.fiscal.roadCost[level] ?? 0);

  const counts = { school: 0, hospital: 0, park: 0, metro: 0 };
  for (const f of facilities) {
    if (f.settlementId && f.settlementId !== focus) continue;
    if (counts[f.type] !== undefined) counts[f.type] += 1;
  }
  let facilityCost = 0;
  for (const [type, count] of Object.entries(counts)) facilityCost += count * (params.fiscal.facility[type] ?? 0);

  return { roadKm, roadCost, facilityCost, counts, byLevel };
}

function fiscalFor(cache, stats, metroEval, params) {
  const f = params.fiscal;
  const builtAreaKm2 = stats.builtCells * params.cellAreaKm2;
  const revenue = stats.population / 1000 * f.taxPop
    + stats.jobs / 1000 * f.taxJob
    + builtAreaKm2 * (stats.avgLandValue / 100) * f.taxLand;
  // 地铁：每线 + 每站；facility.metro 为旧单设施口径（已计入 facilityCost）
  const metroCost = (metroEval.lines * (f.metroLine ?? 0)) + (metroEval.stations * (f.metroStation ?? 0));
  const cost = cache.fiscal.roadCost + cache.fiscal.facilityCost + metroCost;
  const revenueR = round2(revenue);
  const costR = round2(cost);
  return {
    revenue: revenueR,
    cost: costR,
    balance: round2(revenueR - costR),
    roadKm: cache.fiscal.roadKm,
  };
}

// ---------------------------------------------------------------------------
// 需求：纯函数，可单测单调性（jobs/pop 平衡 + 住宅入住率 + 服务 + 拥堵）
// ---------------------------------------------------------------------------

/**
 * 需求指数（res/com，0..1；round3）。可由 snapshot.stats 直接复算：
 *   computeDemand({ population, jobs, capacityPop, capacityJobs,
 *                   avgCongestion: stats.traffic.avgCongestion,
 *                   serviceCoverage: stats.serviceCoverage }, params)
 * 语义：
 *   - jobsPerPop = jobs/pop；rel = clamp((jobsPerPop - jobsPerPopRef)/jobsPerPopSpan, -1, 1)。
 *   - res（住房需求）：岗位相对人口越多（rel↑）越高；住宅入住率 occPop 越高（房源紧）越高；
 *     服务覆盖越高、拥堵越低越高。
 *   - com（商业需求）：人口相对岗位越多（rel↓）越高；住宅入住率 occPop 越高（实际居民多）越高；
 *     服务覆盖越高、拥堵越低越高。
 *   - 单调性：jobs↑（pop 固定）→ res↑、com↓；pop↑（jobs 固定）→ com↑；拥堵↑ → 两者↓；服务↑ → 两者↑。
 *   - capacityJobs 仅作为输入契约保留（当前公式用住宅入住率；商业去化由 growth 侧决定）。
 */
export function computeDemand(input, params = DEFAULT_PARAMS) {
  const d = { ...DEFAULT_PARAMS.demand, ...((params && params.demand) || {}) };
  const src = input && typeof input === "object" ? input : {};
  const population = Math.max(0, Number(src.population) || 0);
  const jobs = Math.max(0, Number(src.jobs) || 0);
  const capacityPop = Math.max(0, Number(src.capacityPop) || 0);
  const congestion = clamp01(Number(src.avgCongestion) || 0);
  const cov = src.serviceCoverage && typeof src.serviceCoverage === "object" ? src.serviceCoverage : {};
  const school = clamp01(Number(cov.school) || 0);
  const hospital = clamp01(Number(cov.hospital) || 0);
  const service = clamp01(0.6 * school + 0.4 * hospital);
  // v198：built=0 → population=jobs=0；0/0 视为中性（rel=0），避免“空城商业需求虚高”；有人口/就业时同旧公式。
  const jobsPerPop = population === 0 && jobs === 0 ? d.jobsPerPopRef : jobs / Math.max(1, population);
  const rel = clamp((jobsPerPop - d.jobsPerPopRef) / d.jobsPerPopSpan, -1, 1);
  const occPop = clamp01(population / Math.max(1, capacityPop));
  const res = clamp01(
    d.resBase
      + d.resJobs * rel
      + d.resOcc * (occPop - d.occRef)
      + d.resService * (service - d.serviceRef)
      - d.resCongestion * congestion,
  );
  const com = clamp01(
    d.comBase
      - d.comJobs * rel
      + d.comPopOcc * (occPop - d.occRef)
      + d.comService * (service - d.serviceRef)
      - d.comCongestion * congestion,
  );
  return { res: round3(res), com: round3(com) };
}

// ---------------------------------------------------------------------------
// 聚合 stats
// ---------------------------------------------------------------------------

function statsFor(derived, cache, service, traffic, metroEval, params, tick) {
  let popSum = 0;
  let jobsSum = 0;
  let capPopSum = 0;
  let capJobsSum = 0;
  let vSum = 0;
  let capWeightSum = 0;
  let builtWeighted = 0;
  for (const d of derived.values()) {
    popSum += d.pop1;
    jobsSum += d.jobs1;
    capPopSum += round1(d.capPop);
    capJobsSum += round1(d.capJobs);
    vSum += Math.round(d.V);
    // v198：builtRatioAvg 按容量（capPop + capJobs）加权；park/ind 等 0 容量格不参与
    const w = d.capPop + d.capJobs;
    if (w > 0) {
      capWeightSum += w;
      builtWeighted += w * d.builtRatio;
    }
  }
  const builtCells = derived.size;
  const population = Math.round(popSum);
  const jobs = Math.round(jobsSum);
  const capacityPop = Math.round(capPopSum);
  const capacityJobs = Math.round(capJobsSum);
  const avgLandValue = builtCells ? round1(vSum / builtCells) : 0;
  const builtRatioAvg = capWeightSum > 0 ? round3(builtWeighted / capWeightSum) : 0;

  const demand = computeDemand({
    population,
    jobs,
    capacityPop,
    capacityJobs,
    avgCongestion: traffic.avgCongestion,
    serviceCoverage: service.coverage,
  }, params);
  const fiscal = fiscalFor(cache, { population, jobs, builtCells, avgLandValue }, metroEval, params);

  return {
    population,
    jobs,
    builtCells,
    builtRatioAvg,
    capacityPop,
    capacityJobs,
    avgLandValue,
    serviceCoverage: service.coverage,
    serviceCapacity: service.capacity,
    serviceDemand: service.demand,
    utilization: service.utilization,
    underused: service.underused,
    overcrowded: service.overcrowded,
    traffic: {
      avgCongestion: traffic.avgCongestion,
      maxCongestion: traffic.maxCongestion,
      roadKm: fiscal.roadKm,
    },
    metro: {
      lines: metroEval.lines,
      stations: metroEval.stations,
      coverage: metroEval.coverage,
      share: metroEval.share,
      ridership: metroEval.ridership,
    },
    demand,
    fiscal: { revenue: fiscal.revenue, cost: fiscal.cost, balance: fiscal.balance },
    asOfTick: tick,
    _roadKm: fiscal.roadKm,
  };
}

function snapshotSettlement(settlement, stats, active, tick) {
  return {
    id: settlement.id,
    seed: { x: settlement.seed.x, y: settlement.seed.y },
    active,
    asOfTick: active ? tick : 0,
    stale: !active,
    partial: false,
    stats: cloneStats(stats),
  };
}

function snapshotFromState(state) {
  const focus = state.focus;
  const settlement = state.settlement;
  const otherIds = state.settlements.filter((s) => s.id !== focus).map((s) => s.id);
  const settlements = state.settlements.map((s) => {
    if (s.id === focus) return snapshotSettlement(s, state.stats, true, state.tickCount);
    return snapshotSettlement(s, { ...EMPTY_STATS(), asOfTick: 0 }, false, state.tickCount);
  });
  const cells = {};
  for (const d of state.derived.values()) {
    cells[d.key] = {
      s: d.settlementId,
      use: d.use,
      level: d.level,
      A: round3(d.A),
      V: Math.round(d.V),
      pop: d.pop1,
      jobs: d.jobs1,
      builtRatio: round3(d.builtRatio),
      congestion: round3(d.congestion),
      metro: round3(d.metroCoverage),
      svc: { school: round3(d.service.school), hospital: round3(d.service.hospital) },
      terrain: {
        slope: d.terrain.slope === null ? null : round3(d.terrain.slope),
        flood: round3(d.terrain.floodRisk),
        water: d.terrain.waterDist === null ? null : round1(d.terrain.waterDist),
        elev: d.terrain.elev === null ? null : round1(d.terrain.elev),
      },
      capPop: round1(d.capPop),
      capJobs: round1(d.capJobs),
      factors: {
        road: round3(d.roadAccessRaw),
        center: round3(d.centerAccess),
        terrain: round3(clamp01(d.terrainValue)),
        service: round3(d.S),
        hazard: round3(d.hazard),
        congestion: round3(d.congestion),
      },
    };
  }
  const worldStats = {
    population: state.stats.population,
    jobs: state.stats.jobs,
    builtRatioAvg: state.stats.builtRatioAvg,
    settlements: state.settlements.length,
    activeSettlements: 1,
    staleSettlements: otherIds.length,
    avgLandValue: state.stats.avgLandValue,
    preparedKm2: null,
    roadKm: state.stats._roadKm,
    ugbPieces: settlement.ugb.length,
  };
  const snapshot = {
    v: "sim/1",
    tick: state.tickCount,
    time: timeOf(state.tickCount),
    focus,
    active: {
      settlements: [focus],
      cells: state.derived.size,
      mode: "whole",
      partial: false,
      stale: otherIds,
    },
    settlements,
    worldStats,
    cells,
  };
  snapshot.hash = hashObject(snapshot);
  return snapshot;
}

export class SimCore {
  constructor(normalized, params, options = {}) {
    const save = options.save ?? null;
    this.params = params;
    this.paramOverrides = options.paramOverrides ?? {};
    this.worldRevision = Number.isFinite(Number(save?.worldRev)) ? Number(save.worldRev) : normalized.worldRevision;
    this.worldSeed = normalized.worldSeed;
    this.settlements = normalized.settlements;
    this.cells = normalized.cells;
    this.roads = normalized.roads;
    this.facilities = normalized.facilities;
    this.metro = normalized.metro;
    this.seed = normalized.seed;
    this.tickCount = Number.isFinite(Number(save?.tick)) ? Math.max(0, Math.floor(Number(save.tick))) : 0;
    this.focus = save?.focus && normalized.settlements.some((s) => s.id === save.focus)
      ? save.focus
      : normalized.focus;
    this.settlement = normalized.settlements.find((s) => s.id === this.focus) ?? normalized.settlements[0];
    // v198：建成度表（canonical cell key → 0..1；缺省 = 1；只存非默认项，值为 1 等价缺省）。
    // save.built（若存在）已在 createSim 中覆盖 raw.built。
    this.built = new Map();
    if (normalized.built instanceof Map) {
      for (const [key, ratio] of normalized.built) if (ratio !== 1) this.built.set(key, ratio);
    }
    // 运行态：prev 按 cells 索引对齐（Float64Array）；memory 为每格 12-tick 环（只存运行态，不持久化）
    this.prev = null;
    this.memory = [];
    this.cache = null;
    this.derived = new Map();
    this.stats = { ...EMPTY_STATS(), id: this.focus };
    this.metroStats = null;
    this.trafficStats = null;
    this.lastSnapshot = null;
    this.rebuild();
  }

  // 实例内只算一次：cells 基础量 / centers / roadDistances / 服务 raw / 地铁覆盖 / 拥堵路段索引 / 财政路网基数
  buildCache() {
    const focus = this.focus;
    const settlement = this.settlement;
    const cells = this.cells
      .filter((c) => c.settlementId === focus)
      .map((c) => {
        const caps = cellCapacities(c, this.params);
        const terr = terrainMultipliers(c.terrain, c.use);
        return { ...c, ...caps, terrainValue: terr.terrainValue, hazard: terr.hazard };
      })
      .sort((a, b) => (a.i - b.i) || (a.j - b.j));
    const roads = connectedRoadsFor(focus, this.roads);
    // v223（审查 Q11）：零建成格不再抛错（否则新档整地/修路/画区阶段整个开局降级 estimate、第一栋楼出现后数字跳变）；
    // 空城市走同一套 builder 的空数组分支 → 合法空快照（pop/jobs=0，道路/财政等只读统计照常）。
    if (!cells.length) {
      return {
        focus, cells: [], roads,
        centers: computeCenters([], settlement.seed, this.params),
        roadDist: roadDistances([], roads),
        serviceIndex: buildServiceIndex([], this.facilities, focus, this.params),
        metroIndex: buildMetroIndex([], this.metro, this.params),
        trafficIndex: buildTrafficIndex([], roads, this.params),
        fiscal: buildFiscalBase(roads, this.facilities, focus, this.params),
      };
    }

    const centers = computeCenters(cells, settlement.seed, this.params);
    const roadDist = roadDistances(cells, roads);
    const serviceIndex = buildServiceIndex(cells, this.facilities, focus, this.params);
    const metroIndex = buildMetroIndex(cells, this.metro, this.params);
    const trafficIndex = buildTrafficIndex(cells, roads, this.params);
    const fiscal = buildFiscalBase(roads, this.facilities, focus, this.params);
    return { focus, cells, roads, centers, roadDist, serviceIndex, metroIndex, trafficIndex, fiscal };
  }

  ensureCache() {
    if (!this.cache || this.cache.focus !== this.focus) {
      this.cache = this.buildCache();
      this.prev = null;
      this.memory = this.cache.cells.map(() => ({ a: [], v: [], growth: [] }));
    }
    return this.cache;
  }

  // 复位运行态历史（prev/memory），保留静态缓存；tick 0 的 setBuilt 用它回到“刚构造”状态。
  resetRuntime() {
    const cache = this.ensureCache();
    this.prev = null;
    const n = cache.cells.length;
    if (!Array.isArray(this.memory) || this.memory.length !== n) {
      this.memory = cache.cells.map(() => ({ a: [], v: [], growth: [] }));
      return;
    }
    for (let i = 0; i < n; i++) {
      const r = this.memory[i];
      if (!r) {
        this.memory[i] = { a: [], v: [], growth: [] };
        continue;
      }
      if (r.a.length) r.a.length = 0;
      if (r.v.length) r.v.length = 0;
      if (r.growth.length) r.growth.length = 0;
    }
  }

  rebuild() {
    const cache = this.ensureCache();
    const params = this.params;
    const { cells, centers, roadDist, serviceIndex, metroIndex, trafficIndex } = cache;
    const prev = this.prev;
    const n = cells.length;
    // v198：每格建成度（缺省 1）；0 栋 → pop/jobs 0，首 tick 代理同样按 built 缩放
    const builtMap = this.built;
    const builtRatios = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const k = cells[i].key;
      builtRatios[i] = builtMap.has(k) ? builtMap.get(k) : 1;
    }

    // 步 3：服务（t-1 权重）；步 3b：地铁加权；步 3c：拥堵（t-1 pop/jobs 负荷 + 地铁分担）
    const service = evaluateService(serviceIndex, cells, prev, params, builtRatios);
    const metroEval = evaluateMetro(metroIndex, cells, prev, params, builtRatios);
    const traffic = evaluateTraffic(trafficIndex, cells, prev, metroEval, params, builtRatios);

    const derived = new Map();
    const nextPrev = {
      pop: new Float64Array(n),
      jobs: new Float64Array(n),
      V: new Float64Array(n),
      A: new Float64Array(n),
    };
    const memory = this.memory;
    const memoryTicks = params.memoryTicks;
    const t = params.traffic;
    const occPopP = params.occPop;
    const occJobsP = params.occJobs;
    const occMin = params.occClamp.min;

    for (let i = 0; i < n; i++) {
      const cell = cells[i];
      const S = service.perCell.S[i];
      const rd = roadDist[i];
      let centerDist = 0;
      let centerAccess = 0;
      if (centers.length) {
        centerDist = Math.min(...centers.map((c) => distance(cell, c)));
        for (const c of centers) centerAccess += c.share * Math.exp(-distance(cell, c) / params.D_center);
      }
      centerAccess = clamp01(centerAccess);

      const cellCong = traffic.cellCongestion[i];
      const metroAccess = metroEval.cellAccess ? metroEval.cellAccess[i] : 0;
      const metroCoverage = metroIndex.cover[i];
      // A 的 road 项受拥堵折减（选型：A 里体现；factors.road 保留原始 exp(-rd/D_road)）
      const roadAccessRaw = Math.exp(-rd / params.D_road);
      const roadAccessEff = roadAccessRaw * (1 - t.roadPenalty * cellCong);
      const A = clamp01(
        params.w_road * roadAccessEff
        + params.w_center * centerAccess
        + params.w_service * S
        + params.w_metro * metroAccess,
      );
      const ring = memory[i];
      const memory12 = ring && ring.a.length ? mean(ring.a) : A;
      const Aeff = clamp01(0.85 * A + 0.15 * memory12);
      const C = 0.5 * centerAccess + 0.5 * S;
      // V：拥堵惩罚 -alphaCong×congestion 与地铁可达性 +alphaMetro×metroAccess 生效；其余保持 SIM_MODEL §5.3
      const Vraw = clamp(
        (params.V0 + params.alphaA * Aeff + params.alphaC * C)
          * cell.terrainValue
          * (1 - params.alphaP * 0)
          - params.alphaCong * cellCong
          + params.alphaMetro * metroAccess
          + params.alphaDiv * 0.5,
        0,
        100,
      );
      const priorV = prev ? prev.V[i] : NaN;
      const V = Number.isFinite(priorV)
        ? clamp(priorV + params.lambdaV * (Vraw - priorV), 0, 100)
        : Vraw;
      const occPop = clamp(
        occPopP.base
          + occPopP.A * Aeff
          + occPopP.S * S
          + occPopP.V * (V / 100)
          + occPopP.C * centerAccess
          - (occPopP.congestion ?? 0) * cellCong,
        occMin,
        params.occClamp.maxPop,
      );
      const occJobs = clamp(
        occJobsP.base
          + occJobsP.A * Aeff
          + occJobsP.S * S
          + occJobsP.V * (V / 100)
          + occJobsP.C * centerAccess
          - (occJobsP.congestion ?? 0) * cellCong,
        occMin,
        params.occClamp.maxJobs,
      );
      // v198：人口/就业随建成度等比缩放；capacity 仍是规划容量（不乘 built）
      const builtRatio = builtRatios[i];
      const pop = cell.capPop * occPop * builtRatio;
      const jobs = cell.capJobs * occJobs * builtRatio;
      const d = {
        ...cell,
        A,
        Aeff,
        memory12,
        roadAccessRaw,
        roadAccessEff,
        roadDist: rd,
        centerDist,
        centerAccess,
        S,
        Vraw,
        V,
        occPop,
        occJobs,
        builtRatio,
        pop,
        jobs,
        pop1: round1(pop),
        jobs1: round1(jobs),
        congestion: cellCong,
        metroCoverage,
        metroAccess,
        service: { school: service.perCell.school[i], hospital: service.perCell.hospital[i] },
        factors: {
          road: round3(roadAccessRaw),
          center: round3(centerAccess),
          terrain: round3(clamp01(cell.terrainValue)),
          service: round3(S),
          hazard: round3(cell.hazard),
          congestion: round3(cellCong),
        },
      };
      derived.set(cell.key, d);

      nextPrev.pop[i] = pop;
      nextPrev.jobs[i] = jobs;
      nextPrev.V[i] = V;
      nextPrev.A[i] = A;

      const r = ring ?? { a: [], v: [], growth: [] };
      r.a.push(A);
      r.v.push(V);
      r.growth.push(0);
      if (r.a.length > memoryTicks) {
        r.a = r.a.slice(-memoryTicks);
        r.v = r.v.slice(-memoryTicks);
        r.growth = r.growth.slice(-memoryTicks);
      }
      memory[i] = r;
    }

    const stats = statsFor(derived, cache, service, traffic, metroEval, params, this.tickCount);

    this.centers = centers;
    this.service = service;
    this.metroStats = metroEval;
    this.trafficStats = traffic;
    this.derived = derived;
    this.stats = stats;
    this.prev = nextPrev;
    // snapshot 懒构造：这里只标脏，tick()/snapshot() 时再算一次
    this.lastSnapshot = null;
    return this;
  }

  snapshot() {
    if (!this.lastSnapshot) this.lastSnapshot = snapshotFromState(this);
    return this.lastSnapshot;
  }

  // v198：built 表导出为普通对象（按 key 排序，确定性；只含显式非默认项）。
  builtObject() {
    const out = {};
    for (const key of [...this.built.keys()].sort()) out[key] = this.built.get(key);
    return out;
  }

  // v198：增量更新建成度（新增公开方法）。
  // - 默认 patch：只更新 map 给出的格（值为 1 等价恢复默认）；未给出的格保持当前 built。
  // - options.replace === true：整表替换（未给出的格 = 1；map 为 null/undefined 时重置为全 1）。
  // - tick 0：复位运行态并用新 built 干净 rebuild → 与 createSim({...input, built}) 逐位/hash 一致。
  // - tick > 0：不重跑 V/A/道路/center 与静态服务索引；按当前 occPop/occJobs × 新 builtRatio 重算
  //   pop/jobs（并同步 prev.pop/jobs），再用更新后的 prev 重算 service/metro/traffic 聚合与
  //   stats（serviceDemand/traffic/metro/demand/fiscal）→ 下一 tick 的 t-1 权重即时反映新楼栋。
  //   每格 A/V/occ/S/congestion 保持上次 rebuild 值，下一 tick 完整 rebuild 时统一刷新。
  // 返回 this（与 rebuild() 一致）；不强制构造 snapshot —— 懒 snapshot 失效，按需 sim.snapshot() 取最新。
  setBuilt(map, options = {}) {
    const replace = !!(options && options.replace);
    const next = normalizeBuilt(map);
    if (next === null && !replace) return this;
    let changed = false;
    const apply = (key, ratio) => {
      const cur = this.built.has(key) ? this.built.get(key) : 1;
      if (cur === ratio) return;
      changed = true;
      if (ratio === 1) this.built.delete(key);
      else this.built.set(key, ratio);
    };
    if (next === null || replace) {
      const keep = new Map();
      if (next) for (const [key, ratio] of next) if (ratio !== 1) keep.set(key, ratio);
      if (keep.size !== this.built.size) changed = true;
      else for (const [key, ratio] of keep) if (this.built.get(key) !== ratio) { changed = true; break; }
      this.built = keep;
    } else {
      for (const [key, ratio] of next) apply(key, ratio);
    }
    if (!changed) return this;
    if (this.tickCount === 0 || !this.prev) {
      // tick 0：复位运行态后按新 built 做一次干净 rebuild → 与 createSim(input+built) 一致
      this.resetRuntime();
      this.rebuild();
      return this;
    }
    this.applyBuiltIncremental();
    return this;
  }

  // tick > 0 的增量重算（不推进 tick、不写 memory 环、不重跑 V/A/occ）
  applyBuiltIncremental() {
    const cache = this.ensureCache();
    const { cells, serviceIndex, metroIndex, trafficIndex } = cache;
    const n = cells.length;
    const built = this.built;
    const ratios = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const k = cells[i].key;
      ratios[i] = built.has(k) ? built.get(k) : 1;
    }
    const prev = this.prev;
    for (let i = 0; i < n; i++) {
      const cell = cells[i];
      const d = this.derived.get(cell.key);
      if (!d) continue;
      const r = ratios[i];
      const pop = cell.capPop * d.occPop * r;
      const jobs = cell.capJobs * d.occJobs * r;
      d.builtRatio = r;
      d.pop = pop;
      d.jobs = jobs;
      d.pop1 = round1(pop);
      d.jobs1 = round1(jobs);
      prev.pop[i] = pop;
      prev.jobs[i] = jobs;
    }
    const service = evaluateService(serviceIndex, cells, prev, this.params, ratios);
    const metroEval = evaluateMetro(metroIndex, cells, prev, this.params, ratios);
    const traffic = evaluateTraffic(trafficIndex, cells, prev, metroEval, this.params, ratios);
    this.service = service;
    this.metroStats = metroEval;
    this.trafficStats = traffic;
    this.stats = statsFor(this.derived, cache, service, traffic, metroEval, this.params, this.tickCount);
    this.lastSnapshot = null;
  }

  tick(n = 1) {
    const count = Math.max(0, Math.floor(Number(n) || 0));
    for (let i = 0; i < count; i++) {
      this.tickCount += 1;
      this.rebuild();
    }
    return this.snapshot();
  }

  setFocus(id) {
    if (!this.settlements.some((s) => s.id === id)) throw new Error(`sim-core: unknown settlement ${id}`);
    if (id === this.focus) return this.snapshot();
    this.focus = id;
    this.settlement = this.settlements.find((s) => s.id === id);
    // 焦点变化：缓存（centers/roadDist/服务 raw/地铁覆盖/拥堵索引）与运行态历史全部失效
    this.cache = null;
    this.prev = null;
    this.memory = [];
    this.rebuild();
    return this.snapshot();
  }

  explainCell(key) {
    const d = this.derived.get(key);
    if (!d) return null;
    const metroShare = this.metroStats ? this.metroStats.share : 0;
    return {
      key,
      factors: { ...d.factors },
      roadDist: round1(d.roadDist),
      centerDist: round1(d.centerDist),
      builtRatio: round3(d.builtRatio),
      occupancyPop: round3(d.occPop),
      occupancyJobs: round3(d.occJobs),
      congestion: round3(d.congestion),
      metro: {
        coverage: round3(d.metroCoverage),
        access: round3(d.metroAccess),
        share: round3(metroShare),
      },
      demand: { ...this.stats.demand },
      roadAccess: round3(d.roadAccessRaw),
      roadAccessEff: round3(d.roadAccessEff),
      labels: { use: d.use, level: d.level },
      params: { version: PARAM_VERSION, status: "placeholder" },
    };
  }

  explainSettlement(id) {
    if (id !== this.focus) return null;
    return {
      id,
      stats: cloneStats(this.stats),
      deltas: null,
      flags: { hasDeltas: false },
      traffic: { ...this.stats.traffic },
      metro: { ...this.stats.metro },
      demand: { ...this.stats.demand },
    };
  }

  exportSave() {
    return {
      v: "sim/1",
      tick: this.tickCount,
      focus: this.focus,
      worldRev: this.worldRevision,
      params: JSON.parse(JSON.stringify(this.paramOverrides)),
      // v198：保存当前 built 表（只含非默认项；空对象 = 全 1）。loadSim 时 save.built 优先于 raw.built。
      built: this.builtObject(),
      settlementStats: [{
        id: this.focus,
        asOfTick: this.tickCount,
        stale: false,
        stats: cloneStats(this.stats),
      }],
      statsAsOf: this.tickCount,
    };
  }
}

export function createSim(raw, options = {}) {
  const save = options.save ?? null;
  if (save && save.v !== "sim/1") throw new Error(`sim-core: unsupported save v=${save.v}`);
  const paramOverrides = mergeParamOverrides(raw?.params, options.params, save?.params);
  const params = mergeParams(paramOverrides);
  const normalized = normalizeInput(raw, params);
  // v198：save.built（存在时，含空对象 {}）优先于 raw.built；旧存档无 built 字段 → 沿用 raw.built（缺省全 1）。
  if (save && save.built !== undefined) {
    const saveBuilt = normalizeBuilt(save.built);
    if (saveBuilt !== null) normalized.built = saveBuilt;
  }
  return new SimCore(normalized, params, { ...options, save, paramOverrides });
}

export function loadSim(save, raw) {
  if (!save || save.v !== "sim/1") throw new Error("sim-core: invalid simSave");
  const targetTick = Math.max(0, Math.floor(Number(save.tick) || 0));
  // Replay from tick 0 so runtime history (memory12/EMA) is reconstructed deterministically.
  const sim = createSim(raw, { save: { ...save, tick: 0 } });
  if (targetTick > 0) sim.tick(targetTick);
  return sim;
}

export { DEFAULT_PARAMS, PARAM_VERSION };
