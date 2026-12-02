import { describe, expect, test } from 'vitest';
import * as E from '../src/engine/index';
import { calibrate } from '../src/engine/calibration';

const W = E.DEFAULT_WORLD;
const econ = E.DEFAULT_ECONOMICS;
const b0 = E.INITIAL_BELIEFS;
const plan0 = () => E.buildPlan({ strategy: 'uplift_ranked', beliefs: b0, economics: econ, reps: E.DEFAULT_REPS });
const u = E.generateUniverse(W, 1);

describe('randomised design', () => {
  const c = E.compilePlan(plan0(), u, b0, econ);

  test('every company is assigned exactly once', () => {
    expect(c.assignments.length).toBe(u.length);
    expect(new Set(c.assignments.map((a) => a.id)).size).toBe(u.length);
  });

  test('compilation is deterministic', () => {
    const c2 = E.compilePlan(plan0(), u, b0, econ);
    expect(JSON.stringify(c2.assignments)).toBe(JSON.stringify(c.assignments));
  });

  test('capacity is never exceeded and holdouts are never allocated', () => {
    for (const r of c.regions) expect(r.allocated).toBeLessThanOrEqual(r.capacity);
    expect(c.assignments.filter((a) => a.allocated && a.arm === 'H').length).toBe(0);
    expect(c.assignments.filter((a) => a.allocated && !a.inStratum).length).toBe(0);
  });

  test('stratum is fixed before randomisation: same stratum under any salt', () => {
    const p2 = plan0();
    p2.holdout.salt = 'a-different-salt';
    const c2 = E.compilePlan(p2, u, b0, econ);
    const s1 = c.assignments.filter((a) => a.inStratum).map((a) => a.id).sort();
    const s2 = c2.assignments.filter((a) => a.inStratum).map((a) => a.id).sort();
    expect(s2).toEqual(s1);
    const h1 = c.assignments.filter((a) => a.arm === 'H' && a.inStratum).map((a) => a.id).sort();
    const h2 = c2.assignments.filter((a) => a.arm === 'H' && a.inStratum).map((a) => a.id).sort();
    expect(h2).not.toEqual(h1);
  });

  test('stratum size = min(pool, ceil(capacity / (1 - h)))', () => {
    const p = plan0();
    for (const r of c.regions) expect(r.stratum).toBe(Math.min(r.eligible, Math.ceil(r.capacity / (1 - p.holdout.rate))));
  });

  test('exact holdout share in every full block', () => {
    const p = plan0();
    for (const reg of E.REGIONS) {
      const strat = c.assignments.filter((a) => a.pool === 'main' && a.region === reg && a.inStratum).sort((x, y) => x.rank - y.rank);
      for (let i = 0; i + p.holdout.block_size <= strat.length; i += p.holdout.block_size) {
        const blk = strat.slice(i, i + p.holdout.block_size);
        expect(blk.filter((a) => a.arm === 'H').length).toBe(Math.round(p.holdout.rate * p.holdout.block_size));
      }
    }
  });

  test('uplift ranking only staffs accounts whose predicted value beats rep cost per account', () => {
    const cost = econ.repCostAnnual / 4 / econ.accountsPerRep;
    for (const a of c.assignments.filter((x) => x.pool === 'main')) expect(a.predValue).toBeGreaterThan(cost);
  });

  test('net contribution accounting identity', () => {
    const t = c.totals;
    expect(t.netContribution).toBeCloseTo(t.grossContribution - t.repCost - t.automationCost, 6);
    expect(t.netP10).toBeLessThan(t.netContribution);
    expect(t.netP90).toBeGreaterThan(t.netContribution);
  });
});

describe('plan-as-code', () => {
  test('YAML round-trips', () => {
    const p = plan0();
    expect(E.parsePlan(E.planToYaml(p))).toEqual(p);
  });
  test('rejects unknown segments, bad rates and any holdout that withholds more than proactive outreach', () => {
    const y = E.planToYaml(plan0())
      .replace('rate: 0.2', 'rate: 0.9')
      .replace('withheld: proactive_outreach_only', 'withheld: support');
    expect(() => E.parsePlan(y)).toThrow(/holdout.rate[\s\S]*withheld/);
    const y2 = E.planToYaml(plan0()).replace('agent_prototype: automated', 'agent_prototype: automated\n  bogus_segment: human');
    expect(() => E.parsePlan(y2)).toThrow(/unknown segment/);
  });
});

describe('estimation against synthetic truth', () => {
  const cal = calibrate({ world: W, beliefs: b0, econ, reps: E.DEFAULT_REPS, strategy: 'uplift_ranked', runs: 150 });
  for (const s of ['enterprise_footprint', 'scaling_production', 'steady_high_spend'] as const) {
    // The truth here is the in-sample complier effect; Neyman-style standard errors are known to be
    // conservative for that estimand, so coverage at or somewhat above 90% is the expected behaviour.
    test(`${s}: 90% intervals cover the truth at least ~90% of the time (and are not uselessly wide)`, () => {
      const r = cal.bySegment[s];
      expect(r.measuredRuns).toBe(150);
      expect(r.coverage90).toBeGreaterThan(0.84);
      expect(r.coverage90).toBeLessThan(0.995);
    });
    test(`${s}: no material bias (|mean bias| < 35% of one standard error)`, () => {
      const r = cal.bySegment[s];
      expect(Math.abs(r.meanBias)).toBeLessThan(0.35 * r.meanSe);
    });
    test(`${s}: placebo on overflow rejects at roughly the nominal 10% rate`, () => {
      expect(cal.bySegment[s].placeboRejectRate).toBeLessThan(0.2);
    });
  }
  test('naive allocated-vs-rest comparison overstates the effect where organic growth correlates with rank', () => {
    const r = cal.bySegment.steady_high_spend;
    expect(r.naiveBiasVsRest).toBeGreaterThan(1000);
    expect(r.naiveBiasVsRest).toBeGreaterThan(5 * Math.abs(r.meanBias));
  });
});

describe('learning loop', () => {
  test('measured segments tighten; unmeasured keep their prior; quarter advances', () => {
    const p = plan0();
    p.exploration_share = 0; // nothing measured outside human-covered segments
    const c = E.compilePlan(p, u, b0, econ);
    const o = E.simulateQuarter(u, c.byId, W, 9);
    const est = E.estimateQuarter(c, o, u, b0);
    const b1 = E.updateBeliefs(b0, est, E.engagementRate(c, o));
    expect(b1.quarter).toBe(2);
    for (const s of E.SEGMENTS) {
      if (p.coverage[s] === 'human') expect(b1.segments[s].sd).toBeLessThan(b0.segments[s].sd);
      else expect(b1.segments[s]).toEqual(b0.segments[s]);
    }
  });
  test('simulation is reproducible from its seed', () => {
    const c = E.compilePlan(plan0(), u, b0, econ);
    expect(E.simulateQuarter(u, c.byId, W, 3)).toEqual(E.simulateQuarter(u, c.byId, W, 3));
  });
});

describe('scenario engine', () => {
  const inp: E.ScenarioInput = {
    world: W, mult: E.BASE_MULTIPLIERS, econ, beliefs: b0, reps: E.DEFAULT_REPS,
    strategy: 'uplift_ranked', holdoutRate: 0.2, explorationShare: 0.1, seed: 42,
  };
  test('forecasts never read synthetic ground truth', () => {
    const tampered = JSON.parse(JSON.stringify(W)) as E.WorldConfig;
    for (const s of E.SEGMENTS) tampered.segments[s].tau *= -10;
    const a = E.runScenario(inp).totals;
    const b = E.runScenario({ ...inp, world: tampered }).totals;
    expect(b).toEqual(a);
  });
  test('an added rep never reduces allocated accounts; options are ranked', () => {
    const hires = E.marginalHires(inp);
    for (const h of hires) expect(h.addedAccounts).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < hires.length; i++) expect(hires[i - 1].steadyState.p50).toBeGreaterThanOrEqual(hires[i].steadyState.p50);
  });
  test('doubling AI-created projects adds automated volume', () => {
    const a = E.runScenario(inp).totals;
    const b = E.runScenario({ ...inp, mult: { ...inp.mult, ai: 2 } }).totals;
    expect(b.automated).toBeGreaterThan(a.automated);
  });
  test('decision rule uses the interval against break-even', () => {
    const be = E.breakEvenMu(0.8, econ);
    expect(E.decision(be * 3, be * 0.5, be)).toBe('human');
    expect(E.decision(be * 0.1, be * 0.2, be)).toBe('automate');
    expect(E.decision(be, be, be)).toBe('undecided');
  });
});

test('sha256 matches a known vector', () => {
  expect(E.sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
