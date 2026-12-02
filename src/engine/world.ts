// SYNTHETIC WORLD.
// None of these numbers describe Supabase. They define a simulated population of
// trigger-qualified companies with KNOWN ground-truth uplift, so the engine's
// estimators can be checked against truth. Real Supabase data would replace this
// through the integration contract (see README).

import { lognormalMean1, mulberry32, pickWeighted } from './rng';

export const SEGMENTS = [
  'enterprise_footprint',
  'scaling_production',
  'steady_high_spend',
  'platform_claimed',
  'agent_prototype',
] as const;
export type Segment = (typeof SEGMENTS)[number];

export const SEGMENT_LABEL: Record<Segment, string> = {
  enterprise_footprint: 'Enterprise footprint',
  scaling_production: 'Scaling production',
  steady_high_spend: 'Steady high spend',
  platform_claimed: 'Platform-claimed',
  agent_prototype: 'Agent prototype',
};

export const SEGMENT_DEF: Record<Segment, string> = {
  enterprise_footprint: 'Company with 5+ orgs or teams (citizen builders, per-team projects)',
  scaling_production: 'Production workload, fast disk/connection growth, no HA/PITR yet',
  steady_high_spend: 'High, stable spend; mature workload',
  platform_claimed: 'Project created by an AI app builder, then claimed into a user org',
  agent_prototype: 'Created via MCP/CLI by a coding agent, < 30 days old',
};

export const REGIONS = ['AMER-West', 'AMER-East', 'EMEA-DACH', 'EMEA-Other', 'ANZ', 'ASEAN', 'Japan'] as const;
export type Region = (typeof REGIONS)[number];

export interface SegmentTruth {
  count: number; // companies per quarter in the trigger-qualified population
  baseArr: number; // mean current ARR ($)
  organic: number; // mean 2-quarter ARR change with NO human engagement ($)
  tau: number; // mean TRUE incremental ARR change from human engagement ($), hidden from the engine
}

export interface WorldConfig {
  segments: Record<Segment, SegmentTruth>;
  regionWeights: Record<Region, number>;
  fitSigma: number; // heterogeneity of true uplift within a segment
  signalNoise: number; // noise between true fit and the observable fit signal
  sizeSigma: number;
  outcomeNoise: number; // residual noise as a multiple of segment organic mean
  engageRate: number; // P(engaged | allocated to a rep)
  inboundStratumHoldout: number; // P(human help | holdout, inside stratum) — inbound requests are always served
  inboundOther: number; // P(human help | not allocated, outside stratum)
}

export const DEFAULT_WORLD: WorldConfig = {
  segments: {
    enterprise_footprint: { count: 600, baseArr: 30000, organic: 6000, tau: 9000 },
    scaling_production: { count: 3000, baseArr: 6000, organic: 2500, tau: 3200 },
    steady_high_spend: { count: 2400, baseArr: 12000, organic: 3500, tau: 250 },
    platform_claimed: { count: 2500, baseArr: 1500, organic: 400, tau: 500 },
    agent_prototype: { count: 3500, baseArr: 300, organic: 120, tau: -60 },
  },
  regionWeights: {
    'AMER-West': 0.2,
    'AMER-East': 0.2,
    'EMEA-DACH': 0.1,
    'EMEA-Other': 0.18,
    ANZ: 0.08,
    ASEAN: 0.14,
    Japan: 0.1,
  },
  fitSigma: 0.6,
  signalNoise: 0.5,
  sizeSigma: 0.7,
  outcomeNoise: 0.6,
  engageRate: 0.8,
  inboundStratumHoldout: 0.04,
  inboundOther: 0.02,
};

export interface Company {
  id: string;
  segment: Segment;
  region: Region;
  baseArr: number; // observable
  signal: number; // observable fit signal (mean ~1)
  pre: number; // observable prior-period ARR change (covariate)
  // Hidden ground truth (synthetic only; never read by planning or estimation code):
  _fit: number;
  _tau: number;
  _organic: number;
}

export function generateUniverse(world: WorldConfig, seed: number): Company[] {
  const rng = mulberry32(seed);
  const regions = REGIONS as readonly Region[];
  const weights = regions.map((r) => world.regionWeights[r]);
  const out: Company[] = [];
  // E[sqrt(fit)] for log-normal fit with mean 1, so each segment's organic mean is preserved.
  const ORGANIC_FIT_NORM = Math.exp(-(world.fitSigma ** 2) / 8);
  let n = 0;
  for (const seg of SEGMENTS) {
    const t = world.segments[seg];
    for (let i = 0; i < t.count; i++) {
      n++;
      const fit = lognormalMean1(rng, world.fitSigma);
      const size = lognormalMean1(rng, world.sizeSigma);
      // Fast-growing workloads are both easier to help AND grow more on their own (confounding by design).
      const organic = t.organic * size * Math.sqrt(fit) * lognormalMean1(rng, 0.4) / ORGANIC_FIT_NORM;
      out.push({
        id: `syn-${String(n).padStart(5, '0')}`,
        segment: seg,
        region: pickWeighted(rng, regions, weights),
        baseArr: Math.round(t.baseArr * size),
        signal: fit * lognormalMean1(rng, world.signalNoise),
        pre: organic * lognormalMean1(rng, 0.35),
        _fit: fit,
        _tau: t.tau * fit,
        _organic: organic,
      });
    }
  }
  return out;
}

/** Scale segment volumes for scenario planning (hypothetical futures). */
export function scaleWorld(
  world: WorldConfig,
  m: { ai: number; platform: number; citizen: number; aiToProduction: number },
): WorldConfig {
  const s = world.segments;
  const extraAgent = s.agent_prototype.count * (m.ai - 1);
  return {
    ...world,
    segments: {
      ...s,
      agent_prototype: { ...s.agent_prototype, count: Math.round(s.agent_prototype.count * m.ai) },
      scaling_production: {
        ...s.scaling_production,
        count: Math.max(0, Math.round(s.scaling_production.count + extraAgent * m.aiToProduction)),
      },
      platform_claimed: { ...s.platform_claimed, count: Math.round(s.platform_claimed.count * m.platform) },
      enterprise_footprint: {
        ...s.enterprise_footprint,
        count: Math.round(s.enterprise_footprint.count * m.citizen),
      },
    },
  };
}
