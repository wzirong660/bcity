// D6 growth decision: small, deterministic, explainable utility + seeded softmax.
// No DOM, no AI, no global optimum. Caller supplies candidates already passing C15 rules.
// v197: optional `weights.demand` (default 0 → old behavior); `DEFAULT_GROWTH_WEIGHTS` unchanged.
//       `selectGrowthCandidates(candidates, { weights: {...} })` merges overrides over DEFAULT_GROWTH_WEIGHTS.

import { clamp01 } from "./geometry.js";

export const DEFAULT_GROWTH_WEIGHTS = Object.freeze({
  roadAccess: 0.30,
  service: 0.20,
  landValue: 0.18,
  density: 0.15,
  terrain: 0.07,
  frontage: 0.10,
});

// v197：需求权重建议值（lead/world 传 weights: { ...DEFAULT_GROWTH_WEIGHTS, demand: DEFAULT_DEMAND_WEIGHT }）。
// 默认不并入 DEFAULT_GROWTH_WEIGHTS，保证旧调用（不传 demand 权重）得分/排序/抽样完全不变。
export const DEFAULT_DEMAND_WEIGHT = 0.12;

export const DEFAULT_GROWTH_OPTIONS = Object.freeze({
  k: 1,
  topK: 12,
  temperature: 0.18,
  seed: 1,
  tick: 0,
  maxPerCell: 1,
  maxPerZone: 1,
});

export function mulberry32(seed) {
  let a = Number(seed) >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;
    t = (t ^ (t + Math.imul(t ^ (t >>> 7), t | 61))) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function feature(candidate, key) {
  const source = candidate && candidate.features ? candidate.features : candidate || {};
  const value = Number(source[key]);
  return Number.isFinite(value) ? value : 0;
}

export function scoreGrowthCandidate(candidate, weights = DEFAULT_GROWTH_WEIGHTS) {
  const w = weights || DEFAULT_GROWTH_WEIGHTS;
  const weight = (key) => {
    const value = Number(w[key]);
    return Number.isFinite(value) ? value : 0;
  };
  const penalty = Number(candidate && candidate.penalty !== undefined ? candidate.penalty : feature(candidate, "penalty")) || 0;
  let score = weight("roadAccess") * feature(candidate, "roadAccess")
    + weight("service") * feature(candidate, "service")
    + weight("landValue") * feature(candidate, "landValue")
    + weight("density") * feature(candidate, "density")
    + weight("terrain") * feature(candidate, "terrain")
    + weight("frontage") * feature(candidate, "frontage");
  // v197：可选需求项；缺省/0 时完全跳过（旧行为不变）。candidate.features.demand 由调用方填（res/com/park）。
  const demandWeight = weight("demand");
  if (demandWeight !== 0) score += demandWeight * feature(candidate, "demand");
  return clamp01(score - penalty);
}

/**
 * Rank candidates by utility, then sample up to k from the topK via softmax.
 * Same (seed, tick, candidates) -> same result.
 * v197: `options.weights` is merged over DEFAULT_GROWTH_WEIGHTS (e.g. `{ demand: DEFAULT_DEMAND_WEIGHT }`);
 *       omitting it keeps the old behavior exactly.
 */
export function selectGrowthCandidates(candidates, options = {}) {
  const opts = { ...DEFAULT_GROWTH_OPTIONS, ...(options || {}) };
  const weights = opts.weights ? { ...DEFAULT_GROWTH_WEIGHTS, ...opts.weights } : DEFAULT_GROWTH_WEIGHTS;
  const k = Math.max(0, Math.floor(Number(opts.k) || 0));
  const topK = Math.max(1, Math.floor(Number(opts.topK) || DEFAULT_GROWTH_OPTIONS.topK));
  const temperature = Math.max(0.0001, Number(opts.temperature) || DEFAULT_GROWTH_OPTIONS.temperature);
  const maxPerCell = Math.max(0, Math.floor(Number(opts.maxPerCell ?? 1)));
  const maxPerZone = Math.max(0, Math.floor(Number(opts.maxPerZone ?? 1)));

  const ranked = (Array.isArray(candidates) ? candidates : [])
    .map((candidate, index) => ({
      candidate,
      id: String(candidate && candidate.id !== undefined ? candidate.id : `c${index}`),
      cell: candidate && candidate.cell !== undefined ? String(candidate.cell) : null,
      zoneId: candidate && candidate.zoneId !== undefined ? String(candidate.zoneId) : null,
      score: scoreGrowthCandidate(candidate, weights),
    }))
    .sort((a, b) => (b.score - a.score) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const pool = ranked.slice(0, Math.min(ranked.length, topK));
  const rng = mulberry32((Number(opts.seed) >>> 0) ^ Math.imul((Number(opts.tick) | 0) + 1, 0x9E3779B1));
  const picked = [];
  const cellCounts = new Map();
  const zoneCounts = new Map();
  const remaining = pool.slice();
  while (picked.length < k && remaining.length) {
    const eligible = remaining.filter((entry) => {
      if (maxPerCell && entry.cell && (cellCounts.get(entry.cell) || 0) >= maxPerCell) return false;
      if (maxPerZone && entry.zoneId && (zoneCounts.get(entry.zoneId) || 0) >= maxPerZone) return false;
      return true;
    });
    if (!eligible.length) break;
    const maxScore = Math.max(...eligible.map((entry) => entry.score));
    const weightsForPick = eligible.map((entry) => Math.exp((entry.score - maxScore) / temperature));
    const total = weightsForPick.reduce((sum, value) => sum + value, 0);
    let roll = rng() * total;
    let chosen = eligible[eligible.length - 1];
    for (let i = 0; i < eligible.length; i++) {
      roll -= weightsForPick[i];
      if (roll <= 0) {
        chosen = eligible[i];
        break;
      }
    }
    remaining.splice(remaining.indexOf(chosen), 1);
    picked.push(chosen);
    if (chosen.cell) cellCounts.set(chosen.cell, (cellCounts.get(chosen.cell) || 0) + 1);
    if (chosen.zoneId) zoneCounts.set(chosen.zoneId, (zoneCounts.get(chosen.zoneId) || 0) + 1);
  }

  return {
    picked: picked.map((entry) => ({ ...entry.candidate, _score: entry.score, _rank: ranked.indexOf(entry) + 1 })),
    ranked: ranked.map((entry, index) => ({ ...entry.candidate, _score: entry.score, _rank: index + 1 })),
    weights,
    seed: Number(opts.seed) >>> 0,
    tick: Number(opts.tick) | 0,
  };
}
