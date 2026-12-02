// SYNTHETIC outcome simulation. This is the only code that reads hidden ground truth (_tau, _organic).
// In production this module is replaced by actual quarter-end revenue from billing.

import { lognormalMean1, mulberry32, normal } from './rng';
import type { Assignment } from './compile';
import type { Company, WorldConfig } from './world';

export interface Outcome {
  id: string;
  y: number; // observed 2-quarter ARR change
  touched: boolean; // received human engagement (proactive or inbound)
}

export function simulateQuarter(
  universe: Company[],
  byId: Map<string, Assignment>,
  world: WorldConfig,
  seed: number,
): Outcome[] {
  const rng = mulberry32(seed);
  return universe.map((c) => {
    const a = byId.get(c.id)!;
    let p: number;
    if (a.allocated) p = world.engageRate;
    else if (a.inStratum && a.arm === 'H') p = world.inboundStratumHoldout;
    else p = world.inboundOther;
    const touched = rng() < p;
    const segOrganic = world.segments[c.segment].organic;
    let y = c._organic + world.outcomeNoise * segOrganic * normal(rng) + (touched ? c._tau : 0);
    if (rng() < 0.01) y += c._organic * 5 * lognormalMean1(rng, 1.0); // rare large expansions (heavy tail)
    return { id: c.id, y, touched };
  });
}
