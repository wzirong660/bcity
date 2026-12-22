// Input adapter: C-layer-ish fixture / world data -> D2 normalized input.
// This layer never mutates the caller's objects.
// v197: accepts `metro: [{ id, pts:[{x,y}], stations:[{x,y,name?}] }]` (default []) and
//       top-level `metroStations` is intentionally NOT required (adapter assigns stations to lines);
//       a line without `stations` gets endpoint+spacing fallback stations at `params.metro.stationSpacingM`.
// v198: accepts optional `built: { "i,j": 0..1 }`（也兼容 Map / 数组 / {key|i,j,built|ratio} 项）；
//       缺省/缺格 = 1（旧行为逐位不变）；key 归一化到 `${i},${j}`（与 land key 一致）；ratio clamp 0..1；
//       NaN/非法 key 忽略；未知 key 保留但不参与任何格计算（等价忽略）。

import { clamp, clamp01, distance, isFiniteNumber } from "./geometry.js";

const CELL_M = 120;
const ROAD_LEVELS = ["lane", "street", "avenue", "express"];
const FACILITY_TYPES = ["school", "hospital", "metro"]; // metro：旧「单设施」输入兼容（成本走 fiscal.facility.metro）

function hasUse(value) {
  return value === "res" || value === "com" || value === "park" || value === "mixed" || value === "ind";
}

function normalizeLevel(level) {
  const n = Number(level);
  if (!Number.isFinite(n)) return 1;
  return clamp(Math.round(n), 1, 3);
}

function normalizeTerrain(raw) {
  const t = raw && typeof raw === "object" ? raw : {};
  const densityRaw = t.density ?? t.terrainBias?.density ?? 1;
  return {
    elev: isFiniteNumber(t.elev) ? t.elev : null,
    slope: isFiniteNumber(t.slope) ? t.slope : null,
    waterDist: isFiniteNumber(t.waterDist) ? t.waterDist : null,
    floodRisk: clamp01(isFiniteNumber(t.floodRisk) ? t.floodRisk : 0),
    scenic: clamp01(isFiniteNumber(t.scenic) ? t.scenic : 0),
    buildable: t.buildable !== false,
    density: clamp(isFiniteNumber(densityRaw) ? densityRaw : 1, 0.15, 1),
  };
}

function parseKey(key) {
  const parts = String(key).split(",");
  if (parts.length !== 2) return null;
  const i = Number(parts[0]);
  const j = Number(parts[1]);
  if (!Number.isFinite(i) || !Number.isFinite(j)) return null;
  return { i, j };
}

function parsePts(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const p of raw) {
    if (Array.isArray(p)) {
      const x = Number(p[0]);
      const y = Number(p[1]);
      if (isFiniteNumber(x) && isFiniteNumber(y)) out.push({ x, y });
    } else if (p && typeof p === "object") {
      const x = Number(p.x);
      const y = Number(p.y);
      if (isFiniteNumber(x) && isFiniteNumber(y)) out.push({ x, y });
    }
  }
  return out;
}

function normalizeStations(raw) {
  const out = [];
  const seen = new Set();
  for (const entry of Array.isArray(raw) ? raw : []) {
    if (!entry || typeof entry !== "object") continue;
    const x = Number(entry.x);
    const y = Number(entry.y);
    if (!isFiniteNumber(x) || !isFiniteNumber(y)) continue;
    const key = `${Math.round(x)},${Math.round(y)}`; // 1m 去重：只去掉同线重复站（如端点兜底与既有站重合）
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ x, y, name: entry.name !== undefined && entry.name !== null && entry.name !== "" ? String(entry.name) : null });
  }
  return out;
}

// 线路没有显式 stations 时的兜底：首端点 + 沿折线每 spacingM 一站 + 末端点。
function autoStations(pts, spacingM) {
  const spacing = Math.max(100, Number(spacingM) || 900);
  const out = [{ x: pts[0].x, y: pts[0].y, name: null }];
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const L = distance(a, b);
    if (L <= 0) continue;
    let t = 0;
    while (acc + (L - t) >= spacing) {
      t += spacing - acc;
      acc = 0;
      out.push({ x: a.x + (b.x - a.x) * (t / L), y: a.y + (b.y - a.y) * (t / L), name: null });
    }
    acc += L - t;
  }
  const last = pts[pts.length - 1];
  const q = out[out.length - 1];
  if (distance(last, q) > 1) out.push({ x: last.x, y: last.y, name: null });
  return out;
}

function normalizeMetro(raw, params) {
  const out = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    if (!entry || typeof entry !== "object") continue;
    const pts = parsePts(entry.pts);
    if (pts.length < 2) continue;
    let stations = normalizeStations(entry.stations);
    if (!stations.length) stations = autoStations(pts, params?.metro?.stationSpacingM);
    out.push({ id: String(entry.id ?? `m${out.length + 1}`), pts, stations });
  }
  return out;
}

function eachLand(raw, visit) {
  if (!raw) return;
  if (raw instanceof Map) {
    for (const [key, value] of raw) visit(key, value);
    return;
  }
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (Array.isArray(entry) && entry.length >= 2) {
        visit(entry[0], entry[1]);
      } else if (entry && typeof entry === "object") {
        const key = entry.key ?? (entry.i !== undefined && entry.j !== undefined ? `${entry.i},${entry.j}` : null);
        if (key !== null) visit(key, entry);
      }
    }
    return;
  }
  if (typeof raw === "object") {
    for (const [key, value] of Object.entries(raw)) visit(key, value);
  }
}

function normalizeSettlements(raw, focusFallback, seedFallback) {
  const list = Array.isArray(raw) && raw.length
    ? raw
    : [{ id: focusFallback, seed: seedFallback }];
  const out = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const id = String(entry.id ?? `s${out.length + 1}`);
    const seed = entry.seed && isFiniteNumber(entry.seed.x) && isFiniteNumber(entry.seed.y)
      ? { x: entry.seed.x, y: entry.seed.y, source: entry.seed.source ?? "fixture" }
      : { x: seedFallback.x, y: seedFallback.y, source: "fixture" };
    const ugbRaw = Array.isArray(entry.ugb) ? entry.ugb : [];
    const ugb = [];
    for (const patch of ugbRaw) {
      if (!patch || typeof patch !== "object") continue;
      const cells = Array.isArray(patch.cells)
        ? patch.cells.map(String)
        : patch.cells instanceof Set
          ? [...patch.cells].map(String)
          : [];
      if (!cells.length) continue;
      ugb.push({
        id: String(patch.id ?? `u${ugb.length + 1}`),
        settlementId: String(patch.settlementId ?? id),
        cells,
        seedDist: Number.isFinite(Number(patch.seedDist)) ? Number(patch.seedDist) : 0,
        connectedLocal: patch.connectedLocal !== false,
        interConnected: patch.interConnected === true,
        source: patch.source ?? "fixture",
        createdAt: Number.isFinite(Number(patch.createdAt)) ? Number(patch.createdAt) : 0,
      });
    }
    out.push({
      id,
      name: entry.name ?? null,
      seed,
      ugb,
      createdAt: Number.isFinite(Number(entry.createdAt)) ? Number(entry.createdAt) : 0,
    });
  }
  return out;
}

// v198 built（建成度）归一化：返回 Map<canonicalKey, 0..1>；输入缺省/null → null（调用方按全 1 处理）。
// 支持：{ "i,j": ratio } / Map / [[key, ratio], ...] / [{ key|cell|i,j, built|ratio|coverage|value }, ...]。
export function normalizeBuilt(raw) {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "object") return null;
  const out = new Map();
  const visit = (key, value) => {
    if (key === null || key === undefined) return;
    let val = value;
    if (val && typeof val === "object") {
      val = val.built ?? val.ratio ?? val.coverage ?? val.value;
    }
    if (val === null || val === undefined || val === "") return;
    const n = Number(val);
    if (!Number.isFinite(n)) return;
    const parsed = parseKey(key);
    if (!parsed) return;
    out.set(`${parsed.i},${parsed.j}`, clamp(n, 0, 1));
  };
  if (raw instanceof Map) {
    for (const [key, value] of raw) visit(key, value);
  } else if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (Array.isArray(entry)) {
        if (entry.length >= 2) visit(entry[0], entry[1]);
      } else if (entry && typeof entry === "object") {
        const key = entry.key ?? entry.cell ?? (entry.i !== undefined && entry.j !== undefined ? `${entry.i},${entry.j}` : null);
        if (key === null) continue;
        const value = entry.built ?? entry.ratio ?? entry.coverage ?? entry.value;
        visit(key, value);
      }
    }
  } else {
    for (const [key, value] of Object.entries(raw)) visit(key, value);
  }
  return out;
}

export function normalizeInput(raw, params) {
  const source = raw && typeof raw === "object" ? raw : {};
  const seedFallback = source.seed && isFiniteNumber(source.seed.x) && isFiniteNumber(source.seed.y)
    ? { x: source.seed.x, y: source.seed.y, source: source.seed.source ?? "fixture" }
    : { x: 2500, y: 2500, source: "fixture" };
  const focusFallback = String(source.focus ?? "s1");
  const settlements = normalizeSettlements(source.settlements, focusFallback, seedFallback);
  if (!settlements.length) throw new Error("normalizeInput: no settlements");
  const focus = settlements.some((s) => s.id === focusFallback) ? focusFallback : settlements[0].id;

  const ugbIndex = new Map();
  for (const settlement of settlements) {
    for (const patch of settlement.ugb) {
      for (const key of patch.cells) if (!ugbIndex.has(key)) ugbIndex.set(key, settlement.id);
    }
  }

  const terrainAt = typeof source.terrainAt === "function" ? source.terrainAt : null;
  const cells = [];
  eachLand(source.land, (key, value) => {
    if (!value || typeof value !== "object") return;
    const parsed = parseKey(key);
    if (!parsed) return;
    const { i, j } = parsed;
    const use = value.use ?? value.type;
    if (!hasUse(use)) return;
    const x = (i + 0.5) * CELL_M;
    const y = (j + 0.5) * CELL_M;
    const terrain = normalizeTerrain(value.terrain ?? (terrainAt ? terrainAt(x, y) : null));
    const settlementId = String(value.settlementId ?? ugbIndex.get(`${i},${j}`) ?? focus);
    cells.push({
      i,
      j,
      key: `${i},${j}`,
      x,
      y,
      use,
      level: normalizeLevel(value.level),
      settlementId,
      builtAt: Number.isFinite(Number(value.builtAt)) ? Number(value.builtAt) : 0,
      terrain,
    });
  });
  cells.sort((a, b) => (a.i - b.i) || (a.j - b.j));

  const roads = [];
  for (const entry of Array.isArray(source.roads) ? source.roads : []) {
    if (!entry || typeof entry !== "object") continue;
    const pts = parsePts(entry.pts);
    if (pts.length < 2) continue;
    const connectedRaw = entry.connectedLocalTo;
    const connectedLocalTo = Array.isArray(connectedRaw)
      ? connectedRaw.map(String)
      : typeof connectedRaw === "string"
        ? [connectedRaw]
        : entry.connected === true
          ? [focus]
          : [];
    roads.push({
      id: String(entry.id ?? `r${roads.length + 1}`),
      level: ROAD_LEVELS.includes(entry.level) ? entry.level : "street",
      pts,
      connectedLocalTo,
      settlementId: entry.settlementId ?? null,
      bridgeSegments: Array.isArray(entry.bridgeSegments) ? entry.bridgeSegments.slice() : [],
      builtAt: Number.isFinite(Number(entry.builtAt)) ? Number(entry.builtAt) : 0,
      lengthM: Number.isFinite(Number(entry.lengthM)) ? Number(entry.lengthM) : null,
    });
  }

  roads.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const facilities = [];
  for (const entry of Array.isArray(source.facilities) ? source.facilities : []) {
    if (!entry || typeof entry !== "object") continue;
    const type = entry.type;
    if (!FACILITY_TYPES.includes(type)) continue;
    const def = params.service[type] ?? null; // metro 为旧单设施口径，无服务半径/容量
    const x = Number(entry.x);
    const y = Number(entry.y);
    if (!isFiniteNumber(x) || !isFiniteNumber(y)) continue;
    facilities.push({
      id: String(entry.id ?? `f${facilities.length + 1}`),
      type,
      x,
      y,
      radius: Number.isFinite(Number(entry.radius)) ? Number(entry.radius) : (def ? def.radius : 0),
      capacity: Number.isFinite(Number(entry.capacity)) ? Number(entry.capacity) : (def ? def.capacity : 0),
      settlementId: entry.settlementId ?? null,
    });
  }
  facilities.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const metro = normalizeMetro(source.metro, params);

  return {
    focus,
    settlements,
    cells,
    roads,
    facilities,
    metro,
    built: normalizeBuilt(source.built) ?? new Map(),
    worldRevision: Number.isFinite(Number(source.worldRevision)) ? Number(source.worldRevision) : 0,
    worldSeed: source.worldSeed ?? 0,
    seed: seedFallback,
  };
}
