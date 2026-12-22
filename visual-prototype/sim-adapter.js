// D3 · sim-core → E 适配层（只读；不是 sim-core 的一部分）
// - 把 world.js 的 C 层数据（C9 land / C7 连通路 / C4 设施 / C9b UGB / B8 terrainAt）映射成 sim-core 输入；
// - 由 world.js 的 D3 时间控制推进 tick；本文件只把 tick 转成 sim.tick(delta)，不做时间 UI；
// - 编辑后重建 sim 时保持当前 tick；不写 world、不写存档。
// v198：人口/就业随已建楼栋（builtRatio）联动 —— worldView.buildCoverage()（可选）→ input.built；
//   advanceTo 每 tick 前取最新 buildCoverage 并 currentSim.setBuilt(built) 后再 tick；
//   buildCoverage 缺失/返回 null 时保持旧行为（无 built → sim-core 缺省全 1）。
// 说明：本文件是 classic script（动态 import sim-core），避免 check.py 的 jsc checkSyntax 对顶层 ESM 报错。
(function () {
  const ADAPTER_VERSION = "d3/3-built";
  const REFRESH_DEBOUNCE_MS = 400;

  let createSim = null;
  let currentSim = null;
  let currentTick = 0;
  let lastInputSig = "";
  let lastBuiltSig = "null";
  let currentLandKeys = null;
  let builtSyncCalls = 0;
  let builtSyncMs = 0;
  const cellsCache = new Map();
  let refreshTimer = 0;

  function getTimeTick() {
    const t = window.__bcityTime && window.__bcityTime.tick;
    return Number.isFinite(Number(t)) ? Math.max(0, Math.floor(Number(t))) : 0;
  }

  function blankState(source, error) {
    return {
      source, error,
      snapshot: null, summary: null, cells: new Map(),
      tick: null, adapter: ADAPTER_VERSION,
    };
  }

  let state = blankState("loading", null);

  // v198：cell key 归一化（与 sim-core normalize 一致：数字 i,j 拼 "i,j"；忽略非法 key）
  function canonicalCellKey(key) {
    const parts = String(key).split(",");
    if (parts.length !== 2) return null;
    const i = Number(parts[0]);
    const j = Number(parts[1]);
    if (!Number.isFinite(i) || !Number.isFinite(j)) return null;
    return i + "," + j;
  }

  // v198：buildCoverage() → { "i,j": 0..1 }（只保留当前 land 格；未给出的 land 格 = 0 = 未建）。
  // - raw 为 null/undefined → 返回 null（旧行为：input 不带 built，sim-core 缺省全 1）。
  // - 兼容 对象 / Map / [key,value] 数组 / { key|cell|i,j, built|ratio|coverage|value } 项。
  // - 未知 key / 非数值忽略；ratio clamp 0..1。
  // 说明：游戏语义下“未建 = 0 人/岗”，因此未在 buildCoverage 中出现的 land 格补 0；
  //       若 buildCoverage 已返回全量格（含 0），结果一致。
  function builtMapFromCoverage(raw, landKeys) {
    if (raw === null || raw === undefined || typeof raw !== "object") return null;
    const out = {};
    const known = new Set(landKeys || []);
    for (const k of known) out[k] = 0;
    const visit = (key, value) => {
      if (key === null || key === undefined) return;
      const k = canonicalCellKey(key);
      if (k === null || !known.has(k)) return;
      let val = value;
      if (val && typeof val === "object") val = val.built ?? val.ratio ?? val.coverage ?? val.value;
      if (val === null || val === undefined || val === "") return;
      const n = Number(val);
      if (!Number.isFinite(n)) return;
      out[k] = Math.max(0, Math.min(1, n));
    };
    if (raw instanceof Map) {
      for (const [key, value] of raw) visit(key, value);
    } else if (Array.isArray(raw)) {
      for (const entry of raw) {
        if (Array.isArray(entry)) {
          if (entry.length >= 2) visit(entry[0], entry[1]);
        } else if (entry && typeof entry === "object") {
          const key = entry.key ?? entry.cell ?? (entry.i !== undefined && entry.j !== undefined ? `${entry.i},${entry.j}` : null);
          visit(key, entry.built ?? entry.ratio ?? entry.coverage ?? entry.value);
        }
      }
    } else if (typeof raw === "object") {
      for (const [key, value] of Object.entries(raw)) visit(key, value);
    }
    return out;
  }

  function builtSignature(built) {
    return built ? JSON.stringify(built) : "null";
  }

  function landKeysFromView(view) {
    const out = [];
    const cells = typeof view.landCells === "function" ? view.landCells() || [] : [];
    for (const cell of cells) {
      const k = canonicalCellKey(cell && cell.key);
      if (k !== null) out.push(k);
    }
    return out;
  }

  function buildSimInput(view) {
    const seed = view.seed();
    const ugb = view.ugb();
    const graph = view.roadGraph() || { segments: [] };
    const connected = new Set();
    for (const seg of graph.segments || []) if (seg.connected) connected.add(seg.road);

    const land = [];
    for (const cell of view.landCells()) {
      const [i, j] = String(cell.key).split(",").map(Number);
      if (!Number.isFinite(i) || !Number.isFinite(j)) continue;
      land.push({ i, j, use: cell.use, level: cell.level });
    }

    const roads = view.roads().map((r, index) => ({
      id: "r" + index,
      level: r.level,
      pts: (r.pts || []).map((p) => ({ x: p.x, y: p.y })),
      connectedLocalTo: connected.has(index) ? ["s1"] : [],
      settlementId: "s1",
    }));

    const facilities = view.facilities().map((a, index) => ({
      id: "f" + index,
      type: a.type,
      x: a.x,
      y: a.y,
      radius: a.radius,
      capacity: a.capacity,
      settlementId: "s1",
    }));

    // v200：地铁线 + 站点——优先用 world 的派生网络（有命名站用命名站；无命名站自动 900m 均匀站；01=4 命名站原样）
    // 不再把线首尾端点硬塞成 2 站（旧逻辑会绕过 sim-core 900m 自动站距，10 组全 2 站）。
    const metroRaw = typeof view.metro === "function" ? view.metro() || [] : [];
    let metroLines;
    if (typeof view.metroNetwork === "function") {
      const net = view.metroNetwork() || [];
      metroLines = net.map((m, index) => ({
        id: "m" + index,
        pts: (m.pts || []).map((p) => ({ x: p.x, y: p.y })),
        stations: (m.stations || []).map((st) => ({ x: +st.x, y: +st.y, name: st.name || "" })).filter((st) => Number.isFinite(st.x) && Number.isFinite(st.y)),
      }));
    } else {
      const segDist = (px, py, a, b) => {
        const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
        if (L < 1e-9) return Math.hypot(px - a.x, py - a.y);
        let t = ((px - a.x) * dx + (py - a.y) * dy) / L;
        t = Math.max(0, Math.min(1, t));
        return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
      };
      const lineDist = (px, py, pts) => {
        let best = Infinity;
        for (let i = 1; i < pts.length; i++) best = Math.min(best, segDist(px, py, pts[i - 1], pts[i]));
        return best;
      };
      metroLines = metroRaw.map((m, index) => ({ id: "m" + index, pts: (m.pts || []).map((p) => ({ x: p.x, y: p.y })), stations: [] }));
      const rawStations = typeof view.metroStations === "function" ? view.metroStations() || [] : [];
      const named = rawStations.filter((st) => st && Number.isFinite(+st.x) && Number.isFinite(+st.y));
      for (const st of named) {
        let best = -1, bd = Infinity;
        metroLines.forEach((m, i) => { if (m.pts.length >= 2) { const d = lineDist(+st.x, +st.y, m.pts); if (d < bd) { bd = d; best = i; } } });
        if (best < 0 && metroLines.length) best = 0;
        if (best >= 0) metroLines[best].stations.push({ x: +st.x, y: +st.y, name: st.name || "" });
      }
      // 注意：无命名站时留空 stations，让 sim-core normalizeMetro 的 autoStations(900m) 生效（不再塞端点）。
    }

    // v198：已建楼栋覆盖度（可选；view.buildCoverage 由 world 侧提供，缺失/异常 → null → 旧行为）
    const landKeys = land.map((c) => c.i + "," + c.j);
    let built = null;
    if (typeof view.buildCoverage === "function") {
      try {
        built = builtMapFromCoverage(view.buildCoverage(), landKeys);
      } catch (err) {
        built = null;
      }
    }

    return {
      focus: "s1",
      worldRevision: 1,
      seed,
      settlements: [{
        id: "s1",
        seed,
        ugb: ugb.map((p) => ({
          id: p.id,
          settlementId: "s1",
          cells: p.cells,
          seedDist: p.seedDist,
          connectedLocal: p.connected !== false,
          interConnected: false,
          source: "prep",
          createdAt: p.createdAt || 0,
        })),
      }],
      land,
      roads,
      facilities,
      metro: metroLines,
      ...(built ? { built } : {}),
      terrainAt: (x, y) => {
        const t = view.terrainAt(x, y);
        const b = view.terrainBias ? view.terrainBias(x, y) : null;
        // B8: terrainBias.density is only meaningful when DEM is known.
        // Unknown DEM keeps sim-core's fallback 1.0 (not a fake 0 / 0.15).
        return t && t.elev !== null && b && b.density > 0 ? { ...t, density: b.density } : t;
      },
    };
  }

  // E 适配层汇总：地价/人口分布、聚落 stats（只读派生，不改 raw snapshot）
  function summarize(snap) {
    const list = Object.values(snap.cells || {});
    const landValues = list.map((c) => c.V).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
    const avg = landValues.length ? landValues.reduce((a, b) => a + b, 0) / landValues.length : null;
    const median = landValues.length ? landValues[Math.floor((landValues.length - 1) / 2)] : null;
    const dist = [0, 0, 0, 0, 0];
    for (const v of landValues) dist[Math.min(4, Math.max(0, Math.floor(v / 20)))] += 1;
    const pct = dist.map((n) => (landValues.length ? n / landValues.length : 0));

    const pops = list.map((c) => c.pop).filter((p) => p > 0).sort((a, b) => a - b);
    const quantile = (p) => (pops.length ? pops[Math.min(pops.length - 1, Math.floor(pops.length * p))] : null);
    const stats = snap.settlements && snap.settlements[0] ? snap.settlements[0].stats : null;

    return {
      n: list.length,
      landValue: { avg, median, dist, pct, count: landValues.length },
      popTiers: [quantile(0.34), quantile(0.67)],
      popCount: pops.length,
      stats,
      worldStats: snap.worldStats,
      tick: snap.tick,
      time: snap.time,
      hash: snap.hash,
    };
  }

  function publish() {
    const detail = {
      adapter: ADAPTER_VERSION,
      source: state.source,
      error: state.error,
      snapshot: state.snapshot,
      summary: state.summary,
      cells: state.cells,
      tick: state.tick,
    };
    window.__bcitySimState = detail;
    window.dispatchEvent(new CustomEvent("bcity:sim", { detail }));
  }

  function applySnapshot(snapshot) {
    cellsCache.clear();
    for (const [key, cell] of Object.entries(snapshot.cells || {})) cellsCache.set(key, cell);
    state = {
      source: "sim",
      error: null,
      snapshot,
      summary: summarize(snapshot),
      cells: cellsCache,
      tick: snapshot.tick,
      adapter: ADAPTER_VERSION,
    };
    publish();
    return state;
  }

  function inputSignature(input) {
    // v198：built 纳入签名（楼栋增减 → 输入变化 → 编辑/刷新缓存不会错用旧 sim）
    return JSON.stringify([
      input.land,
      input.roads.map((r) => [r.id, r.level, r.pts]),
      input.facilities,
      input.metro || [],
      input.built || null,
    ]);
  }

  function refresh(force) {
    const view = window.__bcityWorldView;
    if (!createSim) {
      state = blankState("estimate", "sim-core not loaded");
      publish();
      return state;
    }
    if (!view) {
      state = blankState("estimate", "world view not ready");
      publish();
      return state;
    }
    try {
      const tick = getTimeTick();
      const input = buildSimInput(view);
      const sig = inputSignature(input);
      const landKeys = input.land.map((c) => c.i + "," + c.j);
      // v197：输入未变（命名/仅时间等保存）不重建；仅时间前进时用增量 tick，避免 0..tick 重放
      if (!force && lastInputSig === sig && currentSim && state.source === "sim") {
        if (tick > currentTick) {
          const t0 = performance.now();
          currentSim.tick(tick - currentTick);
          currentTick = tick;
          window.__bcitySimMs = Math.round(performance.now() - t0);
          applySnapshot(currentSim.snapshot());
        }
        return state;
      }
      const t0 = performance.now();
      const sim = createSim(input);
      if (tick > 0) sim.tick(tick);
      window.__bcitySimMs = Math.round(performance.now() - t0);
      currentSim = sim;
      currentTick = tick;
      currentLandKeys = landKeys;
      lastInputSig = sig;
      lastBuiltSig = builtSignature(input.built);
      applySnapshot(sim.snapshot());
      return state;
    } catch (err) {
      currentSim = null;
      currentTick = 0;
      currentLandKeys = null;
      lastBuiltSig = "null";
      state = blankState("estimate", String((err && err.message) || err));
      publish();
      return state;
    }
  }

  // D3：世界时间推进时只推进现有 sim，不重建/不重放 0..tick。
  // v198：每 tick 前取 view.buildCoverage() → currentSim.setBuilt(built) 再 tick（楼栋刚长出的同一 tick 生效）；
  //       buildCoverage 缺失/返回 null/setBuilt 不存在 → 退化为旧的纯 tick 行为；
  //       built 未变化时跳过 setBuilt（只 tick），多 tick 跳跃时批处理 tick，末尾只 applySnapshot 一次。
  function advanceTo(tick) {
    const target = Math.max(0, Math.floor(Number(tick) || 0));
    if (!currentSim || state.source !== "sim" || target < currentTick) return state;
    if (target === currentTick) return state;
    try {
      const t0 = performance.now();
      const view = window.__bcityWorldView;
      const canBuild = !!(view && typeof view.buildCoverage === "function" && typeof currentSim.setBuilt === "function");
      const delta = target - currentTick;
      let pending = 0;
      let appliedSig = lastBuiltSig;
      let syncCalls = 0;
      let syncMs = 0;
      const flush = () => {
        if (pending > 0) {
          currentSim.tick(pending);
          pending = 0;
        }
      };
      for (let i = 0; i < delta; i++) {
        if (canBuild) {
          let built = null;
          try {
            const keys = currentLandKeys || (currentLandKeys = landKeysFromView(view));
            built = builtMapFromCoverage(view.buildCoverage(), keys);
          } catch (e) {
            built = null;
          }
          if (built) {
            const sig = builtSignature(built);
            if (sig !== appliedSig) {
              flush(); // 先推进到当前 tick，再应用最新 built（下一 tick 的 t-1 权重立即使用新楼栋）
              const b0 = performance.now();
              currentSim.setBuilt(built);
              syncMs += performance.now() - b0;
              syncCalls++;
              appliedSig = sig;
            }
          }
        }
        pending++;
      }
      flush();
      currentTick = target;
      lastBuiltSig = appliedSig;
      if (syncCalls) {
        builtSyncCalls += syncCalls;
        builtSyncMs = +(syncMs / syncCalls).toFixed(3);
      }
      window.__bcitySimMs = Math.round(performance.now() - t0);
      applySnapshot(currentSim.snapshot());
    } catch (err) {
      currentSim = null;
      currentTick = 0;
      currentLandKeys = null;
      lastBuiltSig = "null";
      state = blankState("estimate", String((err && err.message) || err));
      publish();
    }
    return state;
  }

  function scheduleRefresh() {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { refresh(false); }, REFRESH_DEBOUNCE_MS);
  }

  // E10 §7.1 适配层只读接口
  function meta() {
    if (!state.snapshot) return { version: ADAPTER_VERSION, source: state.source, tick: null, year: null, month: null };
    return {
      version: ADAPTER_VERSION,
      source: state.source,
      tick: state.snapshot.tick,
      year: state.snapshot.time ? state.snapshot.time.year : null,
      month: state.snapshot.time ? state.snapshot.time.month : null,
    };
  }

  function totals() {
    const stats = state.summary && state.summary.stats;
    if (!stats) return null;
    return {
      population: stats.population,
      jobs: stats.jobs,
      builtCells: stats.builtCells,
      builtRatioAvg: stats.builtRatioAvg ?? null,
      capacityPop: stats.capacityPop,
      capacityJobs: stats.capacityJobs,
      avgLandValue: stats.avgLandValue,
      serviceCoverage: stats.serviceCoverage,
      serviceCapacity: stats.serviceCapacity,
      serviceDemand: stats.serviceDemand,
      utilization: stats.utilization,
      source: state.source,
    };
  }

  function cellAt(x, y) {
    if (!state.snapshot) return null;
    const i = Math.floor(x / 120);
    const j = Math.floor(y / 120);
    return cellsCache.get(i + "," + j) || null;
  }

  function cellsInRect(x0, y0, x1, y1, opts) {
    const step = Math.max(1, Math.floor((opts && opts.step) || 1));
    const out = [];
    if (!state.snapshot) return out;
    for (const [key, cell] of cellsCache) {
      const [i, j] = key.split(",").map(Number);
      if (!Number.isFinite(i) || !Number.isFinite(j)) continue;
      const x = (i + 0.5) * 120;
      const y = (j + 0.5) * 120;
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      if (i % step || j % step) continue;
      out.push(Object.assign({ key, x, y }, cell));
    }
    return out;
  }

  window.__bcitySimAdapter = {
    version: ADAPTER_VERSION,
    refresh,
    advanceTo,
    scheduleRefresh,
    meta,
    totals,
    cellAt,
    cellsInRect,
    buildSimInput,
    // v198：built 同步诊断（QA：advanceTo 是否真的调用了 setBuilt、耗时、最近 builtRatioAvg）
    builtStats() {
      return {
        calls: builtSyncCalls,
        lastMs: builtSyncMs,
        builtRatioAvg: state.summary && state.summary.stats ? (state.summary.stats.builtRatioAvg ?? null) : null,
        hasCoverage: !!(window.__bcityWorldView && typeof window.__bcityWorldView.buildCoverage === "function"),
      };
    },
    get state() { return state; },
    snapshot() { return state.snapshot; },
    // D-AI：只读解释（不写状态；无 sim 时返回 null）
    explainCell(key) { return currentSim ? currentSim.explainCell(key) : null; },
    explainSettlement(id) { return currentSim ? currentSim.explainSettlement(id) : null; },
  };

  async function boot() {
    const params = new URLSearchParams(location.search);
    if (params.has("nosim")) {
      state = blankState("estimate", "sim disabled by ?nosim=1");
      publish();
      return;
    }
    try {
      const mod = await import("../sim-core/index.js");
      createSim = mod.createSim;
      window.__bcityGrowth = {
        select: mod.selectGrowthCandidates,
        score: mod.scoreGrowthCandidate,
        weights: mod.DEFAULT_GROWTH_WEIGHTS,
      };
    } catch (err) {
      state = blankState("estimate", "sim-core import failed: " + String((err && err.message) || err));
      publish();
      return;
    }
    // v197：真启动路径下等 boot 的地形/邻域瓦片就绪后再做首次 sim 计算，
    // 避免用“半截 DEM”算出与重启后不一致的数值（?notutorial/测试路径无 boot 则立即算）。
    const waitTerrainReady = () => new Promise((resolve) => {
      const boot = window.__bcityBoot;
      if (!boot || !boot.started || boot.completed) { resolve(); return; }
      const t0 = performance.now();
      const step = () => {
        const b = window.__bcityBoot;
        const terr = b && b.steps && b.steps.terrain;
        if (!b || b.completed || (terr && terr.state === "done") || performance.now() - t0 > 5000) { resolve(); return; }
        setTimeout(step, 40);
      };
      step();
    });
    const start = async () => {
      if (!window.__bcityWorldView) {
        setTimeout(start, 50);
        return;
      }
      await waitTerrainReady();
      refresh(false);
    };
    if (document.readyState === "loading") addEventListener("DOMContentLoaded", start, { once: true });
    else start();
  }

  boot();
})();
