import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GROWTH_WEIGHTS,
  scoreGrowthCandidate,
  selectGrowthCandidates,
} from "../../sim-core/index.js";

const features = (over = {}) => ({
  roadAccess: 0.5,
  service: 0.5,
  landValue: 0.5,
  density: 0.5,
  terrain: 0.5,
  frontage: 0.5,
  ...over,
});

const candidates = [
  { id: "a", zoneId: "z1", cell: "1,1", features: features({ roadAccess: 0.9, service: 0.8 }) },
  { id: "b", zoneId: "z1", cell: "1,1", features: features({ roadAccess: 0.8, service: 0.7 }) },
  { id: "c", zoneId: "z2", cell: "2,2", features: features({ roadAccess: 0.4, service: 0.3 }) },
  { id: "d", zoneId: "z2", cell: "3,3", features: features({ roadAccess: 0.2, service: 0.1 }) },
];

test("D6 same seed/tick -> same picked ids", () => {
  const a = selectGrowthCandidates(candidates, { seed: 42, tick: 3, k: 2, topK: 4 });
  const b = selectGrowthCandidates(candidates, { seed: 42, tick: 3, k: 2, topK: 4 });
  assert.deepEqual(a.picked.map((x) => x.id), b.picked.map((x) => x.id));
  assert.equal(a.picked.length, 2);
});

test("D6 different seed can pick a different softmax sample", () => {
  const a = selectGrowthCandidates(candidates, { seed: 1, tick: 0, k: 1, topK: 4, temperature: 0.8 });
  const b = selectGrowthCandidates(candidates, { seed: 999, tick: 0, k: 1, topK: 4, temperature: 0.8 });
  assert.notEqual(a.picked[0].id, b.picked[0].id);
});

test("D6 utility weights prefer road/service; score is explainable", () => {
  const high = scoreGrowthCandidate({ features: features({ roadAccess: 1, service: 1 }) }, DEFAULT_GROWTH_WEIGHTS);
  const low = scoreGrowthCandidate({ features: features({ roadAccess: 0, service: 0 }) }, DEFAULT_GROWTH_WEIGHTS);
  assert.ok(high > low);
  assert.ok(high <= 1 && low >= 0);
  const ranked = selectGrowthCandidates(candidates, { seed: 7, tick: 1, k: 4, topK: 4, maxPerCell: 0, maxPerZone: 0 });
  assert.equal(ranked.ranked[0].id, "a");
  const dense = scoreGrowthCandidate({ features: features({ density: 1, landValue: 1 }) }, DEFAULT_GROWTH_WEIGHTS);
  const sparse = scoreGrowthCandidate({ features: features({ density: 0, landValue: 0 }) }, DEFAULT_GROWTH_WEIGHTS);
  assert.ok(dense > sparse);
});

test("D6 never selects more than one per cell/zone in a tick", () => {
  const out = selectGrowthCandidates(candidates, { seed: 2, tick: 2, k: 4, topK: 4, maxPerCell: 1, maxPerZone: 1 });
  const cells = new Set();
  const zones = new Set();
  for (const p of out.picked) {
    assert.ok(!cells.has(p.cell), `duplicate cell ${p.cell}`);
    assert.ok(!zones.has(p.zoneId), `duplicate zone ${p.zoneId}`);
    cells.add(p.cell);
    zones.add(p.zoneId);
  }
});

test("D6 public type remains caller-filtered (no type invention)", () => {
  const onlySchool = [{ id: "s", zoneId: "z5", cell: "5,5", type: "school", features: features() }];
  const out = selectGrowthCandidates(onlySchool, { seed: 1, tick: 1, k: 3, topK: 5 });
  assert.ok(out.picked.every((p) => p.type === "school"));
});
