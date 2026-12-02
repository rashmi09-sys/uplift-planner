import YAML from 'yaml';
import { REGIONS, SEGMENTS, type Region, type Segment } from './world';

export type Coverage = 'human' | 'automated' | 'none';
export type Strategy = 'uplift_ranked' | 'spend_ranked' | 'automation_first';

export const STRATEGY_LABEL: Record<Strategy, string> = {
  uplift_ranked: 'Uplift-ranked coverage',
  spend_ranked: 'Spend-ranked coverage',
  automation_first: 'Automation-first',
};
export const STRATEGY_DESC: Record<Strategy, string> = {
  uplift_ranked: 'Humans go to segments whose expected incremental contribution beats rep cost; accounts ranked by predicted uplift.',
  spend_ranked: 'A conventional gross-revenue heuristic: cover the highest-spend segments, rank accounts by current ARR.',
  automation_first: 'Humans only for enterprise footprint; everything else gets automated assistance.',
};

/** HYPOTHETICAL commercial assumptions — editable, never Supabase figures. */
export interface Economics {
  grossMargin: number;
  repCostAnnual: number;
  accountsPerRep: number; // per quarter
  horizonMonths: number; // months of incremental ARR counted as contribution
  automationCostPerAccount: number; // per quarter
  rampFirstQuarter: number; // productivity of a new hire in their first quarter
}

export const DEFAULT_ECONOMICS: Economics = {
  grossMargin: 0.7,
  repCostAnnual: 200000,
  accountsPerRep: 50,
  horizonMonths: 12,
  automationCostPerAccount: 15,
  rampFirstQuarter: 0.5,
};

export interface SegmentBelief {
  mean: number; // belief about incremental ARR per ENGAGED account (effect of treatment, normalised to signal ratio 1)
  sd: number;
  measured: number; // number of quarters with a measurement
}
export interface Beliefs {
  segments: Record<Segment, SegmentBelief>;
  engageRate: number; // belief about P(engaged | allocated)
  quarter: number;
}

/** Quarter-1 starting beliefs. HYPOTHETICAL and deliberately imperfect, so the learning loop has something to correct. */
export const INITIAL_BELIEFS: Beliefs = {
  quarter: 1,
  engageRate: 0.75,
  segments: {
    enterprise_footprint: { mean: 6000, sd: 4000, measured: 0 },
    scaling_production: { mean: 2000, sd: 2500, measured: 0 },
    steady_high_spend: { mean: 2500, sd: 2500, measured: 0 },
    platform_claimed: { mean: 800, sd: 1500, measured: 0 },
    agent_prototype: { mean: 200, sd: 1000, measured: 0 },
  },
};

export interface Plan {
  version: string;
  quarter: number;
  strategy: Strategy;
  ranking: 'predicted_uplift' | 'current_arr';
  coverage: Record<Segment, Coverage>;
  reps: Record<Region, number>;
  accounts_per_rep: number;
  holdout: { rate: number; block_size: number; salt: string; withheld: 'proactive_outreach_only' };
  exploration_share: number;
  winsor_cap: number;
}

export const DEFAULT_REPS: Record<Region, number> = {
  'AMER-West': 3,
  'AMER-East': 3,
  'EMEA-DACH': 1,
  'EMEA-Other': 2,
  ANZ: 1,
  ASEAN: 1,
  Japan: 0,
};

/** Expected net value of staffing an account in the segment's top tier (fit ratio `ratio`). */
export function expectedNetPerAccount(b: Beliefs, seg: Segment, e: Economics, ratio = 1): number {
  const value = b.segments[seg].mean * ratio * b.engageRate * e.grossMargin * (e.horizonMonths / 12);
  return value - e.repCostAnnual / 4 / e.accountsPerRep;
}

export function coverageFor(strategy: Strategy, b: Beliefs, e: Economics, topRatio?: Record<Segment, number>): Record<Segment, Coverage> {
  const out = {} as Record<Segment, Coverage>;
  for (const s of SEGMENTS) {
    if (strategy === 'spend_ranked') {
      out[s] = s === 'enterprise_footprint' || s === 'steady_high_spend' || s === 'scaling_production' ? 'human' : 'automated';
    } else if (strategy === 'automation_first') {
      out[s] = s === 'enterprise_footprint' ? 'human' : 'automated';
    } else {
      out[s] = expectedNetPerAccount(b, s, e, topRatio?.[s] ?? 1) > 0 ? 'human' : 'automated';
    }
  }
  return out;
}

export function buildPlan(args: {
  strategy: Strategy;
  beliefs: Beliefs;
  economics: Economics;
  reps: Record<Region, number>;
  holdoutRate?: number;
  explorationShare?: number;
  topRatio?: Record<Segment, number>; // fit ratio of the staffable tier per segment (from the population)
}): Plan {
  const q = args.beliefs.quarter;
  return {
    version: `2027-Q${q}`,
    quarter: q,
    strategy: args.strategy,
    ranking: args.strategy === 'spend_ranked' ? 'current_arr' : 'predicted_uplift',
    coverage: coverageFor(args.strategy, args.beliefs, args.economics, args.topRatio),
    reps: { ...args.reps },
    accounts_per_rep: args.economics.accountsPerRep,
    holdout: { rate: args.holdoutRate ?? 0.2, block_size: 10, salt: `q${q}`, withheld: 'proactive_outreach_only' },
    exploration_share: args.explorationShare ?? 0.1,
    winsor_cap: 60000,
  };
}

export function planToYaml(p: Plan): string {
  return YAML.stringify(p, { lineWidth: 0 });
}

export class PlanError extends Error {}

export function parsePlan(text: string): Plan {
  let raw: any;
  try {
    raw = YAML.parse(text);
  } catch (e: any) {
    throw new PlanError(`YAML syntax: ${e.message.split('\n')[0]}`);
  }
  const errs: string[] = [];
  const num = (v: any, name: string, lo: number, hi: number) => {
    if (typeof v !== 'number' || Number.isNaN(v) || v < lo || v > hi) errs.push(`${name} must be a number in [${lo}, ${hi}]`);
  };
  if (!raw || typeof raw !== 'object') throw new PlanError('Plan must be a YAML map');
  if (typeof raw.version !== 'string') errs.push('version must be a string');
  num(raw.quarter, 'quarter', 1, 100);
  if (!['uplift_ranked', 'spend_ranked', 'automation_first'].includes(raw.strategy)) errs.push('strategy is unknown');
  if (!['predicted_uplift', 'current_arr'].includes(raw.ranking)) errs.push('ranking must be predicted_uplift or current_arr');
  for (const k of Object.keys(raw.coverage ?? {})) if (!SEGMENTS.includes(k as Segment)) errs.push(`coverage: unknown segment "${k}"`);
  for (const s of SEGMENTS) {
    const c = raw.coverage?.[s];
    if (!['human', 'automated', 'none'].includes(c)) errs.push(`coverage.${s} must be human | automated | none`);
  }
  for (const k of Object.keys(raw.reps ?? {})) if (!REGIONS.includes(k as Region)) errs.push(`reps: unknown region "${k}"`);
  for (const r of REGIONS) {
    const v = raw.reps?.[r];
    if (!Number.isInteger(v) || v < 0 || v > 50) errs.push(`reps.${r} must be an integer 0–50`);
  }
  num(raw.accounts_per_rep, 'accounts_per_rep', 1, 500);
  num(raw.holdout?.rate, 'holdout.rate', 0.05, 0.5);
  if (!Number.isInteger(raw.holdout?.block_size) || raw.holdout.block_size < 4 || raw.holdout.block_size > 100)
    errs.push('holdout.block_size must be an integer 4–100');
  if (typeof raw.holdout?.salt !== 'string' || !raw.holdout.salt) errs.push('holdout.salt must be a non-empty string');
  if (raw.holdout?.withheld !== 'proactive_outreach_only')
    errs.push('holdout.withheld must be proactive_outreach_only (support, product and pricing are never withheld)');
  num(raw.exploration_share, 'exploration_share', 0, 0.5);
  num(raw.winsor_cap, 'winsor_cap', 1000, 10_000_000);
  if (errs.length) throw new PlanError(errs.join('\n'));
  return raw as Plan;
}
