// D2 sim-core MVP tests. Run: node --test tools/qa/sim-core-test.mjs
// Node-only; does not touch world.js/UI/AI.

import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";

import {
  createSim,
  loadSim,
  makeFixture,
  makeRiverside,
  makeMetroRiverside,
  makeSynthetic5k,
  makeTinyTown,
  FIXTURE_NAMES,
  computeDemand,
  DEFAULT_GROWTH_WEIGHTS,
  DEFAULT_DEMAND_WEIGHT,
  scoreGrowthCandidate,
  selectGrowthCandidates,
} from "../../sim-core/index.js";

// v197 test helper：深拷贝 fixture 后做受控改动（不改共享对象）；terrainAt 是函数，JSON 克隆会丢，需还原
const cloneValue = (value) => JSON.parse(JSON.stringify(value));
const cloneFixture = (fixture) => {
  const out = cloneValue(fixture);
  if (fixture && typeof fixture.terrainAt === "function") out.terrainAt = fixture.terrainAt;
  return out;
};
const round2 = (x) => Math.round(x * 100) / 100;
const round3 = (x) => Math.round(x * 1000) / 1000;
// 只换焦点/加地铁等场景用的双聚落小 fixture（每城 4×4 格 + 十字路）
function makeTwoSettlementInput() {
  const land = [];
  for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) land.push({ i, j, use: i < 2 ? "res" : "com", level: 2 });
  for (let j = 10; j < 14; j++) for (let i = 10; i < 14; i++) land.push({ i, j, use: i < 12 ? "res" : "com", level: 2 });
  const roads = [
    { id: "a1", level: "street", pts: [{ x: 0, y: 240 }, { x: 480, y: 240 }], connectedLocalTo: ["s1"], settlementId: "s1" },
    { id: "a2", level: "street", pts: [{ x: 240, y: 0 }, { x: 240, y: 480 }], connectedLocalTo: ["s1"], settlementId: "s1" },
    { id: "b1", level: "street", pts: [{ x: 1200, y: 1440 }, { x: 1680, y: 1440 }], connectedLocalTo: ["s2"], settlementId: "s2" },
    { id: "b2", level: "street", pts: [{ x: 1440, y: 1200 }, { x: 1440, y: 1680 }], connectedLocalTo: ["s2"], settlementId: "s2" },
  ];
  const ugb = (id, cells) => ({ id: `u-${id}`, settlementId: id, cells, connectedLocal: true });
  return {
    focus: "s1",
    worldRevision: 1,
    seed: { x: 240, y: 240 },
    settlements: [
      { id: "s1", seed: { x: 240, y: 240 }, ugb: [ugb("s1", land.filter((c) => c.i < 8).map((c) => `${c.i},${c.j}`))] },
      { id: "s2", seed: { x: 1440, y: 1440 }, ugb: [ugb("s2", land.filter((c) => c.i >= 10).map((c) => `${c.i},${c.j}`))] },
    ],
    land,
    roads,
    facilities: [],
    terrainAt: () => ({ elev: 30, slope: 0.01, waterDist: 400, floodRisk: 0.05, scenic: 0.2, density: 1, buildable: true }),
  };
}

function assertFiniteDeep(value, path = "$") {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), `${path} is not finite: ${value}`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => assertFiniteDeep(v, `${path}[${i}]`));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) assertFiniteDeep(v, `${path}.${k}`);
  }
}

function snapshotShape(sim) {
  const snap = sim.snapshot();
  assert.equal(snap.v, "sim/1");
  assert.match(snap.hash, /^fnv1a32:[0-9a-f]{8}$/);
  assert.equal(typeof snap.tick, "number");
  assert.deepEqual(snap.time, { year: Math.floor(snap.tick / 12) + 1, month: (snap.tick % 12) + 1 });
  assert.equal(snap.focus, "s1");
  assert.deepEqual(snap.active.settlements, ["s1"]);
  assert.equal(snap.active.cells, Object.keys(snap.cells).length);
  assert.equal(snap.settlements.length, 1);
  assert.equal(snap.settlements[0].id, "s1");
  assert.equal(typeof snap.settlements[0].active, "boolean");
  assert.equal(typeof snap.settlements[0].stale, "boolean");
  const stats = snap.settlements[0].stats;
  assert.ok(stats);
  assert.ok(snap.worldStats);
  assert.ok(!Object.hasOwn(stats, "_roadKm"), "internal roadKm leaked into snapshot stats");
  const cells = Object.values(snap.cells);
  const sum = (field) => cells.reduce((acc, c) => acc + c[field], 0);
  assert.ok(Math.abs(sum("pop") - stats.population) <= 1);
  assert.ok(Math.abs(sum("jobs") - stats.jobs) <= 1);
  assert.ok(Math.abs(sum("capPop") - stats.capacityPop) <= 1);
  assert.ok(Math.abs(sum("capJobs") - stats.capacityJobs) <= 1);
  assert.ok(snap.worldStats.population === stats.population);
  assert.ok(snap.worldStats.jobs === stats.jobs);
  assertFiniteDeep(snap);
  return snap;
}

test("D2 snapshot schema and fixture sizes", () => {
  for (const name of FIXTURE_NAMES) {
    const fixture = makeFixture(name);
    const sim = createSim(fixture);
    const snap = snapshotShape(sim);
    assert.equal(snap.active.cells, fixture.land.length);
    assert.equal(snap.active.cells, 1764);
    assert.equal(snap.active.mode, "whole");
    assert.equal(snap.active.partial, false);
    assert.deepEqual(snap.active.stale, []);
    assert.ok(snap.cells[Object.keys(snap.cells)[0]].factors);
    assert.deepEqual(Object.keys(snap.cells[Object.keys(snap.cells)[0]].factors).sort(), [
      "center", "congestion", "hazard", "road", "service", "terrain",
    ]);
    assert.equal(typeof sim.explainCell(Object.keys(snap.cells)[0]).roadDist, "number");
    assert.equal(sim.explainSettlement("s1").flags.hasDeltas, false);
    assert.equal(sim.explainSettlement("s1").deltas, null);
  }
});

test("D2 determinism: same fixture/params/tick -> same hash", () => {
  for (const name of FIXTURE_NAMES) {
    const fixture = makeFixture(name);
    const a = createSim(fixture);
    const b = createSim(fixture);
    assert.equal(a.snapshot().hash, b.snapshot().hash);
    for (let i = 0; i < 24; i++) {
      a.tick();
      b.tick();
      assert.equal(a.snapshot().hash, b.snapshot().hash, `${name} tick ${i + 1}`);
    }
  }
});

test("D2 24-tick stability: no NaN, no negatives, population stable", () => {
  for (const name of FIXTURE_NAMES) {
    const sim = createSim(makeFixture(name));
    const p0 = sim.snapshot().settlements[0].stats.population;
    for (let i = 0; i < 12; i++) sim.tick();
    const p12 = sim.snapshot().settlements[0].stats.population;
    assertFiniteDeep(sim.snapshot(), name);
    assert.ok(p12 > 0, `${name} population 0`);
    for (const cell of Object.values(sim.snapshot().cells)) {
      assert.ok(cell.pop >= 0 && cell.jobs >= 0 && cell.V >= 0 && cell.V <= 100, `${name} negative/out-of-range cell`);
    }
    for (let i = 0; i < 12; i++) sim.tick();
    const p24 = sim.snapshot().settlements[0].stats.population;
    const change = Math.abs(p24 - p12) / Math.max(1, p12);
    assert.ok(change < 0.05, `${name} population change ${(change * 100).toFixed(2)}%`);
    assert.ok(p0 > 0);
  }
});

test("D2 service: 1k city hospital is underused; coverage finite", () => {
  const sim = createSim(makeTinyTown());
  for (let i = 0; i < 12; i++) sim.tick();
  const stats = sim.snapshot().settlements[0].stats;
  assert.ok(stats.population >= 800 && stats.population <= 1200);
  assert.equal(stats.utilization.school, 0);
  assert.ok(stats.utilization.hospital < 0.4);
  assert.equal(stats.underused.hospital, true);
  assert.ok(stats.serviceCoverage.hospital >= 0 && stats.serviceCoverage.hospital <= 1);
});

test("D2 simSave stub exports/restores metadata and produces a valid snapshot", () => {
  const fixture = makeRiverside();
  const sim = createSim(fixture);
  for (let i = 0; i < 12; i++) sim.tick();
  const save = sim.exportSave();
  assert.equal(save.v, "sim/1");
  assert.equal(save.tick, 12);
  assert.equal(save.focus, "s1");
  assert.equal(save.statsAsOf, 12);
  assert.equal(save.settlementStats[0].asOfTick, 12);
  assert.equal(save.settlementStats[0].stale, false);
  assert.ok(save.settlementStats[0].stats.population > 0);

  const before = sim.snapshot();
  const loaded = loadSim(save, fixture);
  const snap = snapshotShape(loaded);
  assert.equal(snap.tick, 12);
  assert.equal(snap.hash, before.hash, "simSave roundtrip must preserve snapshot hash");
  assert.ok(snap.settlements[0].stats.population > 0);
  assert.ok(Object.keys(snap.cells).length > 0);

  const custom = createSim(fixture, { params: { V0: 35 } });
  for (let i = 0; i < 6; i++) custom.tick();
  const customBefore = custom.snapshot();
  const customSave = custom.exportSave();
  assert.equal(customSave.params.V0, 35, "simSave.params must keep explicit overrides");
  const customLoaded = loadSim(customSave, fixture);
  assert.equal(customLoaded.snapshot().hash, customBefore.hash, "custom params simSave hash mismatch");
});

test("D2 performance: 1.7k p95 <=16ms; 5k synthetic stress reports metric", () => {
  const small = createSim(makeRiverside());
  const smallTimes = [];
  for (let i = 0; i < 24; i++) {
    const t0 = performance.now();
    small.tick();
    smallTimes.push(performance.now() - t0);
  }
  smallTimes.sort((a, b) => a - b);
  const p95 = smallTimes[Math.floor(smallTimes.length * 0.95)];
  assert.ok(p95 <= 16, `1.7k p95 ${p95.toFixed(2)}ms > 16ms`);

  const big = createSim(makeSynthetic5k());
  const bigTimes = [];
  for (let i = 0; i < 8; i++) {
    const t0 = performance.now();
    big.tick();
    bigTimes.push(performance.now() - t0);
  }
  bigTimes.sort((a, b) => a - b);
  const bigP95 = bigTimes[Math.floor(bigTimes.length * 0.95)];
  // Node harness is only a reference; 5k is a stress fixture, not the 1.7k MVP budget.
  assert.ok(bigP95 <= 100, `5k p95 ${bigP95.toFixed(2)}ms > 100ms`);
  console.log(`[sim-core perf] 1.7k p95=${p95.toFixed(2)}ms; 5k p95=${bigP95.toFixed(2)}ms`);
});

// ---------------------------------------------------------------------------
// v197 骨架封顶：交通拥堵 / 地铁 / 需求 / 财政（地铁成本）/ 生长 demand 权重 / 缓存与懒 snapshot
// ---------------------------------------------------------------------------

test("v197 no-metro compatibility: metro stats all 0, cells metro 0, no metro cost; far metro adds cost only", () => {
  const plain = makeRiverside();
  const sim = createSim(plain);
  sim.tick(12);
  const snap = sim.snapshot();
  const stats = snap.settlements[0].stats;
  assert.deepEqual(stats.metro, { lines: 0, stations: 0, coverage: 0, share: 0, ridership: 0 });
  for (const cell of Object.values(snap.cells)) {
    assert.equal(cell.metro, 0);
    assert.ok(cell.congestion >= 0 && cell.congestion <= 1);
    assert.equal(cell.factors.congestion, cell.congestion);
  }

  // 同输入加一条不覆盖任何格的远郊线 + 2 站：覆盖/分担/客流 = 0，只增加地铁成本（2.5 + 2×0.6 = 3.7）
  const far = cloneFixture(plain);
  far.metro = [{
    id: "far",
    pts: [{ x: 30000, y: 30000 }, { x: 32000, y: 30000 }],
    stations: [{ x: 30000, y: 30000 }, { x: 32000, y: 30000 }],
  }];
  const farSim = createSim(far);
  farSim.tick(12);
  const farStats = farSim.snapshot().settlements[0].stats;
  assert.equal(farStats.metro.lines, 1);
  assert.equal(farStats.metro.stations, 2);
  assert.equal(farStats.metro.coverage, 0);
  assert.equal(farStats.metro.share, 0);
  assert.equal(farStats.metro.ridership, 0);
  assert.deepEqual(farStats.traffic, stats.traffic, "无覆盖的地铁不应改变道路负荷");
  assert.ok(
    Math.abs((farStats.fiscal.cost - stats.fiscal.cost) - (2.5 + 2 * 0.6)) <= 0.011,
    `far metro cost diff ${farStats.fiscal.cost - stats.fiscal.cost}`,
  );
});

test("v197 metro: coverage/share/ridership > 0; cells metro; congestion relief + A/V uplift; capacity param", () => {
  const plain = makeRiverside();
  const metro = makeMetroRiverside();
  const a = createSim(plain);
  const b = createSim(metro);
  a.tick(24);
  b.tick(24);
  const snapA = a.snapshot();
  const snapB = b.snapshot();
  const sa = snapA.settlements[0].stats;
  const sb = snapB.settlements[0].stats;

  assert.deepEqual(sa.metro, { lines: 0, stations: 0, coverage: 0, share: 0, ridership: 0 });
  assert.equal(sb.metro.lines, 2);
  assert.equal(sb.metro.stations, 12);
  assert.ok(sb.metro.coverage > 0.2 && sb.metro.coverage <= 1, `coverage ${sb.metro.coverage}`);
  assert.ok(sb.metro.share > 0 && sb.metro.share <= 1, `share ${sb.metro.share}`);
  assert.ok(Number.isInteger(sb.metro.ridership) && sb.metro.ridership > 0, `ridership ${sb.metro.ridership}`);
  assert.equal(sb.metro.coverage, round3(sb.metro.coverage));
  assert.equal(sb.metro.share, round3(sb.metro.share));

  // 站点覆盖格：cells.metro > 0 且 0..1；无地铁城市 cells.metro 全 0
  const cellsA = snapA.cells;
  const cellsB = snapB.cells;
  const covered = Object.values(cellsB).filter((c) => c.metro > 0);
  assert.ok(covered.length > 500, `covered cells ${covered.length}`);
  for (const cell of covered) assert.ok(cell.metro > 0 && cell.metro <= 1);
  assert.ok(Object.values(cellsA).every((c) => c.metro === 0));

  // 地铁分担道路负荷 → 全网平均/峰值拥堵下降
  assert.ok(
    sb.traffic.avgCongestion < sa.traffic.avgCongestion,
    `metro avgCongestion ${sb.traffic.avgCongestion} vs plain ${sa.traffic.avgCongestion}`,
  );
  assert.ok(sb.traffic.maxCongestion <= sa.traffic.maxCongestion + 1e-9);

  // 站点附近（覆盖 ≥0.4）：拥堵下降 + 可达性 A 提升
  const keys = Object.keys(cellsB).filter((k) => cellsB[k].metro >= 0.4 && cellsA[k].congestion > 0.1);
  assert.ok(keys.length > 200, `station-adjacent keys ${keys.length}`);
  let lowerCong = 0;
  let higherA = 0;
  for (const k of keys) {
    if (cellsB[k].congestion < cellsA[k].congestion) lowerCong++;
    if (cellsB[k].A > cellsA[k].A) higherA++;
  }
  assert.ok(lowerCong > keys.length * 0.8, `lower congestion ${lowerCong}/${keys.length}`);
  assert.ok(higherA > keys.length * 0.8, `higher A ${higherA}/${keys.length}`);

  // 中心格（20,20）在两条线交会处：覆盖高、拥堵降、A/V 升
  const key = "20,20";
  assert.ok(cellsB[key].metro > 0.3, `center metro ${cellsB[key].metro}`);
  assert.ok(cellsB[key].congestion < cellsA[key].congestion);
  assert.ok(cellsB[key].A > cellsA[key].A);
  assert.ok(cellsB[key].V >= cellsA[key].V);

  // 运力参数化：站容量压到 2000 → 供不应求 → share / ridership 下降
  const lowCap = createSim(metro, { params: { metro: { stationCapacity: 2000 } } });
  lowCap.tick(24);
  const lc = lowCap.snapshot().settlements[0].stats.metro;
  assert.ok(lc.coverage > 0 && lc.share > 0 && lc.ridership > 0);
  assert.ok(lc.share < sb.metro.share, `lowCap share ${lc.share} vs ${sb.metro.share}`);
  assert.ok(lc.ridership < sb.metro.ridership, `lowCap ridership ${lc.ridership} vs ${sb.metro.ridership}`);

  // 输入容错：线路缺 stations 时按 stationSpacingM 兜底成站（首末 + 均布）
  const autoInput = cloneFixture(plain);
  autoInput.metro = [{ id: "auto", pts: [{ x: 0, y: 2460 }, { x: 4920, y: 2460 }] }];
  const autoSim = createSim(autoInput);
  autoSim.tick(12);
  const am = autoSim.snapshot().settlements[0].stats.metro;
  assert.equal(am.lines, 1);
  assert.ok(am.stations >= 5 && am.stations <= 8, `auto stations ${am.stations}`);
  assert.ok(am.coverage > 0 && am.share > 0 && am.ridership > 0);
});

test("v197 traffic: road capacity relieves congestion; denser buildings raise it; ranges + cells + explain", () => {
  const base = makeRiverside();
  const baseSim = createSim(base);
  const snapBase = baseSim.snapshot();
  const b = snapBase.settlements[0].stats;
  assert.ok(b.traffic.avgCongestion > 0.05 && b.traffic.avgCongestion <= 1, `base avg ${b.traffic.avgCongestion}`);
  assert.ok(b.traffic.maxCongestion >= b.traffic.avgCongestion && b.traffic.maxCongestion <= 1);
  assert.ok(b.traffic.roadKm > 0);
  assert.equal(b.traffic.roadKm, snapBase.worldStats.roadKm);
  assert.equal(b.traffic.roadKm, round2(b.traffic.roadKm));

  // 加路：沿已有干道加两条 express 扩容（roadKm ↑）→ 平均拥堵 ↓
  const moreRoads = cloneFixture(base);
  moreRoads.roads.push({ id: "x-h0", level: "express", pts: [{ x: 0, y: 0 }, { x: 4920, y: 0 }], connectedLocalTo: ["s1"] });
  moreRoads.roads.push({ id: "x-h41", level: "express", pts: [{ x: 0, y: 4920 }, { x: 4920, y: 4920 }], connectedLocalTo: ["s1"] });
  const roadSim = createSim(moreRoads);
  const r = roadSim.snapshot().settlements[0].stats;
  assert.ok(r.traffic.roadKm > b.traffic.roadKm, `roadKm ${r.traffic.roadKm} vs ${b.traffic.roadKm}`);
  assert.ok(
    r.traffic.avgCongestion < b.traffic.avgCongestion,
    `加路后 avgCongestion ${r.traffic.avgCongestion} 应 < ${b.traffic.avgCongestion}`,
  );
  assert.ok(r.traffic.maxCongestion >= r.traffic.avgCongestion && r.traffic.maxCongestion <= 1);

  // 加楼：全部用地升到 level 3（容量/人口/岗位负荷 ↑）→ 平均拥堵 ↑
  const denser = cloneFixture(base);
  for (const cell of denser.land) cell.level = 3;
  const denseSim = createSim(denser);
  const snapDense = denseSim.snapshot();
  const d = snapDense.settlements[0].stats;
  assert.ok(
    d.traffic.avgCongestion > b.traffic.avgCongestion,
    `加楼后 avgCongestion ${d.traffic.avgCongestion} 应 > ${b.traffic.avgCongestion}`,
  );
  assert.ok(d.traffic.maxCongestion >= d.traffic.avgCongestion && d.traffic.maxCongestion <= 1);

  // cells：congestion / metro 在 0..1；factors 仍 6 键且 congestion 与 cell 同步；explain 暴露折减
  let congested = 0;
  for (const [key, cell] of Object.entries(snapDense.cells)) {
    assert.ok(cell.congestion >= 0 && cell.congestion <= 1, `${key} congestion ${cell.congestion}`);
    assert.ok(cell.metro >= 0 && cell.metro <= 1, `${key} metro ${cell.metro}`);
    assert.equal(cell.factors.congestion, cell.congestion);
    assert.deepEqual(Object.keys(cell.factors).sort(), ["center", "congestion", "hazard", "road", "service", "terrain"]);
    if (cell.congestion > 0.2) congested++;
    const ex = denseSim.explainCell(key);
    assert.equal(ex.congestion, cell.congestion);
    assert.equal(ex.factors.congestion, cell.congestion);
    assert.equal(ex.factors.road, cell.factors.road);
    assert.ok(ex.roadAccessEff <= ex.roadAccess + 1e-9, `${key} roadAccessEff > roadAccess`);
    assert.ok(
      Math.abs(ex.roadAccessEff - ex.roadAccess * (1 - 0.35 * ex.congestion)) <= 0.002,
      `${key} roadAccessEff ${ex.roadAccessEff} vs raw*(1-0.35*cong) ${ex.roadAccess * (1 - 0.35 * ex.congestion)}`,
    );
  }
  assert.ok(congested > 100, `congested cells ${congested}`);

  // 无路：拥堵全 0（不产生 NaN/负值）；A 仍可由中心/服务得到，人口 > 0
  const noRoads = cloneFixture(base);
  noRoads.roads = [];
  const noRoadSim = createSim(noRoads);
  noRoadSim.tick(12);
  const nrSnap = noRoadSim.snapshot();
  const nr = nrSnap.settlements[0].stats;
  assert.deepEqual(nr.traffic, { avgCongestion: 0, maxCongestion: 0, roadKm: 0 });
  assert.ok(Object.values(nrSnap.cells).every((c) => c.congestion === 0));
  assert.ok(nr.population > 0);
});

test("v197 V: -alphaCong × congestion active (tick-0 exact within rounding); explain exposes congestion/metro/demand", () => {
  const fixture = makeRiverside();
  const withCong = createSim(fixture);
  const noCong = createSim(fixture, { params: { alphaCong: 0 } });
  const sc = withCong.snapshot();
  const sn = noCong.snapshot();
  let checked = 0;
  let positiveCong = 0;
  for (const key of Object.keys(sc.cells)) {
    const c = sc.cells[key];
    const n = sn.cells[key];
    assert.equal(c.congestion, n.congestion, "拥堵本身不应依赖 alphaCong");
    if (c.congestion > 0.1) positiveCong++;
    if (c.congestion > 0.1 && c.V > 5 && c.V < 95) {
      const diff = n.V - c.V;
      assert.ok(diff > 0, `${key} 拥堵未降低 V（diff=${diff}）`);
      assert.ok(Math.abs(diff - 10 * c.congestion) <= 1, `${key} V 差 ${diff} vs 10×cong ${10 * c.congestion}`);
      checked++;
    }
  }
  assert.ok(positiveCong > 500, `positive congestion cells ${positiveCong}`);
  assert.ok(checked > 500, `checked cells ${checked}`);

  // 24 tick 后：alphaCong=0（无拥堵地价惩罚）的平均地价更高
  for (let i = 0; i < 24; i++) {
    withCong.tick();
    noCong.tick();
  }
  const vWith = withCong.snapshot().settlements[0].stats.avgLandValue;
  const vNo = noCong.snapshot().settlements[0].stats.avgLandValue;
  assert.ok(vWith < vNo, `avgV default ${vWith} 应 < alphaCong=0 ${vNo}`);

  // explainCell：保留旧字段 + congestion/metro/demand/roadAccess(Eff)
  const key = Object.keys(sc.cells)[0];
  const ex = withCong.explainCell(key);
  assert.equal(ex.key, key);
  assert.equal(typeof ex.roadDist, "number");
  assert.equal(typeof ex.centerDist, "number");
  assert.equal(typeof ex.occupancyPop, "number");
  assert.equal(typeof ex.occupancyJobs, "number");
  assert.equal(typeof ex.congestion, "number");
  assert.equal(ex.congestion, withCong.snapshot().cells[key].congestion);
  assert.equal(typeof ex.metro.coverage, "number");
  assert.equal(typeof ex.metro.access, "number");
  assert.equal(typeof ex.metro.share, "number");
  assert.equal(typeof ex.demand.res, "number");
  assert.equal(typeof ex.demand.com, "number");
  assert.equal(typeof ex.roadAccess, "number");
  assert.equal(typeof ex.roadAccessEff, "number");
  assert.equal(ex.labels.use, withCong.snapshot().cells[key].use);
  assert.deepEqual(Object.keys(ex.factors).sort(), ["center", "congestion", "hazard", "road", "service", "terrain"]);

  // explainSettlement：旧字段保留 + 顶层 traffic/metro/demand 与 stats 同步
  const es = withCong.explainSettlement("s1");
  const st = withCong.snapshot().settlements[0].stats;
  assert.equal(es.id, "s1");
  assert.equal(es.deltas, null);
  assert.equal(es.flags.hasDeltas, false);
  assert.deepEqual(es.traffic, st.traffic);
  assert.deepEqual(es.metro, st.metro);
  assert.deepEqual(es.demand, st.demand);
  assert.deepEqual(es.stats.traffic, st.traffic);
  assert.equal(withCong.explainSettlement("s2"), null);
});

test("v197 demand: jobs/pop balance + occupancy + congestion + service; monotonic, non-degenerate, sim-consistent", () => {
  const base = {
    population: 50000,
    jobs: 15000,
    capacityPop: 90000,
    capacityJobs: 40000,
    avgCongestion: 0.3,
    serviceCoverage: { school: 0.4, hospital: 0.5 },
  };
  const d0 = computeDemand(base);
  for (const k of ["res", "com"]) {
    assert.ok(Number.isFinite(d0[k]) && d0[k] >= 0 && d0[k] <= 1);
    assert.equal(d0[k], round3(d0[k]));
  }

  // jobs 相对人口更多 → res 更高、com 更低
  const dJobs = computeDemand({ ...base, jobs: 30000 });
  assert.ok(dJobs.res > d0.res, `jobs↑ res ${dJobs.res} vs ${d0.res}`);
  assert.ok(dJobs.com < d0.com, `jobs↑ com ${dJobs.com} vs ${d0.com}`);

  // 人口相对岗位更多（入住率不变：capPop 同步放大）→ com 更高、res 更低
  const dPop = computeDemand({ ...base, population: 70000, capacityPop: 126000 });
  assert.ok(dPop.com > d0.com, `pop↑ com ${dPop.com} vs ${d0.com}`);
  assert.ok(dPop.res < d0.res, `pop↑ res ${dPop.res} vs ${d0.res}`);

  // 人口相对岗位更多（容量不变、入住率↑）→ com 仍更高
  const dPopTight = computeDemand({ ...base, population: 70000 });
  assert.ok(dPopTight.com > d0.com, `pop↑(cap fixed) com ${dPopTight.com} vs ${d0.com}`);

  // 拥堵↑ → res/com 都下降；服务↑ → res/com 都上升
  const dCong = computeDemand({ ...base, avgCongestion: 0.7 });
  assert.ok(dCong.res < d0.res && dCong.com < d0.com);
  const dSvc = computeDemand({ ...base, serviceCoverage: { school: 0.9, hospital: 0.9 } });
  assert.ok(dSvc.res > d0.res && dSvc.com > d0.com);

  // 极端输入：clamp 0..1、有限、无 NaN
  const extremes = [
    { population: 0, jobs: 0, capacityPop: 0, capacityJobs: 0, avgCongestion: 0, serviceCoverage: {} },
    { population: 1000000, jobs: 0, capacityPop: 1, avgCongestion: 0, serviceCoverage: { school: 1, hospital: 1 } },
    { population: 1, jobs: 1000000, capacityPop: 1, avgCongestion: 1, serviceCoverage: { school: 0, hospital: 0 } },
  ];
  for (const input of extremes) {
    const d = computeDemand(input);
    for (const k of ["res", "com"]) assert.ok(Number.isFinite(d[k]) && d[k] >= 0 && d[k] <= 1, `${k}=${d[k]}`);
  }

  // sim 快照：stats.demand 可由 stats 复算；riverside / metro 非退化（0.2–0.8）
  for (const name of ["riverside", "metro"]) {
    const sim = createSim(makeFixture(name));
    sim.tick(24);
    const stats = sim.snapshot().settlements[0].stats;
    const recomputed = computeDemand({
      population: stats.population,
      jobs: stats.jobs,
      capacityPop: stats.capacityPop,
      capacityJobs: stats.capacityJobs,
      avgCongestion: stats.traffic.avgCongestion,
      serviceCoverage: stats.serviceCoverage,
    });
    assert.deepEqual(stats.demand, recomputed, `${name} stats.demand 应可由 stats 复算`);
    assert.ok(stats.demand.res >= 0.2 && stats.demand.res <= 0.8, `${name} res ${stats.demand.res}`);
    assert.ok(stats.demand.com >= 0.2 && stats.demand.com <= 0.8, `${name} com ${stats.demand.com}`);
  }

  // sim 级单调：岗位型城市（res→com）res 更高、com 更低；人口型城市（com→res）com 更高、res 更低
  const rv = makeRiverside();
  const jobsRich = cloneFixture(rv);
  for (const cell of jobsRich.land) if (cell.use === "res") cell.use = "com";
  const popRich = cloneFixture(rv);
  for (const cell of popRich.land) if (cell.use === "com") cell.use = "res";
  const run = (input) => {
    const sim = createSim(input);
    sim.tick(24);
    return sim.snapshot().settlements[0].stats;
  };
  const sBase = run(rv);
  const sJobs = run(jobsRich);
  const sPop = run(popRich);
  assert.ok(sJobs.demand.res > sBase.demand.res, `jobs-rich res ${sJobs.demand.res} vs base ${sBase.demand.res}`);
  assert.ok(sJobs.demand.com < sBase.demand.com, `jobs-rich com ${sJobs.demand.com} vs base ${sBase.demand.com}`);
  assert.ok(sPop.demand.com > sBase.demand.com, `pop-rich com ${sPop.demand.com} vs base ${sBase.demand.com}`);
  assert.ok(sPop.demand.res < sBase.demand.res, `pop-rich res ${sPop.demand.res} vs base ${sBase.demand.res}`);
});

test("v197 fiscal: metro line/station cost, legacy facility.metro, balance=revenue-cost, round2", () => {
  const plain = makeRiverside();
  const metro = makeMetroRiverside();
  const a = createSim(plain);
  const b = createSim(metro);
  a.tick(12);
  b.tick(12);
  const fa = a.snapshot().settlements[0].stats.fiscal;
  const fb = b.snapshot().settlements[0].stats.fiscal;
  // 同城同路同设施，只多地铁：成本差 = 2 线×2.5 + 12 站×0.6 = 12.2
  const diff = fb.cost - fa.cost;
  assert.ok(Math.abs(diff - (2 * 2.5 + 12 * 0.6)) <= 0.011, `metro cost diff ${diff}`);

  // 参数化：fiscal.metroLine / metroStation 可覆盖
  const custom = createSim(metro, { params: { fiscal: { metroLine: 10, metroStation: 1 } } });
  custom.tick(12);
  const fc = custom.snapshot().settlements[0].stats.fiscal;
  const customDiff = fc.cost - fa.cost;
  assert.ok(Math.abs(customDiff - (2 * 10 + 12 * 1)) <= 0.011, `custom metro cost diff ${customDiff}`);

  // 旧参数 facility.metro 兼容：facilities 加 1 个 type:"metro" → 成本 +5（不改变服务/人口）
  const legacy = cloneFixture(plain);
  legacy.facilities.push({ id: "fm", type: "metro", x: 2500, y: 2500 });
  const legacySim = createSim(legacy);
  legacySim.tick(12);
  const fl = legacySim.snapshot().settlements[0].stats.fiscal;
  assert.ok(Math.abs((fl.cost - fa.cost) - 5) <= 0.011, `legacy facility.metro cost diff ${fl.cost - fa.cost}`);
  assert.equal(legacySim.snapshot().settlements[0].stats.population, a.snapshot().settlements[0].stats.population);

  // balance = revenue - cost；三者 round2
  const tiny = createSim(makeTinyTown());
  tiny.tick(12);
  const checked = [
    ["plain", a],
    ["metro", b],
    ["custom", custom],
    ["legacy", legacySim],
    ["tiny", tiny],
  ];
  for (const [label, sim] of checked) {
    const f = sim.snapshot().settlements[0].stats.fiscal;
    assert.equal(f.balance, round2(f.revenue - f.cost), `${label} balance != round2(revenue-cost)`);
    assert.ok(Math.abs(f.balance - (f.revenue - f.cost)) < 1e-9, `${label} balance drift`);
    for (const k of ["revenue", "cost", "balance"]) {
      assert.ok(Number.isFinite(f[k]), `${label} ${k} finite`);
      assert.equal(f[k], round2(f[k]), `${label} ${k} round2`);
    }
  }
  // tiny 无地铁：成本只含道路 + 设施；加 metro 后成本上升
  const tinyF = tiny.snapshot().settlements[0].stats.fiscal;
  const tinyMetro = cloneFixture(makeTinyTown());
  tinyMetro.metro = [{ id: "m", pts: [{ x: 60, y: 60 }, { x: 180, y: 180 }], stations: [{ x: 60, y: 60 }, { x: 180, y: 180 }] }];
  const tinyMetroSim = createSim(tinyMetro);
  tinyMetroSim.tick(12);
  const tm = tinyMetroSim.snapshot().settlements[0].stats;
  assert.ok(tm.metro.stations === 2 && tm.metro.coverage > 0 && tm.metro.share > 0 && tm.metro.ridership > 0);
  assert.ok(tm.metro.ridership > 0, "tiny + metro ridership");
  for (const k of ["revenue", "cost", "balance"]) assert.ok(Number.isFinite(tinyMetroSim.snapshot().settlements[0].stats.fiscal[k]));
  assert.ok(tinyMetroSim.snapshot().settlements[0].stats.fiscal.cost > tinyF.cost - 1e-9);
});

test("v197 growth demand weight: optional (default 0 keeps old behavior), ranking flip, type preserved, DEFAULT_DEMAND_WEIGHT exported", () => {
  assert.deepEqual(Object.keys(DEFAULT_GROWTH_WEIGHTS).sort(), ["density", "frontage", "landValue", "roadAccess", "service", "terrain"]);
  assert.equal(Object.hasOwn(DEFAULT_GROWTH_WEIGHTS, "demand"), false, "DEFAULT_GROWTH_WEIGHTS 不应含 demand");
  assert.ok(typeof DEFAULT_DEMAND_WEIGHT === "number" && DEFAULT_DEMAND_WEIGHT > 0 && DEFAULT_DEMAND_WEIGHT <= 0.3);

  const features = (over = {}) => ({ roadAccess: 0.5, service: 0.5, landValue: 0.5, density: 0.5, terrain: 0.5, frontage: 0.5, ...over });
  const candidates = [
    { id: "a", zoneId: "z1", cell: "1,1", type: "res", features: features({ roadAccess: 0.6, demand: 0 }) },
    { id: "b", zoneId: "z2", cell: "2,2", type: "com", features: features({ roadAccess: 0.35, demand: 1 }) },
  ];
  const demandWeights = { ...DEFAULT_GROWTH_WEIGHTS, demand: DEFAULT_DEMAND_WEIGHT };

  // 默认 / demand=0 与旧行为一致
  assert.equal(scoreGrowthCandidate(candidates[1]), scoreGrowthCandidate(candidates[1], DEFAULT_GROWTH_WEIGHTS));
  assert.equal(scoreGrowthCandidate(candidates[1], { ...DEFAULT_GROWTH_WEIGHTS, demand: 0 }), scoreGrowthCandidate(candidates[1]));
  // demand 权重生效：b 得分 + DEFAULT_DEMAND_WEIGHT；a（demand=0）不变
  const baseB = scoreGrowthCandidate(candidates[1]);
  const boostedB = scoreGrowthCandidate(candidates[1], demandWeights);
  assert.ok(Math.abs(boostedB - (baseB + DEFAULT_DEMAND_WEIGHT)) < 1e-9, `boosted ${boostedB} vs ${baseB + DEFAULT_DEMAND_WEIGHT}`);
  assert.equal(scoreGrowthCandidate(candidates[0], demandWeights), scoreGrowthCandidate(candidates[0]));

  // selectGrowthCandidates：不传 weights 保持旧排序；传 demand 权重后高需求候选反超；type 保留
  const oldSel = selectGrowthCandidates(candidates, { seed: 7, tick: 1, k: 2, topK: 4 });
  const newSel = selectGrowthCandidates(candidates, { seed: 7, tick: 1, k: 2, topK: 4, weights: { demand: DEFAULT_DEMAND_WEIGHT } });
  assert.deepEqual(oldSel.ranked.map((c) => c.id), ["a", "b"]);
  assert.deepEqual(newSel.ranked.map((c) => c.id), ["b", "a"]);
  assert.deepEqual(oldSel.ranked.map((c) => c.type), ["res", "com"]);
  assert.deepEqual(newSel.ranked.map((c) => c.type), ["com", "res"]);
  assert.equal(newSel.weights.demand, DEFAULT_DEMAND_WEIGHT);
  assert.equal(newSel.weights.roadAccess, DEFAULT_GROWTH_WEIGHTS.roadAccess);
  assert.equal(newSel.weights.service, DEFAULT_GROWTH_WEIGHTS.service);

  // 传 weights:{...DEFAULT_GROWTH_WEIGHTS}（不带 demand）与不传 weights 的旧行为逐项一致
  const oldSel2 = selectGrowthCandidates(candidates, { seed: 7, tick: 1, k: 2, topK: 4, weights: { ...DEFAULT_GROWTH_WEIGHTS } });
  assert.deepEqual(oldSel.picked.map((c) => c.id), oldSel2.picked.map((c) => c.id));
  assert.deepEqual(oldSel.picked.map((c) => c._score), oldSel2.picked.map((c) => c._score));
  assert.deepEqual(oldSel.ranked.map((c) => c._score), oldSel2.ranked.map((c) => c._score));

  // 缺 features.demand / 缺 features 不产生 NaN
  const noDemand = [{ id: "x", type: "res", features: features() }];
  assert.ok(Number.isFinite(scoreGrowthCandidate(noDemand[0], demandWeights)));
  assert.ok(Number.isFinite(scoreGrowthCandidate({ id: "y" }, demandWeights)));
  assert.ok(Number.isFinite(selectGrowthCandidates(noDemand, { weights: demandWeights, k: 1 }).picked[0]._score));
});

test("v197 determinism, lazy snapshot & simSave roundtrip (incl. metro + custom params)", () => {
  for (const name of ["metro", "riverside"]) {
    const fixture = makeFixture(name);
    const a = createSim(fixture);
    const b = createSim(fixture);
    const snap0 = a.snapshot();
    assert.equal(a.snapshot(), snap0, "snapshot() 应懒构造并缓存同一个对象");
    assert.equal(a.snapshot().hash, b.snapshot().hash, `${name}: 同输入同 hash`);

    const h12 = a.tick(12).hash;
    for (let i = 0; i < 12; i++) b.tick();
    assert.equal(h12, b.snapshot().hash, `${name}: tick(12) 应与 12 次 tick() 同 hash`);
    assert.equal(a.tick(0).hash, h12, `${name}: tick(0) 不应改变状态`);

    // 同输入同参数再建一次 → 同 hash
    const again = createSim(fixture);
    again.tick(12);
    assert.equal(again.snapshot().hash, h12, `${name}: 同输入重放确定性`);

    // exportSave → loadSim 往返 hash 一致
    const save = a.exportSave();
    const loaded = loadSim(save, fixture);
    assert.equal(loaded.snapshot().hash, h12, `${name}: simSave roundtrip hash`);
    assert.equal(loaded.snapshot().tick, 12);
    const sharedStats = loaded.snapshot().settlements[0].stats;
    assert.deepEqual(sharedStats.traffic, a.snapshot().settlements[0].stats.traffic);
    assert.deepEqual(sharedStats.metro, a.snapshot().settlements[0].stats.metro);
    assert.deepEqual(sharedStats.demand, a.snapshot().settlements[0].stats.demand);
    assert.deepEqual(sharedStats.fiscal, a.snapshot().settlements[0].stats.fiscal);

    // 自定义参数（traffic / metro / fiscal）覆盖值随存档往返并保持 hash
    const params = { traffic: { slack: 2 }, metro: { stationCapacity: 3000 }, fiscal: { metroLine: 9 } };
    const custom = createSim(fixture, { params });
    custom.tick(12);
    const customSave = custom.exportSave();
    assert.deepEqual(customSave.params, params);
    const customLoaded = loadSim(customSave, fixture);
    assert.equal(customLoaded.snapshot().hash, custom.snapshot().hash, `${name}: custom params roundtrip hash`);
  }

  // 无地铁 vs 有地铁输入 hash 不同（模型确实使用 metro）；无地铁输入仍确定
  const plain = createSim(makeRiverside());
  plain.tick(12);
  const plain2 = createSim(makeRiverside());
  plain2.tick(12);
  assert.equal(plain.snapshot().hash, plain2.snapshot().hash);
  const withMetro = createSim(makeMetroRiverside());
  withMetro.tick(12);
  assert.notEqual(plain.snapshot().hash, withMetro.snapshot().hash);
});

test("v197 setFocus: per-focus caches invalidate; tick-0 rebuild deterministic across focus switches", () => {
  const input = makeTwoSettlementInput();
  const sim = createSim(input);
  const hS1 = sim.snapshot().hash;
  assert.equal(hS1, createSim(input).snapshot().hash);

  // 切到 s2：缓存（centers/roadDist/服务/地铁/拥堵索引）与运行态历史失效后重算；tick 0 应与直接 focus s2 新建一致
  const snapS2 = sim.setFocus("s2");
  assert.equal(snapS2.hash, createSim({ ...input, focus: "s2" }).snapshot().hash);
  assert.equal(snapS2.focus, "s2");
  assert.equal(snapS2.tick, 0);
  assert.deepEqual(snapS2.active.stale, ["s1"]);
  assert.equal(Object.keys(snapS2.cells).length, 16);
  assert.ok(snapS2.settlements.find((s) => s.id === "s2").stats.population > 0);
  assert.equal(snapS2.settlements.find((s) => s.id === "s1").stale, true);

  // 切回 s1 与初始 hash 一致（tick 仍 0，无历史）
  assert.equal(sim.setFocus("s1").hash, hS1);
  assert.equal(sim.setFocus("s1"), sim.snapshot(), "同 focus 应返回当前 snapshot");

  // 切换后继续推进：tick 递增、s2 有统计；未知 focus 抛错
  sim.setFocus("s2");
  const t2 = sim.tick(2);
  assert.equal(t2.tick, 2);
  assert.ok(t2.settlements.find((s) => s.id === "s2").stats.population > 0);
  assert.ok(t2.cells && Object.values(t2.cells).every((c) => c.s === "s2"));
  assert.throws(() => sim.setFocus("nope"), /unknown settlement/);
});

// ---------------------------------------------------------------------------
// v198 built（建成度）联动：pop/jobs × builtRatio；setBuilt；无 built 兼容
// 说明：无 built 时旧 fixture 的既有数值字段与 HEAD（a103013）逐位一致；snapshot 新增
//       cells[key].builtRatio / stats.builtRatioAvg / worldStats.builtRatioAvg（故 hash 变化）。
// ---------------------------------------------------------------------------

// HEAD（a103013）基线：无 built 输入时旧 fixture 的既有数值字段（pop/jobs/.../fiscal）。
const V198_GOLDEN = {
  riverside: {
    t0: {"pop":219852,"jobs":77502,"capPop":522288,"capJobs":122850,"avgV":37.9,"traffic":{"avgCongestion":0.224,"maxCongestion":0.475,"roadKm":68.88},"metro":{"lines":0,"stations":0,"coverage":0,"share":0,"ridership":0},"demand":{"res":0.422,"com":0.418},"fiscal":{"revenue":340.92,"cost":162.44,"balance":178.48},"svcDemand":{"school":3172.7,"hospital":36758.2},"svcCov":{"school":0.012,"hospital":0.088},"util":{"school":0.881,"hospital":7.352}},
    t12: {"pop":221748,"jobs":76035,"capPop":522288,"capJobs":122850,"avgV":38.1,"traffic":{"avgCongestion":0.206,"maxCongestion":0.557,"roadKm":68.88},"metro":{"lines":0,"stations":0,"coverage":0,"share":0,"ridership":0},"demand":{"res":0.421,"com":0.433},"fiscal":{"revenue":340.64,"cost":162.44,"balance":178.2},"svcDemand":{"school":3304.4,"hospital":40473.1},"svcCov":{"school":0.015,"hospital":0.109},"util":{"school":0.918,"hospital":8.095}},
  },
  hillside: {
    t0: {"pop":201201,"jobs":70273,"capPop":488808,"capJobs":114982,"avgV":29.9,"traffic":{"avgCongestion":0.21,"maxCongestion":0.444,"roadKm":68.88},"metro":{"lines":0,"stations":0,"coverage":0,"share":0,"ridership":0},"demand":{"res":0.418,"com":0.42},"fiscal":{"revenue":310.41,"cost":162.44,"balance":147.97},"svcDemand":{"school":2969.3,"hospital":34401.9},"svcCov":{"school":0.012,"hospital":0.088},"util":{"school":0.825,"hospital":6.88}},
    t12: {"pop":203126,"jobs":69191,"capPop":488808,"capJobs":114982,"avgV":30.1,"traffic":{"avgCongestion":0.188,"maxCongestion":0.503,"roadKm":68.88},"metro":{"lines":0,"stations":0,"coverage":0,"share":0,"ridership":0},"demand":{"res":0.418,"com":0.435},"fiscal":{"revenue":310.74,"cost":162.44,"balance":148.3},"svcDemand":{"school":3017.6,"hospital":37012.7},"svcCov":{"school":0.015,"hospital":0.109},"util":{"school":0.838,"hospital":7.403}},
  },
  waternet: {
    t0: {"pop":213933,"jobs":76347,"capPop":508896,"capJobs":119700,"avgV":37.2,"traffic":{"avgCongestion":0.219,"maxCongestion":0.462,"roadKm":68.88},"metro":{"lines":0,"stations":0,"coverage":0,"share":0,"ridership":0},"demand":{"res":0.426,"com":0.414},"fiscal":{"revenue":333.18,"cost":162.44,"balance":170.74},"svcDemand":{"school":3091.3,"hospital":35815.7},"svcCov":{"school":0.012,"hospital":0.088},"util":{"school":0.859,"hospital":7.163}},
    t12: {"pop":215729,"jobs":74904,"capPop":508896,"capJobs":119700,"avgV":37.4,"traffic":{"avgCongestion":0.201,"maxCongestion":0.543,"roadKm":68.88},"metro":{"lines":0,"stations":0,"coverage":0,"share":0,"ridership":0},"demand":{"res":0.424,"com":0.429},"fiscal":{"revenue":332.84,"cost":162.44,"balance":170.4},"svcDemand":{"school":3224.5,"hospital":39756.1},"svcCov":{"school":0.015,"hospital":0.11},"util":{"school":0.896,"hospital":7.951}},
  },
  metro: {
    t0: {"pop":224840,"jobs":81813,"capPop":522288,"capJobs":122850,"avgV":39,"traffic":{"avgCongestion":0.21,"maxCongestion":0.4,"roadKm":68.88},"metro":{"lines":2,"stations":12,"coverage":0.297,"share":0.55,"ridership":52722},"demand":{"res":0.435,"com":0.412},"fiscal":{"revenue":352.51,"cost":174.64,"balance":177.87},"svcDemand":{"school":3172.7,"hospital":36758.2},"svcCov":{"school":0.012,"hospital":0.088},"util":{"school":0.881,"hospital":7.352}},
    t12: {"pop":226424,"jobs":80294,"capPop":522288,"capJobs":122850,"avgV":39.2,"traffic":{"avgCongestion":0.194,"maxCongestion":0.482,"roadKm":68.88},"metro":{"lines":2,"stations":12,"coverage":0.341,"share":0.55,"ridership":57556},"demand":{"res":0.434,"com":0.426},"fiscal":{"revenue":351.84,"cost":174.64,"balance":177.2},"svcDemand":{"school":3428.7,"hospital":42413.5},"svcCov":{"school":0.015,"hospital":0.111},"util":{"school":0.952,"hospital":8.483}},
  },
  tiny: {
    t0: {"pop":1003,"jobs":0,"capPop":1120,"capJobs":0,"avgV":68.8,"traffic":{"avgCongestion":0.053,"maxCongestion":0.067,"roadKm":0.48},"metro":{"lines":0,"stations":0,"coverage":0,"share":0,"ridership":0},"demand":{"res":0.412,"com":1},"fiscal":{"revenue":1.02,"cost":4.92,"balance":-3.9},"svcDemand":{"school":0,"hospital":528.3},"svcCov":{"school":0,"hospital":0.943},"util":{"school":0,"hospital":0.106}},
    t12: {"pop":994,"jobs":0,"capPop":1120,"capJobs":0,"avgV":67.8,"traffic":{"avgCongestion":0.095,"maxCongestion":0.119,"roadKm":0.48},"metro":{"lines":0,"stations":0,"coverage":0,"share":0,"ridership":0},"demand":{"res":0.403,"com":1},"fiscal":{"revenue":1.01,"cost":4.92,"balance":-3.91},"svcDemand":{"school":0,"hospital":937.9},"svcCov":{"school":0,"hospital":0.943},"util":{"school":0,"hospital":0.188}},
  },
};

const landKeysOf = (fixture) => fixture.land.map((c) => `${c.i},${c.j}`);
const uniformBuilt = (fixture, ratio) => {
  const out = {};
  for (const c of fixture.land) out[`${c.i},${c.j}`] = ratio;
  return out;
};
const patternBuilt = (fixture) => {
  const vals = [0, 0.25, 0.5, 0.75, 1];
  const out = {};
  fixture.land.forEach((c, idx) => { out[`${c.i},${c.j}`] = vals[idx % 5]; });
  return out;
};
const sumDemand = (d) => d.school + d.hospital;
const pickGolden = (snap) => {
  const st = snap.settlements[0].stats;
  return {
    pop: st.population,
    jobs: st.jobs,
    capPop: st.capacityPop,
    capJobs: st.capacityJobs,
    avgV: st.avgLandValue,
    traffic: st.traffic,
    metro: st.metro,
    demand: st.demand,
    fiscal: st.fiscal,
    svcDemand: st.serviceDemand,
    svcCov: st.serviceCoverage,
    util: st.utilization,
  };
};

// 精确缩放用小 fixture：res L1 / res L2 / com L1 / mixed L1；无路/无设施/无地铁；固定入住率 0.5。
// caps（flat density=1）：res280 / res480 / com jobs120 / mixed(168 pop, 48 jobs) → capPop 928, capJobs 168。
const FIXED_OCC_PARAMS = {
  occPop: { base: 0.5, A: 0, S: 0, V: 0, C: 0, congestion: 0 },
  occJobs: { base: 0.5, A: 0, S: 0, V: 0, C: 0, congestion: 0 },
};
function makeBuiltTiny() {
  return {
    focus: "s1",
    seed: { x: 120, y: 120 },
    settlements: [{ id: "s1", seed: { x: 120, y: 120 }, ugb: [] }],
    land: [
      { i: 0, j: 0, use: "res", level: 1 },
      { i: 0, j: 1, use: "res", level: 2 },
      { i: 1, j: 0, use: "com", level: 1 },
      { i: 1, j: 1, use: "mixed", level: 1 },
    ],
    roads: [],
    facilities: [],
    metro: [],
    terrainAt: () => ({ elev: 30, slope: 0.01, waterDist: 400, floodRisk: 0.05, scenic: 0.2, density: 1, buildable: true }),
  };
}
function builtTinySim(built, ticks = 0) {
  const input = built ? { ...makeBuiltTiny(), built } : makeBuiltTiny();
  const sim = createSim(input, { params: FIXED_OCC_PARAMS });
  if (ticks) sim.tick(ticks);
  return sim;
}

test("v198 built 无输入兼容：旧 fixture 既有数值与 HEAD 逐位一致；built 全 1/空/缺省与无 built 同 hash", () => {
  for (const [name, golden] of Object.entries(V198_GOLDEN)) {
    const fixture = makeFixture(name);
    const sim = createSim(fixture);
    const s0 = sim.snapshot();
    assert.deepEqual(pickGolden(s0), golden.t0, `${name} tick0 既有数值与 HEAD 基线不一致`);
    sim.tick(12);
    const s12 = sim.snapshot();
    assert.deepEqual(pickGolden(s12), golden.t12, `${name} tick12 既有数值与 HEAD 基线不一致`);
    const st = s12.settlements[0].stats;
    assert.equal(st.builtRatioAvg, 1, `${name} builtRatioAvg 默认 1`);
    assert.equal(s12.worldStats.builtRatioAvg, 1, `${name} worldStats.builtRatioAvg 默认 1`);
    assert.ok(Object.values(s12.cells).every((c) => c.builtRatio === 1), `${name} 每格 builtRatio 默认 1`);
    assertFiniteDeep(s12, name);
    // 显式 built 全 1 === 无 built（hash 亦相同：全 1 等价缺省）
    const full = cloneFixture(fixture);
    full.built = uniformBuilt(fixture, 1);
    const simFull = createSim(full);
    assert.equal(simFull.snapshot().hash, s0.hash, `${name} built 全 1 应与无 built 同 hash（tick0）`);
    simFull.tick(12);
    assert.equal(simFull.snapshot().hash, s12.hash, `${name} built 全 1 应与无 built 同 hash（tick12）`);
  }
  // 缺省/空/非法 built 与无 built 相同
  const rv = makeRiverside();
  const h0 = createSim(rv).snapshot().hash;
  assert.equal(createSim({ ...rv, built: {} }).snapshot().hash, h0);
  assert.equal(createSim({ ...rv, built: null }).snapshot().hash, h0);
  assert.equal(createSim({ ...rv, built: { "999,999": 0, bad: 1 } }).snapshot().hash, h0);
  assert.equal(createSim({ ...rv, built: { "20,20": NaN, "20,21": null, "20,22": undefined } }).snapshot().hash, h0);
});

test("v198 built 归一化：对象/Map/数组/项对象等价；clamp 0..1；未知 key 与非法值忽略", () => {
  const rv = makeRiverside();
  const messy = { " 20,20 ": 0.5, "20,21": 5, "20,22": -2, "20,23": "0.75", "20,24": NaN, "20,25": null, "bad": 0.3, "999,999": 0 };
  const snap = createSim({ ...rv, built: messy }).snapshot();
  assert.equal(snap.cells["20,20"].builtRatio, 0.5, "key 归一化 + clamp");
  assert.equal(snap.cells["20,21"].builtRatio, 1, ">1 clamp 到 1");
  assert.equal(snap.cells["20,22"].builtRatio, 0, "<0 clamp 到 0");
  assert.equal(snap.cells["20,23"].builtRatio, 0.75, "数字字符串可解析");
  assert.equal(snap.cells["20,24"].builtRatio, 1, "NaN 忽略（默认 1）");
  assert.equal(snap.cells["20,25"].builtRatio, 1, "null 忽略（默认 1）");
  assert.equal(Object.hasOwn(snap.cells, "999,999"), false, "未知 cell key 忽略");
  assert.ok(snap.settlements[0].stats.builtRatioAvg > 0 && snap.settlements[0].stats.builtRatioAvg < 1, "builtRatioAvg 介于 0..1");
  // 等价形式：Map / [key,val] 数组 / {key,built} 项 / {i,j,ratio} 项
  const expected = { "20,20": 0.5, "20,21": 1, "20,22": 0, "20,23": 0.75 };
  const forms = [
    new Map(Object.entries(expected)),
    Object.entries(expected),
    Object.entries(expected).map(([key, built]) => ({ key, built })),
    Object.entries(expected).map(([k, ratio]) => { const [i, j] = k.split(",").map(Number); return { i, j, ratio }; }),
  ];
  for (const built of forms) {
    assert.equal(createSim({ ...rv, built }).snapshot().hash, snap.hash, "built 等价形式应产生相同 snapshot hash");
  }
});

test("v198 built 全 0 / 全 1 / 0.5 / 部分：逐格精确缩放；0 栋统计；capacity 不乘 built", () => {
  // 受控 fixture（固定 occ=0.5；无路/无设施 → occ 与 built 无关，可逐格精确断言）
  const all1 = builtTinySim({ "0,0": 1, "0,1": 1, "1,0": 1, "1,1": 1 });
  const s1 = all1.snapshot();
  const st1 = s1.settlements[0].stats;
  assert.deepEqual(Object.fromEntries(Object.entries(s1.cells).map(([k, c]) => [k, c.pop])), { "0,0": 140, "0,1": 240, "1,0": 0, "1,1": 84 });
  assert.deepEqual(Object.fromEntries(Object.entries(s1.cells).map(([k, c]) => [k, c.jobs])), { "0,0": 0, "0,1": 0, "1,0": 60, "1,1": 24 });
  assert.equal(st1.population, 464);
  assert.equal(st1.jobs, 84);
  assert.equal(st1.capacityPop, 928, "容量=规划容量（res280+res480+mixed168）");
  assert.equal(st1.capacityJobs, 168, "容量=规划容量（com120+mixed48）");
  assert.equal(st1.builtRatioAvg, 1);
  assert.equal(st1.builtCells, 4);
  assert.deepEqual(s1.settlements[0].stats.serviceDemand, { school: 0, hospital: 0 });

  // 全 0：pop/jobs=0；capacity/覆盖/地价仍按用地；fiscal 收入降
  const zero = builtTinySim({ "0,0": 0, "0,1": 0, "1,0": 0, "1,1": 0 });
  const sz = zero.snapshot();
  const stz = sz.settlements[0].stats;
  assert.equal(stz.population, 0);
  assert.equal(stz.jobs, 0);
  assert.equal(stz.builtRatioAvg, 0);
  assert.equal(stz.capacityPop, 928);
  assert.equal(stz.capacityJobs, 168);
  assert.equal(stz.builtCells, 4);
  assert.ok(stz.avgLandValue > 0, "0 栋时地价仍按用地计算");
  assert.deepEqual(stz.serviceDemand, { school: 0, hospital: 0 });
  assert.ok(stz.fiscal.revenue < st1.fiscal.revenue, "0 栋 fiscal 收入降");
  assert.ok(stz.fiscal.revenue > 0, "0 栋仍有地税（地价按用地）");
  for (const c of Object.values(sz.cells)) {
    assert.equal(c.pop, 0);
    assert.equal(c.jobs, 0);
    assert.equal(c.builtRatio, 0);
  }
  assert.equal(builtTinySim({ "0,0": 0, "0,1": 0, "1,0": 0, "1,1": 0 }, 12).snapshot().settlements[0].stats.population, 0, "全 0 持续 12 tick 仍 0");

  // 全 0.5：逐格精确一半；tick(12) 后仍精确
  for (const ticks of [0, 12]) {
    const s = builtTinySim({ "0,0": 0.5, "0,1": 0.5, "1,0": 0.5, "1,1": 0.5 }, ticks).snapshot();
    const st = s.settlements[0].stats;
    assert.deepEqual(Object.fromEntries(Object.entries(s.cells).map(([k, c]) => [k, c.pop])), { "0,0": 70, "0,1": 120, "1,0": 0, "1,1": 42 }, `ticks=${ticks} pop`);
    assert.deepEqual(Object.fromEntries(Object.entries(s.cells).map(([k, c]) => [k, c.jobs])), { "0,0": 0, "0,1": 0, "1,0": 30, "1,1": 12 }, `ticks=${ticks} jobs`);
    assert.equal(st.population, 232);
    assert.equal(st.jobs, 42);
    assert.equal(st.builtRatioAvg, 0.5);
    assert.equal(st.capacityPop, 928);
    assert.equal(st.capacityJobs, 168);
    for (const c of Object.values(s.cells)) assert.equal(c.builtRatio, 0.5);
  }

  // 部分 0/1/0.5/0.25：逐格精确；builtRatioAvg 容量加权 = (0×280 + 1×480 + 0.5×120 + 0.25×216)/1096 = 0.54197 → 0.542
  for (const ticks of [0, 12]) {
    const s = builtTinySim({ "0,0": 0, "0,1": 1, "1,0": 0.5, "1,1": 0.25 }, ticks).snapshot();
    const st = s.settlements[0].stats;
    assert.deepEqual(Object.fromEntries(Object.entries(s.cells).map(([k, c]) => [k, c.pop])), { "0,0": 0, "0,1": 240, "1,0": 0, "1,1": 21 }, `ticks=${ticks} pop`);
    assert.deepEqual(Object.fromEntries(Object.entries(s.cells).map(([k, c]) => [k, c.jobs])), { "0,0": 0, "0,1": 0, "1,0": 30, "1,1": 6 }, `ticks=${ticks} jobs`);
    assert.equal(st.population, 261);
    assert.equal(st.jobs, 36);
    assert.equal(st.builtRatioAvg, 0.542);
    assert.equal(s.cells["0,0"].builtRatio, 0);
    assert.equal(s.cells["0,1"].builtRatio, 1);
    assert.equal(s.cells["1,0"].builtRatio, 0.5);
    assert.equal(s.cells["1,1"].builtRatio, 0.25);
  }
});

test("v198 built 联动统计：0 栋 serviceDemand/traffic/metro=0；随 built 单调；demand 可复算；无路下 0.5 逐格≈一半", () => {
  const rv = makeRiverside();
  const keys = landKeysOf(rv);
  const base = createSim(rv).snapshot();
  const bs = base.settlements[0].stats;

  // 全 0（riverside，有路/设施）
  const zSim = createSim({ ...rv, built: uniformBuilt(rv, 0) });
  const zSnap = zSim.snapshot();
  const z = zSnap.settlements[0].stats;
  assert.equal(z.population, 0);
  assert.equal(z.jobs, 0);
  assert.equal(z.builtRatioAvg, 0);
  assert.equal(zSnap.worldStats.builtRatioAvg, 0);
  assert.equal(z.capacityPop, bs.capacityPop, "capacityPop 不乘 built");
  assert.equal(z.capacityJobs, bs.capacityJobs, "capacityJobs 不乘 built");
  assert.equal(z.builtCells, bs.builtCells, "builtCells（用地覆盖）不变");
  assert.deepEqual(z.serviceDemand, { school: 0, hospital: 0 });
  assert.deepEqual(z.serviceCoverage, { school: 0, hospital: 0 });
  assert.deepEqual(z.traffic, { avgCongestion: 0, maxCongestion: 0, roadKm: bs.traffic.roadKm });
  assert.deepEqual(z.metro, { lines: 0, stations: 0, coverage: 0, share: 0, ridership: 0 });
  assert.ok(z.avgLandValue > 0, "0 栋时地价仍按用地计算");
  assert.equal(z.fiscal.cost, bs.fiscal.cost);
  assert.ok(z.fiscal.revenue < bs.fiscal.revenue, `0 栋 fiscal 收入 ${z.fiscal.revenue} 应 < ${bs.fiscal.revenue}`);
  assert.ok(z.fiscal.revenue > 0, "0 栋仍有地税收入（地价按用地）");
  assert.ok(Object.values(zSnap.cells).every((c) => c.pop === 0 && c.jobs === 0 && c.builtRatio === 0));
  for (const k of ["res", "com"]) assert.ok(Number.isFinite(z.demand[k]) && z.demand[k] >= 0 && z.demand[k] <= 1);
  assert.deepEqual(z.demand, computeDemand({ ...z, avgCongestion: z.traffic.avgCongestion }), "0 栋 demand 可由 stats 复算");
  zSim.tick(12);
  const z12 = zSim.snapshot().settlements[0].stats;
  assert.equal(z12.population, 0);
  assert.equal(z12.jobs, 0);
  assert.deepEqual(z12.serviceDemand, { school: 0, hospital: 0 });
  assert.equal(z12.fiscal.revenue, z.fiscal.revenue);

  // 单调：0 → 0.25 → 0.5 → 0.75 → 1（tick 6）
  const rows = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
    const sim = createSim({ ...rv, built: uniformBuilt(rv, frac) });
    sim.tick(6);
    const s = sim.snapshot().settlements[0].stats;
    return { frac, pop: s.population, jobs: s.jobs, svc: sumDemand(s.serviceDemand), cong: s.traffic.avgCongestion, rev: s.fiscal.revenue, bra: s.builtRatioAvg, stats: s };
  });
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].pop > rows[i - 1].pop, `pop 应随 built 单调升 @${rows[i].frac}`);
    assert.ok(rows[i].jobs > rows[i - 1].jobs, `jobs 应随 built 单调升 @${rows[i].frac}`);
    assert.ok(rows[i].svc > rows[i - 1].svc, `serviceDemand 应随 built 单调升 @${rows[i].frac}`);
    assert.ok(rows[i].rev > rows[i - 1].rev, `fiscal.revenue 应随 built 单调升 @${rows[i].frac}`);
    assert.ok(rows[i].cong > rows[i - 1].cong, `traffic 应随 built 单调升 @${rows[i].frac}`);
    assert.equal(rows[i].bra, rows[i].frac, `builtRatioAvg=${rows[i].frac}`);
    assert.deepEqual(rows[i].stats.demand, computeDemand({ ...rows[i].stats, avgCongestion: rows[i].stats.traffic.avgCongestion }), `demand 可复算 @${rows[i].frac}`);
  }
  assert.equal(rows[0].pop, 0);
  assert.equal(rows[0].svc, 0);
  assert.ok(rows[2].pop > rows[4].pop * 0.45 && rows[2].pop < rows[4].pop * 0.6, `built=0.5 pop 约一半: ${rows[2].pop}/${rows[4].pop}`);
  assert.ok(rows[2].jobs > rows[4].jobs * 0.45 && rows[2].jobs < rows[4].jobs * 0.6, `built=0.5 jobs 约一半: ${rows[2].jobs}/${rows[4].jobs}`);

  // 无路/无设施：occPop/occJobs 与 built 无关 → 0.5 时逐格 ≈ 一半（仅 round1 误差 ≤0.1）
  const noRoads = cloneFixture(rv);
  noRoads.roads = [];
  noRoads.facilities = [];
  const n1 = createSim(noRoads).snapshot();
  const n05 = createSim({ ...noRoads, built: uniformBuilt(rv, 0.5) }).snapshot();
  let checked = 0;
  for (const k of keys) {
    const a = n1.cells[k];
    const b = n05.cells[k];
    if (!a.pop && !a.jobs) continue;
    checked++;
    assert.ok(Math.abs(b.pop - a.pop / 2) <= 0.1, `${k} pop ${b.pop} 应为满建一半 ${a.pop / 2}（±0.1）`);
    assert.ok(Math.abs(b.jobs - a.jobs / 2) <= 0.1, `${k} jobs ${b.jobs} 应为满建一半 ${a.jobs / 2}（±0.1）`);
    assert.equal(b.builtRatio, 0.5);
  }
  assert.ok(checked > 1500, `checked cells ${checked}`);
  const s1 = n1.settlements[0].stats;
  const s05 = n05.settlements[0].stats;
  assert.ok(Math.abs(s05.population - s1.population / 2) <= keys.length * 0.05, `pop 总和约一半: ${s05.population} vs ${s1.population / 2}`);
  assert.ok(Math.abs(s05.jobs - s1.jobs / 2) <= keys.length * 0.05, `jobs 总和约一半: ${s05.jobs} vs ${s1.jobs / 2}`);
  assert.equal(s05.builtRatioAvg, 0.5);

  // 部分格 0/1（无路/无设施下 occ 与 built 无关）：0 格=0；1 格与满建逐格相同
  const partial = {};
  keys.forEach((k, idx) => { partial[k] = idx % 2; });
  const p = createSim({ ...noRoads, built: partial }).snapshot();
  for (let idx = 0; idx < keys.length; idx++) {
    const k = keys[idx];
    if (idx % 2 === 0) {
      assert.equal(p.cells[k].pop, 0, `${k} 0 栋 pop=0`);
      assert.equal(p.cells[k].jobs, 0, `${k} 0 栋 jobs=0`);
      assert.equal(p.cells[k].builtRatio, 0);
    } else {
      assert.equal(p.cells[k].builtRatio, 1);
      assert.equal(p.cells[k].pop, n1.cells[k].pop, `${k} 1 栋 pop 与满建一致`);
      assert.equal(p.cells[k].jobs, n1.cells[k].jobs, `${k} 1 栋 jobs 与满建一致`);
    }
  }

  // metro + built：0 栋 ridership=0；0.5 时低于满建
  const metro = makeMetroRiverside();
  const mFull = createSim(metro); mFull.tick(6); const msF = mFull.snapshot().settlements[0].stats;
  const mHalf = createSim({ ...metro, built: uniformBuilt(metro, 0.5) }); mHalf.tick(6); const msH = mHalf.snapshot().settlements[0].stats;
  const mZero = createSim({ ...metro, built: uniformBuilt(metro, 0) }); mZero.tick(6); const msZ = mZero.snapshot().settlements[0].stats;
  assert.ok(msF.metro.ridership > 0);
  assert.ok(msH.metro.ridership > 0 && msH.metro.ridership < msF.metro.ridership, `metro ridership 随 built 降: ${msH.metro.ridership} vs ${msF.metro.ridership}`);
  assert.deepEqual(msZ.metro, { lines: 2, stations: 12, coverage: 0, share: 0, ridership: 0 }, "0 栋：管线/站仍在，覆盖/客流=0");
});

test("v198 setBuilt tick0 == createSim(input+built)：hash/stats 一致；Map/数组/连续/replace；tick 后保留 built", () => {
  const rv = makeRiverside();
  const keys = landKeysOf(rv);
  const built = patternBuilt(rv);
  const fresh = createSim({ ...rv, built });
  const snapB = fresh.snapshot();

  const a = createSim(rv);
  assert.equal(a.setBuilt(built), a, "setBuilt 返回 this");
  const snapA = a.snapshot();
  assert.equal(snapA.hash, snapB.hash, "tick0 setBuilt 后 hash 应 === createSim(built)");
  assert.deepEqual(snapA.settlements[0].stats, snapB.settlements[0].stats, "tick0 关键 stats 一致");
  assert.equal(a.tickCount, 0, "setBuilt 不推进 tick");

  // Map / [key,val] 形式
  const viaMap = createSim(rv);
  viaMap.setBuilt(new Map(Object.entries(built)));
  assert.equal(viaMap.snapshot().hash, snapB.hash, "setBuilt(Map) 一致");
  const viaPairs = createSim(rv);
  viaPairs.setBuilt(Object.entries(built).map(([k, v]) => [k, v]));
  assert.equal(viaPairs.snapshot().hash, snapB.hash, "setBuilt([key,val]) 一致");

  // 连续 setBuilt（tick0）：先局部后全量 == 直接全量
  const seq = createSim(rv);
  seq.setBuilt({ "20,20": 0 });
  seq.setBuilt(built);
  assert.equal(seq.snapshot().hash, snapB.hash, "tick0 连续 setBuilt == 直接全量");

  // replace：未给出的格 = 1
  const rep = createSim(rv);
  rep.setBuilt(built);
  rep.setBuilt({ "20,20": 0.3 }, { replace: true });
  assert.equal(rep.snapshot().hash, createSim({ ...rv, built: { "20,20": 0.3 } }).snapshot().hash, "setBuilt(replace) 缺格=1");

  // no-op / 未知 key / clamp
  const noop = createSim(rv);
  const h0 = noop.snapshot().hash;
  assert.equal(noop.setBuilt(null), noop);
  assert.equal(noop.snapshot().hash, h0, "setBuilt(null) no-op");
  assert.equal(noop.setBuilt({ "999,999": 0, bad: 0.5 }), noop);
  assert.equal(noop.snapshot().hash, h0, "未知 key 忽略");
  const clampSim = createSim(rv);
  clampSim.setBuilt({ "20,20": 9 });
  assert.equal(clampSim.snapshot().hash, h0, "ratio 9 clamp 到 1 = 默认");

  // 逐格断言
  for (const k of keys) {
    assert.equal(snapA.cells[k].builtRatio, round3(built[k]), `${k} builtRatio`);
    if (built[k] === 0) {
      assert.equal(snapA.cells[k].pop, 0);
      assert.equal(snapA.cells[k].jobs, 0);
    }
  }
  const zeroKeys = keys.filter((k) => built[k] === 0);
  assert.ok(zeroKeys.length > 300, `zero cells ${zeroKeys.length}`);

  // tick 后保留 built；与 createSim(built) 继续一致
  a.tick(7);
  fresh.tick(7);
  assert.equal(a.snapshot().hash, fresh.snapshot().hash, "setBuilt 后 tick(7) 与 createSim(built) 一致");
  assert.ok(zeroKeys.every((k) => a.snapshot().cells[k].pop === 0 && a.snapshot().cells[k].jobs === 0), "tick 后 0 栋格仍 0");
  a.tick(3);
  fresh.tick(3);
  assert.equal(a.snapshot().hash, fresh.snapshot().hash, "继续 tick 仍一致");
  assert.equal(a.explainCell(keys[0]).builtRatio, round3(built[keys[0]]), "explainCell.builtRatio");
});

test("v198 setBuilt tick>0 增量：立即更新 pop/jobs 与 stats；不重跑 V/A；all0→all1 固定点；连续长楼单调", () => {
  const rv = makeRiverside();
  const keys = landKeysOf(rv);
  const all0 = uniformBuilt(rv, 0);
  const sim = createSim(rv);
  sim.tick(12);
  const before = sim.snapshot();
  const bs = before.settlements[0].stats;

  assert.equal(sim.setBuilt(all0, { replace: true }), sim, "setBuilt 返回 this");
  const zSnap = sim.snapshot();
  assert.notEqual(zSnap, before, "setBuilt 应使懒 snapshot 失效并重建");
  assert.equal(sim.tickCount, 12, "setBuilt 不推进 tick");
  const z = zSnap.settlements[0].stats;
  assert.equal(z.population, 0);
  assert.equal(z.jobs, 0);
  assert.equal(z.builtRatioAvg, 0);
  assert.deepEqual(z.serviceDemand, { school: 0, hospital: 0 });
  assert.equal(z.traffic.avgCongestion, 0);
  assert.equal(z.traffic.maxCongestion, 0);
  assert.equal(z.traffic.roadKm, bs.traffic.roadKm);
  assert.equal(z.fiscal.cost, bs.fiscal.cost);
  assert.ok(z.fiscal.revenue < bs.fiscal.revenue, `tick>0 setBuilt(0) revenue ${z.fiscal.revenue} 应 < ${bs.fiscal.revenue}`);
  assert.equal(z.capacityPop, bs.capacityPop);
  assert.equal(z.capacityJobs, bs.capacityJobs);
  assert.equal(z.builtCells, bs.builtCells);
  assert.deepEqual(z.demand, computeDemand({ ...z, avgCongestion: z.traffic.avgCongestion }), "setBuilt 后 demand 可由 stats 复算");
  // 不重跑 V/A：每格 V/A 保持上次 rebuild；pop/jobs 归零
  let vSame = 0;
  for (const k of keys) {
    const c = zSnap.cells[k];
    assert.equal(c.pop, 0);
    assert.equal(c.jobs, 0);
    assert.equal(c.builtRatio, 0);
    if (c.V === before.cells[k].V && c.A === before.cells[k].A) vSame++;
  }
  assert.equal(vSame, keys.length, "setBuilt(tick>0) 不重跑 V/A");

  // all0 → all1：pop/jobs 精确恢复；再 all0→all1 为固定点（stats 已按 tick12 prev 重算）
  sim.setBuilt({}, { replace: true });
  const restored = sim.snapshot();
  assert.equal(restored.settlements[0].stats.population, bs.population, "all1 恢复 pop");
  assert.equal(restored.settlements[0].stats.jobs, bs.jobs, "all1 恢复 jobs");
  for (const k of keys) {
    assert.equal(restored.cells[k].pop, before.cells[k].pop);
    assert.equal(restored.cells[k].jobs, before.cells[k].jobs);
    assert.equal(restored.cells[k].builtRatio, 1);
  }
  const hFix = restored.hash;
  sim.setBuilt(all0, { replace: true });
  sim.setBuilt({}, { replace: true });
  assert.equal(sim.snapshot().hash, hFix, "tick>0 all0→all1 往返应为固定点");

  // tick 后保留 built：只留 20 格 res 0.5 + 1 格 res 0.25，tick(2)
  const sparseMap = { "5,20": 0.25 };
  for (let i = 0; i < 20; i++) sparseMap[`${i},0`] = 0.5;
  sim.setBuilt(all0, { replace: true });
  sim.setBuilt(sparseMap);
  sim.tick(2);
  const sparse = sim.snapshot();
  const sp = sparse.settlements[0].stats;
  assert.equal(sparse.tick, 14);
  for (const k of keys) {
    if (sparseMap[k] !== undefined) assert.equal(sparse.cells[k].builtRatio, round3(sparseMap[k]), `${k} builtRatio 保留`);
    else {
      assert.equal(sparse.cells[k].pop, 0, `${k} 应保持 0 栋`);
      assert.equal(sparse.cells[k].jobs, 0);
    }
  }
  assert.ok(sp.population > 0 && sp.population < bs.population * 0.02, `稀疏 pop ${sp.population} 应远小于满建 ${bs.population}`);
  assert.ok(sp.builtRatioAvg > 0 && sp.builtRatioAvg < 0.01, `稀疏 builtRatioAvg ${sp.builtRatioAvg}`);
  assert.ok(sp.traffic.avgCongestion < bs.traffic.avgCongestion, "稀疏 traffic 低于满建");

  // 连续长楼（tick>0）：从全 0 起逐步加楼 → pop 严格单调升；未建格保持 0
  const grow = createSim({ ...rv, built: all0 });
  grow.tick(2);
  assert.equal(grow.snapshot().settlements[0].stats.population, 0);
  const pops = [0];
  for (let step = 1; step <= 5; step++) {
    const map = {};
    const n = Math.floor(keys.length * step / 5);
    for (let i = 0; i < n; i++) map[keys[i]] = 1;
    grow.setBuilt(map);
    grow.tick(1);
    const snap = grow.snapshot();
    pops.push(snap.settlements[0].stats.population);
    if (step < 5) {
      for (let i = n; i < keys.length; i++) assert.equal(snap.cells[keys[i]].pop, 0, `未建格 ${keys[i]} 应 0`);
    }
  }
  for (let i = 1; i < pops.length; i++) assert.ok(pops[i] > pops[i - 1], `连续长楼 pop 应单调升: ${pops.join(" → ")}`);
  assert.equal(grow.snapshot().settlements[0].stats.builtRatioAvg, 1, "全部长满 → builtRatioAvg=1");
});

test("v198 loadSim/exportSave roundtrip 含 built；确定性；tick(n)==n×tick()；增量 vs 重建（tick0 精确 / tick>0 历史差异说明）", () => {
  const rv = makeRiverside();
  const keys = landKeysOf(rv);
  const built = patternBuilt(rv);
  const expectedBuilt = {};
  for (const k of keys) if (built[k] !== 1) expectedBuilt[k] = built[k];

  // 确定性 + tick(n) == n×tick()
  const sim = createSim({ ...rv, built });
  const sim2 = createSim({ ...rv, built });
  assert.equal(sim.snapshot().hash, sim2.snapshot().hash, "同 built 同 hash");
  const h12 = sim.tick(12).hash;
  const sim3 = createSim({ ...rv, built });
  for (let i = 0; i < 12; i++) sim3.tick();
  assert.equal(sim3.snapshot().hash, h12, "built 下 tick(12) == 12×tick()");
  sim2.tick(12);
  assert.equal(sim2.snapshot().hash, h12, "同 built 重放同 hash");

  // exportSave.built 只含非默认项；roundtrip 三种路径
  const save = sim.exportSave();
  assert.deepEqual(Object.keys(save.built).sort(), Object.keys(expectedBuilt).sort(), "exportSave.built 只含非默认项");
  for (const k of Object.keys(expectedBuilt)) assert.equal(save.built[k], expectedBuilt[k]);
  assert.equal(save.settlementStats[0].stats.builtRatioAvg, sim.snapshot().settlements[0].stats.builtRatioAvg);
  assert.equal(loadSim(save, { ...rv, built }).snapshot().hash, h12, "loadSim(raw+built) hash");
  assert.equal(loadSim(save, rv).snapshot().hash, h12, "loadSim(raw 无 built)：save.built 优先");
  const oldSave = { ...save };
  delete oldSave.built;
  assert.equal(loadSim(oldSave, { ...rv, built }).snapshot().hash, h12, "旧 save（无 built 字段）+ raw built → 沿用 raw");
  const plain = createSim(rv);
  plain.tick(12);
  const plainSave = plain.exportSave();
  assert.deepEqual(plainSave.built, {}, "无 built save：built={}");
  assert.equal(loadSim(plainSave, { ...rv, built }).snapshot().hash, plain.snapshot().hash, "plain save 的 built:{} 覆盖 raw built → 全 1");

  // setBuilt 后 exportSave → loadSim 以“最终 built 从 0 重放”，等价 createSim(final built)+tick
  const c = createSim(rv);
  c.tick(6);
  c.setBuilt(built, { replace: true });
  c.tick(6);
  const saveC = c.exportSave();
  const fresh = createSim({ ...rv, built });
  fresh.tick(12);
  assert.equal(loadSim(saveC, rv).snapshot().hash, fresh.snapshot().hash, "setBuilt 后 exportSave → loadSim 等价 createSim(final built) 重放");
  assert.notEqual(c.snapshot().hash, fresh.snapshot().hash, "tick>0 改 built 的历史路径与“全程 built”不同 → hash 不必相同（README 说明）");

  // 适配器式：tick0 起每 tick 微调 built（0.2→0.5）→ 与全程 0.5 非常接近（非逐位）
  const frac = (f) => uniformBuilt(rv, f);
  const fresh05 = createSim({ ...rv, built: frac(0.5) });
  fresh05.tick(12);
  const fs = fresh05.snapshot().settlements[0].stats;
  const grow = createSim({ ...rv, built: frac(0) });
  for (let t = 1; t <= 12; t++) {
    grow.setBuilt(frac(0.2 + 0.025 * t), { replace: true });
    grow.tick(1);
  }
  const gs = grow.snapshot().settlements[0].stats;
  assert.equal(gs.builtRatioAvg, 0.5);
  assert.ok(Math.abs(gs.population / fs.population - 1) < 0.01, `适配器式增长 pop 偏差 ${((gs.population / fs.population - 1) * 100).toFixed(2)}%`);
  assert.ok(Math.abs(gs.jobs / fs.jobs - 1) < 0.02, `适配器式增长 jobs 偏差 ${((gs.jobs / fs.jobs - 1) * 100).toFixed(2)}%`);
  assert.ok(Math.abs(gs.avgLandValue - fs.avgLandValue) <= 0.5);

  // tick>0 直接 setBuilt(0.5) vs fresh(0.5)：历史不同 → 允许小幅偏差（实测 pop ≈ -3.4%），不要求 hash 相同
  const inc = createSim(rv);
  inc.tick(12);
  inc.setBuilt(frac(0.5), { replace: true });
  const is = inc.snapshot().settlements[0].stats;
  assert.ok(Math.abs(is.population / fs.population - 1) < 0.08, `tick>0 setBuilt pop 偏差 ${((is.population / fs.population - 1) * 100).toFixed(2)}%`);
  assert.ok(Math.abs(is.jobs / fs.jobs - 1) < 0.08, `tick>0 setBuilt jobs 偏差 ${((is.jobs / fs.jobs - 1) * 100).toFixed(2)}%`);
  assert.ok(Math.abs(is.traffic.avgCongestion - fs.traffic.avgCongestion) <= 0.03);
  assert.ok(Math.abs(is.demand.res - fs.demand.res) <= 0.05 && Math.abs(is.demand.com - fs.demand.com) <= 0.05);
  assert.ok(Math.abs(is.fiscal.revenue - fs.fiscal.revenue) / fs.fiscal.revenue < 0.08);

  // metro fixture roundtrip 含 built
  const metro = makeMetroRiverside();
  const mBuilt = uniformBuilt(metro, 0.5);
  const mSim = createSim({ ...metro, built: mBuilt });
  mSim.tick(12);
  const mSave = mSim.exportSave();
  assert.equal(loadSim(mSave, { ...metro, built: mBuilt }).snapshot().hash, mSim.snapshot().hash, "metro+built roundtrip");
  assert.equal(loadSim(mSave, metro).snapshot().hash, mSim.snapshot().hash, "metro+built roundtrip（raw 无 built）");
});

test("v198 setBuilt 性能：tick0 与 tick>0 p95 < 2ms（riverside 1764 格）", () => {
  const rv = makeRiverside();
  const keys = landKeysOf(rv);
  // warmup
  const w = createSim(rv);
  w.setBuilt({ [keys[0]]: 0.5 });
  w.tick(2);

  const t0Times = [];
  const a = createSim(rv);
  for (let i = 0; i < 32; i++) {
    const t = performance.now();
    a.setBuilt({ [keys[i % keys.length]]: 0.1 + 0.02 * (i % 5) });
    t0Times.push(performance.now() - t);
  }
  t0Times.sort((x, y) => x - y);
  const p95t0 = t0Times[Math.floor(t0Times.length * 0.95)];

  const b = createSim(rv);
  b.tick(12);
  b.snapshot();
  const incTimes = [];
  for (let i = 0; i < 48; i++) {
    const t = performance.now();
    b.setBuilt({ [keys[(i * 37) % keys.length]]: (i % 10) / 10 });
    incTimes.push(performance.now() - t);
  }
  incTimes.sort((x, y) => x - y);
  const p95inc = incTimes[Math.floor(incTimes.length * 0.95)];

  assert.ok(p95t0 <= 2, `tick0 setBuilt p95 ${p95t0.toFixed(3)}ms > 2ms`);
  assert.ok(p95inc <= 2, `tick>0 setBuilt p95 ${p95inc.toFixed(3)}ms > 2ms`);
  console.log(`[sim-core built perf] riverside(1764) setBuilt p95: tick0=${p95t0.toFixed(2)}ms, tick>0=${p95inc.toFixed(2)}ms`);
});

// v223（独立审查 Q11）：零建成格不再抛错 → 新档开局（整地/修路/画区阶段）保持 sim 单一权威，不再降级 estimate。
test("empty settlement: no built cells -> valid empty snapshot (Q11)", () => {
  const f = cloneFixture(makeTinyTown());
  f.land = []; f.roads = []; f.buildings = []; f.built = []; f.facilities = []; f.metro = [];
  const sim = createSim(f);
  const snap = sim.snapshot();
  const s1 = snap.settlements.find((x) => x.id === "s1");
  assert.ok(s1, "settlement s1 present");
  assert.equal(s1.stats.population, 0);
  assert.equal(s1.stats.jobs, 0);
  assert.equal(snap.worldStats.population, 0);
  sim.tick(1);
  assert.ok(sim.snapshot().tick >= 1, "empty city can tick");
});
