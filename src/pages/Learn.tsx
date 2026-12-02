import React from 'react';
import * as E from '../engine';
import type { Actions } from '../App';
import { quarterUniverse, type AppState, type QuarterRecord } from '../state';
import { Button, Calc, Empty, int, money, pct, Section, signed, Tag, V } from '../ui/kit';

export function realised(rec: QuarterRecord, econ: E.Economics) {
  if (!rec.estimates) return null;
  let arr = 0, v = 0;
  for (const e of rec.estimates) {
    if (!e.measured) continue;
    arr += e.itt * e.nT;
    v += (e.ittSe * e.nT) ** 2;
  }
  const f = econ.grossMargin * (econ.horizonMonths / 12);
  const cost = rec.planned.gross - rec.planned.net; // same rep + automation cost basis as the plan
  return { arr, arrSe: Math.sqrt(v), net: arr * f - cost, netSe: Math.sqrt(v) * f };
}

const label = (d: string) => (d === 'human' ? 'human pays' : d === 'automate' ? 'automate' : 'undecided');

export function LearnPage({ s, act }: { s: AppState; act: Actions }) {
  const q = s.beliefs.quarter;
  const rec = s.history.find((h) => h.quarter === q);
  const ledger = (
    <Section title="Plan ledger">
      {s.history.length === 0 ? <p className="muted">No approved plans yet.</p> : (
        <table className="tbl">
          <thead><tr><th>Version</th><th>sha256</th><th>Approved</th><th className="num">Planned net</th><th className="num">Measured net (est.)</th><th>Status</th></tr></thead>
          <tbody>
            {s.history.map((h) => {
              const r = realised(h, s.econ);
              return (
                <tr key={h.quarter}>
                  <td className="mono">{h.version}</td>
                  <td className="mono muted">{h.sha.slice(0, 12)}</td>
                  <td>{new Date(h.approvedAt).toLocaleString()}</td>
                  <td className="num">{money(h.planned.net)}</td>
                  <td className="num">{r ? <>{money(r.net)} <span className="muted">±{money(E.Z90 * r.netSe)}</span></> : '—'}</td>
                  <td>{h.beliefsAfter ? (h.quarter < q ? 'learned' : 'measured') : 'in flight'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Section>
  );

  if (!rec?.beliefsAfter) {
    return (
      <div className="page">
        <div className="page-head"><h1>Learn</h1></div>
        <Empty>
          <p>Beliefs update once 2027-Q{q} is measured.</p>
          <Button kind="primary" onClick={() => act.go(s.stage === 'approved' ? 'measure' : 'plan')}>{s.stage === 'approved' ? 'Go to measure' : 'Go to plan'}</Button>
        </Empty>
        {ledger}
      </div>
    );
  }

  const before = rec.beliefsBefore;
  const after = rec.beliefsAfter;
  const beB = E.breakEvenMu(before.engageRate, s.econ);
  const beA = E.breakEvenMu(after.engageRate, s.econ);
  const r = realised(rec, s.econ)!;
  const tr = E.topTierRatio(quarterUniverse(q));

  return (
    <div className="page page-wide">
      <div className="page-head row">
        <div>
          <h1>Learn</h1>
          <p className="lede">The quarter's randomised estimates update the beliefs that drive coverage, ranking and hiring. Segments that were not measured keep their prior and stay in the exploration budget.</p>
        </div>
        {s.stage === 'measured' && <Button kind="primary" onClick={() => { act.adopt(); act.go('scenario'); }}>Adopt beliefs and plan Q{q + 1} →</Button>}
      </div>

      <Section title="Belief update" aside={<Tag p="synthetic" />}>
        <table className="tbl">
          <thead><tr><th>Segment</th><th className="num">Before (90%)</th><th className="num">Measured</th><th className="num">After (90%)</th><th>Decision for top-decile accounts, before → after</th></tr></thead>
          <tbody>
            {E.SEGMENTS.map((sg) => {
              const b = before.segments[sg];
              const a = after.segments[sg];
              const e = rec.estimates!.find((x) => x.segment === sg)!;
              const d0 = E.decision(b.mean * tr[sg], b.sd * tr[sg], beB);
              const d1 = E.decision(a.mean * tr[sg], a.sd * tr[sg], beA);
              return (
                <tr key={sg}>
                  <td>{E.SEGMENT_LABEL[sg]}</td>
                  <td className="num">{money(b.mean)} <span className="muted">±{money(E.Z90 * b.sd)}</span></td>
                  <td className="num">{e.measured ? <>{money(e.mu)} <span className="muted">±{money(E.Z90 * e.muSe)}</span></> : <span className="muted">not measured</span>}</td>
                  <td className="num"><V strong how="Posterior mean = (prior mean / prior var + measured / measured var) ÷ (1/prior var + 1/measured var)">{money(a.mean)}</V> <span className="muted">±{money(E.Z90 * a.sd)}</span></td>
                  <td>{label(d0)} → <strong className={d0 !== d1 ? 'changed' : ''}>{label(d1)}</strong></td>
                </tr>
              );
            })}
            <tr>
              <td>Engagement rate</td>
              <td className="num">{pct(before.engageRate)}</td>
              <td className="num">{pct(rec.engage!.rate)} <span className="muted">n={int(rec.engage!.n)}</span></td>
              <td className="num">{pct(after.engageRate)}</td>
              <td className="muted">break-even {money(beB)} → {money(beA)}</td>
            </tr>
          </tbody>
        </table>
        <Calc>
          <p>Beliefs are stated per engaged account at fit ratio 1, so they can be applied to any account through its observable fit signal. That proportionality is an assumption; the measured stratum checks it every quarter.</p>
          <p>Normal–normal update with the measured standard error. Engagement uses a weighted average with 200 prior pseudo-observations.</p>
        </Calc>
      </Section>

      <Section title="Planned vs measured" aside={<Tag p="synthetic" />}>
        <dl className="kv">
          <div><dt>Planned net contribution</dt><dd>{money(rec.planned.net)} <span className="muted">80%: {money(rec.planned.netP10)} to {money(rec.planned.netP90)}</span></dd></div>
          <div><dt>Measured incremental ARR (assignment effect)</dt><dd><V how="Σ over measured segments of ITT × rep-assigned accounts in the stratum">{money(r.arr)}</V> <span className="muted">±{money(E.Z90 * r.arrSe)}</span></dd></div>
          <div><dt>Measured net contribution (est.)</dt><dd><V strong how={`Measured incremental ARR × margin ${pct(s.econ.grossMargin)} × ${s.econ.horizonMonths}/12 − the plan's rep and automation cost`}>{money(r.net)}</V> <span className="muted">±{money(E.Z90 * r.netSe)}</span> · difference {signed(r.net - rec.planned.net)}</dd></div>
        </dl>
        <p className="note">Planning error is itself a metric. It should shrink quarter over quarter as beliefs converge. This feeds target setting: targets come from the lower interval bound, not the point estimate.</p>
      </Section>

      {ledger}
    </div>
  );
}
