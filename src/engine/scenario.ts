// Forward scenario engine. Uses ONLY beliefs and observable fields: never synthetic ground truth.
// Everything here is a HYPOTHETICAL forecast conditional on editable assumptions.

import { compilePlan, topTierRatio, type Compiled } from './compile';
import { buildPlan, type Beliefs, type Economics, type Strategy } from './plan';
import { mulberry32, normal } from './rng';
import { generateUniverse, scaleWorld, REGIONS, SEGMENTS, type Company, type Region, type WorldConfig } from './world';

export interface Multipliers {
  ai: number; // AI/agent-created projects volume multiplier
  aiToProduction: number; // share of additional agent projects that become scaling production workloads
  platform: number; // platform-generated (claimed) projects multiplier
  citizen: number; // enterprise citizen-builder footprint multiplier
  newProductUplift: number; // relative change in uplift for scaling/enterprise from new products (e.g. 0.2)
}

export const BASE_MULTIPLIERS: Multipliers = { ai: 1, aiToProduction: 0.02, platform: 1, citizen: 1, newProductUplift: 0 };

export interface ScenarioInput {
  world: WorldConfig;
  mult: Multipliers;
  econ: Economics;
  beliefs: Beliefs;
  reps: Record<Region, number>;
  strategy: Strategy;
  holdoutRate: number;
  explorationShare: number;
  seed: number;
}

const uniCache = new Map<string, Company[]>();
export function scenarioUniverse(world: WorldConfig, mult: Multipliers, seed: number): Company[] {
  const key = JSON.stringify([mult.ai, mult.aiToProduction, mult.platform, mult.citizen, seed, world.segments]);
  let u = uniCache.get(key);
  if (!u) {
    u = generateUniverse(scaleWorld(world, mult), seed);
    if (uniCache.size > 40) uniCache.clear();
    uniCache.set(key, u);
  }
  return u;
}

export function adjustedBeliefs(b: Beliefs, mult: Multipliers): Beliefs {
  const f = 1 + mult.newProductUplift;
  return {
    ...b,
    segments: {
      ...b.segments,
      scaling_production: { ...b.segments.scaling_production, mean: b.segments.scaling_production.mean * f },
      enterprise_footprint: { ...b.segments.enterprise_footprint, mean: b.segments.enterprise_footprint.mean * f },
    },
  };
}

export function runScenario(inp: ScenarioInput): Compiled {
  const u = scenarioUniverse(inp.world, inp.mult, inp.seed);
  const b = adjustedBeliefs(inp.beliefs, inp.mult);
  const plan = buildPlan({
    strategy: inp.strategy, beliefs: b, economics: inp.econ, reps: inp.reps,
    holdoutRate: inp.holdoutRate, explorationShare: inp.explorationShare, topRatio: topTierRatio(u),
  });
  return compilePlan(plan, u, b, inp.econ);
}

export interface Interval { p10: number; p50: number; p90: number }

function linearDraws(b: Beliefs, coefDelta: Record<string, number>, scale: number, constant: number, seed = 11): Interval {
  const rng = mulberry32(seed);
  const xs: number[] = [];
  for (let d = 0; d < 1000; d++) {
    let g = 0;
    for (const s of SEGMENTS) g += (b.segments[s].mean + b.segments[s].sd * normal(rng)) * (coefDelta[s] ?? 0);
    xs.push(g * scale + constant);
  }
  xs.sort((a, c) => a - c);
  return { p10: xs[100], p50: xs[500], p90: xs[900] };
}

export interface HireOption {
  region: Region;
  currentReps: number;
  firstQuarter: Interval; // ramped
  steadyState: Interval; // per quarter after ramp
  addedAccounts: number;
}

/** Marginal net contribution of one additional rep in each region (per quarter). */
export function marginalHires(inp: ScenarioInput, base?: Compiled): HireOption[] {
  const b = adjustedBeliefs(inp.beliefs, inp.mult);
  const c0 = base ?? runScenario(inp);
  const repQ = inp.econ.repCostAnnual / 4;
  return REGIONS.map((r) => {
    const c1 = runScenario({ ...inp, reps: { ...inp.reps, [r]: inp.reps[r] + 1 } });
    const delta: Record<string, number> = {};
    for (const s of SEGMENTS) delta[s] = c1.coef[s] - c0.coef[s];
    return {
      region: r,
      currentReps: inp.reps[r],
      firstQuarter: linearDraws(b, delta, inp.econ.rampFirstQuarter, -repQ),
      steadyState: linearDraws(b, delta, 1, -repQ),
      addedAccounts: c1.totals.allocated - c0.totals.allocated,
    };
  }).sort((x, y) => y.steadyState.p50 - x.steadyState.p50);
}

export interface SensitivityRow { label: string; low: number; high: number; lowLabel: string; highLabel: string }

/** One-at-a-time sensitivity of expected net contribution; the plan is re-optimised for each variant. */
export function sensitivity(inp: ScenarioInput): { base: number; rows: SensitivityRow[] } {
  const net = (x: ScenarioInput) => runScenario(x).totals.netContribution;
  const base = net(inp);
  const scaleSeg = (seg: keyof Beliefs['segments'], f: number): Beliefs => ({
    ...inp.beliefs,
    segments: { ...inp.beliefs.segments, [seg]: { ...inp.beliefs.segments[seg], mean: inp.beliefs.segments[seg].mean * f } },
  });
  const e = inp.econ;
  const m = inp.mult;
  const variants: [string, ScenarioInput, ScenarioInput, string, string][] = [
    ['Enterprise footprint uplift belief', { ...inp, beliefs: scaleSeg('enterprise_footprint', 0.75) }, { ...inp, beliefs: scaleSeg('enterprise_footprint', 1.25) }, '−25%', '+25%'],
    ['Scaling production uplift belief', { ...inp, beliefs: scaleSeg('scaling_production', 0.75) }, { ...inp, beliefs: scaleSeg('scaling_production', 1.25) }, '−25%', '+25%'],
    ['Gross margin', { ...inp, econ: { ...e, grossMargin: e.grossMargin * 0.75 } }, { ...inp, econ: { ...e, grossMargin: Math.min(0.95, e.grossMargin * 1.25) } }, '−25%', '+25%'],
    ['Rep fully-loaded cost', { ...inp, econ: { ...e, repCostAnnual: e.repCostAnnual * 1.25 } }, { ...inp, econ: { ...e, repCostAnnual: e.repCostAnnual * 0.75 } }, '+25%', '−25%'],
    ['Accounts per rep', { ...inp, econ: { ...e, accountsPerRep: Math.round(e.accountsPerRep * 0.75) } }, { ...inp, econ: { ...e, accountsPerRep: Math.round(e.accountsPerRep * 1.25) } }, '−25%', '+25%'],
    ['Holdout rate (cost of measurement)', { ...inp, holdoutRate: Math.min(0.5, inp.holdoutRate + 0.1) }, { ...inp, holdoutRate: Math.max(0.05, inp.holdoutRate - 0.1) }, '+10pp', '−10pp'],
    ['Enterprise citizen builders', { ...inp, mult: { ...m, citizen: Math.max(0.25, m.citizen - 0.5) } }, { ...inp, mult: { ...m, citizen: m.citizen + 0.5 } }, '−0.5×', '+0.5×'],
    ['AI-created project volume', { ...inp, mult: { ...m, ai: Math.max(0.25, m.ai - 0.5) } }, { ...inp, mult: { ...m, ai: m.ai + 0.5 } }, '−0.5×', '+0.5×'],
    ['AI → production conversion', { ...inp, mult: { ...m, aiToProduction: m.aiToProduction / 2 } }, { ...inp, mult: { ...m, aiToProduction: m.aiToProduction * 2 } }, '÷2', '×2'],
  ];
  const rows = variants.map(([label, lo, hi, ll, hl]) => ({ label, low: net(lo) - base, high: net(hi) - base, lowLabel: ll, highLabel: hl }));
  rows.sort((a, b) => Math.max(Math.abs(b.low), Math.abs(b.high)) - Math.max(Math.abs(a.low), Math.abs(a.high)));
  return { base, rows };
}
