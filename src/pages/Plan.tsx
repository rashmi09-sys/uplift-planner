import React, { useEffect, useMemo, useState } from 'react';
import * as E from '../engine';
import type { Actions } from '../App';
import { quarterUniverse, type AppState } from '../state';
import { Button, Empty, int, money, pct, Section, signed, Tag, V } from '../ui/kit';

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
    } catch {
      setCopied(`${label}: clipboard blocked`);
    }
    setTimeout(() => setCopied(null), 2000);
  };
  return { copied, copy };
}

export function PlanPage({ s, act }: { s: AppState; act: Actions }) {
  const q = s.beliefs.quarter;
  const record = s.history.find((h) => h.quarter === q);
  const locked = s.stage === 'approved' || s.stage === 'measured';
  const yaml = locked && record ? record.planYaml : s.planYaml;
  const [draft, setDraft] = useState(yaml ?? '');
  const [err, setErr] = useState<string | null>(null);
  const { copied, copy } = useCopy();
  useEffect(() => { setDraft(yaml ?? ''); setErr(null); }, [yaml]);

  const u = quarterUniverse(q);
  const beliefsForPlan = locked && record ? record.beliefsBefore : s.beliefs;
  const compiled = useMemo(() => {
    if (!yaml) return null;
    try { return E.compilePlan(E.parsePlan(yaml), u, beliefsForPlan, s.econ); } catch { return null; }
  }, [yaml, u, beliefsForPlan, s.econ]);

  const prev = [...s.history].filter((h) => h.quarter < q).pop();
  const diff = useMemo(() => {
    if (!compiled || !prev) return null;
    const pp = E.parsePlan(prev.planYaml);
    const pc = E.compilePlan(pp, u, beliefsForPlan, s.econ);
    let added = 0, removed = 0;
    for (const a of compiled.assignments) {
      const b = pc.byId.get(a.id)!;
      if (a.allocated && !b.allocated) added++;
      if (!a.allocated && b.allocated) removed++;
    }
    const cov = E.SEGMENTS.filter((sg) => pp.coverage[sg] !== compiled.plan.coverage[sg]).map((sg) => `${E.SEGMENT_LABEL[sg]}: ${pp.coverage[sg]} → ${compiled.plan.coverage[sg]}`);
    const reps = E.REGIONS.filter((r) => pp.reps[r] !== compiled.plan.reps[r]).map((r) => `${r}: ${pp.reps[r]} → ${compiled.plan.reps[r]}`);
    return { added, removed, cov, reps, prevVersion: pp.version, netDelta: compiled.totals.netContribution - pc.totals.netContribution };
  }, [compiled, prev, u, beliefsForPlan, s.econ]);

  if (!yaml) {
    return (
      <div className="page">
        <div className="page-head"><h1>Plan</h1></div>
        <Empty>
          <p>No plan drafted for 2027-Q{q} yet.</p>
          <div className="row-gap">
            <Button kind="primary" onClick={() => act.generatePlan()}>Draft plan with current scenario settings</Button>
            <Button onClick={() => act.go('scenario')}>Open scenario first</Button>
          </div>
        </Empty>
      </div>
    );
  }

  const apply = () => {
    try { E.parsePlan(draft); setErr(null); act.setPlanYaml(draft); } catch (e: any) { setErr(e.message); }
  };
  const t = compiled?.totals;

  return (
    <div className="page page-wide">
      <div className="page-head row">
        <div>
          <h1>Plan <span className="mono muted">{compiled?.plan.version}</span></h1>
          <p className="lede">The plan is a versioned file. It compiles into account-level assignments, a randomised holdout and a forecast, and nothing changes in the field until it is approved.</p>
        </div>
        {!locked ? (
          <Button kind="primary" disabled={!compiled || draft !== yaml} title={draft !== yaml ? 'Apply your edits first' : ''} onClick={() => compiled && act.approve(compiled, yaml)}>Approve plan</Button>
        ) : (
          <div className="approved">
            <span className="dot" /> Approved {record && new Date(record.approvedAt).toLocaleString()} · <span className="mono">sha256 {record?.sha.slice(0, 12)}</span>
            {s.stage === 'approved' && <Button kind="primary" onClick={() => act.go('measure')}>Close the quarter →</Button>}
          </div>
        )}
      </div>

      <div className="split split-plan">
        <div className="editor">
          <div className="editor-head">
            <span className="mono">plans/{compiled?.plan.version ?? 'draft'}.yaml</span>
            {!locked && <span className="row-gap"><Button onClick={() => { setDraft(yaml); setErr(null); }} disabled={draft === yaml}>Revert</Button><Button onClick={apply} disabled={draft === yaml}>Apply changes</Button></span>}
          </div>
          <textarea spellCheck={false} value={draft} readOnly={locked} onChange={(e) => setDraft(e.target.value)} aria-label="Plan YAML" />
          {err && <pre className="error">{err}</pre>}
          {locked && <p className="note">Approved plans are immutable. The hash above identifies exactly what ran.</p>}
          <div className="row-gap" style={{ marginTop: 8 }}>
            <Button onClick={() => copy('YAML copied', yaml)}>Copy YAML</Button>
            <Button disabled={!compiled} onClick={() => compiled && copy(
              `${int(compiled.assignments.length)} assignment rows copied as CSV`,
              'company_id,segment,region,pool,rank,in_stratum,arm,allocated,rep\n' +
              compiled.assignments.map((a) => [a.id, a.segment, a.region, a.pool, a.rank, a.inStratum, a.arm ?? '', a.allocated, a.rep ?? ''].join(',')).join('\n'),
            )}>Copy assignments (CSV)</Button>
            {copied && <span className="muted">{copied}</span>}
          </div>
        </div>

        <div className="results">
          {compiled && t && (
            <>
              <dl className="kv">
                <div><dt>Strategy</dt><dd>{E.STRATEGY_LABEL[compiled.plan.strategy]}</dd></div>
                <div><dt>Rep-covered accounts</dt><dd><V how="Main pools + exploration pool, treatment arm, within capacity">{int(t.allocated)}</V> of {int(t.capacity)} capacity</dd></div>
                <div><dt>Predicted incremental ARR</dt><dd><V p="hypothetical" how="Σ allocated uplift belief × fit ratio × engagement">{money(t.predIncrementalArr)}</V> <Tag p="hypothetical" /></dd></div>
                <div><dt>Net contribution</dt><dd><V strong p="hypothetical" how={`Gross ${money(t.grossContribution)} − reps ${money(t.repCost)} − automation ${money(t.automationCost)}`}>{money(t.netContribution)}</V> <span className="muted">80%: {money(t.netP10)} to {money(t.netP90)}</span></dd></div>
                <div><dt>Randomised holdouts</dt><dd>{int(compiled.segments.reduce((x, z) => x + z.holdouts, 0))} accounts in stratum · cost {money(t.holdoutOpportunityCost)}</dd></div>
                <div><dt>Population</dt><dd>{int(u.length)} trigger-qualified companies <Tag p="synthetic" /></dd></div>
              </dl>

              <Section title={prev ? `Change vs ${diff?.prevVersion}` : 'Change vs previous plan'}>
                {!diff ? (
                  <p className="muted">First plan: no previous version to compare.</p>
                ) : (
                  <ul className="difflist">
                    <li><span className="add">+{int(diff.added)}</span> accounts gain a rep · <span className="del">−{int(diff.removed)}</span> lose one <span className="muted">(both plans compiled against this quarter's population)</span></li>
                    {diff.cov.map((c) => <li key={c}>Coverage · {c}</li>)}
                    {diff.reps.map((c) => <li key={c}>Reps · {c}</li>)}
                    <li>Expected net contribution {signed(diff.netDelta)}</li>
                  </ul>
                )}
              </Section>

              <Section title="Coverage by segment">
                <table className="tbl">
                  <thead><tr><th style={{ minWidth: 230 }}>Segment</th><th>Coverage</th><th className="num">Population</th><th className="num">Experimental stratum</th><th className="num">Holdouts</th><th className="num">Rep-covered</th><th className="num">Predicted incr. ARR</th></tr></thead>
                  <tbody>
                    {compiled.segments.map((z) => (
                      <tr key={z.segment}>
                        <td><div>{E.SEGMENT_LABEL[z.segment]}</div><div className="sub">{E.SEGMENT_DEF[z.segment]}</div></td>
                        <td><span className={`cov cov-${z.coverage}`}>{z.coverage}</span>{z.allocated > 0 && compiled.assignments.some((a) => a.segment === z.segment && a.pool === "explore") && <div className="sub">+ exploration</div>}</td>
                        <td className="num">{int(z.universe)}</td>
                        <td className="num">{int(z.stratum)}</td>
                        <td className="num">{int(z.holdouts)}</td>
                        <td className="num">{int(z.allocated)}</td>
                        <td className="num">{money(z.predIncrementalArr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Section>

              <Section title="Allocation by region">
                <table className="tbl">
                  <thead><tr><th>Region</th><th className="num">Reps</th><th className="num">Capacity</th><th className="num">Eligible</th><th className="num">Stratum</th><th className="num">Holdouts</th><th className="num">Allocated</th><th className="num">Predicted contribution</th></tr></thead>
                  <tbody>
                    {compiled.regions.map((r) => (
                      <tr key={r.region}>
                        <td>{r.region}</td><td className="num">{r.reps}</td><td className="num">{int(r.capacity)}</td><td className="num">{int(r.eligible)}</td>
                        <td className="num">{int(r.stratum)}</td><td className="num">{int(r.holdouts)}</td><td className="num">{int(r.allocated)}</td><td className="num">{money(r.predValue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Section>

              <Section title="How randomisation survives capacity allocation">
                <ol className="steps">
                  <li><strong>Rank</strong> eligible accounts on pre-treatment data only ({compiled.plan.ranking === 'current_arr' ? 'current ARR' : 'predicted uplift'}).</li>
                  <li><strong>Fix the stratum</strong> before randomising: the top ⌈capacity ÷ (1 − {pct(compiled.plan.holdout.rate)})⌉ ranks per region. Its size never depends on who lands in which arm.</li>
                  <li><strong>Randomise</strong> within consecutive blocks of {compiled.plan.holdout.block_size} ranks: exactly {Math.round(compiled.plan.holdout.rate * compiled.plan.holdout.block_size)} holdouts per block, chosen by a hash of salt “{compiled.plan.holdout.salt}” and company id. The draw is reproducible and auditable.</li>
                  <li><strong>Allocate</strong> reps to treatment-arm accounts in rank order. Holdouts in the stratum are the counterfactual. Overflow beyond the stratum is never compared with allocated accounts; it serves as a placebo check.</li>
                  <li>Holdouts lose <strong>proactive outreach only</strong>. Support, product and pricing are unchanged, and inbound requests are always answered. That is measured as non-compliance, not hidden.</li>
                </ol>
              </Section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
