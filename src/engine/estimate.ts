// Estimation from a randomised quarter.
//
// Estimands, per segment, within the pre-registered experimental stratum:
//   ITT  — effect of ASSIGNMENT to human coverage (includes accounts that never engaged, and
//          holdout accounts that asked for help inbound and got it, because support is never withheld).
//   CACE — complier average causal effect: effect of ACTUAL human engagement among accounts whose
//          engagement depends on assignment. Wald/IV estimator: ITT / (P(engaged|T) - P(engaged|H)).
// Variance reduction: CUPED using the prior-period ARR change (a pre-treatment covariate).
// Heavy tails: outcomes winsorised at a cap fixed in the plan BEFORE outcomes are observed.

import type { Assignment, Compiled } from './compile';
import type { Beliefs } from './plan';
import type { Outcome } from './simulate';
import { SEGMENTS, type Company, type Segment } from './world';

export const Z90 = 1.6448536;

export interface DiffEst { est: number; se: number; nT: number; nH: number }

export interface SegmentEstimate {
  segment: Segment;
  measured: boolean;
  nT: number;
  nH: number;
  itt: number;
  ittSe: number;
  pT: number;
  pH: number;
  cace: number;
  caceSe: number;
  ratioMean: number;
  mu: number; // CACE normalised to signal ratio 1 (the quantity beliefs are stated in)
  muSe: number;
  powered: boolean;
  placebo: DiffEst | null;
  naiveAllocatedVsRest: number | null;
  naiveAllocatedVsAllHoldouts: number | null;
  truth: { cace: number; mu: number } | null; // synthetic only
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const variance = (xs: number[]) => {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1);
};

export function diffInMeans(t: number[], h: number[]): DiffEst {
  return { est: mean(t) - mean(h), se: Math.sqrt(variance(t) / t.length + variance(h) / h.length), nT: t.length, nH: h.length };
}

export function estimateQuarter(
  compiled: Compiled,
  outcomes: Outcome[],
  universe: Company[],
  beliefs: Beliefs,
): SegmentEstimate[] {
  const cap = compiled.plan.winsor_cap;
  const oById = new Map(outcomes.map((o) => [o.id, o]));
  const cById = new Map(universe.map((c) => [c.id, c]));
  const w = (y: number) => Math.max(-cap, Math.min(cap, y));

  return SEGMENTS.map((s): SegmentEstimate => {
    const rows = compiled.assignments.filter((a) => a.segment === s);
    const strat = rows.filter((a) => a.inStratum);
    const T = strat.filter((a) => a.arm === 'T');
    const H = strat.filter((a) => a.arm === 'H');
    const empty: SegmentEstimate = {
      segment: s, measured: false, nT: T.length, nH: H.length, itt: NaN, ittSe: NaN, pT: NaN, pH: NaN,
      cace: NaN, caceSe: NaN, ratioMean: NaN, mu: NaN, muSe: NaN, powered: false, placebo: null,
      naiveAllocatedVsRest: null, naiveAllocatedVsAllHoldouts: null, truth: null,
    };
    if (T.length < 5 || H.length < 5) return empty;

    // CUPED on the stratum
    const ys = strat.map((a) => w(oById.get(a.id)!.y));
    const xs = strat.map((a) => cById.get(a.id)!.pre);
    const mx = mean(xs);
    const my = mean(ys);
    let cov = 0;
    let vx = 0;
    for (let i = 0; i < ys.length; i++) { cov += (ys[i] - my) * (xs[i] - mx); vx += (xs[i] - mx) ** 2; }
    const theta = vx > 0 ? cov / vx : 0;
    const adj = (a: Assignment) => w(oById.get(a.id)!.y) - theta * (cById.get(a.id)!.pre - mx);

    const d = diffInMeans(T.map(adj), H.map(adj));
    const pT = mean(T.map((a) => (oById.get(a.id)!.touched ? 1 : 0)));
    const pH = mean(H.map((a) => (oById.get(a.id)!.touched ? 1 : 0)));
    const dp = pT - pH;
    const varDp = (pT * (1 - pT)) / T.length + (pH * (1 - pH)) / H.length;
    const cace = d.est / dp;
    const caceSe = Math.sqrt((d.se ** 2 + cace ** 2 * varDp) / dp ** 2);
    const ratioMean = mean(strat.map((a) => a.ratio));
    const mu = cace / ratioMean;
    const muSe = caceSe / ratioMean;

    // Placebo: same pool, outside the stratum, both arms automated -> expected effect 0.
    const outside = rows.filter((a) => a.pool === 'main' && !a.inStratum);
    const placebo =
      outside.filter((a) => a.arm === 'T').length >= 10 && outside.filter((a) => a.arm === 'H').length >= 10
        ? diffInMeans(outside.filter((a) => a.arm === 'T').map(adj), outside.filter((a) => a.arm === 'H').map(adj))
        : null;

    // Cautionary comparisons (biased by construction: rank is confounded with allocation).
    // These use raw (winsorised) outcomes, as a typical before/after or touched/untouched report would.
    const raw = (a: Assignment) => w(oById.get(a.id)!.y);
    const alloc = rows.filter((a) => a.allocated).map(raw);
    const rest = rows.filter((a) => (a.pool === 'main' || a.pool === 'explore') && !a.allocated).map(raw);
    const allH = rows.filter((a) => a.arm === 'H').map(raw);

    const tauStrat = strat.map((a) => cById.get(a.id)!._tau);
    const truthCace = mean(tauStrat);

    const halfWidth = Z90 * muSe;
    return {
      segment: s, measured: true, nT: d.nT, nH: d.nH, itt: d.est, ittSe: d.se, pT, pH, cace, caceSe,
      ratioMean, mu, muSe,
      powered: halfWidth < Math.max(1000, 0.5 * Math.abs(mu)),
      placebo,
      naiveAllocatedVsRest: alloc.length && rest.length ? mean(alloc) - mean(rest) : null,
      naiveAllocatedVsAllHoldouts: alloc.length && allH.length ? mean(alloc) - mean(allH) : null,
      truth: { cace: truthCace, mu: truthCace / ratioMean },
    };
  });
}

/** Break-even uplift (normalised, per engaged account) at which a human touch pays for its share of rep cost. */
export function breakEvenMu(engageRate: number, econ: { grossMargin: number; horizonMonths: number; repCostAnnual: number; accountsPerRep: number }): number {
  const costPerAccount = econ.repCostAnnual / 4 / econ.accountsPerRep;
  return costPerAccount / (engageRate * econ.grossMargin * (econ.horizonMonths / 12));
}

/** Is the evidence decisive for the coverage decision? Based on the 90% interval vs break-even. */
export function decision(mean: number, sd: number, breakEven: number): 'human' | 'automate' | 'undecided' {
  if (mean - Z90 * sd > breakEven) return 'human';
  if (mean + Z90 * sd < breakEven) return 'automate';
  return 'undecided';
}

export function engagementRate(compiled: Compiled, outcomes: Outcome[]): { rate: number; n: number } {
  const oById = new Map(outcomes.map((o) => [o.id, o]));
  const alloc = compiled.assignments.filter((a) => a.allocated);
  const k = alloc.filter((a) => oById.get(a.id)!.touched).length;
  return { rate: alloc.length ? k / alloc.length : NaN, n: alloc.length };
}

/** Normal-normal Bayesian update of segment beliefs; unmeasured segments keep their prior. */
export function updateBeliefs(prior: Beliefs, est: SegmentEstimate[], engage: { rate: number; n: number }): Beliefs {
  const segments = { ...prior.segments };
  for (const e of est) {
    if (!e.measured || !Number.isFinite(e.mu) || !(e.muSe > 0)) continue;
    const p = prior.segments[e.segment];
    const wp = 1 / p.sd ** 2;
    const wd = 1 / e.muSe ** 2;
    segments[e.segment] = {
      mean: (p.mean * wp + e.mu * wd) / (wp + wd),
      sd: Math.sqrt(1 / (wp + wd)),
      measured: p.measured + 1,
    };
  }
  const prW = 200; // prior pseudo-observations for engagement rate
  const engageRate = Number.isFinite(engage.rate)
    ? (prior.engageRate * prW + engage.rate * engage.n) / (prW + engage.n)
    : prior.engageRate;
  return { segments, engageRate, quarter: prior.quarter + 1 };
}
