// Fixed, deterministic D2 fixtures. No randomness, no clock.

const CELL = 120;
const FOCUS = "s1";

function terrainAtFor(kind) {
  return (x, y) => {
    const u = (x - 2500) / 2500;
    const v = (y - 2500) / 2500;
    const wave = Math.sin(u * 3.1 + v * 2.3) * 0.5 + Math.cos(u * 1.7 - v * 2.9) * 0.5;
    if (kind === "hillside") {
      return {
        elev: 180 + 90 * Math.sin(u * 2.2) + 55 * Math.cos(v * 2.7),
        slope: 0.035 + 0.055 * Math.abs(wave),
        waterDist: 620 + 180 * Math.abs(u),
        floodRisk: 0.08 + 0.05 * Math.abs(wave),
        scenic: 0.5,
        density: 0.65,
        buildable: true,
      };
    }
    if (kind === "waternet") {
      return {
        elev: 8 + 5 * (0.5 + 0.5 * wave),
        slope: 0.008 + 0.012 * Math.abs(wave),
        waterDist: 70 + 120 * Math.abs(u + v),
        floodRisk: 0.28 + 0.12 * (0.5 + 0.5 * wave),
        scenic: 0.7,
        density: 0.8,
        buildable: true,
      };
    }
    if (kind === "riverside") {
      return {
        elev: 22 + 12 * (0.5 + 0.5 * wave),
        slope: 0.012 + 0.025 * Math.abs(wave),
        waterDist: 120 + 280 * Math.abs(v),
        floodRisk: 0.08 + 0.1 * (1 - Math.min(1, Math.abs(v))),
        scenic: 0.65,
        density: 0.9,
        buildable: true,
      };
    }
    return {
      elev: 30,
      slope: 0.01,
      waterDist: 400,
      floodRisk: 0.05,
      scenic: 0.2,
      density: 1,
      buildable: true,
    };
  };
}

function makeGrid(size, kind, roadStep) {
  const seed = { x: size * CELL / 2, y: size * CELL / 2 };
  const cells = [];
  const keys = [];
  const center = (size - 1) / 2;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const d = Math.hypot(i - center, j - center) / Math.max(1, center);
      let use = "res";
      let level = 1;
      if (size > 5) {
        if (d < 0.32) use = "com";
        else if (i % 17 === 0 && j % 17 === 0) use = "park";
        if (d < 0.65) level = 2;
        if (d < 0.32) level = 3;
      }
      const key = `${i},${j}`;
      keys.push(key);
      cells.push({ i, j, use, level, builtAt: 0 });
    }
  }

  const max = (size - 1) * CELL;
  const roads = [];
  let rid = 1;
  const levels = new Set();
  for (let k = 0; k < size; k += roadStep) levels.add(k);
  levels.add(size - 1);
  for (const k of [...levels].sort((a, b) => a - b)) {
    const at = k * CELL;
    roads.push({
      id: `r${rid++}`,
      level: Math.abs(k - Math.round(center)) < 3 ? "avenue" : "street",
      pts: [{ x: 0, y: at }, { x: max, y: at }],
      connectedLocalTo: [FOCUS],
      settlementId: FOCUS,
      builtAt: 0,
    });
    roads.push({
      id: `r${rid++}`,
      level: Math.abs(k - Math.round(center)) < 3 ? "avenue" : "street",
      pts: [{ x: at, y: 0 }, { x: at, y: max }],
      connectedLocalTo: [FOCUS],
      settlementId: FOCUS,
      builtAt: 0,
    });
  }

  const facilities = [];
  if (size <= 5) {
    facilities.push({ id: "f1", type: "hospital", x: seed.x, y: seed.y });
  } else {
    facilities.push({ id: "f1", type: "school", x: seed.x - 360, y: seed.y });
    facilities.push({ id: "f2", type: "school", x: seed.x + 360, y: seed.y + 120 });
    facilities.push({ id: "f3", type: "hospital", x: seed.x, y: seed.y - 360 });
    if (size > 50) {
      facilities.push({ id: "f4", type: "hospital", x: seed.x + 600, y: seed.y + 600 });
      facilities.push({ id: "f5", type: "school", x: seed.x - 600, y: seed.y - 600 });
    }
  }

  return {
    focus: FOCUS,
    worldRevision: 1,
    worldSeed: 123456,
    seed,
    settlements: [{
      id: FOCUS,
      name: kind,
      seed: { ...seed, source: "fixture" },
      ugb: [{
        id: "u1",
        settlementId: FOCUS,
        cells: keys,
        seedDist: 0,
        connectedLocal: true,
        interConnected: false,
        source: "prep",
        createdAt: 0,
      }],
    }],
    land: cells,
    roads,
    facilities,
    terrainAt: terrainAtFor(kind),
  };
}

export function makeRiverside() {
  return makeGrid(42, "riverside", 7);
}

export function makeHillside() {
  return makeGrid(42, "hillside", 7);
}

export function makeWaterNet() {
  return makeGrid(42, "waternet", 7);
}

export function makeTinyTown() {
  return makeGrid(2, "tiny", 1);
}

export function makeSynthetic5k() {
  return makeGrid(71, "synthetic", 10);
}

// v197 地铁 fixture：与 riverside 同城同路同设施，只多两条地铁线（十字穿中心，共 12 站）。
// 便于对比「有/无地铁」的覆盖、拥堵、A/V、财政与需求；42×42 = 1764 格，与 riverside 一致。
export function makeMetroRiverside() {
  const fixture = makeGrid(42, "riverside", 7);
  const stationsAt = (fixedX, fixedY, from, to) => {
    const out = [];
    for (let k = 0; k < 6; k++) {
      const at = from + (to - from) * (k / 5);
      out.push(fixedX === null ? { x: at, y: fixedY } : { x: fixedX, y: at });
    }
    return out;
  };
  fixture.metro = [
    { id: "m1", pts: [{ x: 0, y: 2460 }, { x: 4920, y: 2460 }], stations: stationsAt(null, 2460, 360, 4560) },
    { id: "m2", pts: [{ x: 2460, y: 0 }, { x: 2460, y: 4920 }], stations: stationsAt(2460, null, 360, 4560) },
  ];
  return fixture;
}

export function makeFixture(name) {
  switch (name) {
    case "riverside": return makeRiverside();
    case "hillside": return makeHillside();
    case "waternet": return makeWaterNet();
    case "tiny": return makeTinyTown();
    case "synthetic5k": return makeSynthetic5k();
    case "metro": return makeMetroRiverside();
    default: throw new Error(`sim-core: unknown fixture ${name}`);
  }
}

export const FIXTURE_NAMES = ["riverside", "hillside", "waternet", "metro"];
