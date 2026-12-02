import React, { useState } from 'react';
import * as E from '../engine';
import { calibrate, type CalibrationResult } from '../engine/calibration';
import type { Actions } from '../App';
import type { AppState } from '../state';
import { Button, Calc, Empty, int, money, pct, RangeBar, Section, Tag, V } from '../ui/kit';

export function MeasurePage({ s, act }: { s: AppState; act: Actions }) {
  const q = s.beliefs.quarter;
  const rec = s.history.find((h) => h.quarter === q);
  const [cal, setCal] = useState<CalibrationResult | null>(null);
  const [calBusy, setCalBusy] = useState(false);

  if (s.stage === 'scenario' || s.stage === 'planned' || !rec) {
    return (
      <div className="page">
        <div className="page-head"><h1>Measure</h1></div>
        <Empty>
          <p>There is nothing to measure until a plan for 2027-Q{q} is approved.</p>
          <Button kind="primary" onClick={() => act.go('plan')}>Go to plan</Button>
        </Empty>
      </div>
    );
  }

  if (s.stage === 'approved') {
    return (
      <div className="page">
        <div className="page-head"><h1>Measure</h1><p className="lede">Plan <span className="mono">{rec.version}</span> is approved (sha256 <span className="mono">{rec.sha.slice(0, 12)}</span>).</p></div>
        <Empty>
          <p>
            Closing the quarter simulates two quarters of revenue outcomes for every account. The simulation uses the synthetic world's hidden ground truth and a seed derived from the plan hash.
            In production this step is replaced by billing data at quarter end.
          </p>
          <Button kind="primary" onClick={() => act.closeQuarter()}>Close Q{q} and measure <Tag p="synthetic" /></Button>
        </Empty>
      </div>
    );
  }

  const est = rec.estimates!.filter((e) => e.measured);
  const be = E.breakEvenMu(rec.beliefsBefore.engageRate, s.econ);
  const lo = Math.min(0, ...est.map((e) => e.cace - E.Z90 * e.caceSe), ...est.map((e) => e.truth?.cace ?? 0));
  const hi = Math.max(be * 1.2, ...est.map((e) => e.cace + E.Z90 * e.caceSe), ...est.map((e) => e.truth?.cace ?? 0));

  const runCal = () => {
    setCalBusy(true);
    setTimeout(() => {
      const plan = E.parsePlan(rec.planYaml);
      setCal(calibrate({ world: E.DEFAULT_WORLD, beliefs: rec.beliefsBefore, econ: s.econ, reps: plan.reps, strategy: plan.strategy, runs: 60, plan }));
      setCalBusy(false);
    }, 30);
  };

  return (
    <div className="page page-wide">
      <div className="page-head row">
        <div>
          <h1>Measure <span className="mono muted">{rec.version}</span></h1>
          <p className="lede">
            Effects are estimated only from randomised comparisons inside the pre-registered stratum. Every figure is on <strong>synthetic</strong> outcomes,
            so the true effect is known and shown alongside for checking. With real data, that column disappears.
          </p>
        </div>
        <Button kind="primary" onClick={() => act.go('learn')}>Update beliefs →</Button>
      </div>

      <Section title="Effect of human engagement, by segment" aside={<Tag p="synthetic" />}>
        <table className="tbl">
          <thead>
            <tr>
              <th>Segment</th><th className="num">Rep-assigned / holdout</th><th className="num">Engaged (assigned / holdout)</th>
              <th className="num">ITT</th><th className="num">Per engaged account (CACE)</th><th>90% interval · <span className="legend-mk">| break-even</span> · <span className="legend-truth">◆ truth</span></th>
              <th className="num">True effect</th><th>Decision</th><th className="num">Placebo</th>
            </tr>
          </thead>
          <tbody>
            {rec.estimates!.map((e) => {
              if (!e.measured) return (
                <tr key={e.segment}><td>{E.SEGMENT_LABEL[e.segment]}</td><td colSpan={8} className="muted">Not measured this quarter (no randomised stratum). Belief unchanged.</td></tr>
              );
              const d = E.decision(e.cace, e.caceSe, be);
              return (
                <tr key={e.segment}>
                  <td>{E.SEGMENT_LABEL[e.segment]}{!e.powered && <div className="sub">wide interval: more data needed</div>}</td>
                  <td className="num">{int(e.nT)} / {int(e.nH)}</td>
                  <td className="num">{pct(e.pT)} / {pct(e.pH)}</td>
                  <td className="num"><V how={`Intention-to-treat: mean CUPED-adjusted, winsorised 2-quarter ARR change, assigned minus holdout. ±${money(E.Z90 * e.ittSe)} (90%)`}>{money(e.itt)}</V></td>
                  <td className="num"><V strong how={`Wald estimator: ITT ${money(e.itt)} ÷ (engaged ${pct(e.pT)} − ${pct(e.pH)}). SE ${money(e.caceSe)} (delta method). Normalised per unit fit ratio for beliefs: ${money(e.mu)} ÷ ratio ${e.ratioMean.toFixed(2)}`}>{money(e.cace)}</V></td>
                  <td>
                    <span className="ci-wrap">
                      <RangeBar lo={e.cace - E.Z90 * e.caceSe} mid={e.cace} hi={e.cace + E.Z90 * e.caceSe} min={lo} max={hi} marker={be} width={200} />
                      {e.truth && <span className="truth-mk" style={{ left: `${((e.truth.cace - lo) / (hi - lo)) * 200}px` }} title={`Synthetic truth: ${money(e.truth.cace)}`}>◆</span>}
                    </span>
                  </td>
                  <td className="num muted"><V p="synthetic" how="Mean true uplift across the stratum (compliance is independent of uplift in the simulator, so this is the complier effect)">{e.truth ? money(e.truth.cace) : '—'}</V></td>
                  <td><span className={`cov cov-${d === 'human' ? 'human' : d === 'automate' ? 'automated' : 'none'}`}>{d === 'human' ? 'human pays' : d === 'automate' ? 'automate' : 'undecided'}</span></td>
                  <td className="num">{e.placebo ? <V how={`Overflow accounts (both arms automated): difference ${money(e.placebo.est)} ± ${money(E.Z90 * e.placebo.se)}. Should be ~0; a 90% check misses about 1 time in 10 by chance.`}>{Math.abs(e.placebo.est) <= E.Z90 * e.placebo.se ? 'pass' : 'outside 90%'}</V> : <span className="muted">n/a</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="note">
          Intervals are per engaged account among the accounts this plan actually staffed. Break-even is {money(be)}: below it, a rep costs more than the contribution they create.
          Beliefs are stored normalised to fit ratio 1 (÷ the stratum's mean ratio) so they transfer to other accounts. Engagement among rep-assigned accounts was{' '}
          <V how="Engaged ÷ allocated">{pct(rec.engage!.rate)}</V> (n = {int(rec.engage!.n)}).
        </p>
        <Calc label="Estimands and estimators">
          <p><strong>ITT</strong> is the effect of being assigned to human coverage. It includes assigned accounts that never engaged and holdout accounts that asked for help inbound (always served).</p>
          <p><strong>CACE</strong> (complier average causal effect) is the effect of actual engagement for accounts whose engagement depends on assignment. Wald estimator: ITT ÷ (engagement rate assigned − holdout). The standard error uses the delta method.</p>
          <p>Variance reduction uses CUPED with the prior-period ARR change, which is a pre-treatment covariate. Outcomes are winsorised at {money(E.parsePlan(rec.planYaml).winsor_cap)}, a cap fixed in the plan before outcomes exist.</p>
          <p>Neyman-style standard errors are conservative for the in-sample effect, so 90% intervals should cover the truth at least 90% of the time. Use "Validate estimators" below to check.</p>
        </Calc>
      </Section>

      <Section title="Why the comparison has to be randomised" aside={<Tag p="synthetic" />}>
        <table className="tbl">
          <thead><tr><th>Segment</th><th className="num">Randomised estimate</th><th className="num">True effect</th><th className="num">Rep-covered vs everyone else</th><th className="num">Rep-covered vs all holdouts incl. overflow</th></tr></thead>
          <tbody>
            {est.map((e) => (
              <tr key={e.segment}>
                <td>{E.SEGMENT_LABEL[e.segment]}</td>
                <td className="num">{money(e.cace)}</td>
                <td className="num muted">{e.truth ? money(e.truth.cace) : '—'}</td>
                <td className="num"><V how="Raw mean outcome of rep-covered accounts minus all other eligible accounts, scaled by engagement. Confounded: higher-ranked accounts also grow faster on their own.">{e.naiveAllocatedVsRest != null ? money(e.naiveAllocatedVsRest / e.pT) : '—'}</V></td>
                <td className="num"><V how="Rep-covered vs every holdout-arm account, including overflow outside the stratum. Confounded by rank.">{e.naiveAllocatedVsAllHoldouts != null ? money(e.naiveAllocatedVsAllHoldouts / e.pT) : '—'}</V></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note">
          In this synthetic world, fast-growing accounts are both easier to help and grow more on their own, as is plausible in real usage data. A comparison that ignores how accounts were chosen
          attributes that organic growth to reps. Supabase already compares against a control group <a className="ref" href="#method">[P1]</a>. This design extends that discipline into planning by
          keeping the control valid even when capacity, not randomisation, decides who gets a rep.
        </p>
      </Section>

      <Section title="Validate the estimators" aside={<Tag p="synthetic" />}>
        {!cal ? (
          <div className="row-gap">
            <Button onClick={runCal} disabled={calBusy}>{calBusy ? 'Running 60 synthetic quarters…' : 'Run 60 synthetic quarters with this plan'}</Button>
            <span className="muted">Re-draws the population and outcomes each time, then checks how often the 90% interval contains the truth.</span>
          </div>
        ) : (
          <table className="tbl">
            <thead><tr><th>Segment</th><th className="num">Quarters measured</th><th className="num">90% interval coverage</th><th className="num">Mean bias</th><th className="num">Mean SE</th><th className="num">Placebo false-alarm rate</th><th className="num">Naive bias (vs everyone else)</th></tr></thead>
            <tbody>
              {E.SEGMENTS.map((sg) => {
                const r = cal.bySegment[sg];
                return (
                  <tr key={sg}>
                    <td>{E.SEGMENT_LABEL[sg]}</td>
                    <td className="num">{r.measuredRuns}</td>
                    <td className="num">{pct(r.coverage90)}</td>
                    <td className="num">{money(r.meanBias)}</td>
                    <td className="num">{money(r.meanSe)}</td>
                    <td className="num">{Number.isFinite(r.placeboRejectRate) ? pct(r.placeboRejectRate) : '—'}</td>
                    <td className="num">{money(r.naiveBiasVsRest)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </Section>
    </div>
  );
}
