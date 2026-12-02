import React from 'react';
import * as E from '../engine';
import type { Actions } from '../App';
import { quarterUniverse, scenarioInput, type AppState } from '../state';
import { Button, money, pct, int, signed, Tag, V } from '../ui/kit';
import { useComputed } from '../ui/useComputed';

export function segmentDecisions(s: AppState) {
  // Decisions are about the accounts a plan would actually staff: each segment's top tier by fit.
  const be = E.breakEvenMu(s.beliefs.engageRate, s.econ);
  const tr = E.topTierRatio(quarterUniverse(s.beliefs.quarter));
  return E.SEGMENTS.map((seg) => {
    const b = s.beliefs.segments[seg];
    const mean = b.mean * tr[seg];
    return { seg, b, mean, d: E.decision(mean, b.sd * tr[seg], be), be };
  });
}

const STEPS = [
  { key: 'scenario', label: 'Scenario', route: 'scenario' },
  { key: 'planned', label: 'Plan', route: 'plan' },
  { key: 'approved', label: 'Approve', route: 'plan' },
  { key: 'measured', label: 'Measure', route: 'measure' },
  { key: 'learned', label: 'Learn', route: 'learn' },
] as const;

export function LoopStrip({ s, act }: { s: AppState; act: Actions }) {
  const doneCount = { scenario: 0, planned: 2, approved: 3, measured: 4 }[s.stage];
  const next =
    s.stage === 'scenario' ? { label: 'Build a scenario and draft the plan', r: 'scenario' as const }
    : s.stage === 'planned' ? { label: 'Review and approve the plan', r: 'plan' as const }
    : s.stage === 'approved' ? { label: 'Close the quarter and measure', r: 'measure' as const }
    : { label: `Learn and start Q${s.beliefs.quarter + 1}`, r: 'learn' as const };
  return (
    <div className="loop">
      <ol>
        {STEPS.map((st, i) => {
          const shownState = i < doneCount ? 'done' : i === doneCount ? 'current' : 'todo';
          return (
            <li key={st.key} className={`loop-${shownState}`}>
              <button className="linkbtn" onClick={() => act.go(st.route)}>{st.label}</button>
            </li>
          );
        })}
      </ol>
      <Button kind="primary" onClick={() => act.go(next.r)}>{next.label} →</Button>
    </div>
  );
}

export function Brief({ s, act }: { s: AppState; act: Actions }) {
  const inp = scenarioInput(s);
  const key = JSON.stringify([s.beliefs, s.econ, s.mult, s.reps, s.strategy, s.holdoutRate, s.explorationShare]);
  const { data: a, busy } = useComputed(() => {
    const base = E.runScenario(inp);
    const hires = E.marginalHires(inp, base);
    const spend = E.runScenario({ ...inp, strategy: 'spend_ranked' });
    const aiInp = { ...inp, mult: { ...inp.mult, ai: inp.mult.ai * 2 } };
    const ai2 = E.runScenario(aiInp);
    const futInp = { ...inp, mult: { ...inp.mult, platform: inp.mult.platform * 2, citizen: inp.mult.citizen * 2, newProductUplift: inp.mult.newProductUplift + 0.2 } };
    const fut = E.runScenario(futInp);
    const futHire = E.marginalHires(futInp, fut)[0];
    return { base, hires, spend, ai2, fut, futHire };
  }, key);

  const decisions = segmentDecisions(s);
  const human = decisions.filter((d) => d.d === 'human');
  const auto = decisions.filter((d) => d.d === 'automate');
  const expected = decisions.filter((d) => d.mean > d.be);
  const notExpected = decisions.filter((d) => d.mean <= d.be);
  const measuredAny = s.history.some((h) => h.beliefsAfter);
  const lastLearned = [...s.history].reverse().find((h) => h.beliefsAfter);
  const organicShare = (c: E.Compiled) => c.totals.organicOnAllocated / (c.totals.organicOnAllocated + c.totals.predIncrementalArr);
  const demand = (c: E.Compiled) => c.regions.reduce((x, r) => x + r.positiveEv, 0);
  const basis = measuredAny ? 'synthetic' : 'hypothetical';

  const list = (xs: typeof decisions) => xs.map((d) => E.SEGMENT_LABEL[d.seg]).join(', ') || 'none';

  let biggest: { seg: E.Segment; from: number; to: number; sd: number } | null = null;
  if (lastLearned?.beliefsAfter) {
    for (const seg of E.SEGMENTS) {
      const from = lastLearned.beliefsBefore.segments[seg].mean;
      const to = lastLearned.beliefsAfter.segments[seg].mean;
      if (!biggest || Math.abs(to - from) > Math.abs(biggest.to - biggest.from)) biggest = { seg, from, to, sd: lastLearned.beliefsAfter.segments[seg].sd };
    }
  }

  const top = a?.hires[0];

  return (
    <div className="page">
      <div className="page-head">
        <h1>Where should the next hour of GTM capacity go?</h1>
        <p className="lede">
          Supabase already compensates product-led sales on <em>incremental</em> uplift over a control group <a className="ref" href="#method">[P1]</a>.
          This concept carries the same idea into planning. Territories, coverage, targets and hiring are decided by expected incremental contribution
          after cost. Every plan is randomised, so each quarter's results improve the next quarter's plan.
        </p>
      </div>

      <LoopStrip s={s} act={act} />

      <section className="section">
        <div className="section-head">
          <h2>Decisions for 2027-Q{s.beliefs.quarter}</h2>
          <div className="section-aside">{busy ? <span className="muted">Recomputing…</span> : <span className="muted">Hover any figure to see how it was computed</span>}</div>
        </div>
        <table className="tbl decisions">
          <thead>
            <tr><th style={{ width: '28%' }}>Strategic question</th><th>Current answer</th><th style={{ width: 120 }}>Basis</th><th style={{ width: 80 }} /></tr>
          </thead>
          <tbody>
            <tr>
              <td>Where should we hire the next salesperson?</td>
              <td>
                {top ? (
                  <>
                    <strong>{top.region}</strong>, adding{' '}
                    <V strong p="hypothetical" how={`Steady-state quarterly net contribution of one extra rep in ${top.region}: Σ over newly allocated accounts of (uplift belief × fit ratio × engagement ${pct(s.beliefs.engageRate)} × margin ${pct(s.econ.grossMargin)} × ${s.econ.horizonMonths}/12) − rep cost ${money(s.econ.repCostAnnual)}/4. Interval from 1,000 draws of segment beliefs.`}>
                      {signed(top.steadyState.p50)}
                    </V>{' '}
                    net per quarter after ramp (80% interval {money(top.steadyState.p10)} to {money(top.steadyState.p90)}). First quarter at {pct(s.econ.rampFirstQuarter)} ramp: {signed(top.firstQuarter.p50)}.
                    {' '}Runner-up: {a!.hires[1].region} ({signed(a!.hires[1].steadyState.p50)}). <span className="muted">Regional demand is synthetic, so this shows the method rather than a recommendation.</span>
                  </>
                ) : '…'}
              </td>
              <td><Tag p="hypothetical" /> <Tag p="synthetic" /></td>
              <td><button className="linkbtn" onClick={() => act.go('scenario')}>Open →</button></td>
            </tr>
            <tr>
              <td>Which customers genuinely benefit from human help?</td>
              <td>
                Expected to pay back a rep: <strong>{list(expected)}</strong>. Confirmed by evidence (90% interval for the top-decile accounts above the break-even effect of{' '}
                <V p="hypothetical" how={`Break-even uplift per engaged account = rep cost per account (${money(s.econ.repCostAnnual)}/4/${s.econ.accountsPerRep}) ÷ (engagement ${pct(s.beliefs.engageRate)} × margin ${pct(s.econ.grossMargin)} × ${s.econ.horizonMonths}/12)`}>
                  {money(decisions[0].be)}
                </V> per engaged account): <strong>{human.length ? list(human) : 'none yet'}</strong>.
                {!measuredAny && ' These are starting beliefs; the first randomised quarter tests them.'}
              </td>
              <td><Tag p={basis} /></td>
              <td><button className="linkbtn" onClick={() => act.go(measuredAny ? 'learn' : 'scenario')}>Open →</button></td>
            </tr>
            <tr>
              <td>Which segments should get automated assistance instead?</td>
              <td>
                Expected not to pay back a rep: <strong>{list(notExpected)}</strong>. Confirmed: <strong>{auto.length ? list(auto) : 'none yet'}</strong>.
                {' '}Segments without human coverage keep a randomised exploration budget ({pct(s.explorationShare)} of capacity), so a wrong belief gets corrected rather than locked in.
              </td>
              <td><Tag p={basis} /></td>
              <td><button className="linkbtn" onClick={() => act.go('scenario')}>Open →</button></td>
            </tr>
            <tr>
              <td>Where might we spend effort on revenue that would arrive anyway?</td>
              <td>
                {a ? (
                  <>
                    Under a spend-ranked heuristic,{' '}
                    <V strong p="hypothetical" how="Forecast organic change (prior-period ARR change of covered accounts) ÷ (organic + predicted incremental), for accounts a rep would cover.">
                      {pct(organicShare(a.spend))}
                    </V>{' '}
                    of the forecast ARR growth on rep-covered accounts is organic. Under the current plan it is {pct(organicShare(a.base))}.
                    {' '}Expected net contribution: {money(a.spend.totals.netContribution)} vs {money(a.base.totals.netContribution)} per quarter.
                  </>
                ) : '…'}
              </td>
              <td><Tag p="hypothetical" /> <Tag p="synthetic" /></td>
              <td><button className="linkbtn" onClick={() => act.go('scenario')}>Open →</button></td>
            </tr>
            <tr>
              <td>What if AI-created databases double?</td>
              <td>
                {a ? (
                  <>
                    Automated volume rises by{' '}
                    <V p="hypothetical" how="Accounts handled by automation per quarter, scenario vs current assumptions.">{int(a.ai2.totals.automated - a.base.totals.automated)}</V>{' '}
                    accounts a quarter. Human-worthy demand moves from {int(demand(a.base))} to {int(demand(a.ai2))} accounts against capacity of {int(a.base.totals.capacity)}.
                    {' '}Net contribution changes by {signed(a.ai2.totals.netContribution - a.base.totals.netContribution)}. The value hinges on how many agent projects become production workloads (assumed {pct(s.mult.aiToProduction, 1)}).
                    The public context is that ~70% of new Supabase databases are already agent-created <a className="ref" href="#method">[P2]</a>.
                  </>
                ) : '…'}
              </td>
              <td><Tag p="hypothetical" /> <Tag p="public" /></td>
              <td><button className="linkbtn" onClick={() => { act.set({ mult: { ...s.mult, ai: s.mult.ai * 2 } }); act.go('scenario'); }}>Try →</button></td>
            </tr>
            <tr>
              <td>How should planning adapt as platforms, citizen builders and new products grow?</td>
              <td>
                {a ? (
                  <>
                    If platform projects and enterprise citizen-builder footprints both double and new products lift uplift by 20%, net contribution changes by{' '}
                    <V strong p="hypothetical" how="Scenario net contribution minus current net contribution, plan re-optimised under the scenario.">{signed(a.fut.totals.netContribution - a.base.totals.netContribution)}</V>{' '}
                    per quarter. Human-worthy demand rises to {int(demand(a.fut))} accounts against capacity of {int(a.fut.totals.capacity)}. The best next hire becomes <strong>{a.futHire.region}</strong>.
                  </>
                ) : '…'}
              </td>
              <td><Tag p="hypothetical" /></td>
              <td><button className="linkbtn" onClick={() => { act.set({ mult: { ...s.mult, platform: s.mult.platform * 2, citizen: s.mult.citizen * 2, newProductUplift: s.mult.newProductUplift + 0.2 } }); act.go('scenario'); }}>Try →</button></td>
            </tr>
            <tr>
              <td>How does each quarter improve the next plan?</td>
              <td>
                {biggest && lastLearned ? (
                  <>
                    Q{lastLearned.quarter}'s randomised holdouts moved the belief about <strong>{E.SEGMENT_LABEL[biggest.seg]}</strong> from {money(biggest.from)} to{' '}
                    <V strong p="synthetic" how="Normal–normal update: posterior mean = precision-weighted average of prior and measured CACE (normalised to fit ratio 1).">{money(biggest.to)}</V>{' '}
                    per engaged account (±{money(E.Z90 * biggest.sd)}). The next plan reallocates capacity to match.
                  </>
                ) : (
                  <>No quarter has been measured yet. Approve a plan, close the quarter and the measured effects become next quarter's beliefs.</>
                )}
              </td>
              <td><Tag p="synthetic" /></td>
              <td><button className="linkbtn" onClick={() => act.go('learn')}>Open →</button></td>
            </tr>
          </tbody>
        </table>
      </section>

      <p className="footnote">
        <strong>What is real here.</strong> The engine is real: the plan compiler, deterministic randomisation, capacity allocation, estimators, Bayesian updating and the scenario model.
        The customer population and outcomes are <strong>synthetic</strong>, generated with known ground truth so the estimators can be checked. Economics and futures are <strong>hypothetical</strong> and editable.
        No Supabase internal metric is used or implied. Public facts are cited in Method & evidence.
      </p>
    </div>
  );
}
