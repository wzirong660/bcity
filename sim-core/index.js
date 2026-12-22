// Public D2 sim-core API (single-settlement MVP).
// Pure data: no DOM/UI/AI/Worker/localStorage.
// v197: traffic / metro / demand / fiscal(metro) + computeDemand + DEFAULT_DEMAND_WEIGHT + metro fixture.

export { createSim, loadSim, SimCore, computeDemand, DEFAULT_PARAMS, PARAM_VERSION } from "./model.js";
export {
  DEFAULT_GROWTH_WEIGHTS,
  DEFAULT_GROWTH_OPTIONS,
  DEFAULT_DEMAND_WEIGHT,
  mulberry32,
  scoreGrowthCandidate,
  selectGrowthCandidates,
} from "./growth.js";
export {
  makeFixture,
  makeRiverside,
  makeHillside,
  makeWaterNet,
  makeTinyTown,
  makeSynthetic5k,
  makeMetroRiverside,
  FIXTURE_NAMES,
} from "./fixtures.js";
export { canonicalJson, fnv1a32, fnv1a64, hashObject } from "./geometry.js";
