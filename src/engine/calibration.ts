// Repeated synthetic quarters with known truth: does the estimator's 90% interval cover the truth
// ~90% of the time? Does the placebo stay near zero? How biased are naive comparisons?

import { compilePlan } from './compile';
import { engagementRate, estimateQuarter, Z90 } from './estimate';
import { buildPlan, type Beliefs, type Economics, type Region, type Strategy } from './index';
import { simulateQuarter } from './simulate';
import { generateUniverse, SEGMENTS, type Segment, type WorldConfig } from './world';

export interface CalibrationResult {
  runs: number;
  bySegment: Record<Segment, {
    measuredRuns: number;
    coverage90: number; // share of runs where the 90% CACE interval contains the truth
    meanBias: number; // mean(cace - truth)
    meanSe: number;
    placeboRejectRate: number; // share of runs where |placebo| > 1.645 se (expected ~10%)
    naiveBiasVsRest: number; // mean(naive - truth CACE)
    naiveBiasVsAllHoldouts: number;
  }>;
  engagement: number;
}

export function calibrate(args: {
  world: WorldConfig; beliefs: Beliefs; econ: Economics; reps: Record<Region, number>;
  strategy: Strategy; runs: number; seed?: number; plan?: import('./plan').Plan;
}): CalibrationResult {
  const acc: any = {};
  for (const s of SEGMENTS) acc[s] = { m: 0, cov: 0, bias: 0, se: 0, plN: 0, plRej: 0, nvA: 0, nvAn: 0, nvB: 0, nvBn: 0 };
  let eng = 0;
  for (let r = 0; r < args.runs; r++) {
    const seed = (args.seed ?? 1000) + r * 7919;
    const u = generateUniverse(args.world, seed);
    const plan = args.plan
      ? { ...args.plan, holdout: { ...args.plan.holdout, salt: `cal-${r}` } }
      : buildPlan({ strategy: args.strategy, beliefs: { ...args.beliefs }, economics: args.econ, reps: args.reps });
    if (!args.plan) plan.holdout.salt = `cal-${r}`;
    const c = compilePlan(plan, u, args.beliefs, args.econ);
    const o = simulateQuarter(u, c.byId, args.world, seed + 1);
    const est = estimateQuarter(c, o, u, args.beliefs);
    eng += engagementRate(c, o).rate;
    for (const e of est) {
      if (!e.measured || !e.truth) continue;
      const a = acc[e.segment];
      a.m++;
      if (Math.abs(e.cace - e.truth.cace) <= Z90 * e.caceSe) a.cov++;
      a.bias += e.cace - e.truth.cace;
      a.se += e.caceSe;
      if (e.placebo) { a.plN++; if (Math.abs(e.placebo.est) > Z90 * e.placebo.se) a.plRej++; }
      // naive comparisons estimate (roughly) an engaged-vs-not contrast; compare to CACE truth
      if (e.naiveAllocatedVsRest != null) { a.nvA += e.naiveAllocatedVsRest / Math.max(e.pT, 1e-9) - e.truth.cace; a.nvAn++; }
      if (e.naiveAllocatedVsAllHoldouts != null) { a.nvB += e.naiveAllocatedVsAllHoldouts / Math.max(e.pT, 1e-9) - e.truth.cace; a.nvBn++; }
    }
  }
  const bySegment = {} as CalibrationResult['bySegment'];
  for (const s of SEGMENTS) {
    const a = acc[s];
    bySegment[s] = {
      measuredRuns: a.m,
      coverage90: a.m ? a.cov / a.m : NaN,
      meanBias: a.m ? a.bias / a.m : NaN,
      meanSe: a.m ? a.se / a.m : NaN,
      placeboRejectRate: a.plN ? a.plRej / a.plN : NaN,
      naiveBiasVsRest: a.nvAn ? a.nvA / a.nvAn : NaN,
      naiveBiasVsAllHoldouts: a.nvBn ? a.nvB / a.nvBn : NaN,
    };
  }
  return { runs: args.runs, bySegment, engagement: eng / args.runs };
}
