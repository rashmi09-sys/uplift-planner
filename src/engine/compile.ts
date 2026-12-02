// The compiler: plan + universe + beliefs -> deterministic assignments.
//
// Causal design (the order matters):
//   1. RANK eligible companies using pre-treatment data only.
//   2. Fix the experimental STRATUM before randomising: the top K' = ceil(capacity / (1 - h))
//      ranks. K' depends only on capacity and the holdout rate, never on who lands in which arm.
//   3. RANDOMISE inside the stratum in consecutive rank blocks, exactly round(h * block) holdouts
//      per block, ordered by an auditable hash of (salt, company id).
//   4. ALLOCATE rep capacity to treatment-arm units in rank order.
// Holdout units inside the stratum are the valid counterfactual for allocated units. Units
// beyond the stratum (overflow) never receive proactive outreach in either arm, so comparing
// their arms is a placebo test that should show zero effect. Comparing allocated units against
// unallocated or overflow units would confound rank with treatment, and the engine reports it
// only as a cautionary example.

import { hashUnit, mulberry32, normal } from './rng';
import type { Beliefs, Economics, Plan } from './plan';
import { REGIONS, SEGMENTS, type Company, type Region, type Segment } from './world';

export type Pool = 'main' | 'explore' | 'automated' | 'none';

export interface Assignment {
  id: string;
  segment: Segment;
  region: Region;
  pool: Pool;
  rank: number; // within its pool (and region for main)
  inStratum: boolean;
  arm: 'T' | 'H' | null;
  allocated: boolean;
  rep: string | null;
  ratio: number; // signal / segment mean signal (observable)
  predValue: number; // predicted contribution if allocated ($, beliefs-based)
}

export interface RegionSummary {
  region: Region;
  reps: number;
  capacity: number;
  eligible: number;
  positiveEv: number;
  stratum: number;
  holdouts: number;
  allocated: number;
  predValue: number;
}

export interface SegmentSummary {
  segment: Segment;
  coverage: string;
  universe: number;
  stratum: number;
  holdouts: number;
  allocated: number;
  predIncrementalArr: number;
}

export interface Compiled {
  plan: Plan;
  assignments: Assignment[];
  byId: Map<string, Assignment>;
  regions: RegionSummary[];
  segments: SegmentSummary[];
  totals: {
    reps: number;
    capacity: number;
    allocated: number;
    automated: number;
    predIncrementalArr: number; // beliefs-based, allocated accounts
    grossContribution: number;
    repCost: number;
    automationCost: number;
    netContribution: number;
    netP10: number;
    netP90: number;
    holdoutOpportunityCost: number;
    organicOnAllocated: number; // forecast from prior-period change (observable)
  };
  /** Linear coefficients: predicted gross contribution = sum_s mean_s * coef[s] */
  coef: Record<Segment, number>;
}

export function segmentMeanSignal(universe: Company[]): Record<Segment, number> {
  const sum = {} as Record<Segment, number>;
  const n = {} as Record<Segment, number>;
  for (const s of SEGMENTS) { sum[s] = 0; n[s] = 0; }
  for (const c of universe) { sum[c.segment] += c.signal; n[c.segment]++; }
  const out = {} as Record<Segment, number>;
  for (const s of SEGMENTS) out[s] = n[s] ? sum[s] / n[s] : 1;
  return out;
}

/** Mean fit ratio of the top `frac` of each segment: the tier a plan actually staffs. */
export function topTierRatio(universe: Company[], frac = 0.1): Record<Segment, number> {
  const ms = segmentMeanSignal(universe);
  const out = {} as Record<Segment, number>;
  for (const s of SEGMENTS) {
    const r = universe.filter((c) => c.segment === s).map((c) => c.signal / ms[s]).sort((a, b) => b - a);
    const k = Math.max(1, Math.floor(r.length * frac));
    out[s] = r.length ? r.slice(0, k).reduce((a, b) => a + b, 0) / k : 1;
  }
  return out;
}

function blockRandomise(units: { id: string }[], h: number, block: number, salt: string): Set<string> {
  const holdout = new Set<string>();
  for (let start = 0; start < units.length; start += block) {
    const blk = units.slice(start, start + block);
    const k = Math.round(h * blk.length);
    const order = [...blk].sort((a, b) => hashUnit(`${salt}|${a.id}`) - hashUnit(`${salt}|${b.id}`));
    for (let i = 0; i < k; i++) holdout.add(order[i].id);
  }
  return holdout;
}

export function compilePlan(plan: Plan, universe: Company[], beliefs: Beliefs, econ: Economics): Compiled {
  const h = plan.holdout.rate;
  const B = plan.holdout.block_size;
  const salt = plan.holdout.salt;
  const meanSig = segmentMeanSignal(universe);
  const factor = beliefs.engageRate * econ.grossMargin * (econ.horizonMonths / 12);
  const priority = (c: Company) =>
    plan.ranking === 'current_arr' ? c.baseArr : beliefs.segments[c.segment].mean * (c.signal / meanSig[c.segment]);
  const tiebreak = (c: Company) => hashUnit(`rank|${c.id}`);
  const cmp = (a: Company, b: Company) => priority(b) - priority(a) || tiebreak(a) - tiebreak(b);

  const asg = new Map<string, Assignment>();
  const base = (c: Company, pool: Pool): Assignment => {
    const ratio = c.signal / meanSig[c.segment];
    return {
      id: c.id, segment: c.segment, region: c.region, pool, rank: -1, inStratum: false, arm: null,
      allocated: false, rep: null, ratio,
      predValue: beliefs.segments[c.segment].mean * ratio * factor,
    };
  };

  const apr = plan.accounts_per_rep;
  const totalReps = REGIONS.reduce((a, r) => a + plan.reps[r], 0);
  const e = plan.exploration_share;

  // ---- main pools: human-covered segments, per region ----
  const regions: RegionSummary[] = [];
  for (const r of REGIONS) {
    // Under uplift ranking only accounts whose predicted value beats rep cost per account are eligible.
    // This filter uses pre-treatment data only, so it is applied before the stratum is fixed.
    const costPerAccount = econ.repCostAnnual / 4 / apr;
    const eligible = (c: Company) =>
      plan.ranking === 'current_arr' ||
      beliefs.segments[c.segment].mean * (c.signal / meanSig[c.segment]) * factor > costPerAccount;
    const pool = universe.filter((c) => c.region === r && plan.coverage[c.segment] === 'human' && eligible(c)).sort(cmp);
    const cap = Math.floor(plan.reps[r] * apr * (1 - e));
    const K = Math.min(pool.length, Math.ceil(cap / (1 - h)));
    const stratum = pool.slice(0, K);
    const hold = blockRandomise(stratum, h, B, `${salt}|main|${r}`);
    let allocated = 0;
    let predValue = 0;
    pool.forEach((c, i) => {
      const a = base(c, 'main');
      a.rank = i;
      a.inStratum = i < K;
      // Outside the stratum the same hash rule assigns a "would-be" arm, used only for the placebo test.
      a.arm = a.inStratum ? (hold.has(c.id) ? 'H' : 'T') : hashUnit(`${salt}|main|${r}|${c.id}`) < h ? 'H' : 'T';
      if (a.inStratum && a.arm === 'T' && allocated < cap) {
        a.allocated = true;
        a.rep = `${r} · ${(allocated % Math.max(1, plan.reps[r])) + 1}`;
        allocated++;
        predValue += a.predValue;
      }
      asg.set(c.id, a);
    });
    const costPerAcc = econ.repCostAnnual / 4 / apr;
    regions.push({
      region: r, reps: plan.reps[r], capacity: cap, eligible: pool.length,
      positiveEv: universe.filter((c) => c.region === r && plan.coverage[c.segment] === 'human' && beliefs.segments[c.segment].mean * (c.signal / meanSig[c.segment]) * factor > costPerAcc).length,
      stratum: K, holdouts: [...hold].length, allocated, predValue,
    });
  }

  // ---- exploration pool: global; segments without human coverage, or with too few staffed
  // accounts to learn from, get a small randomised budget so beliefs about them can be corrected ----
  const mainStratum = {} as Record<Segment, number>;
  for (const sg of SEGMENTS) mainStratum[sg] = 0;
  for (const a of asg.values()) if (a.pool === 'main' && a.inStratum) mainStratum[a.segment]++;
  const MIN_LEARN = 30;
  const explSegs = SEGMENTS.filter(
    (sg) => (plan.coverage[sg] !== 'human' || mainStratum[sg] < MIN_LEARN) && universe.some((c) => c.segment === sg),
  );
  const E = Math.floor(totalReps * apr * e);
  const perSeg = explSegs.length ? Math.floor(E / explSegs.length) : 0;
  for (const s of explSegs) {
    // Only accounts not already in a main-pool stratum are candidates (pre-treatment rule).
    const pool = universe.filter((c) => c.segment === s && !asg.get(c.id)?.inStratum).sort(cmp);
    const K = perSeg > 0 ? Math.min(pool.length, Math.ceil(perSeg / (1 - h))) : 0;
    const stratum = pool.slice(0, K);
    const hold = blockRandomise(stratum, h, B, `${salt}|explore|${s}`);
    let allocated = 0;
    stratum.forEach((c, i) => {
      const a = base(c, 'explore');
      a.rank = i;
      a.inStratum = true;
      a.arm = hold.has(c.id) ? 'H' : 'T';
      if (a.arm === 'T' && allocated < perSeg) {
        a.allocated = true;
        a.rep = 'Exploration (shared)';
        allocated++;
      }
      asg.set(c.id, a);
    });
  }

  // ---- everyone else ----
  for (const c of universe) {
    if (!asg.has(c.id)) asg.set(c.id, base(c, plan.coverage[c.segment] === 'none' ? 'none' : 'automated'));
  }

  const assignments = universe.map((c) => asg.get(c.id)!);

  // ---- summaries ----
  const coef = {} as Record<Segment, number>;
  const segments: SegmentSummary[] = SEGMENTS.map((s) => {
    const rows = assignments.filter((a) => a.segment === s);
    const alloc = rows.filter((a) => a.allocated);
    coef[s] = alloc.reduce((acc, a) => acc + a.ratio, 0) * factor;
    return {
      segment: s,
      coverage: plan.coverage[s],
      universe: rows.length,
      stratum: rows.filter((a) => a.inStratum).length,
      holdouts: rows.filter((a) => a.inStratum && a.arm === 'H').length,
      allocated: alloc.length,
      predIncrementalArr: alloc.reduce((acc, a) => acc + beliefs.segments[s].mean * a.ratio * beliefs.engageRate, 0),
    };
  });

  const allocatedRows = assignments.filter((a) => a.allocated);
  const gross = allocatedRows.reduce((acc, a) => acc + a.predValue, 0);
  const repCost = (totalReps * econ.repCostAnnual) / 4;
  const automated = assignments.filter((a) => a.pool === 'automated' || (a.pool === 'explore' && !a.allocated)).length;
  const automationCost = automated * econ.automationCostPerAccount;
  const net = gross - repCost - automationCost;

  // Uncertainty: contribution is linear in segment beliefs, so propagate belief draws directly.
  const rng = mulberry32(7);
  const draws: number[] = [];
  for (let d = 0; d < 1000; d++) {
    let g = 0;
    for (const s of SEGMENTS) g += (beliefs.segments[s].mean + beliefs.segments[s].sd * normal(rng)) * coef[s];
    draws.push(g - repCost - automationCost);
  }
  draws.sort((a, b) => a - b);

  const holdoutsWouldAllocate = assignments.filter((a) => a.inStratum && a.arm === 'H');
  const preById = new Map(universe.map((c) => [c.id, c.pre]));

  return {
    plan,
    assignments,
    byId: asg,
    regions,
    segments,
    coef,
    totals: {
      reps: totalReps,
      capacity: totalReps * apr,
      allocated: allocatedRows.length,
      automated,
      predIncrementalArr: segments.reduce((a, s) => a + s.predIncrementalArr, 0),
      grossContribution: gross,
      repCost,
      automationCost,
      netContribution: net,
      netP10: draws[100],
      netP90: draws[900],
      holdoutOpportunityCost: holdoutsWouldAllocate.reduce((acc, a) => acc + Math.max(0, a.predValue), 0),
      organicOnAllocated: allocatedRows.reduce((acc, a) => acc + (preById.get(a.id) ?? 0), 0),
    },
  };
}
