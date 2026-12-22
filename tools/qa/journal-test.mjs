// Bcity · Journal 纯模块测试（骨架封顶 MVP v197 · BRIEF B）
// 运行：node --test tools/qa/journal-test.mjs
// 纯 Node；不触碰 world.js / App / localStorage / 01 存档。
// 真实存档样本只读：优先环境变量 BCITY_SAVE_SAMPLE，其次工作区验收目录的 v5 样本；
// 找不到样本时相关用例 skip（其余合成态用例仍覆盖全部契约）。

import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import { performance } from "node:perf_hooks";

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const JOURNAL_PATH = path.join(REPO, "visual-prototype/journal.js");
const J = require(JOURNAL_PATH);

const clone = (x) => JSON.parse(JSON.stringify(x));

// ---------------------------------------------------------------------------
// 真实存档样本定位（只读；找不到则 skip）
// ---------------------------------------------------------------------------
const SAMPLE_DIRS = [
  // 真实存档样本只读；仓库不含演示存档，找不到时该组测试自动跳过。
  process.env.BCITY_SAMPLE_DIR || path.resolve(REPO, "tools/qa/samples"),
];
const SAMPLE_NAMES = [
  "save-slot01-江湾云台-v5-修复生长-2026-12-17.json",
  "save-slot01-江湾云台-v6-v1末次-2026-12-18.json",
  "save-slot01-江湾云台-v4-优化后.json",
  "save-slot01-江湾云台-v3-命名.json",
  "save-slot01-江湾云台.json",
];
function findSample() {
  if (process.env.BCITY_SAVE_SAMPLE && existsSync(process.env.BCITY_SAVE_SAMPLE)) return process.env.BCITY_SAVE_SAMPLE;
  for (const dir of SAMPLE_DIRS) {
    for (const name of SAMPLE_NAMES) {
      const p = path.join(dir, name);
      if (existsSync(p)) return p;
    }
  }
  return null;
}
const SAMPLE_PATH = findSample();
const SAMPLE_IS_V5 = !!(SAMPLE_PATH && /v5/.test(path.basename(SAMPLE_PATH)));
function loadSample() {
  return JSON.parse(readFileSync(SAMPLE_PATH, "utf8"));
}
function sampleTest(name, fn) {
  if (!SAMPLE_PATH) {
    test(name, { skip: "真实存档样本未找到（可设 BCITY_SAVE_SAMPLE 指向 save-slot01-*.json）" }, () => {});
    return;
  }
  test(name, fn);
}
// v5 形态哨兵：414 地 / 47 路 / 155 栋 / tick79 的「江湾云台」；用于决定硬编码断言/真实补丁用例是否适用
function hasJiangwanV5Shape(s) {
  if (!s || !Array.isArray(s.land) || !Array.isArray(s.roads) || !Array.isArray(s.buildings)) return false;
  const keys = new Set(s.land.map((e) => e[0]));
  return (
    keys.has("0,22") && keys.has("1,22") && keys.has("16,29") &&
    s.land.length === 414 && s.roads.length === 47 && s.buildings.length === 155 &&
    s.roads[46] && s.roads[46].level === "lane" &&
    Array.isArray(s.amenities) && s.amenities.length >= 4 &&
    Array.isArray(s.metroStations) && s.metroStations.length >= 2 &&
    s.buildings.some((b) => b.id === "b45") &&
    s.growth && Array.isArray(s.growth.activeIds) && s.growth.activeIds.length === s.buildings.length &&
    s.time && s.time.tick === 79
  );
}
function requireSampleShape(t) {
  const sample = loadSample();
  if (!hasJiangwanV5Shape(sample)) {
    t.skip("当前样本不是 414/47/155/tick79 的江湾云台 v5 形态（真实补丁用例跳过；一般契约已由合成态用例覆盖）");
    return null;
  }
  return sample;
}

// ---------------------------------------------------------------------------
// 合成基准状态（形态对齐真实存档：land 为 [[k,v]]，数组/对象混合；含元字段验证忽略）
// ---------------------------------------------------------------------------
function makeBase() {
  return {
    land: [
      ["0,0", { type: "res", use: "res", level: 2, population: 120, landValue: 20, service: { school: 0.2, hospital: 0.1 } }],
      ["1,0", { type: "com", use: "com", level: 1, population: 0, jobs: 40, landValue: 30, service: { school: 0.1, hospital: 0.1 } }],
      ["0,1", { type: "res", use: "res", level: 1, population: 60, landValue: 12, service: { school: 0, hospital: 0 } }],
    ],
    roads: [
      { pts: [{ x: 0, y: 0 }, { x: 120, y: 0 }], level: "street", br: [false] },
      { pts: [{ x: 0, y: 0 }, { x: 0, y: 240 }], level: "avenue", br: [false, false] },
      { pts: [{ x: 120, y: 0 }, { x: 120, y: 240 }], level: "lane", br: [false] },
    ],
    prep: [{ x: 60, y: 60, r: 80 }, { x: 180, y: 180, r: 60 }],
    metro: [{ pts: [{ x: 0, y: 0 }, { x: 500, y: 0 }], stations: [{ name: "起步站", x: 0, y: 0 }] }],
    amenities: [
      { type: "school", x: 10, y: 10, radius: 800, capacity: 1000, name: "一小" },
      { type: "hospital", x: 20, y: 20, radius: 900, capacity: 500, name: "一院" },
    ],
    ugb: [{ id: "u1", cells: ["0,0", "1,0", "0,1"] }],
    pois: [
      { name: "老城", x: 1, y: 2, dot: "#888", area: true, fs: 11 },
      { name: "中心", x: 9, y: 9, icon: "shop", dot: "#7a5fa8" },
    ],
    roadNames: [{ road: 0, name: "起步大道" }],
    metroStations: [{ name: "起步站", x: 0, y: 0 }],
    centers: [{ id: "c1", role: "civic", x: 60, y: 60 }],
    buildings: [
      { id: "b2", type: "res", cell: "0,0", level: 2, capacity: 60, footprint: { shape: "slab", ang: 0, x: 60, y: 60, w: 20, h: 20, rects: [{ dx: 0, dy: 0, w: 20, h: 20 }] } },
      { id: "b1", type: "com", cell: "1,0", level: 1, capacity: 40, footprint: { shape: "slab", ang: 0, x: 180, y: 60, w: 16, h: 16, rects: [{ dx: 0, dy: 0, w: 16, h: 16 }] } },
    ],
    growth: { settlementId: "s1", seed: 7, mode: 2, tick: 3, activeIds: ["b2", "b1"], lastPicked: ["b2"], pickedTotal: 2 },
    time: { tick: 3, speed: 4, playing: false },
    // 易变/元字段：pickState 必须忽略
    cam: { x: 1, y: 2, scale: 0.5 },
    savedAt: 1234567890,
    schema: 2,
    journal: { v: 1, seq: 0, entries: [] },
    version: 1,
    settlementId: "s1",
  };
}

const CELL_RE = /^(-?\d+),(-?\d+)$/;
function assertLandNumericSorted(land) {
  let prev = null;
  for (const [k] of land) {
    const m = CELL_RE.exec(k);
    assert.ok(m, `非单元格键出现在纯单元格存档中: ${k}`);
    const cur = [Number(m[1]), Number(m[2])];
    if (prev) {
      assert.ok(prev[0] < cur[0] || (prev[0] === cur[0] && prev[1] < cur[1]), `land 顺序非数值升序: ${prev} -> ${cur}`);
    }
    prev = cur;
  }
}

// ===========================================================================
// 1. 加载 / UMD / 纯模块约束
// ===========================================================================
test("UMD：Node require 与浏览器 classic script（vm window）两种加载方式一致；无 ESM/无 DOM/无 Date/random", () => {
  const src = readFileSync(JOURNAL_PATH, "utf8");
  // 没有顶层 ESM import/export
  assert.ok(!/^\s*(import|export)\b/m.test(src), "journal.js 不能有顶层 ESM import/export");
  // 浏览器 classic script：只有 window，没有 module
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox, { filename: "journal.js" });
  const WJ = sandbox.window.BcityJournal;
  assert.ok(WJ && typeof WJ.pickState === "function", "window.BcityJournal 未挂载");
  assert.equal(typeof WJ.hashState, "function");
  assert.equal(typeof WJ.verify, "function");
  assert.equal(typeof WJ.diffStates, "function");
  assert.equal(typeof WJ.appendDiff, "function");
  // 两种加载得到相同结果
  const base = makeBase();
  assert.equal(WJ.hashState(base), J.hashState(base));
  assert.equal(WJ.canonicalJson(base), J.canonicalJson(base));
  assert.equal(J.VERSION, "journal/1");
  // vm 里带 module 时走 CJS 分支
  const cjs = { module: { exports: {} } };
  vm.runInNewContext(src, cjs, { filename: "journal.js" });
  assert.equal(typeof cjs.module.exports.hashState, "function");
  assert.equal(cjs.module.exports.hashState(base), J.hashState(base));
  // 去注释后不应出现时间/随机/存储/DOM 调用
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  assert.ok(!/Date\.now\s*\(/.test(code), "不得使用 Date.now");
  assert.ok(!/new Date\s*\(/.test(code), "不得使用 new Date");
  assert.ok(!/Math\.random\s*\(/.test(code), "不得使用 Math.random");
  assert.ok(!/localStorage/.test(code), "不得使用 localStorage");
  assert.ok(!/document\./.test(code), "不得使用 document");
});

// ===========================================================================
// 2. pickState / canonicalize / 缺省 / land 三形态 / time 只留 tick
// ===========================================================================
test("pickState/canonicalize：缺省、忽略元字段、land 三形态、数值序、time 只留 tick", () => {
  const empty = J.pickState({});
  assert.deepEqual(Object.keys(empty).sort(), J.STATE_FIELDS.slice().sort());
  assert.equal(J.STATE_FIELDS.length, 13);
  assert.deepEqual(empty.land, []);
  for (const f of ["roads", "prep", "metro", "amenities", "ugb", "pois", "roadNames", "metroStations", "centers", "buildings"]) {
    assert.deepEqual(empty[f], [], f + " 应为 []");
  }
  assert.equal(empty.growth, null);
  assert.deepEqual(empty.time, { tick: 0 });
  assert.equal(J.hashState({}), J.hashState(empty));
  assert.equal(
    J.hashState({ cam: { x: 1 }, savedAt: 5, schema: 2, journal: { v: 1, seq: 0, entries: [] }, version: 1 }),
    J.hashState({})
  );
  // 元字段/易变字段被忽略
  const base = makeBase();
  const meta = clone(base);
  meta.cam = { x: 99, y: 99, scale: 3 };
  meta.savedAt = 42;
  meta.schema = 2;
  meta.journal = { v: 1, seq: 7, entries: [{ seq: 1, at: 0, kind: "x", label: "y", ops: [] }] };
  meta.version = 5;
  meta.time = { tick: 3, speed: 16, playing: true };
  assert.equal(J.hashState(meta), J.hashState(base));
  assert.deepEqual(J.pickState(meta).time, { tick: 3 });

  // land 三形态等价（数组对 / Map / 对象）
  const pairs = [["1,0", { type: "a" }], ["-1,2", { type: "b" }], ["10,2", { type: "c" }]];
  const viaPairs = J.pickState({ land: pairs });
  const viaMap = J.pickState({ land: new Map(pairs) });
  const viaObj = J.pickState({ land: { "10,2": { type: "c" }, "-1,2": { type: "b" }, "1,0": { type: "a" } } });
  assert.equal(J.hashState(viaPairs), J.hashState(viaMap));
  assert.equal(J.hashState(viaPairs), J.hashState(viaObj));
  assert.equal(J.canonicalJson(viaPairs), J.canonicalJson(viaMap));
  // 数值序：单元格键在前按 (i,j) 数值升序；非单元格键在后按字符串序
  const mixed = J.pickState({
    land: [["z", { q: 1 }], ["10,2", { q: 2 }], ["a", { q: 3 }], ["1,0", { q: 4 }], ["-1,2", { q: 5 }], ["2,10", { q: 6 }]],
  });
  assert.deepEqual(mixed.land.map(([k]) => k), ["-1,2", "1,0", "2,10", "10,2", "a", "z"]);
  // 输入 land 重复 key：后者覆盖前者
  const dupInput = { land: [["0,0", { type: "first" }], ["0,0", { type: "second" }], ["1,0", { type: "b" }]] };
  const dupCanon = J.pickState(dupInput);
  assert.equal(dupCanon.land.length, 2);
  assert.equal(dupCanon.land.find(([k]) => k === "0,0")[1].type, "second");

  // time：只留 tick；number 形态；非法/缺失 → 0（不取整、不做字符串强转）
  assert.deepEqual(J.pickState({ time: { tick: 79, speed: 4, playing: true } }).time, { tick: 79 });
  assert.deepEqual(J.pickState({ time: 12 }).time, { tick: 12 });
  assert.deepEqual(J.pickState({ time: { tick: "79" } }).time, { tick: 0 });
  assert.deepEqual(J.pickState({ time: { tick: NaN } }).time, { tick: 0 });
  assert.deepEqual(J.pickState({ time: null }).time, { tick: 0 });
  assert.deepEqual(J.pickState({ time: { tick: 79.5 } }).time, { tick: 79.5 }); // 不取整（避免掩盖异常值）

  // growth：activeIds 排序、lastPicked 保序；缺省 null
  assert.equal(J.pickState({}).growth, null);
  const g = J.pickState({ growth: { activeIds: ["b2", "b1"], lastPicked: ["b2", "b1"], tick: 3 } }).growth;
  assert.deepEqual(g.activeIds, ["b1", "b2"]);
  assert.deepEqual(g.lastPicked, ["b2", "b1"]);
  assert.equal(g.tick, 3);

  // canonicalize 幂等；不修改输入；返回深拷贝
  const raw = makeBase();
  const before = JSON.stringify(raw);
  const c1 = J.canonicalize(raw);
  const c2 = J.canonicalize(c1);
  assert.equal(J.canonicalJson(c1), J.canonicalJson(c2));
  assert.equal(JSON.stringify(raw), before);
  c1.land[0][1].population = -9;
  assert.equal(raw.land.find(([k]) => k === "0,0")[1].population, 120);
});

// ===========================================================================
// 3. Journal 基础：emptyJournal / initJournal / makeEntry / appendEntry
// ===========================================================================
test("emptyJournal / initJournal / makeEntry / appendEntry：两种签名、seq 递增、不可变、at 外部传入", () => {
  const base = makeBase();
  // emptyJournal：全新对象、无共享数组
  const e0a = J.emptyJournal();
  const e0b = J.emptyJournal();
  assert.deepEqual(e0a, { v: 1, seq: 0, entries: [] });
  assert.notEqual(e0a.entries, e0b.entries);
  e0a.entries.push({});
  assert.equal(e0b.entries.length, 0);

  // makeEntry(kind, label, ops, at?) → entry
  const ops = [J.ops.land([["0,0", { type: "x" }]], [])];
  const e1 = J.makeEntry("编辑", "改地", ops, 42);
  assert.deepEqual(e1, { seq: 0, at: 42, kind: "编辑", label: "改地", ops });
  assert.notEqual(e1.ops, ops); // 深拷贝
  assert.notEqual(e1.ops[0], ops[0]);
  // 确定性：相同输入两次结果完全一致（无 Date.now / random）
  assert.deepEqual(J.makeEntry("编辑", "改地", ops, 42), e1);
  // at 缺省 0；kind/label 缺省 ""
  assert.equal(J.makeEntry("编辑", "x", ops).at, 0);
  assert.equal(J.makeEntry(undefined, undefined, []).kind, "");
  assert.equal(J.makeEntry(undefined, undefined, []).label, "");
  // 单 op 对象 / null ops
  assert.equal(J.makeEntry("k", "l", ops[0]).ops.length, 1);
  assert.deepEqual(J.makeEntry("k", "l", null).ops, []);

  // appendEntry(journal, entry)
  const j0 = J.emptyJournal();
  const j1 = J.appendEntry(j0, e1);
  assert.equal(j1.seq, 1);
  assert.equal(j1.entries.length, 1);
  assert.equal(j1.entries[0].seq, 1);
  assert.equal(j1.entries[0].at, 42);
  assert.equal(j0.entries.length, 0); // 原 journal 不变
  assert.equal(j0.seq, 0);
  const j2 = J.appendEntry(j1, J.makeEntry("编辑", "第二步", [J.ops.roadAdd([{ pts: [], level: "lane" }])], 43));
  assert.equal(j2.seq, 2);
  assert.deepEqual(j2.entries.map((e) => e.seq), [1, 2]);
  assert.equal(j2.entries[0], j1.entries[0]);
  // appendEntry(journal, kind, label, ops, at)
  const j3 = J.appendEntry(j2, "生长", "新楼", [J.ops.buildingsAdd([{ id: "b9", type: "res", capacity: 1 }])], 44);
  assert.equal(j3.seq, 3);
  assert.equal(j3.entries[2].kind, "生长");
  assert.equal(j3.entries[2].label, "新楼");
  assert.equal(j3.entries[2].at, 44);
  // makeEntry(journal, kind, label, ops, at) → 新 journal
  const j4 = J.makeEntry(j3, "命名", "挂牌", [J.ops.set("pois", [])], 45);
  assert.equal(j4.seq, 4);
  assert.equal(j4.entries.length, 4);
  assert.equal(j4.entries[3].kind, "命名");
  assert.equal(j3.entries.length, 3); // 不原地改

  // initJournal(base)：base 为规范态；baseHash；不与输入共享引用
  const raw = makeBase();
  const ij = J.initJournal(raw);
  assert.equal(ij.v, 1);
  assert.equal(ij.seq, 0);
  assert.deepEqual(ij.entries, []);
  assert.equal(ij.baseHash, J.hashState(raw));
  assert.equal(J.canonicalJson(ij.base), J.canonicalJson(raw));
  assert.equal(J.hashState(J.replay(ij)), J.hashState(raw));
  assert.equal(J.createJournal, J.initJournal);
  raw.land[0][1].population = -1;
  assert.equal(ij.base.land.find(([k]) => k === "0,0")[1].population, 120);
  // appendEntry 保留 base/baseHash（按引用共享，base 视为不可变）
  const ij2 = J.appendEntry(ij, e1);
  assert.equal(ij2.baseHash, ij.baseHash);
  assert.equal(ij2.base, ij.base);
  assert.equal(ij.entries.length, 0);
  assert.equal(J.verify(ij2, J.applyOps(ij.base, e1.ops)).ok, true);

  // appendEntry 对 entry 深拷贝：改外部 entry 不影响 journal
  const e3 = J.makeEntry("编辑", "x", [J.ops.land([["0,0", { type: "y" }]], [])], 0);
  const j5 = J.appendEntry(j0, e3);
  e3.ops[0].set[0][1].type = "mutated";
  assert.equal(j5.entries[0].ops[0].set[0][1].type, "y");

  // 非法输入
  assert.throws(() => J.makeEntry({}, "k", "l", []), TypeError);
  assert.throws(() => J.appendEntry(null, "k", "l", 123), TypeError);
  assert.throws(() => J.appendEntry({ v: 1, seq: 0 }, "k", "l", []), TypeError); // 无 entries
  assert.throws(() => J.appendEntry([], "k", "l", []), TypeError);
  assert.throws(() => J.appendEntry(base, "k", "l", []), TypeError); // state 不是 journal
});

// ===========================================================================
// 4. land op
// ===========================================================================
test("land op：set/del、重复 key、del+set、null 删除、顺序与引用隔离、多 entry 顺序", () => {
  const base = makeBase();
  const B = J.pickState(base);
  // set 修改 + 新增 + del
  const cell0 = clone(B.land.find(([k]) => k === "0,0")[1]);
  cell0.population = 200;
  const newCell = { type: "park", use: "park", level: 1, population: 0, landValue: 5 };
  const ops = [J.ops.land([["0,0", cell0], ["10,2", newCell], ["2,10", { type: "res", population: 1 }]], ["0,1", "99,99"])];
  const next = J.applyOps(base, ops);
  assert.equal(next.land.length, 4);
  assert.deepEqual(next.land.map(([k]) => k), ["0,0", "1,0", "2,10", "10,2"]);
  assert.equal(next.land.find(([k]) => k === "0,0")[1].population, 200);
  assert.deepEqual(next.land.find(([k]) => k === "2,10")[1], { type: "res", population: 1 });
  // 与手工当前态一致
  const manual = {
    ...base,
    land: [["0,0", cell0], ["1,0", B.land.find(([k]) => k === "1,0")[1]], ["10,2", newCell], ["2,10", { type: "res", population: 1 }]],
  };
  assert.equal(J.hashState(next), J.hashState(manual));
  assert.equal(J.verify(base, [J.makeEntry("编辑", "改地", ops, 4)], next).ok, true);

  // 删不存在 key 静默忽略
  assert.equal(J.hashState(J.applyOps(base, [J.ops.land([], ["9,9"])])), J.hashState(base));
  // 重复 key：后者胜
  const dup = J.applyOps(base, [{ op: "land", set: [["0,0", { type: "a" }], ["0,0", { type: "b" }]], del: [] }]);
  assert.equal(dup.land.find(([k]) => k === "0,0")[1].type, "b");
  // del 后 set 同 key → set 胜（文档约定：先 del 后 set）
  const ds = J.applyOps(base, [{ op: "land", set: [["0,0", { type: "c" }]], del: ["0,0"] }]);
  assert.equal(ds.land.find(([k]) => k === "0,0")[1].type, "c");
  // set 值为 null / undefined → 删除
  const nl = J.applyOps(base, [{ op: "land", set: [["0,0", null], ["1,0", undefined]], del: [] }]);
  assert.deepEqual(nl.land.map(([k]) => k), ["0,1"]);

  // 构造助手：Map / 对象 / delKeys 单值 / null 归 del
  const viaMap = J.ops.land(new Map([["0,0", { type: "m" }], ["0,1", null]]), "1,0");
  assert.deepEqual(viaMap, { op: "land", set: [["0,0", { type: "m" }]], del: ["0,1", "1,0"] });
  const viaObj = J.ops.land({ "0,1": { type: "o" } }, []);
  assert.deepEqual(viaObj, { op: "land", set: [["0,1", { type: "o" }]], del: [] });
  assert.deepEqual(J.ops.land(null, ["0,0"]), { op: "land", set: [], del: ["0,0"] });

  // 不原地改 base/ops，且无引用泄漏
  const baseBefore = JSON.stringify(base);
  const opsBefore = JSON.stringify(ops);
  const got = J.applyOps(base, ops);
  assert.equal(JSON.stringify(base), baseBefore);
  assert.equal(JSON.stringify(ops), opsBefore);
  got.land.find(([k]) => k === "0,0")[1].population = -1;
  assert.equal(base.land.find(([k]) => k === "0,0")[1].population, 120);
  assert.equal(ops[0].set[0][1].population, 200);

  // 多 entry 顺序：entry1 set A → entry2 set B（后者胜）+ 新 key + del
  const e1 = J.makeEntry("编辑", "第一次", [J.ops.land([["0,0", { type: "v1" }]], [])], 1);
  const e2 = J.makeEntry("编辑", "第二次", [J.ops.land([["0,0", { type: "v2" }], ["5,5", { type: "v5" }]], ["1,0"])], 2);
  const replayed = J.replay(base, [e1, e2]);
  assert.equal(replayed.land.find(([k]) => k === "0,0")[1].type, "v2");
  assert.equal(replayed.land.find(([k]) => k === "5,5")[1].type, "v5");
  assert.equal(replayed.land.some(([k]) => k === "1,0"), false);
  assert.equal(J.verify(base, [e1, e2], replayed).ok, true);
  // 增量 applyOps 与 replay 一致
  const inc = J.applyOps(J.applyOps(base, e1.ops), e2.ops);
  assert.equal(J.hashState(inc), J.hashState(replayed));
  // replay 不修改 base/entries，结果不与 base 共享引用
  assert.equal(JSON.stringify(base), baseBefore);
  replayed.land.find(([k]) => k === "0,0")[1].type = "mutated";
  assert.equal(base.land.find(([k]) => k === "0,0")[1].type, "res");
  assert.equal(e1.ops[0].set[0][1].type, "v1");
});

// ===========================================================================
// 5. road add/del（indices + items 匹配 + 混合 + 多删）
// ===========================================================================
test("roadAdd/roadDel：indices、items 匹配、混合、多删、越界忽略、raw op items", () => {
  const base = makeBase();
  const r3 = { pts: [{ x: 7, y: 7 }, { x: 77, y: 77 }], level: "street", br: [false] };
  const r4 = { pts: [{ x: 8, y: 8 }, { x: 88, y: 88 }], level: "lane", br: [false] };
  // add：追加保序
  {
    const next = J.applyOps(base, [J.ops.roadAdd([r3, r4])]);
    assert.equal(next.roads.length, 5);
    assert.deepEqual(next.roads[3], r3);
    assert.deepEqual(next.roads[4], r4);
    assert.equal(J.hashState(next), J.hashState({ ...base, roads: base.roads.concat([r3, r4]) }));
    assert.notEqual(next.roads[3], r3); // 深拷贝
  }
  const b5 = J.applyOps(base, [J.ops.roadAdd([r3, r4])]); // [r0, r1, r2, r3, r4]
  // 多删 indices：乱序、重复、越界、负数、小数全部安全
  {
    const next = J.applyOps(b5, [J.ops.roadDel([3, 1, 1, 99, -2, 1.5])]);
    assert.equal(next.roads.length, 3);
    // 删掉 idx 1（avenue）与 idx 3（r3）→ 剩 [r0, r2, r4]
    assert.deepEqual(next.roads.map((r) => r.pts[1]), [{ x: 120, y: 0 }, { x: 120, y: 240 }, { x: 88, y: 88 }]);
    // raw op 的 indices 里混入非数字（"x"）也被忽略
    const rawNext = J.applyOps(b5, [{ op: "roadDel", indices: [3, 1, 1, 99, -2, 1.5, "x"] }]);
    assert.equal(J.hashState(rawNext), J.hashState(next));
  }
  // 删 0,2 → 剩 [r1, r3, r4]
  {
    const next = J.applyOps(b5, [J.ops.roadDel([0, 2])]);
    assert.equal(next.roads.length, 3);
    assert.deepEqual(next.roads.map((r) => r.pts[1]), [{ x: 0, y: 240 }, { x: 77, y: 77 }, { x: 88, y: 88 }]);
  }
  // items 匹配：传 JSON 克隆也能匹配；删第一个匹配
  {
    const next = J.applyOps(b5, [J.ops.roadDel([clone(r3)])]);
    assert.equal(next.roads.length, 4);
    assert.deepEqual(next.roads.map((r) => r.pts[1].x), [120, 0, 120, 88]);
    // raw op（lead undo 记录形态）：{op:'roadDel', items:[...]}
    const rawNext = J.applyOps(b5, [{ op: "roadDel", items: [clone(r3)] }]);
    assert.equal(J.hashState(rawNext), J.hashState(next));
  }
  // 两个相等对象：items 一次删两个 / 两次删两个
  {
    const bDup = J.applyOps(base, [J.ops.roadAdd([r4, r4, r3])]); // [r0,r1,r2,r4,r4,r3]
    const rm2 = J.applyOps(bDup, [J.ops.roadDel([clone(r4), clone(r4)])]);
    assert.equal(rm2.roads.length, 4);
    assert.deepEqual(rm2.roads.map((r) => r.pts[1].x), [120, 0, 120, 77]);
    // 删一个只删第一个（{items} 形态）
    const rm1 = J.applyOps(bDup, [J.ops.roadDel({ indices: [], items: [clone(r4)] })]);
    assert.equal(rm1.roads.length, 5);
    assert.equal(rm1.roads.filter((r) => r.pts[1].x === 88).length, 1);
  }
  // 找不到的 item 静默忽略
  assert.equal(J.hashState(J.applyOps(b5, [J.ops.roadDel([{ pts: [], level: "nope" }])])), J.hashState(b5));
  // indices + items 混合：均按应用时数组解析；已被 indices 占用的下标不重复匹配
  {
    const next = J.applyOps(b5, [J.ops.roadDel({ indices: [1], items: [clone(base.roads[2]), clone(r4)] })]);
    // indices 占 idx1；base.roads[2] 匹配 idx2；r4 匹配 idx4 → 剩 [r0, r3]
    assert.equal(next.roads.length, 2);
    assert.deepEqual(next.roads.map((r) => r.pts[1].x), [120, 77]);
    // items 里的 r1（已被 indices 占用）不会二次删；只有 r4 被 items 删
    const next2 = J.applyOps(b5, [J.ops.roadDel({ indices: [1], items: [clone(base.roads[1]), clone(r4)] })]);
    assert.equal(next2.roads.length, 3);
    assert.deepEqual(next2.roads.map((r) => r.pts[1].x), [120, 120, 77]);
  }
  // 构造器参数形态：del(indices, items) / del(items, indices) / del({items}) / del([])
  {
    const a = J.ops.roadDel([1], [r3]);
    assert.deepEqual(a, { op: "roadDel", indices: [1], items: [r3] });
    const b = J.ops.roadDel([r3], [1]);
    assert.deepEqual(b, { op: "roadDel", items: [r3], indices: [1] });
    assert.deepEqual(J.ops.roadDel({ items: [r3] }), { op: "roadDel", items: [r3] });
    assert.deepEqual(J.ops.roadDel([]), { op: "roadDel", indices: [] });
    assert.equal(J.hashState(J.applyOps(b5, [J.ops.roadDel([])])), J.hashState(b5));
  }
  // 应用时索引：entry1 roadAdd → entry2 删 idx 3（即新加的第一条）
  {
    const e1 = J.makeEntry("道路", "修路", [J.ops.roadAdd([r3, r4])], 1);
    const e2 = J.makeEntry("拆除", "删 idx3", [J.ops.roadDel([3])], 2);
    const cur = J.applyOps(J.applyOps(base, e1.ops), e2.ops);
    assert.equal(cur.roads.length, 4);
    assert.deepEqual(cur.roads.map((r) => r.pts[1].x), [120, 0, 120, 88]);
    assert.equal(J.verify(base, [e1, e2], cur).ok, true);
  }
});

// ===========================================================================
// 6. prep / amen / metro 增删
// ===========================================================================
test("prep/amen/metro：add、del indices/items、混合多删、set amenities 改名保序", () => {
  const base = makeBase();
  // prep
  const p3 = { x: 300, y: 300, r: 120 };
  let s = J.applyOps(base, [J.ops.prepAdd([p3])]);
  assert.equal(s.prep.length, 3);
  assert.deepEqual(s.prep[2], p3);
  s = J.applyOps(s, [J.ops.prepDel([1])]);
  assert.equal(s.prep.length, 2);
  assert.deepEqual(s.prep.map((p) => p.x), [60, 300]);
  s = J.applyOps(s, [J.ops.prepDel([p3])]); // 按对象匹配（最新数组里 p3 在 idx1）
  assert.equal(s.prep.length, 1);
  assert.deepEqual(s.prep[0], base.prep[0]);
  // 多删 + 混合
  const s0 = J.applyOps(base, [J.ops.prepAdd([p3, { x: 400, y: 400, r: 50 }])]);
  const s1 = J.applyOps(s0, [J.ops.prepDel({ indices: [0], items: [{ x: 400, y: 400, r: 50 }] })]);
  assert.deepEqual(s1.prep.map((p) => p.x), [180, 300]);
  // raw op items 形态
  const s2 = J.applyOps(s0, [{ op: "prepDel", items: [clone(p3)] }]);
  assert.deepEqual(s2.prep.map((p) => p.x), [60, 180, 400]);

  // amenities：add + 改名（set 整字段，保序）+ del
  const a3 = { type: "school", x: 70, y: 70, radius: 800, capacity: 900, name: "二小" };
  let a = J.applyOps(base, [J.ops.amenAdd([a3])]);
  assert.equal(a.amenities.length, 3);
  const renamed = clone(a.amenities);
  renamed[1].name = "一院（新）";
  a = J.applyOps(a, [J.ops.set("amenities", renamed)]);
  assert.deepEqual(a.amenities.map((x) => x.name), ["一小", "一院（新）", "二小"]); // 顺序保持
  a = J.applyOps(a, [J.ops.amenDel([a3])]);
  assert.deepEqual(a.amenities.map((x) => x.name), ["一小", "一院（新）"]);
  a = J.applyOps(a, [J.ops.amenDel([0])]);
  assert.deepEqual(a.amenities.map((x) => x.name), ["一院（新）"]);
  // amenDel raw items
  const aRaw = J.applyOps(base, [{ op: "amenDel", items: [clone(base.amenities[1])] }]);
  assert.deepEqual(aRaw.amenities.map((x) => x.name), ["一小"]);

  // metro：加线 / 删线（items、indices、多删）
  const line2 = { pts: [{ x: 0, y: 0 }, { x: 0, y: 800 }], stations: [] };
  let m = J.applyOps(base, [J.ops.metroAdd([line2])]);
  assert.equal(m.metro.length, 2);
  m = J.applyOps(m, [{ op: "metroDel", items: [clone(line2)] }]);
  assert.equal(m.metro.length, 1);
  assert.deepEqual(m.metro, base.metro);
  const line3 = { pts: [{ x: 1, y: 1 }, { x: 2, y: 2 }] };
  m = J.applyOps(base, [J.ops.metroAdd([line2, line3])]); // 3 条
  m = J.applyOps(m, [J.ops.metroDel([1, 2])]);
  assert.equal(m.metro.length, 1);
  assert.deepEqual(m.metro[0], base.metro[0]);
});

// ===========================================================================
// 7. set：任意 state 字段整字段替换
// ===========================================================================
test("set：pois/roadNames/metroStations/amenities/centers/ugb/roads/prep/metro/buildings/growth/time/land", () => {
  const base = makeBase();
  const B = J.pickState(base);

  // pois：追加/改/重排 → 保序
  const pois = clone(B.pois);
  pois[0].name = "老城（改）";
  pois.push({ name: "新挂牌", x: 3, y: 4, icon: "park", dot: "#5f8f74" });
  let s = J.applyOps(base, [J.ops.set("pois", pois)]);
  assert.deepEqual(s.pois.map((p) => p.name), ["老城（改）", "中心", "新挂牌"]);
  assert.equal(J.hashState(s), J.hashState({ ...base, pois }));
  s = J.applyOps(s, [J.ops.set("pois", [])]);
  assert.deepEqual(s.pois, []);
  // pois 顺序有语义
  const swapped = clone(B.pois).reverse();
  assert.notEqual(J.hashState(J.applyOps(base, [J.ops.set("pois", swapped)])), J.hashState(base));

  // roadNames / metroStations
  s = J.applyOps(base, [
    J.ops.set("roadNames", [{ road: 0, name: "新路名" }, { bridge: true, road: 1, name: "新桥", x: 10, y: 20 }]),
    J.ops.set("metroStations", [{ name: "新站", x: 1, y: 2 }]),
  ]);
  assert.equal(s.roadNames.length, 2);
  assert.equal(s.roadNames[1].name, "新桥");
  assert.equal(s.metroStations[0].name, "新站");

  // amenities 改名保序（lead 用法）
  const am = clone(B.amenities);
  am[0].name = "实验小学";
  am[1].name = "中心医院";
  s = J.applyOps(base, [J.ops.set("amenities", am)]);
  assert.deepEqual(s.amenities.map((x) => x.name), ["实验小学", "中心医院"]);
  assert.equal(s.amenities[0].type, "school");

  // centers / ugb
  s = J.applyOps(base, [J.ops.set("centers", [{ id: "c9", role: "civic", x: 1, y: 1 }]), J.ops.set("ugb", [])]);
  assert.equal(s.centers.length, 1);
  assert.deepEqual(s.ugb, []);

  // roads 整字段替换：顺序即所给顺序（有语义）
  const roads = clone(B.roads).reverse();
  s = J.applyOps(base, [J.ops.set("roads", roads)]);
  assert.equal(J.hashState(s), J.hashState({ ...base, roads }));
  assert.notEqual(J.hashState(s), J.hashState(base));
  assert.deepEqual(s.roads.map((r) => r.level), ["lane", "avenue", "street"]);

  // prep / metro 整字段
  s = J.applyOps(base, [J.ops.set("prep", [{ x: 1, y: 1, r: 10 }]), J.ops.set("metro", [])]);
  assert.equal(s.prep.length, 1);
  assert.deepEqual(s.metro, []);

  // buildings 整字段：乱序 → 规范排序；与 base 同 hash
  s = J.applyOps(base, [J.ops.set("buildings", clone(B.buildings).reverse())]);
  assert.deepEqual(s.buildings.map((b) => b.id), ["b1", "b2"]);
  assert.equal(J.hashState(s), J.hashState(base));

  // growth 整字段：对象 / null
  s = J.applyOps(base, [J.ops.set("growth", { settlementId: "s1", seed: 9, mode: 2, tick: 5, activeIds: ["b2", "b1"], lastPicked: [], pickedTotal: 0 })]);
  assert.equal(s.growth.seed, 9);
  assert.deepEqual(s.growth.activeIds, ["b1", "b2"]);
  s = J.applyOps(base, [J.ops.set("growth", null)]);
  assert.equal(s.growth, null);

  // time：只保留 tick（speed/playing 忽略）；接受对象 / number / raw op
  s = J.applyOps(base, [J.ops.set("time", { tick: 9, speed: 4, playing: true })]);
  assert.deepEqual(s.time, { tick: 9 });
  s = J.applyOps(base, [J.ops.set("time", 10)]);
  assert.deepEqual(s.time, { tick: 10 });
  s = J.applyOps(base, [{ op: "set", field: "time", value: { tick: 11 } }]);
  assert.deepEqual(s.time, { tick: 11 });

  // land 整字段（set 形式）：规范化为有序 pairs
  s = J.applyOps(base, [J.ops.set("land", [["9,9", { type: "res" }], ["0,0", { type: "x" }]])]);
  assert.deepEqual(s.land.map(([k]) => k), ["0,0", "9,9"]);
  assert.equal(s.land[1][1].type, "res");

  // null 数组字段 → []
  assert.deepEqual(J.applyOps(base, [{ op: "set", field: "ugb", value: null }]).ugb, []);

  // 不原地改输入、无引用泄漏
  const am2 = clone(B.amenities);
  const am2Before = JSON.stringify(am2);
  const op = J.ops.set("amenities", am2);
  const out = J.applyOps(base, [op]);
  out.amenities[0].name = "改回去";
  assert.equal(JSON.stringify(am2), am2Before);
  assert.equal(op.value[0].name, "一小");

  // 非法字段/类型
  assert.throws(() => J.ops.set("bogus", []), TypeError);
  assert.throws(() => J.applyOps(base, [{ op: "set", field: "bogus", value: [] }]), Error);
  assert.throws(() => J.applyOps(base, [{ op: "set", field: "roads", value: "nope" }]), TypeError);
  assert.throws(() => J.ops.set("roads", { a: 1 }), TypeError);
  assert.throws(() => J.ops.set("land", "nope"), TypeError);
});

// ===========================================================================
// 8. buildingsAdd
// ===========================================================================
test("buildingsAdd：按 id 规范排序、重复 id 保留、篡改定位（改/删/加）", () => {
  const base = makeBase();
  const B = J.pickState(base);
  const b5 = { id: "b5", type: "res", cell: "0,1", capacity: 30, footprint: { shape: "slab", ang: 0, x: 0, y: 0, w: 5, h: 5, rects: [{ dx: 0, dy: 0, w: 5, h: 5 }] } };
  const b10 = { id: "b10", type: "com", cell: "0,1", capacity: 50, footprint: { shape: "slab", ang: 0, x: 10, y: 0, w: 5, h: 5, rects: [{ dx: 0, dy: 0, w: 5, h: 5 }] } };
  const next = J.applyOps(base, [J.ops.buildingsAdd([b10, b5])]);
  assert.deepEqual(next.buildings.map((b) => b.id), ["b1", "b10", "b2", "b5"]);
  assert.equal(J.hashState(next), J.hashState({ ...base, buildings: B.buildings.concat([b5, b10]) }));
  // 重复 id：不去重；顺序稳定；与输入顺序无关
  const b1dup = { ...clone(B.buildings.find((b) => b.id === "b1")), capacity: 99 };
  const dupA = J.applyOps(base, [J.ops.buildingsAdd([b1dup])]);
  const dupB = J.applyOps({ ...base, buildings: [b1dup].concat(B.buildings) }, []);
  assert.equal(dupA.buildings.length, 3);
  assert.equal(J.hashState(dupA), J.hashState(dupB));
  // buildings 顺序打乱同 hash
  assert.equal(J.hashState({ ...base, buildings: clone(base.buildings).reverse() }), J.hashState(base));

  // 篡改定位：改 capacity / 删楼 / 加楼
  const entry = J.makeEntry("生长", "新楼", [J.ops.buildingsAdd([b5, b10])], 4);
  const cur = J.applyOps(base, entry.ops);
  assert.equal(J.verify(base, [entry], cur).ok, true);
  const ch = clone(cur);
  ch.buildings.find((b) => b.id === "b5").capacity = 31;
  const r1 = J.verify(base, [entry], ch);
  assert.equal(r1.ok, false);
  assert.equal(r1.firstDiff.field, "buildings");
  assert.equal(r1.firstDiff.id, "b5");
  assert.equal(r1.firstDiff.reason, "changed");
  assert.equal(r1.firstDiff.expected.capacity, 30);
  assert.equal(r1.firstDiff.actual.capacity, 31);
  assert.equal(r1.firstDiff.path, 'buildings["b5"]');
  const del = clone(cur);
  del.buildings = del.buildings.filter((b) => b.id !== "b10");
  const r2 = J.verify(base, [entry], del);
  assert.equal(r2.firstDiff.field, "buildings");
  assert.equal(r2.firstDiff.id, "b10");
  assert.equal(r2.firstDiff.reason, "missing");
  assert.equal(r2.firstDiff.actualMissing, true);
  const extra = clone(cur);
  extra.buildings.push({ id: "b99", type: "res", capacity: 1 });
  const r3 = J.verify(base, [entry], extra);
  assert.equal(r3.firstDiff.field, "buildings");
  assert.equal(r3.firstDiff.id, "b99");
  assert.equal(r3.firstDiff.reason, "extra");
  assert.equal(r3.firstDiff.expectedMissing, true);
  // 建筑数组顺序不同不影响 verify
  const reordered = clone(cur);
  reordered.buildings.reverse();
  assert.equal(J.verify(base, [entry], reordered).ok, true);
});

// ===========================================================================
// 9. growth op
// ===========================================================================
test("growth op：合并 set、activeIds 排序、lastPicked 保序、time 独立/联动、与 buildingsAdd 组合", () => {
  const base = makeBase();
  const B = J.pickState(base);
  // 合并：只给 tick，保留其余键；time 不变
  let s = J.applyOps(base, [J.ops.growth({ tick: 4 })]);
  assert.equal(s.growth.tick, 4);
  assert.deepEqual(s.growth.activeIds, B.growth.activeIds);
  assert.deepEqual(s.growth.lastPicked, B.growth.lastPicked);
  assert.equal(s.growth.seed, 7);
  assert.deepEqual(s.time, { tick: 3 });
  // 带 timeTick：同时更新 time.tick；activeIds 乱序 → 排序；lastPicked 保序
  s = J.applyOps(base, [J.ops.growth({ tick: 5, activeIds: ["b3", "b1", "b2"], lastPicked: ["b3", "b2"], pickedTotal: 3 }, 5)]);
  assert.equal(s.growth.tick, 5);
  assert.deepEqual(s.growth.activeIds, ["b1", "b2", "b3"]);
  assert.deepEqual(s.growth.lastPicked, ["b3", "b2"]);
  assert.equal(s.growth.pickedTotal, 3);
  assert.equal(s.time.tick, 5);
  // activeIds 顺序无关
  const s2 = J.applyOps(base, [J.ops.growth({ tick: 5, activeIds: ["b2", "b3", "b1"], lastPicked: ["b3", "b2"], pickedTotal: 3 }, 5)]);
  assert.equal(J.hashState(s), J.hashState(s2));
  // lastPicked 顺序有语义
  const s3 = J.applyOps(base, [J.ops.growth({ tick: 5, activeIds: ["b3", "b1", "b2"], lastPicked: ["b2", "b3"], pickedTotal: 3 }, 5)]);
  assert.notEqual(J.hashState(s), J.hashState(s3));

  // growth 为 null 时从 {} 开始
  const gnull = J.applyOps(base, [J.ops.set("growth", null)]);
  const sg = J.applyOps(gnull, [J.ops.growth({ tick: 1, seed: 2, mode: 2, activeIds: [], lastPicked: [], pickedTotal: 0 }, 1)]);
  assert.deepEqual(sg.growth, { activeIds: [], lastPicked: [], mode: 2, pickedTotal: 0, seed: 2, tick: 1 });
  assert.equal(sg.time.tick, 1);

  // 与 buildingsAdd 组合
  const nb = { id: "b3", type: "res", cell: "0,1", capacity: 30, footprint: { shape: "slab", ang: 0, x: 0, y: 0, w: 5, h: 5, rects: [{ dx: 0, dy: 0, w: 5, h: 5 }] } };
  const ops = [J.ops.buildingsAdd([nb]), J.ops.growth({ tick: 4, activeIds: ["b3", "b1", "b2"], lastPicked: ["b3"], pickedTotal: 3 }, 4)];
  const cur = J.applyOps(base, ops);
  assert.deepEqual(cur.buildings.map((b) => b.id), ["b1", "b2", "b3"]);
  assert.equal(cur.time.tick, 4);
  assert.equal(cur.growth.tick, 4);
  assert.equal(J.verify(base, [J.makeEntry("生长", "新楼 +1", ops, 4)], cur).ok, true);

  // 原始 op 形式；time:null → 不改 time
  const raw = J.applyOps(base, [{ op: "growth", set: { tick: 8 }, time: { tick: 8 } }]);
  assert.equal(raw.time.tick, 8);
  const rawNoTime = J.applyOps(base, [{ op: "growth", set: { tick: 8 }, time: null }]);
  assert.equal(rawNoTime.time.tick, 3);
  // growth.tick 与 time.tick 独立
  const gt = J.applyOps(base, [J.ops.growth({ tick: 6 })]);
  assert.equal(gt.growth.tick, 6);
  assert.equal(gt.time.tick, 3);
  // 非法
  assert.throws(() => J.applyOps(base, [{ op: "growth", set: [] }]), TypeError);
  assert.throws(() => J.ops.growth("bad"), TypeError);
});

// ===========================================================================
// 10. hash 稳定性
// ===========================================================================
test("hash 稳定性：对象 key 序 / land 序 / buildings 序 / activeIds 序不敏感；数组顺序与值敏感", () => {
  const base = makeBase();
  const h = J.hashState(base);
  assert.match(h, /^fnv1a32:[0-9a-f]{8}$/);
  // FNV-1a 32 标准向量（与 sim-core fnv1a32 同源）
  assert.equal(J.fnv1a32(""), "811c9dc5");
  assert.equal(J.fnv1a32("a"), "e40c292c");
  assert.equal(J.fnv1a32("hello"), "4f9f2cab");
  assert.equal(h, "fnv1a32:" + J.fnv1a32(J.canonicalJson(base)));

  // 对象 key 序 + 易变字段
  const alt = clone(base);
  alt.land = alt.land.map(([k, v]) => {
    const keys = Object.keys(v).reverse();
    const o = {};
    for (const kk of keys) o[kk] = v[kk];
    return [k, o];
  });
  alt.roadNames = [{ name: "起步大道", road: 0 }];
  alt.time = { playing: true, speed: 16, tick: 3 };
  assert.equal(J.hashState(alt), h);
  // land 顺序
  const landShuf = clone(base);
  landShuf.land.reverse();
  assert.equal(J.hashState(landShuf), h);
  // buildings 顺序
  const bShuf = clone(base);
  bShuf.buildings.reverse();
  assert.equal(J.hashState(bShuf), h);
  // growth.activeIds 顺序
  const gShuf = clone(base);
  gShuf.growth.activeIds.reverse();
  assert.equal(J.hashState(gShuf), h);
  // 元字段忽略
  const meta = clone(base);
  meta.cam = { x: 9, y: 9, scale: 2 };
  meta.savedAt = 999;
  meta.schema = 2;
  meta.journal = { v: 1, seq: 9, entries: [] };
  meta.version = 1;
  assert.equal(J.hashState(meta), h);

  // 数组顺序有语义：roads / pois
  const rShuf = clone(base);
  rShuf.roads.reverse();
  assert.notEqual(J.hashState(rShuf), h);
  const pShuf = clone(base);
  pShuf.pois.reverse();
  assert.notEqual(J.hashState(pShuf), h);
  // lastPicked 顺序有语义
  const lp = clone(base);
  lp.growth.lastPicked = ["b1", "b2"];
  assert.notEqual(J.hashState(lp), h);
  // 值变化敏感
  const v1 = clone(base);
  v1.land[0][1].population = 121;
  assert.notEqual(J.hashState(v1), h);
  const v2 = clone(base);
  v2.time.tick = 4;
  assert.notEqual(J.hashState(v2), h);
  const v3 = clone(base);
  v3.roadNames[0].name = "起步新大道";
  assert.notEqual(J.hashState(v3), h);

  // canonicalJson 稳定性与键排序（整型键也按字符串序）
  const cj = J.canonicalJson(base);
  assert.equal(J.canonicalJson(JSON.parse(cj)), cj);
  assert.equal(J.canonicalJson(J.canonicalize(base)), cj);
  assert.ok(J.canonicalJson({ land: [["0,0", { b: 2, a: 1 }]] }).includes('"0,0",{"a":1,"b":2}'));
  assert.ok(J.canonicalJson({ land: [["0,0", { "2": "b", "10": "a", "a": "c" }]] }).includes('{"10":"a","2":"b","a":"c"}'));

  // JSON 安全归一：NaN/Infinity → null、-0 → 0、undefined 对象键丢弃、数组内 undefined → null
  const js = J.pickState({ land: [["0,0", { a: undefined, b: NaN, c: -0, d: [undefined, NaN, -0, Infinity], e: "x" }]] });
  const cell = js.land[0][1];
  assert.equal("a" in cell, false);
  assert.equal(cell.b, null);
  assert.equal(cell.c, 0);
  assert.deepEqual(cell.d, [null, null, 0, null]);
  assert.equal(cell.e, "x");
  assert.equal(J.hashState(JSON.parse(JSON.stringify(js))), J.hashState(js));

  // 非 ASCII 名称稳定
  const u1 = clone(base);
  u1.roadNames[0].name = "云台大道";
  const u2 = JSON.parse(JSON.stringify(u1));
  assert.equal(J.hashState(u1), J.hashState(u2));
  const u3 = clone(u1);
  u3.roadNames[0].name = "云台大路";
  assert.notEqual(J.hashState(u3), J.hashState(u1));
});

// ===========================================================================
// 11. verify / firstDiff / diffDetails
// ===========================================================================
test("verify：形状、2 参/3 参形式、失败定位（land/buildings/roads/pois/roadNames/amenities/time/growth）", () => {
  const base = makeBase();
  const entry = J.makeEntry(
    "编辑",
    "综合",
    [
      J.ops.land([["0,0", { type: "res", population: 999, landValue: 77 }]], ["0,1"]),
      J.ops.roadAdd([{ pts: [{ x: 9, y: 9 }, { x: 99, y: 9 }], level: "street", br: [false] }]),
      J.ops.buildingsAdd([{ id: "b3", type: "res", cell: "0,1", capacity: 30, footprint: { shape: "slab", ang: 0, x: 0, y: 0, w: 5, h: 5, rects: [{ dx: 0, dy: 0, w: 5, h: 5 }] } }]),
      J.ops.growth({ tick: 4, activeIds: ["b3", "b2", "b1"], lastPicked: ["b3"], pickedTotal: 3 }, 4),
      J.ops.set("pois", [{ name: "老城", x: 1, y: 2, area: true, dot: "#888", fs: 11 }, { name: "新挂牌", x: 3, y: 4, icon: "park", dot: "#5f8f74" }]),
      J.ops.set("roadNames", [{ road: 0, name: "起步新大道" }]),
      J.ops.set("amenities", [
        { type: "school", x: 10, y: 10, radius: 800, capacity: 1000, name: "实验小学" },
        { type: "hospital", x: 20, y: 20, radius: 900, capacity: 500, name: "一院" },
      ]),
    ],
    4
  );
  const cur = J.applyOps(base, entry.ops);
  const res = J.verify(base, [entry], cur);
  assert.equal(res.ok, true);
  assert.equal(res.entries, 1);
  assert.equal(res.expectedHash, res.actualHash);
  assert.match(res.expectedHash, /^fnv1a32:[0-9a-f]{8}$/);
  assert.equal("firstDiff" in res, false);
  // 2 参：verify(journal, current)
  const journal = J.appendEntry(J.initJournal(base), entry);
  assert.equal(J.verify(journal, cur).ok, true);
  // 3 参：current 为完整存档（含元字段）
  assert.equal(J.verify(base, [entry], Object.assign({ cam: { x: 0, y: 0 }, savedAt: 1, schema: 2 }, clone(cur))).ok, true);
  // 3 参：current 为 pickState 后状态
  assert.equal(J.verify(base, [entry], J.pickState(cur)).ok, true);

  // roads 改动（index 定位）
  {
    const t = clone(cur);
    t.roads[3].pts[1].x = 12345;
    const r = J.verify(base, [entry], t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "roads");
    assert.equal(r.firstDiff.index, 3);
    assert.equal(r.firstDiff.reason, "changed");
    assert.equal(r.firstDiff.path, "roads[3]");
    assert.equal(r.expectedHash === r.actualHash, false);
  }
  // roads 删一条（missing）
  {
    const t = clone(cur);
    t.roads.pop();
    const r = J.verify(base, [entry], t);
    assert.equal(r.firstDiff.field, "roads");
    assert.equal(r.firstDiff.reason, "missing");
    assert.equal(r.firstDiff.index, cur.roads.length - 1);
    assert.equal(r.firstDiff.actualMissing, true);
  }
  // roads 多一条（extra）
  {
    const t = clone(cur);
    t.roads.push({ pts: [{ x: 1, y: 1 }, { x: 2, y: 2 }], level: "lane", br: [false] });
    const r = J.verify(base, [entry], t);
    assert.equal(r.firstDiff.field, "roads");
    assert.equal(r.firstDiff.reason, "extra");
    assert.equal(r.firstDiff.expectedMissing, true);
  }
  // pois
  {
    const t = clone(cur);
    t.pois[1].name = "新挂牌（篡改）";
    const r = J.verify(base, [entry], t);
    assert.equal(r.firstDiff.field, "pois");
    assert.equal(r.firstDiff.index, 1);
    assert.equal(r.firstDiff.reason, "changed");
  }
  // roadNames
  {
    const t = clone(cur);
    t.roadNames[0].name = "假路名";
    const r = J.verify(base, [entry], t);
    assert.equal(r.firstDiff.field, "roadNames");
    assert.equal(r.firstDiff.index, 0);
  }
  // amenities
  {
    const t = clone(cur);
    t.amenities[0].name = "假校名";
    const r = J.verify(base, [entry], t);
    assert.equal(r.firstDiff.field, "amenities");
    assert.equal(r.firstDiff.index, 0);
  }
  // time.tick
  {
    const t = clone(cur);
    t.time.tick = 99;
    const r = J.verify(base, [entry], t);
    assert.equal(r.firstDiff.field, "time");
    assert.equal(r.firstDiff.key, "tick");
    assert.equal(r.firstDiff.path, "time.tick");
    assert.equal(r.firstDiff.expected, 4);
    assert.equal(r.firstDiff.actual, 99);
  }
  // growth.activeIds 缺失 / 多出
  {
    const t = clone(cur);
    t.growth.activeIds = t.growth.activeIds.filter((id) => id !== "b3");
    const r = J.verify(base, [entry], t);
    assert.equal(r.firstDiff.field, "growth");
    assert.equal(r.firstDiff.key, "activeIds");
    assert.equal(r.firstDiff.reason, "missing");
    assert.deepEqual(r.firstDiff.missing, ["b3"]);
    assert.deepEqual(r.firstDiff.extra, []);
  }
  {
    const t = clone(cur);
    t.growth.activeIds.push("b999");
    const r = J.verify(base, [entry], t);
    assert.equal(r.firstDiff.field, "growth");
    assert.equal(r.firstDiff.key, "activeIds");
    assert.equal(r.firstDiff.reason, "extra");
    assert.deepEqual(r.firstDiff.extra, ["b999"]);
  }
  // growth.tick
  {
    const t = clone(cur);
    t.growth.tick = 99;
    const r = J.verify(base, [entry], t);
    assert.equal(r.firstDiff.field, "growth");
    assert.equal(r.firstDiff.key, "tick");
    assert.equal(r.firstDiff.expected, 4);
    assert.equal(r.firstDiff.actual, 99);
  }
  // 只改 speed/playing：刻意忽略，仍 ok
  {
    const t = clone(cur);
    t.time.speed = 16;
    t.time.playing = true;
    assert.equal(J.verify(base, [entry], t).ok, true);
  }
  // current 非法 land（pickState 抛错被 verify 捕获）→ ok:false + error + firstDiff invalid
  {
    const t = clone(cur);
    t.land = "broken";
    const r = J.verify(base, [entry], t);
    assert.equal(r.ok, false);
    assert.equal(r.actualHash, null);
    assert.ok(r.error);
    assert.equal(r.firstDiff.field, "<current>");
    assert.equal(r.firstDiff.reason, "invalid");
    assert.equal(r.entries, 1);
  }
  // current 为非数组字段（pickState 保留原值）→ 结构化定位
  {
    const t = clone(cur);
    t.roads = "broken";
    const r = J.verify(base, [entry], t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "roads");
    assert.equal(r.firstDiff.reason, "changed");
    assert.equal(r.firstDiff.expectedType, "array");
    assert.equal(r.firstDiff.actualType, "string");
  }
  // current = null / undefined
  assert.equal(J.verify(base, [entry], null).ok, false);
  assert.equal(J.verify(base, [entry], null).actualHash, null);
  // 2 参 journal 无 base → 抛错；1 参 → 抛错
  assert.throws(() => J.verify(J.emptyJournal(), cur), TypeError);
  assert.throws(() => J.verify(base), TypeError);
  // 2 参 journal 带 baseHash：base 被改动 → 定位 <base>
  {
    const jT = J.appendEntry(J.initJournal(base), entry);
    assert.equal(J.verify(jT, cur).ok, true);
    const badJournal = clone(jT);
    badJournal.base.land[0][1].population = -777;
    const r = J.verify(badJournal, cur);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "<base>");
    assert.equal(r.firstDiff.path, "journal.base");
    assert.equal(r.firstDiff.reason, "changed");
    assert.equal(r.firstDiff.expected, jT.baseHash);
    assert.notEqual(r.firstDiff.actual, jT.baseHash);
    assert.match(r.firstDiff.actual, /^fnv1a32:[0-9a-f]{8}$/);
  }
  // growth.activeIds 重复计数变化（集合相同）→ changed
  {
    const t = clone(cur);
    t.growth.activeIds = t.growth.activeIds.concat(["b1"]);
    const r = J.verify(base, [entry], t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "growth");
    assert.equal(r.firstDiff.key, "activeIds");
    assert.equal(r.firstDiff.reason, "changed");
    assert.deepEqual(r.firstDiff.missing, []);
    assert.deepEqual(r.firstDiff.extra, []);
  }
  // compact 后 2 参
  assert.equal(J.verify(J.compact(cur, journal), cur).ok, true);

  // diffDetails / firstDiff（结构化差异列表，区别于 diffStates 生成补丁）
  const tampered = clone(cur);
  tampered.land[0][1].population = 1;
  tampered.roads[0].level = "express";
  tampered.time.tick = 77;
  const details = J.diffDetails(cur, tampered, { max: 10 });
  assert.ok(details.length >= 3);
  assert.deepEqual(details.slice(0, 2).map((d) => d.field), ["land", "roads"]);
  assert.equal(details[0].key, "0,0");
  assert.equal(details[1].index, 0);
  assert.equal(details[0].reason, "changed");
  assert.equal(J.firstDiff(cur, tampered).field, "land");
  assert.equal(J.firstDiff(cur, clone(cur)), null);
  // 对比 base（未应用 entry 前）时：land 是改 0,0 + 删 0,1（两处），随后 roads
  const fromBase = J.diffDetails(base, tampered, { max: 10 });
  assert.deepEqual(fromBase.slice(0, 2).map((d) => d.field), ["land", "land"]);
  assert.equal(fromBase[0].key, "0,0");
  assert.equal(fromBase[1].key, "0,1");
  assert.equal(fromBase[1].reason, "missing");
});

// ===========================================================================
// 12. diffStates / appendDiff（lead 自动记账方案）
// ===========================================================================
test("diffStates：只改 land / roads / buildings+growth / naming+time / 组合修改；applyOps & replay 自洽", () => {
  const base = makeBase();

  // 1) 只改 land：最小粒度（新增/修改→set；删除→del）
  {
    const next = clone(base);
    const cell = clone(next.land[0][1]);
    cell.population = 999;
    next.land.push(["0,0", cell]); // 重复 key 后者胜
    next.land.push(["5,5", { type: "com", population: 0, jobs: 10 }]);
    next.land = next.land.filter(([k]) => k !== "0,1");
    const entry = J.diffStates(base, next, { kind: "用地", label: "改地", at: 4 });
    assert.ok(entry);
    assert.equal(entry.seq, 0);
    assert.equal(entry.at, 4);
    assert.equal(entry.kind, "用地");
    assert.equal(entry.label, "改地");
    assert.equal(entry.ops.length, 1);
    assert.equal(entry.ops[0].op, "land");
    assert.deepEqual(entry.ops[0].set.map((p) => p[0]), ["0,0", "5,5"]);
    assert.deepEqual(entry.ops[0].del, ["0,1"]);
    assert.equal(J.hashState(J.applyOps(base, entry.ops)), J.hashState(next));
    assert.equal(J.hashState(J.replay(base, [entry])), J.hashState(next));
    assert.equal(J.verify(base, [entry], next).ok, true);
  }

  // 2) 只改 roads
  {
    const next = clone(base);
    next.roads.push({ pts: [{ x: 5, y: 5 }, { x: 99, y: 99 }], level: "street", br: [false] });
    next.roads[0].pts[1].x = 130;
    const entry = J.diffStates(base, next, { kind: "道路", label: "修路", at: 4 });
    assert.equal(entry.ops.length, 1);
    assert.deepEqual(entry.ops[0], { op: "set", field: "roads", value: J.pickState(next).roads });
    assert.equal(J.hashState(J.applyOps(base, entry.ops)), J.hashState(next));
    assert.equal(J.hashState(J.replay(base, [entry])), J.hashState(next));
    assert.equal(J.verify(base, [entry], next).ok, true);
  }

  // 3) 只改 buildings + growth（+ time）
  {
    const next = clone(base);
    next.buildings.push({ id: "b3", type: "res", cell: "0,1", level: 1, capacity: 30, footprint: { shape: "slab", ang: 0, x: 60, y: 180, w: 10, h: 10, rects: [{ dx: 0, dy: 0, w: 10, h: 10 }] } });
    next.growth.tick = 4;
    next.growth.activeIds.push("b3");
    next.growth.lastPicked = ["b3"];
    next.growth.pickedTotal = 3;
    next.time.tick = 4;
    const entry = J.diffStates(base, next, { kind: "生长", label: "新楼 +1", at: 4 });
    assert.deepEqual(entry.ops.map((o) => o.op + ":" + (o.field || "")), ["set:buildings", "set:growth", "set:time"]);
    assert.equal(entry.ops[0].value.length, 3);
    assert.equal(J.hashState(J.applyOps(base, entry.ops)), J.hashState(next));
    assert.equal(J.hashState(J.replay(base, [entry])), J.hashState(next));
    assert.equal(J.verify(base, [entry], next).ok, true);
    // 单独只改 buildings（growth/time 不变）
    const nextB = clone(base);
    nextB.buildings.push(clone(next.buildings[2]));
    const eB = J.diffStates(base, nextB, { kind: "生长", label: "只加楼", at: 4 });
    assert.deepEqual(eB.ops.map((o) => o.op + ":" + (o.field || "")), ["set:buildings"]);
    assert.equal(J.hashState(J.replay(base, [eB])), J.hashState(nextB));
  }

  // 4) 只改 naming + time
  {
    const next = clone(base);
    next.pois.push({ name: "新挂牌", x: 50, y: 50, icon: "attraction", dot: "#c44d4d" });
    next.roadNames[0].name = "起步新大道";
    next.metroStations[0].name = "起步新站";
    next.time.tick = 10;
    const entry = J.diffStates(base, next, { kind: "命名", label: "挂牌/路名/站名", at: 10 });
    assert.deepEqual(entry.ops.map((o) => o.op + ":" + (o.field || "")), ["set:pois", "set:roadNames", "set:metroStations", "set:time"]);
    assert.equal(entry.ops[0].value.length, 3);
    assert.equal(J.hashState(J.applyOps(base, entry.ops)), J.hashState(next));
    assert.equal(J.hashState(J.replay(base, [entry])), J.hashState(next));
    assert.equal(J.verify(base, [entry], next).ok, true);
  }

  // 5) 组合修改：13 字段全变；op 顺序固定为 STATE_FIELDS
  {
    const next = clone(base);
    next.land[0][1].population = 500;
    next.roads.push({ pts: [{ x: 9, y: 9 }, { x: 19, y: 19 }], level: "lane", br: [false] });
    next.prep.push({ x: 99, y: 99, r: 50 });
    next.metro.push({ pts: [{ x: 0, y: 0 }, { x: 0, y: 500 }] });
    next.amenities.push({ type: "school", x: 30, y: 30, radius: 800, capacity: 500, name: "二小" });
    next.ugb.push({ id: "u2", cells: ["2,2"] });
    next.pois.push({ name: "新地标", x: 2, y: 2, icon: "attraction", dot: "#c44d4d" });
    next.roadNames.push({ road: 1, name: "新大道" });
    next.metroStations.push({ name: "新站", x: 0, y: 500 });
    next.centers.push({ id: "c2", role: "civic", x: 2, y: 2 });
    next.buildings.push({ id: "b3", type: "res", cell: "0,1", level: 1, capacity: 30, footprint: { shape: "slab", ang: 0, x: 60, y: 180, w: 10, h: 10, rects: [{ dx: 0, dy: 0, w: 10, h: 10 }] } });
    next.growth.tick = 5;
    next.growth.activeIds.push("b3");
    next.growth.lastPicked = ["b3"];
    next.growth.pickedTotal = 3;
    next.time.tick = 5;
    const entry = J.diffStates(base, next, { kind: "综合", label: "全字段", at: 5 });
    assert.deepEqual(
      entry.ops.map((o) => (o.op === "land" ? "land" : o.field)),
      ["land", "roads", "prep", "metro", "amenities", "ugb", "pois", "roadNames", "metroStations", "centers", "buildings", "growth", "time"]
    );
    assert.equal(J.hashState(J.applyOps(base, entry.ops)), J.hashState(next));
    assert.equal(J.hashState(J.replay(base, [entry])), J.hashState(next));
    assert.equal(J.verify(base, [entry], next).ok, true);
    // 逐个 op applyOps 与一次性等价
    let cur = J.pickState(base);
    for (const op of entry.ops) cur = J.applyOps(cur, [op]);
    assert.equal(J.hashState(cur), J.hashState(next));
  }

  // 无变化 → null
  assert.equal(J.diffStates(base, clone(base)), null);
  assert.equal(J.diffStates(base, J.pickState(base)), null);
  // at 数字简写 opts
  {
    const next = clone(base);
    next.time.tick = 9;
    const e = J.diffStates(base, next, 9);
    assert.equal(e.at, 9);
    assert.equal(e.kind, "diff");
    assert.equal(e.label, "");
  }
});

test("diffStates：land 键序无关、null 值退化整字段、缺省字段/旧档缺字段稳定", () => {
  const base = makeBase();
  // 仅 land 数组顺序变化 → 无变化
  const shuf = clone(base);
  shuf.land.reverse();
  assert.equal(J.diffStates(base, shuf), null);
  // 只改一个格：set 只含该格；del 空
  const n1 = clone(base);
  const c = clone(n1.land.find(([k]) => k === "1,0")[1]);
  c.jobs = 99;
  n1.land.push(["1,0", c]);
  const e1 = J.diffStates(base, n1, { kind: "用地", label: "改 1,0", at: 3 });
  assert.deepEqual(e1.ops, [{ op: "land", set: [["1,0", J.pickState(n1).land.find(([k]) => k === "1,0")[1]]], del: [] }]);
  assert.equal(J.hashState(J.replay(base, [e1])), J.hashState(n1));
  // 只删一格
  const n2 = clone(base);
  n2.land = n2.land.filter(([k]) => k !== "0,1");
  const e2 = J.diffStates(base, n2, { kind: "用地", label: "删 0,1", at: 3 });
  assert.deepEqual(e2.ops, [{ op: "land", set: [], del: ["0,1"] }]);
  assert.equal(J.hashState(J.replay(base, [e2])), J.hashState(n2));
  // 同时增/改/删：set 按 key 数值序、del 按 key 序
  const n3 = clone(base);
  const c00 = clone(n3.land.find(([k]) => k === "0,0")[1]);
  c00.population = 1;
  n3.land.push(["0,0", c00]);
  n3.land.push(["10,2", { type: "park" }]);
  n3.land.push(["2,10", { type: "park" }]);
  n3.land = n3.land.filter(([k]) => k !== "0,1");
  const e3 = J.diffStates(base, n3);
  assert.deepEqual(e3.ops[0].set.map(([k]) => k), ["0,0", "2,10", "10,2"]);
  assert.deepEqual(e3.ops[0].del, ["0,1"]);
  assert.equal(J.hashState(J.replay(base, [e3])), J.hashState(n3));
  assert.equal(e3.seq, 0);
  assert.equal(e3.kind, "diff");
  assert.equal(e3.label, "");
  assert.equal(e3.at, 0);
  // 极端：next 某格值为 null（非法 land 值）→ 退化 set field:'land' 整字段
  const n4 = clone(base);
  n4.land.push(["9,9", null]);
  const e4 = J.diffStates(base, n4);
  assert.equal(e4.ops.length, 1);
  assert.equal(e4.ops[0].op, "set");
  assert.equal(e4.ops[0].field, "land");
  assert.equal(e4.ops[0].value.length, 4);
  assert.equal(J.hashState(J.replay(base, [e4])), J.hashState(n4));
  assert.equal(J.verify(base, [e4], n4).ok, true);

  // 旧档缺字段（无 ugb/centers/pois/roadNames/metroStations/growth/time/buildings 等）与显式空默认稳定
  const old = { land: [["0,0", { type: "res", population: 10 }]], roads: [] };
  const explicitEmpty = {
    land: [["0,0", { type: "res", population: 10 }]],
    roads: [],
    prep: [],
    metro: [],
    amenities: [],
    ugb: [],
    pois: [],
    roadNames: [],
    metroStations: [],
    centers: [],
    buildings: [],
    growth: null,
    time: { tick: 0 },
  };
  assert.equal(J.diffStates(old, explicitEmpty), null);
  assert.equal(J.hashState(old), J.hashState(explicitEmpty));
  // 旧档 → 有内容：只 set 新建/变化字段
  const next = clone(explicitEmpty);
  next.ugb = [{ id: "u1", cells: ["0,0"] }];
  next.centers = [{ id: "c1", role: "civic", x: 1, y: 1 }];
  next.time.tick = 5;
  next.growth = { settlementId: "s1", seed: 1, mode: 2, tick: 5, activeIds: [], lastPicked: [], pickedTotal: 0 };
  const e5 = J.diffStates(old, next, { kind: "初始化", label: "扩界+中心+时间", at: 5 });
  assert.deepEqual(e5.ops.map((o) => o.op + ":" + (o.field || "")), ["set:ugb", "set:centers", "set:growth", "set:time"]);
  assert.equal(J.hashState(J.replay(old, [e5])), J.hashState(next));
  assert.equal(J.verify(old, [e5], next).ok, true);
  // 删除字段 → value 用 [] / null / {tick:0} 约定
  const back = clone(explicitEmpty);
  const e6 = J.diffStates(next, back, { kind: "清空", label: "", at: 6 });
  assert.deepEqual(e6.ops.map((o) => o.op + ":" + (o.field || "")), ["set:ugb", "set:centers", "set:growth", "set:time"]);
  assert.equal(e6.ops.find((o) => o.field === "ugb").value.length, 0);
  assert.equal(e6.ops.find((o) => o.field === "growth").value, null);
  assert.deepEqual(e6.ops.find((o) => o.field === "time").value, { tick: 0 });
  assert.equal(J.hashState(J.replay(next, [e6])), J.hashState(back));
  assert.equal(J.verify(next, [e6], back).ok, true);
});

test("appendDiff：null 首次 seed base、链式追加、无变化 null、不可变、与 verify/compact 联动", () => {
  const s0 = makeBase();
  // 无变化：journal=null 也返回 null（不建日志）
  assert.equal(J.appendDiff(null, s0, clone(s0), { kind: "空", label: "", at: 0 }), null);

  // 第一次：journal=null → 以 prev=s0 为 base
  const s1 = clone(s0);
  s1.land.push(["2,2", { type: "res", population: 5 }]);
  s1.time.tick = 4;
  const j1 = J.appendDiff(null, s0, s1, { kind: "编辑", label: "改地+时间", at: 4 });
  assert.ok(j1);
  assert.equal(j1.seq, 1);
  assert.equal(j1.entries.length, 1);
  assert.equal(j1.baseHash, J.hashState(s0));
  assert.equal(J.canonicalJson(j1.base), J.canonicalJson(s0));
  assert.equal(j1.entries[0].seq, 1);
  assert.equal(j1.entries[0].at, 4);
  assert.equal(j1.entries[0].kind, "编辑");
  assert.equal(J.verify(j1, s1).ok, true);
  assert.equal(J.hashState(J.replay(j1)), J.hashState(s1));

  // 无变化 → null，不修改 journal
  assert.equal(J.appendDiff(j1, s1, clone(s1), { kind: "空", label: "", at: 5 }), null);
  assert.equal(j1.entries.length, 1);

  // 第二次：追加
  const s2 = clone(s1);
  s2.roadNames[0].name = "新起步大道";
  s2.amenities[0].name = "实验小学";
  s2.time.tick = 5;
  s2.growth.tick = 5;
  const j2 = J.appendDiff(j1, s1, s2, { kind: "命名+生长", label: "改名/推 tick", at: 5 });
  assert.ok(j2);
  assert.equal(j2.seq, 2);
  assert.equal(j2.entries.length, 2);
  assert.equal(j2.entries[1].seq, 2);
  assert.equal(j2.baseHash, j1.baseHash);
  assert.equal(J.verify(j2, s2).ok, true);
  assert.equal(J.hashState(J.replay(j2)), J.hashState(s2));
  assert.equal(J.hashState(J.applyOps(s0, j2.entries[0].ops.concat(j2.entries[1].ops))), J.hashState(s2));
  // 原 journal 不被原地修改
  assert.equal(j1.entries.length, 1);
  assert.equal(j1.seq, 1);
  // 中间状态 s1 仍可被 j2 的 base+entries[0] 校验
  assert.equal(J.verify(j1.base, j1.entries, s1).ok, true);

  // emptyJournal（无 base 且 entries 为空）→ appendDiff 自动补 base=prev
  const jEmpty = J.appendDiff(J.emptyJournal(), s1, s2, { kind: "补 base", label: "", at: 5 });
  assert.ok(jEmpty);
  assert.equal(jEmpty.baseHash, J.hashState(s1));
  assert.equal(jEmpty.entries.length, 1);
  assert.equal(jEmpty.entries[0].seq, 1);
  assert.equal(J.verify(jEmpty, s2).ok, true);

  // 无 base 且 entries 非空：不补 base（调用方保证），仍可追加
  const noBase = { v: 1, seq: 3, entries: [J.makeEntry("旧", "无 base", [], 1)] };
  const jNoBase = J.appendDiff(noBase, s1, s2, { kind: "追加", label: "", at: 5 });
  assert.ok(jNoBase);
  assert.equal(jNoBase.base, undefined);
  assert.equal(jNoBase.entries.length, 2);
  assert.equal(jNoBase.seq, 4);
  assert.throws(() => J.verify(jNoBase, s2), TypeError);

  // compact 后继续 appendDiff
  const cj = J.compact(s2, j2);
  assert.equal(cj.seq, 2);
  assert.equal(cj.entries.length, 0);
  assert.equal(J.verify(cj, s2).ok, true);
  const s3 = clone(s2);
  s3.time.tick = 6;
  s3.growth.tick = 6;
  const j3 = J.appendDiff(cj, s2, s3, { kind: "时间", label: "tick 6", at: 6 });
  assert.ok(j3);
  assert.equal(j3.seq, 3);
  assert.equal(j3.entries.length, 1);
  assert.equal(j3.baseHash, J.hashState(s2));
  assert.equal(J.verify(j3, s3).ok, true);
  assert.equal(J.hashState(J.replay(j3)), J.hashState(s3));
});

test("save v2 形态：{...state, schema:2, journal} JSON 往返后 verify/appendDiff/replay 仍自洽", () => {
  const base = makeBase();
  const s1 = clone(base);
  s1.land.push(["2,2", { type: "res", population: 1 }]);
  s1.time.tick = 4;
  s1.roadNames[0].name = "新起步大道";
  let journal = J.appendDiff(null, base, s1, { kind: "编辑", label: "改地+路名+时间", at: 4 });
  assert.ok(journal);
  // 模拟 world.js 实际落盘形态：顶层快照 + schema + journal（journal 可不带 baseHash）
  delete journal.baseHash;
  const saveV2 = Object.assign({}, clone(s1), { schema: 2, savedAt: 123, version: 2, journal, stateHash: J.hashState(s1) });
  const rt = JSON.parse(JSON.stringify(saveV2));
  // 元字段（schema/savedAt/version/journal/stateHash）不影响状态 hash
  assert.equal(J.hashState(rt), J.hashState(s1));
  assert.equal(rt.schema, 2);
  // journal 在 save 内：2 参（无 baseHash 也工作）与 3 参均可验；current 可为整份 save
  assert.equal(J.verify(rt.journal, rt).ok, true);
  assert.equal(J.verify(rt.journal.base, rt.journal.entries, rt).ok, true);
  assert.equal(J.hashState(J.replay(rt.journal)), J.hashState(s1));
  assert.equal(J.canonicalJson(J.replay(rt.journal)), J.canonicalJson(s1));
  // 读档后继续编辑 → appendDiff（prev=整份 save）追加，verify 仍自洽
  const s2 = clone(rt);
  s2.time.tick = 5;
  s2.growth.tick = 5;
  s2.pois.push({ name: "读档后挂牌", x: 9, y: 9, icon: "park", dot: "#5f8f74" });
  const j2 = J.appendDiff(rt.journal, rt, s2, { kind: "编辑", label: "读档后时间+挂牌", at: 5 });
  assert.ok(j2);
  assert.equal(j2.seq, 2);
  assert.equal(j2.entries.length, 2);
  assert.equal(J.verify(j2, s2).ok, true);
  assert.equal(J.hashState(J.replay(j2)), J.hashState(s2));
  // 篡改 save 顶层当前状态（journal 未变）→ verify 失败并定位
  const bad = clone(rt);
  bad.land[0][1].population = -1;
  const rBad = J.verify(rt.journal, bad);
  assert.equal(rBad.ok, false);
  assert.equal(rBad.firstDiff.field, "land");
  // 篡改 journal 内的 entries 值（如删一条楼）→ verify(journal, current) 失败并定位 buildings
  const badJournal = clone(rt.journal);
  badJournal.base.land = badJournal.base.land.filter(([k]) => k !== "0,0");
  const rBase = J.verify(badJournal, rt);
  assert.equal(rBase.ok, false);
  assert.equal(rBase.firstDiff.field, "land");
  assert.equal(rBase.firstDiff.key, "0,0");
  assert.equal(rBase.firstDiff.reason, "extra");
});

// ===========================================================================
// 13. 压缩 / estimateBytes / journalStats
// ===========================================================================
test("压缩：shouldCompact 阈值、compact 形状与隔离、estimateBytes、journalStats", () => {
  const base = makeBase();
  const e = J.makeEntry("编辑", "改地", [J.ops.land([["0,0", { type: "res", population: 1 }]], [])], 5);
  let j = J.emptyJournal();
  assert.equal(J.shouldCompact(j), false);
  for (let i = 0; i < 199; i++) j = J.appendEntry(j, e);
  assert.equal(j.entries.length, 199);
  assert.equal(J.shouldCompact(j), false);
  j = J.appendEntry(j, e);
  assert.equal(j.entries.length, 200);
  assert.equal(J.shouldCompact(j), true);
  assert.equal(J.shouldCompact(j, { maxEntries: 500 }), false);
  assert.equal(J.shouldCompact(j, 200), true);
  assert.equal(J.shouldCompact(j, { maxEntries: 50 }), true);

  // 字节阈值：带 base 的 journal 超过 maxBytes 触发
  const cj0 = J.compact(base, j); // seq 200, entries 0
  let jb = J.appendEntry(cj0, J.makeEntry("编辑", "x", [J.ops.set("pois", [])], 1));
  assert.equal(J.shouldCompact(jb, { maxEntries: 999, maxBytes: 10 }), true);
  assert.equal(J.shouldCompact(jb, { maxEntries: 999, maxBytes: 10 * 1024 * 1024 }), false);
  // entries 为空时只按 maxEntries；单 base 不因 maxBytes 反复触发
  assert.equal(J.shouldCompact(cj0, { maxEntries: 999, maxBytes: 10 }), false);
  // 小 maxBytes（无 base 的 entries 也应触发）
  assert.equal(J.shouldCompact(j, { maxEntries: 999, maxBytes: 10 }), true);

  // compact 形状
  const cj = J.compact(base, j);
  assert.equal(cj.v, 1);
  assert.equal(cj.seq, 200);
  assert.equal(cj.baseHash, J.hashState(base));
  assert.deepEqual(cj.entries, []);
  assert.equal(J.canonicalJson(cj.base), J.canonicalJson(base));
  assert.equal(J.verify(cj, base).ok, true);
  assert.equal(J.hashState(J.replay(cj)), J.hashState(base));
  assert.equal(J.shouldCompact(cj), false);
  assert.equal(J.compact(base).seq, 0);
  assert.deepEqual(J.compact(base).entries, []);

  // 引用隔离
  const mutable = clone(base);
  const cj2 = J.compact(mutable, j);
  mutable.land[0][1].population = -5;
  assert.equal(cj2.base.land.find(([k]) => k === "0,0")[1].population, 120);
  cj2.base.land[0][1].population = -6;
  assert.equal(mutable.land[0][1].population, -5);

  // estimateBytes（UTF-8 字节）
  assert.equal(J.estimateBytes("abc"), 3);
  assert.equal(J.estimateBytes("云台"), 6);
  assert.equal(J.estimateBytes("😀"), 4);
  assert.equal(J.estimateBytes({ a: 1 }), 7);
  assert.equal(J.estimateBytes([]), 2);
  assert.ok(J.estimateBytes(base) > 500);
  assert.ok(Number.isNaN(J.estimateBytes((() => { const x = {}; x.self = x; return x; })())));

  // journalStats
  const st = J.journalStats(cj);
  assert.equal(st.entries, 0);
  assert.equal(st.seq, 200);
  assert.equal(st.hasBase, true);
  assert.equal(st.hasBaseHash, true);
  assert.ok(st.bytes > 0);
  assert.equal(st.entriesBytes, 2);
  const st2 = J.journalStats(J.emptyJournal());
  assert.equal(st2.entries, 0);
  assert.equal(st2.hasBase, false);
});

// ===========================================================================
// 14. 描述（调试）
// ===========================================================================
test("describeOps / describeEntry / describeJournal", () => {
  const ops = [
    J.ops.land([["0,0", { a: 1 }], ["1,1", { a: 2 }]], ["2,2"]),
    J.ops.roadAdd([{ pts: [], level: "street" }]),
    J.ops.roadDel([0, 2]),
    J.ops.roadDel([{ pts: [], level: "street" }]),
    J.ops.buildingsAdd([{ id: "b9" }, { id: "b10" }]),
    J.ops.set("pois", [1, 2, 3]),
    J.ops.set("time", 42),
    J.ops.set("growth", null),
    J.ops.growth({ tick: 7, activeIds: ["b1"], lastPicked: ["b1"], pickedTotal: 1 }, 7),
    J.ops.set("land", [["0,0", {}]]),
    J.ops.amenDel({ items: [{ x: 1 }] }),
    J.ops.roadDel({ indices: [1], items: [{ pts: [], level: "lane" }] }),
  ];
  const lines = J.describeOps(ops);
  assert.equal(lines.length, ops.length);
  assert.match(lines[0], /^land: set 2 \(0,0, 1,1\), del 1 \(2,2\)/);
  assert.match(lines[1], /^roadAdd: \+1/);
  assert.match(lines[2], /^roadDel: -2 \(indices 0,2\)/);
  assert.match(lines[3], /^roadDel: -1 \(items 1\)/);
  assert.match(lines[4], /^buildingsAdd: \+2 \(b9, b10\)/);
  assert.match(lines[5], /^set pois: 3 item\(s\)/);
  assert.match(lines[6], /^set time: tick=42/);
  assert.match(lines[7], /^set growth: null/);
  assert.match(lines[8], /^growth: tick=7/);
  assert.match(lines[9], /^set land: 1 cell\(s\)/);
  assert.match(lines[10], /^amenDel: -1 \(items 1\)/);
  assert.match(lines[11], /^roadDel: -2/);
  // 单 op / null / 未知 op 不抛
  assert.deepEqual(J.describeOps(null), []);
  assert.equal(J.describeOps(ops[0]).length, 1);
  assert.equal(typeof J.describeOps([{ op: "weird" }, null])[0], "string");
  const entry = J.makeEntry("编辑", "整地", [ops[0]], 9);
  assert.match(J.describeEntry(entry), /^#0 @9 \[编辑\] 整地 — land: set 2 \(0,0, 1,1\), del 1 \(2,2\)/);
  const j = J.appendEntry(J.initJournal(makeBase()), entry);
  const jl = J.describeJournal(j);
  assert.match(jl[0], /^journal: entries=1, seq=1, baseHash=fnv1a32:/);
  assert.match(jl[1], /^#1 @9 \[编辑\] 整地/);
  assert.equal(J.describeEntry(null), "entry:?");
});

// ===========================================================================
// 15. 边界与非法输入
// ===========================================================================
test("边界与非法输入：越界索引、重复键、未知 op、错误参数", () => {
  const base = makeBase();
  // applyOps 空 ops / null → 规范副本（不共享）
  assert.equal(J.hashState(J.applyOps(base, null)), J.hashState(base));
  assert.equal(J.hashState(J.applyOps(base, [])), J.hashState(base));
  const copy = J.applyOps(base, []);
  copy.land[0][1].population = -1;
  assert.equal(base.land[0][1].population, 120);
  // 删不存在的索引/项 → 忽略
  assert.equal(
    J.hashState(J.applyOps(base, [J.ops.roadDel([5, 99, -1, 2.5]), J.ops.prepDel([], [{ x: 1, y: 2, r: 3 }]), J.ops.amenDel([0, 0, 9])])),
    J.hashState(J.applyOps(base, [J.ops.amenDel([0])]))
  );
  assert.equal(J.hashState(J.applyOps(base, [J.ops.land([], ["nope"])])), J.hashState(base));
  // 空 items / 空 set
  assert.equal(J.hashState(J.applyOps(base, [J.ops.roadAdd([]), J.ops.prepAdd([]), J.ops.buildingsAdd([])])), J.hashState(base));
  // 未知 op / 畸形 op
  assert.throws(() => J.applyOps(base, [{ op: "nope" }]), /unknown op/);
  assert.throws(() => J.applyOps(base, [null]), TypeError);
  assert.throws(() => J.applyOps(base, [{ op: 123 }]), TypeError);
  assert.throws(() => J.applyOps(base, [{}]), TypeError);
  assert.throws(() => J.applyOps(base, "x"), TypeError);
  // 非法参数
  assert.throws(() => J.applyOps(base, [{ op: "roadAdd", items: "x" }]), TypeError);
  assert.throws(() => J.applyOps(base, [{ op: "roadDel", indices: "x" }]), TypeError);
  assert.throws(() => J.applyOps(base, [{ op: "roadDel", items: "x" }]), TypeError);
  assert.throws(() => J.applyOps(base, [{ op: "land", set: [["onlykey"]] }]), TypeError);
  assert.throws(() => J.applyOps(base, [{ op: "land", set: "x" }]), TypeError);
  assert.throws(() => J.applyOps(base, [{ op: "land", del: "x" }]), TypeError);
  assert.throws(() => J.ops.land([[1]], []), TypeError);
  assert.throws(() => J.applyOps(null, []), TypeError);
  // 非法 state
  assert.throws(() => J.pickState(null), TypeError);
  assert.throws(() => J.pickState(undefined), TypeError);
  assert.throws(() => J.pickState([]), TypeError);
  assert.throws(() => J.pickState("x"), TypeError);
  assert.throws(() => J.pickState({ land: "x" }), TypeError);
  assert.throws(() => J.pickState({ land: [["k"]] }), TypeError);
  // pickState 保留非法数组字段形态（供 verify 检出），applyOps 遇到则抛错
  const badRoads = J.pickState({ ...base, roads: "oops" });
  assert.equal(badRoads.roads, "oops");
  assert.throws(() => J.applyOps({ ...base, roads: "oops" }, [J.ops.roadAdd([])]), TypeError);
  // replay 非法
  assert.throws(() => J.replay(base, "x"), TypeError);
  assert.throws(() => J.replay(base, [null]), TypeError);
  assert.throws(() => J.replay(null, []), TypeError);
  assert.throws(() => J.replay(J.emptyJournal()), TypeError); // 无 base 的 journal 不能直接 replay
  // diffStates 非法
  assert.throws(() => J.diffStates(null, base), TypeError);
  assert.throws(() => J.diffStates(base, null), TypeError);
  // 删除重复 indices 只删一次
  const b5 = J.applyOps(base, [J.ops.roadAdd([{ pts: [{ x: 1, y: 1 }, { x: 2, y: 2 }], level: "lane", br: [false] }, { pts: [{ x: 3, y: 3 }, { x: 4, y: 4 }], level: "lane", br: [false] }])]);
  const rd = J.applyOps(b5, [J.ops.roadDel([3, 3, 3])]);
  assert.equal(rd.roads.length, 4);
  // 同一对象重复出现在 items：各删一个
  const same = { pts: [{ x: 5, y: 5 }, { x: 6, y: 6 }], level: "lane", br: [false] };
  const bs = J.applyOps(base, [J.ops.roadAdd([same, clone(same)])]);
  const bs2 = J.applyOps(bs, [J.ops.roadDel([clone(same), clone(same)])]);
  assert.equal(bs2.roads.length, 3);
});

// ===========================================================================
// 16. 真实存档样本（只读）
// ===========================================================================
sampleTest("真实存档样本：pickState/规范态/顺序稳定性/JSON 往返", () => {
  const sample = loadSample();
  const canon = J.pickState(sample);
  assert.deepEqual(Object.keys(canon).sort(), J.STATE_FIELDS.slice().sort());
  // 与样本原始字段数一致（不依赖具体版本）
  assert.equal(canon.land.length, (sample.land || []).length);
  assert.equal(canon.roads.length, (sample.roads || []).length);
  assert.equal(canon.buildings.length, (sample.buildings || []).length);
  assert.equal(canon.prep.length, (sample.prep || []).length);
  assert.equal(canon.metro.length, (sample.metro || []).length);
  assert.equal(canon.amenities.length, (sample.amenities || []).length);
  assert.equal(canon.ugb.length, (sample.ugb || []).length);
  assert.equal(canon.pois.length, (sample.pois || []).length);
  assert.equal(canon.roadNames.length, (sample.roadNames || []).length);
  assert.equal(canon.metroStations.length, (sample.metroStations || []).length);
  assert.equal(canon.centers.length, (sample.centers || []).length);
  if (sample.growth && typeof sample.growth === "object") {
    assert.equal(canon.growth.tick, sample.growth.tick);
    assert.equal(canon.growth.activeIds.length, sample.growth.activeIds.length);
  } else {
    assert.equal(canon.growth, null);
  }
  assert.deepEqual(canon.time, { tick: sample.time && Number.isFinite(sample.time.tick) ? sample.time.tick : 0 });
  if (hasJiangwanV5Shape(sample)) {
    // 指定样本（414 地 / 47 路 / 155 栋 / tick79）的固定数字
    assert.equal(canon.land.length, 414);
    assert.equal(canon.roads.length, 47);
    assert.equal(canon.buildings.length, 155);
    assert.equal(canon.prep.length, 19);
    assert.equal(canon.metro.length, 1);
    assert.equal(canon.amenities.length, 4);
    assert.equal(canon.ugb.length, 1);
    assert.equal(canon.pois.length, 12);
    assert.equal(canon.roadNames.length, 6);
    assert.equal(canon.metroStations.length, 4);
    assert.equal(canon.centers.length, 0);
    assert.equal(canon.growth.tick, 79);
    assert.equal(canon.growth.activeIds.length, 155);
    assert.equal(canon.growth.pickedTotal, 70);
    assert.deepEqual(canon.time, { tick: 79 });
  }
  // 元字段（cam/savedAt/schema/journal/version/settlementId）忽略
  assert.equal(J.hashState(sample), J.hashState(canon));
  assert.match(J.hashState(sample), /^fnv1a32:[0-9a-f]{8}$/);
  if (SAMPLE_IS_V5) {
    // 固定锚点：v5 样本规范态 hash 防回归（换样本文件时不必满足）
    assert.equal(J.hashState(sample), "fnv1a32:329a1364");
  }
  // land 数值序；buildings 按 id；growth.activeIds 排序
  assertLandNumericSorted(canon.land);
  const ids = canon.buildings.map((b) => b.id);
  assert.deepEqual(ids, ids.slice().sort());
  assert.deepEqual(canon.growth.activeIds, canon.growth.activeIds.slice().sort());
  assert.equal(new Set(ids).size, ids.length);
  // 顺序打乱同 hash
  const shuffled = clone(sample);
  shuffled.buildings.reverse();
  shuffled.land.reverse();
  if (shuffled.growth && Array.isArray(shuffled.growth.activeIds)) shuffled.growth.activeIds.reverse();
  assert.equal(J.hashState(shuffled), J.hashState(sample));
  // JSON 往返
  const rt = JSON.parse(JSON.stringify(canon));
  assert.equal(J.hashState(rt), J.hashState(sample));
  assert.equal(J.canonicalJson(J.canonicalize(rt)), J.canonicalJson(sample));
  assert.equal(J.canonicalJson(J.pickState(rt)), J.canonicalJson(sample));
  // roadNames 顺序有语义（样本有 >=2 条时）
  if (Array.isArray(sample.roadNames) && sample.roadNames.length >= 2) {
    const rn = clone(sample);
    rn.roadNames.reverse();
    assert.notEqual(J.hashState(rn), J.hashState(sample));
  }
  // 状态体积（用于 compaction 预算）
  const bytes = J.estimateBytes(canon);
  if (hasJiangwanV5Shape(sample)) assert.ok(bytes > 200 * 1024 && bytes < 320 * 1024, "state bytes " + bytes);
  else assert.ok(bytes > 0);
});

sampleTest("真实存档样本：真实形态补丁（改地+命名 → 加楼+生长 / 改设施名 / 删真实道路+整地 / 扩界+中心+时间）回放与篡改定位", (t) => {
  const sample = requireSampleShape(t);
  if (!sample) return;
  const base = J.pickState(sample);
  let cur = J.pickState(sample);
  const entries = [];
  let k1, k2, delKey, addedKey; // 供后续篡改定位

  // entry 1：改 2 格 land + 删 1 格 + 加 1 格 + 路名改名 + 加 POI
  {
    k1 = "0,22";
    k2 = "1,22";
    delKey = "16,29";
    addedKey = "40,40";
    const cell1 = clone(cur.land.find(([k]) => k === k1)[1]);
    assert.ok(cell1);
    cell1.population = (cell1.population || 0) + 40;
    cell1.landValue = (cell1.landValue || 0) + 2;
    const cell2 = clone(cur.land.find(([k]) => k === k2)[1]);
    cell2.population = (cell2.population || 0) + 20;
    const addedCell = clone(cell1);
    addedCell.zoneId = "z99";
    addedCell.population = 10;
    addedCell.landValue = 5;
    const roadNames = clone(cur.roadNames);
    roadNames[0].name = "云台新大道";
    const pois = clone(cur.pois);
    pois.push({ name: "云台新广场", x: 300, y: 3500, icon: "attraction", dot: "#c44d4d" });
    const ops = [
      J.ops.land([[k1, cell1], [k2, cell2], [addedKey, addedCell]], [delKey]),
      J.ops.set("roadNames", roadNames),
      J.ops.set("pois", pois),
    ];
    const next = J.applyOps(cur, ops);
    const manual = clone(cur);
    manual.land = manual.land.filter(([k]) => k !== delKey).concat([[k1, cell1], [k2, cell2], [addedKey, addedCell]]);
    manual.roadNames = roadNames;
    manual.pois = pois;
    assert.equal(J.hashState(next), J.hashState(manual));
    entries.push(J.makeEntry("编辑", "改地+路名+挂牌", ops, 79));
    cur = next;
  }

  // entry 2：真实生长形态——加 1 栋楼 + growth + time（用 ops 构造，验证合并语义）
  {
    const srcB = cur.buildings.find((b) => b.id === "b45") || cur.buildings[0];
    const nb = clone(srcB);
    nb.id = "b999";
    nb.cell = "40,40";
    const g = clone(cur.growth);
    g.tick = 80;
    g.activeIds = g.activeIds.concat(["b999"]);
    g.lastPicked = ["b999"];
    g.pickedTotal = (g.pickedTotal || 0) + 1;
    const ops = [
      J.ops.buildingsAdd([nb]),
      J.ops.growth({ tick: g.tick, activeIds: g.activeIds, lastPicked: g.lastPicked, pickedTotal: g.pickedTotal }, 80),
    ];
    const before = cur;
    const next = J.applyOps(cur, ops);
    assert.equal(next.time.tick, 80);
    assert.equal(next.growth.tick, 80);
    assert.equal(next.growth.activeIds.length, before.growth.activeIds.length + 1); // 156
    assert.equal(next.growth.pickedTotal, before.growth.pickedTotal + 1);
    assert.equal(next.buildings.length, before.buildings.length + 1);
    assert.ok(next.buildings.some((b) => b.id === "b999"));
    assert.ok(next.growth.activeIds.includes("b999"));
    // 未给的 growth 字段保留（合并语义）
    assert.equal(next.growth.seed, before.growth.seed);
    assert.equal(next.growth.mode, before.growth.mode);
    assert.equal(next.growth.settlementId, "s1");
    entries.push(J.makeEntry("生长", "新楼 +1", ops, 80));
    cur = next;
  }

  // entry 3：真实命名修改——设施改名（set amenities 保序）+ 站名改名；由 diffStates 自动生成
  {
    const nextRaw = clone(cur);
    nextRaw.amenities[0].name = "江湾实验小学";
    nextRaw.amenities[2].name = "江汇第一中学";
    nextRaw.metroStations[1].name = "云台中心站（新）";
    const entry = J.diffStates(cur, nextRaw, { kind: "命名", label: "设施/站点改名", at: 80 });
    assert.ok(entry);
    assert.deepEqual(entry.ops.map((o) => o.op + ":" + (o.field || "")), ["set:amenities", "set:metroStations"]);
    assert.equal(entry.at, 80);
    assert.deepEqual(entry.ops[0].value.map((a) => a.name), ["江湾实验小学", "云台小学", "江汇第一中学", "江汇医院"]);
    entries.push(entry);
    cur = J.pickState(nextRaw);
  }

  // entry 4：删一条真实道路（按对象匹配 items，路 46 lane，不被 roadNames 引用）+ 加整地
  {
    const roadObj = clone(cur.roads[46]);
    assert.equal(roadObj.level, "lane");
    const before = cur.roads.length;
    const manual = clone(cur);
    const idx = manual.roads.findIndex((r) => JSON.stringify(r) === JSON.stringify(roadObj));
    assert.ok(idx >= 0, "应能找到待删道路");
    manual.roads.splice(idx, 1);
    manual.prep = manual.prep.concat([{ x: 3100, y: 3900, r: 300 }]);
    assert.equal(manual.roads.length, before - 1);
    const ops = [J.ops.roadDel([roadObj]), J.ops.prepAdd([{ x: 3100, y: 3900, r: 300 }])];
    const next = J.applyOps(cur, ops);
    assert.equal(next.roads.length, before - 1);
    assert.equal(next.prep.length, cur.prep.length + 1);
    assert.equal(J.hashState(next), J.hashState(manual));
    entries.push(J.makeEntry("编辑", "删路+整地", ops, 81));
    cur = next;
  }

  // entry 5：ugb 整字段 + centers + raw growth/time（只改 tick 的合并语义）
  {
    const ugb = clone(cur.ugb);
    ugb[0].cells = ugb[0].cells.concat([addedKey]);
    const centers = clone(cur.centers);
    centers.push({ id: "c1", role: "civic", x: 250, y: 3400, explicit: true });
    const ops = [
      J.ops.set("ugb", ugb),
      J.ops.set("centers", centers),
      { op: "growth", set: { tick: 81 }, time: { tick: 81 } },
    ];
    const next = J.applyOps(cur, ops);
    assert.equal(next.time.tick, 81);
    assert.equal(next.growth.tick, 81);
    assert.equal(next.growth.activeIds.length, cur.growth.activeIds.length); // 合并保留
    assert.equal(next.centers.length, 1);
    assert.equal(next.ugb[0].cells.length, cur.ugb[0].cells.length + 1);
    entries.push(J.makeEntry("范围/中心", "扩界+中心+时间", ops, 81));
    cur = next;
  }

  // 全量校验：replay / applyOps / verify
  assert.equal(entries.length, 5);
  const replayed = J.replay(base, entries);
  assert.equal(J.hashState(replayed), J.hashState(cur));
  assert.equal(J.canonicalJson(replayed), J.canonicalJson(cur));
  const res = J.verify(base, entries, cur);
  assert.equal(res.ok, true);
  assert.equal(res.entries, 5);
  assert.equal(res.expectedHash, res.actualHash);
  assert.equal(res.firstDiff, undefined);
  // current 为完整存档（含 cam/savedAt/journal 等）也可验
  const saveLikeCur = Object.assign({}, sample, clone(cur), {
    cam: { x: 1, y: 2, scale: 0.5 },
    savedAt: 999,
    schema: 2,
    journal: { v: 1, seq: 5, entries: clone(entries) },
  });
  assert.equal(J.verify(base, entries, saveLikeCur).ok, true);
  // replay 不修改 base/entries
  const baseHashBefore = J.hashState(base);
  const entriesJsonBefore = JSON.stringify(entries);
  J.replay(base, entries);
  assert.equal(J.hashState(base), baseHashBefore);
  assert.equal(JSON.stringify(entries), entriesJsonBefore);

  // 篡改 1：改 1 格 land → firstDiff 定位到 key
  {
    const t = clone(cur);
    t.land.find(([k]) => k === k2)[1].population += 1;
    const r = J.verify(base, entries, t);
    assert.equal(r.ok, false);
    assert.notEqual(r.expectedHash, r.actualHash);
    assert.equal(r.entries, 5);
    assert.equal(r.firstDiff.field, "land");
    assert.equal(r.firstDiff.key, k2);
    assert.equal(r.firstDiff.reason, "changed");
    const expPop = cur.land.find(([k]) => k === k2)[1].population;
    assert.equal(r.firstDiff.expected.population, expPop);
    assert.equal(r.firstDiff.actual.population, expPop + 1);
    // current 传完整存档（原始形态）也能定位
    const rRaw = J.verify(base, entries, Object.assign({}, sample, clone(t)));
    assert.equal(rRaw.ok, false);
    assert.equal(rRaw.firstDiff.field, "land");
    assert.equal(rRaw.firstDiff.key, k2);
  }
  // 篡改 2：删掉新楼 b999 → buildings missing + id
  {
    const t = clone(cur);
    t.buildings = t.buildings.filter((b) => b.id !== "b999");
    const r = J.verify(base, entries, t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "buildings");
    assert.equal(r.firstDiff.id, "b999");
    assert.equal(r.firstDiff.reason, "missing");
  }
  // 篡改 3：新楼 capacity 改动 → buildings changed + id
  {
    const t = clone(cur);
    t.buildings.find((b) => b.id === "b999").capacity += 1;
    const r = J.verify(base, entries, t);
    assert.equal(r.firstDiff.field, "buildings");
    assert.equal(r.firstDiff.id, "b999");
    assert.equal(r.firstDiff.reason, "changed");
  }
  // 篡改 4：time.tick 81 → 82
  {
    const t = clone(cur);
    t.time.tick = 82;
    const r = J.verify(base, entries, t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "time");
    assert.equal(r.firstDiff.key, "tick");
    assert.equal(r.firstDiff.reason, "changed");
    assert.equal(r.firstDiff.expected, 81);
    assert.equal(r.firstDiff.actual, 82);
  }
  // 篡改 5：growth.tick
  {
    const t = clone(cur);
    t.growth.tick = 79;
    const r = J.verify(base, entries, t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "growth");
    assert.equal(r.firstDiff.key, "tick");
  }
  // 篡改 6：growth.activeIds 缺 b999
  {
    const t = clone(cur);
    t.growth.activeIds = t.growth.activeIds.filter((id) => id !== "b999");
    const r = J.verify(base, entries, t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "growth");
    assert.equal(r.firstDiff.key, "activeIds");
    assert.equal(r.firstDiff.reason, "missing");
    assert.deepEqual(r.firstDiff.missing, ["b999"]);
  }
  // 篡改 7：roadNames 改回旧名
  {
    const t = clone(cur);
    t.roadNames[0].name = "云台大道";
    const r = J.verify(base, entries, t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "roadNames");
    assert.equal(r.firstDiff.reason, "changed");
    assert.equal(r.firstDiff.index, 0);
  }
  // 篡改 8：amenities 改名
  {
    const t = clone(cur);
    t.amenities[0].name = "改回去";
    const r = J.verify(base, entries, t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "amenities");
    assert.equal(r.firstDiff.index, 0);
  }
  // 篡改 9：删掉新增的 land 格 → extra/missing 定位
  {
    const t = clone(cur);
    t.land = t.land.filter(([k]) => k !== addedKey);
    const r = J.verify(base, entries, t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "land");
    assert.equal(r.firstDiff.key, addedKey);
    assert.equal(r.firstDiff.reason, "missing");
    assert.equal(r.firstDiff.actualMissing, true);
  }
  // 篡改 10：把删除的地块加回来 → extra
  {
    const t = clone(cur);
    const backCell = clone(sample.land.find(([k]) => k === delKey)[1]);
    t.land.push([delKey, backCell]);
    const r = J.verify(base, entries, t);
    assert.equal(r.ok, false);
    assert.equal(r.firstDiff.field, "land");
    assert.equal(r.firstDiff.key, delKey);
    assert.equal(r.firstDiff.reason, "extra");
    assert.equal(r.firstDiff.expectedMissing, true);
  }
});

sampleTest("真实存档样本：diffStates 自动记账（生长 tick → set buildings/growth/time）+ appendDiff 链 + 压缩续写", (t) => {
  const sample = requireSampleShape(t);
  if (!sample) return;
  const s0 = J.pickState(sample);

  // s0 → s1：加 1 栋楼 + growth tick + time tick（模拟一次生长 tick 的 saveWorld 自动 diff）
  const s1raw = clone(sample);
  const nb = clone(s0.buildings[s0.buildings.length - 1]);
  nb.id = "b900";
  nb.cell = "41,41";
  s1raw.buildings.push(nb);
  s1raw.growth.tick = 80;
  s1raw.growth.activeIds.push("b900");
  s1raw.growth.lastPicked = ["b900"];
  s1raw.growth.pickedTotal = (s1raw.growth.pickedTotal || 0) + 1;
  s1raw.time.tick = 80;
  const s1 = J.pickState(s1raw);
  const entry1 = J.diffStates(sample, s1raw, { kind: "生长", label: "新楼 +1", at: 80 });
  assert.ok(entry1);
  assert.deepEqual(entry1.ops.map((o) => o.op + ":" + (o.field || "")), ["set:buildings", "set:growth", "set:time"]);
  assert.equal(J.hashState(J.applyOps(s0, entry1.ops)), J.hashState(s1));
  assert.equal(J.hashState(J.replay(s0, [entry1])), J.hashState(s1));

  // appendDiff 首次调用（journal=null）自动以 sample 为 base
  const j1 = J.appendDiff(null, sample, s1raw, { kind: "生长", label: "新楼 +1", at: 80 });
  assert.ok(j1);
  assert.equal(j1.seq, 1);
  assert.equal(j1.entries.length, 1);
  assert.equal(j1.baseHash, J.hashState(sample));
  assert.equal(J.verify(j1, s1raw).ok, true);
  // 无变化 → null（不修改 journal）
  assert.equal(J.appendDiff(j1, s1raw, clone(s1raw), { kind: "空", label: "", at: 81 }), null);
  assert.equal(J.diffStates(s1raw, clone(s1raw)), null);
  assert.equal(j1.entries.length, 1);

  // s1 → s2：改 1 格 land（重复 key 后者胜）+ 路名改名 → diff 生成 land op + set roadNames
  const s2raw = clone(s1raw);
  const key = "2,22";
  const cell = clone(s2raw.land.find(([k]) => k === key)[1]);
  cell.population = (cell.population || 0) + 5;
  s2raw.land.push([key, cell]);
  s2raw.roadNames[1].name = "中轴新大道";
  const j2 = J.appendDiff(j1, s1raw, s2raw, { kind: "编辑", label: "改地+路名", at: 81 });
  assert.ok(j2);
  assert.equal(j2.seq, 2);
  assert.equal(j2.entries.length, 2);
  assert.equal(j2.baseHash, j1.baseHash);
  assert.equal(J.verify(j2, s2raw).ok, true);
  assert.equal(J.hashState(J.replay(j2)), J.hashState(s2raw));
  assert.equal(J.verify(j1, s1raw).ok, true); // 旧 journal 不受影响
  assert.equal(j1.entries.length, 1);
  assert.equal(j1.seq, 1);
  // 第 2 条 entry 的 ops 形态：land 只含变化格（1 set，0 del）+ roadNames 整字段
  const e2 = j2.entries[1];
  assert.deepEqual(e2.ops.map((o) => o.op + ":" + (o.field || "")), ["land:", "set:roadNames"]);
  assert.deepEqual(e2.ops[0].set.map((p) => p[0]), ["2,22"]);
  assert.deepEqual(e2.ops[0].del, []);
  // diff → applyOps → hash 等价
  assert.equal(J.hashState(J.applyOps(s1raw, e2.ops)), J.hashState(s2raw));

  // 压缩阈值：按条数 / 按字节
  assert.equal(J.shouldCompact(j2, { maxEntries: 2 }), true);
  assert.equal(J.shouldCompact(j2, { maxEntries: 200, maxBytes: J.DEFAULT_MAX_BYTES }), false);
  assert.equal(J.DEFAULT_MAX_ENTRIES, 200);
  assert.equal(J.DEFAULT_MAX_BYTES, 1024 * 1024);
  // 默认字节预算估算：j2 约 base(~236KB)+1 条生长 entry(~70KB)+1 条小 entry
  const j2Bytes = J.estimateBytes(j2);
  assert.ok(j2Bytes > 280 * 1024 && j2Bytes < 400 * 1024, "j2 bytes " + j2Bytes);
  assert.equal(J.shouldCompact(j2, { maxEntries: 200, maxBytes: j2Bytes - 1 }), true);

  // compact：base 换成 s2；seq 保留；entries 清空
  const cj = J.compact(s2raw, j2);
  assert.equal(cj.seq, 2);
  assert.deepEqual(cj.entries, []);
  assert.equal(cj.baseHash, J.hashState(s2raw));
  assert.equal(J.verify(cj, s2raw).ok, true);
  assert.equal(J.shouldCompact(cj), false);
  assert.equal(J.shouldCompact(cj, { maxEntries: 200, maxBytes: 1 }), false); // 空 entries 不反复触发字节压缩

  // compact 后继续 appendDiff：seq 3
  const s3raw = clone(s2raw);
  s3raw.time.tick = 82;
  s3raw.growth.tick = 82;
  const j3 = J.appendDiff(cj, s2raw, s3raw, { kind: "时间", label: "推进到 82", at: 82 });
  assert.ok(j3);
  assert.equal(j3.seq, 3);
  assert.equal(j3.entries.length, 1);
  assert.equal(j3.baseHash, J.hashState(s2raw));
  assert.equal(J.verify(j3, s3raw).ok, true);
  assert.equal(J.hashState(J.replay(j3)), J.hashState(s3raw));
  // j3 的 entry 只含 set growth + set time
  assert.deepEqual(j3.entries[0].ops.map((o) => o.op + ":" + (o.field || "")), ["set:growth", "set:time"]);
  // 恢复：compact 后的 journal 只靠 base 也能回放/校验
  assert.equal(J.hashState(J.replay(cj)), J.hashState(s2raw));
});

sampleTest("真实存档样本：100 entries 回放/校验性能（414 地 / 155 栋，<100ms 量级）", (t) => {
  const sample = requireSampleShape(t);
  if (!sample) return;
  const base = J.pickState(sample);
  let cur = base;
  const entries = [];
  let at = 100;
  const push = (kind, label, ops) => {
    const entry = J.makeEntry(kind, label, ops, at++);
    entries.push(entry);
    cur = J.applyOps(cur, ops);
    return entry;
  };

  // 1) 40 条 land 编辑（改已有格；每 10 条附带新增 1 格）
  const landKeys = cur.land.map(([k]) => k);
  for (let i = 0; i < 40; i++) {
    const k = landKeys[i % landKeys.length];
    const cell = clone(cur.land.find(([kk]) => kk === k)[1]);
    cell.population = (cell.population || 0) + 10;
    cell.landValue = (cell.landValue || 0) + 1;
    const ops = [J.ops.land([[k, cell]], [])];
    if (i % 10 === 9) {
      const nk = 50 + i + "," + (50 + i);
      const nc = clone(cell);
      nc.zoneId = "z" + i;
      nc.population = 5;
      ops[0].set.push([nk, nc]);
    }
    push("用地", "改地 " + k, ops);
  }

  // 2) 15 条道路新增（3 点小路）
  const addedRoads = [];
  for (let i = 0; i < 15; i++) {
    const road = {
      pts: [{ x: 100 + i * 10, y: 100 }, { x: 150 + i * 10, y: 120 }, { x: 200 + i * 10, y: 140 }],
      level: i % 3 === 0 ? "street" : "lane",
      br: [false, false],
    };
    addedRoads.push(road);
    push("道路", "修路 " + i, [J.ops.roadAdd([road])]);
  }

  // 3) 15 条生长：加楼 + growth + time
  for (let i = 0; i < 15; i++) {
    const srcB = cur.buildings[i % cur.buildings.length];
    const nb = clone(srcB);
    nb.id = "bx" + (900 + i);
    nb.cell = "50,50";
    nb.capacity = (nb.capacity || 0) + 1;
    const g = clone(cur.growth);
    g.tick = 80 + i;
    g.activeIds = g.activeIds.concat([nb.id]);
    g.lastPicked = [nb.id];
    g.pickedTotal = (g.pickedTotal || 0) + 1;
    const ops = [
      J.ops.buildingsAdd([nb]),
      J.ops.growth({ tick: g.tick, activeIds: g.activeIds, lastPicked: g.lastPicked, pickedTotal: g.pickedTotal }, 80 + i),
    ];
    push("生长", "新楼 " + nb.id, ops);
  }

  // 4) 10 条命名：pois / roadNames / metroStations 轮换
  for (let i = 0; i < 10; i++) {
    if (i % 3 === 0) {
      const pois = clone(cur.pois);
      pois.push({ name: "新挂牌" + i, x: 100 + i, y: 200 + i, icon: "park", dot: "#5f8f74" });
      push("命名", "挂牌 " + i, [J.ops.set("pois", pois)]);
    } else if (i % 3 === 1) {
      const rn = clone(cur.roadNames);
      rn.push({ road: cur.roads.length - 1, name: "新路名" + i });
      push("命名", "路名 " + i, [J.ops.set("roadNames", rn)]);
    } else {
      const ms = clone(cur.metroStations);
      ms[0].name = "起步站·改" + i;
      push("命名", "站名 " + i, [J.ops.set("metroStations", ms)]);
    }
  }

  // 5) 10 条设施/整地：amenities 改名 / prep 新增轮换
  for (let i = 0; i < 10; i++) {
    if (i % 2 === 0) {
      const am = clone(cur.amenities);
      am[0].name = "江湾实验小学" + (i ? "·" + i : "");
      push("设施", "改名 " + i, [J.ops.set("amenities", am)]);
    } else {
      push("整地", "整地 " + i, [J.ops.prepAdd([{ x: 4000 + i * 10, y: 4000, r: 100 }])]);
    }
  }

  // 6) 10 条拆除：按对象匹配删除前面新增的 10 条路
  for (let i = 0; i < 10; i++) {
    push("拆除", "删路 " + i, [J.ops.roadDel([addedRoads[i]])]);
  }

  assert.equal(entries.length, 100);
  assert.equal(cur.roads.length, base.roads.length + 15 - 10);
  assert.equal(cur.buildings.length, base.buildings.length + 15);
  assert.equal(cur.growth.activeIds.length, base.growth.activeIds.length + 15);
  assert.equal(cur.time.tick, 80 + 14);
  assert.equal(cur.land.length, base.land.length + 4);

  // 回放
  const t0 = performance.now();
  const replayed = J.replay(base, entries);
  const replayMs = performance.now() - t0;
  assert.equal(J.hashState(replayed), J.hashState(cur));
  assert.equal(J.canonicalJson(replayed), J.canonicalJson(cur));

  // 校验
  const t1 = performance.now();
  const res = J.verify(base, entries, cur);
  const verifyMs = performance.now() - t1;
  assert.equal(res.ok, true);
  assert.equal(res.entries, 100);
  assert.equal(res.expectedHash, res.actualHash);

  // 增量 applyOps 链（世界内逐条应用）
  const t2 = performance.now();
  let inc = base;
  for (const e of entries) inc = J.applyOps(inc, e.ops);
  const incMs = performance.now() - t2;
  assert.equal(J.hashState(inc), J.hashState(cur));

  // 引用隔离：回放结果不与 base/entries 共享可变引用
  const replayedLand = replayed.land.find(([k]) => k === landKeys[0])[1];
  replayedLand.population = -123;
  assert.notEqual(base.land.find(([k]) => k === landKeys[0])[1].population, -123);
  assert.notEqual(entries[0].ops[0].set[0][1].population, -123);

  // 体积/内存合理
  const stateBytes = J.estimateBytes(cur);
  const entriesBytes = J.estimateBytes(entries);
  assert.ok(stateBytes < 2 * 1024 * 1024, "state bytes " + stateBytes);
  assert.ok(entriesBytes < 600 * 1024, "entries bytes " + entriesBytes);

  // 篡改后 verify 仍快且能定位
  const bad = clone(cur);
  bad.land[0][1].population = -999999;
  const t3 = performance.now();
  const rBad = J.verify(base, entries, bad);
  const badMs = performance.now() - t3;
  assert.equal(rBad.ok, false);
  assert.equal(rBad.firstDiff.field, "land");
  assert.equal(rBad.firstDiff.key, bad.land[0][0]);
  assert.equal(rBad.firstDiff.reason, "changed");

  t.diagnostic(
    `100 entries (414 land / 155+15 buildings): replay=${replayMs.toFixed(2)}ms verify=${verifyMs.toFixed(2)}ms ` +
      `tampered-verify=${badMs.toFixed(2)}ms incremental-applyOps=${incMs.toFixed(1)}ms ` +
      `state=${(stateBytes / 1024).toFixed(1)}KB entries=${(entriesBytes / 1024).toFixed(1)}KB`
  );
  // 阈值：本机实测 replay/verify 为个位数~十几 ms，留数倍余量；仍保证「<100ms 量级」
  assert.ok(replayMs < 100, `replay 过慢: ${replayMs.toFixed(2)}ms`);
  assert.ok(verifyMs < 100, `verify 过慢: ${verifyMs.toFixed(2)}ms`);
  assert.ok(badMs < 100, `篡改校验过慢: ${badMs.toFixed(2)}ms`);
  assert.ok(incMs < 2500, `逐条 applyOps 过慢: ${incMs.toFixed(2)}ms`);
});
