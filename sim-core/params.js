// D2 sim-core parameters. Design authority: 00_总揽/SIM_MODEL.md v1.1 §6 + v197 交通/地铁/需求.
// Keep all model constants here; do not scatter them in formulas.
// v197: traffic / metro / demand 参数组为新增；旧参数名（含 fiscal.facility.metro）保持兼容。

export const PARAM_VERSION = "sim-params/2";

export const DEFAULT_PARAMS = Object.freeze({
  activeRadiusKm: 10,
  maxActiveSettlements: 3,
  maxActiveCells: 20000,

  D_road: 500,
  D_center: 1500,
  w_road: 0.5,
  w_center: 0.35,
  w_service: 0.15,
  w_metro: 0.15, // v197：A 增加地铁项；原三项权重不变，和 >1 时 A 最终 clamp01
  maxCenters: 4,

  V0: 20,
  alphaA: 30,
  alphaC: 20,
  alphaP: 0.6,
  alphaCong: 10, // v197：-alphaCong × congestion 生效（原写死 0）
  alphaMetro: 3, // v197：地价的地铁可达性加成（与 A 的 w_metro 分开；0 可关闭）
  alphaDiv: 10,
  lambdaV: 0.35,

  basePop: Object.freeze({ 1: 280, 2: 480, 3: 1150 }),
  baseJobs: Object.freeze({ 1: 120, 2: 300, 3: 900 }),
  terrainCapWeight: 0.25,

  occPop: Object.freeze({ base: 0.2, A: 0.35, S: 0.25, V: 0.15, C: 0.05, congestion: 0.1 }),
  occJobs: Object.freeze({ base: 0.2, A: 0.4, S: 0.2, V: 0.15, C: 0.05, congestion: 0.1 }),
  occClamp: Object.freeze({ min: 0.1, maxPop: 0.98, maxJobs: 0.95 }),

  service: Object.freeze({
    school: Object.freeze({ radius: 800, capacity: 1800, weight: 0.6 }),
    hospital: Object.freeze({ radius: 1500, capacity: 5000, weight: 0.4 }),
    overloadFactor: 0.7,
    underused: 0.4,
    overcrowded: 0.9,
  }),

  // v197 交通拥堵：
  //   路段容量（每 120m，人当量）按等级；负荷 = Σ 邻近格 (pop + jobsWeight×jobs) × falloff；
  //   falloff = 1 - d/falloffM（d = 格中心到路段距离）；地铁按 cellShare 分担部分负荷。
  traffic: Object.freeze({
    falloffM: 210, // 邻近格影响半径（180–240m）
    pieceM: 120, // 路段切分长度（>120m 的路段等分；曲线短段保留）
    minPieceM: 120, // 短路段容量下限（避免 10–40m 连接段被高估拥堵）
    jobsWeight: 1.0, // 负荷 = pop + jobsWeight × jobs
    slack: 1.35, // 容量裕度：congestion = clamp01(load / (capacity × slack))
    roadCapacity: Object.freeze({ lane: 1600, street: 4200, avenue: 7400, express: 12500 }),
    roadPenalty: 0.35, // A 的 road 项折减：roadAccessEff = exp(-rd/D_road) × (1 - roadPenalty × congestion)；0.35 与 world 生长特征的拥堵折减一致
    metroRelief: 0.55, // 地铁分担：load × (1 - metroRelief × cellMetroShare)
  }),

  // v197 地铁：
  //   站点覆盖 = max(0, 1 - d/coverageM)；coverage = 按 (pop + jobsWeight×jobs) 加权的平均覆盖；
  //   share = 覆盖人群中的地铁分担率 = shareMax × min(1, 运力/覆盖需求)；
  //   ridership = 覆盖需求 × share；cellMetroShare = share × 该格覆盖（= A 的地铁项）。
  metro: Object.freeze({
    coverageM: 800, // 站点覆盖半径（700–900m）
    jobsWeight: 1.0, // 覆盖/客流加权 = pop + jobsWeight × jobs
    stationSpacingM: 900, // 线路未给 stations 时沿 pts 均布兜底站距（含端点）
    stationCapacity: 12000, // 每站每月可承载客流（需求单位）
    shareMax: 0.55, // 覆盖人群中的地铁分担率上限
  }),

  // v197 需求（res/com 0..1）：jobs/pop 平衡 + 住宅入住率 + 服务 + 拥堵修正。
  //   rel = clamp((jobs/pop - jobsPerPopRef) / jobsPerPopSpan, -1, 1)
  //   res = resBase + resJobs×rel + resOcc×(occPop - occRef) + resService×(svc - serviceRef) - resCongestion×cong
  //   com = comBase - comJobs×rel + comPopOcc×(occPop - occRef) + comService×(svc - serviceRef) - comCongestion×cong
  demand: Object.freeze({
    jobsPerPopRef: 0.35, // 岗位/人口 平衡参考值
    jobsPerPopSpan: 0.35, // 归一化跨度
    occRef: 0.5, // 住宅入住率参考
    serviceRef: 0.5, // 服务覆盖参考
    resBase: 0.55,
    resJobs: 0.25,
    resOcc: 0.35,
    resService: 0.15,
    resCongestion: 0.15,
    comBase: 0.55,
    comJobs: 0.35,
    comPopOcc: 0.35,
    comService: 0.15,
    comCongestion: 0.15,
  }),

  fiscal: Object.freeze({
    taxPop: 1,
    taxJob: 1.5,
    taxLand: 0.5,
    roadCost: Object.freeze({ lane: 1, street: 2, avenue: 4, express: 8 }),
    // facility.metro：旧「单设施」口径兼容（仅当 facilities 中出现 type:"metro" 时按此计；正常地铁输入走 metroLine/metroStation）
    facility: Object.freeze({ school: 1, hospital: 3, park: 0.5, metro: 5 }),
    metroLine: 2.5, // v197：每线每月
    metroStation: 0.6, // v197：每站每月
  }),

  cellM: 120,
  cellAreaKm2: 0.0144,
  memoryTicks: 12,
});

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function deepMerge(base, patch) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  if (!isPlainObject(patch)) return out;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    out[key] = isPlainObject(value) && isPlainObject(base?.[key])
      ? deepMerge(base[key], value)
      : value;
  }
  return out;
}

export function mergeParamOverrides(...patches) {
  let out = {};
  for (const patch of patches) {
    if (!patch) continue;
    out = deepMerge(out, patch);
  }
  return out;
}

export function mergeParams(...patches) {
  let merged = { ...DEFAULT_PARAMS, basePop: { ...DEFAULT_PARAMS.basePop }, baseJobs: { ...DEFAULT_PARAMS.baseJobs } };
  for (const patch of patches) {
    if (!patch) continue;
    merged = deepMerge(merged, patch);
  }
  return merged;
}
