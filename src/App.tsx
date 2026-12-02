import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as E from './engine';
import { initialState, load, quarterUniverse, save, type AppState, type QuarterRecord } from './state';
import { Brief } from './pages/Brief';
import { ScenarioPage } from './pages/Scenario';
import { PlanPage } from './pages/Plan';
import { MeasurePage } from './pages/Measure';
import { LearnPage } from './pages/Learn';
import { MethodPage } from './pages/Method';
import { Tag } from './ui/kit';

export type Route = 'brief' | 'scenario' | 'plan' | 'measure' | 'learn' | 'method';

export interface Actions {
  set: (p: Partial<AppState>) => void;
  generatePlan: () => void;
  setPlanYaml: (y: string) => void;
  approve: (c: E.Compiled, yaml: string) => void;
  closeQuarter: () => void;
  adopt: () => void;
  reset: () => void;
  go: (r: Route) => void;
}

const NAV: { r: Route; label: string; step?: string; icon: string }[] = [
  { r: 'brief', label: 'Brief', icon: 'M3 4h10M3 8h10M3 12h6' },
  { r: 'scenario', label: 'Scenario', step: '1', icon: 'M2 12l4-5 3 3 5-7' },
  { r: 'plan', label: 'Plan', step: '2', icon: 'M4 2h6l3 3v9H4zM10 2v3h3' },
  { r: 'measure', label: 'Measure', step: '3', icon: 'M8 2v12M3 8h10M5 5l6 6' },
  { r: 'learn', label: 'Learn', step: '4', icon: 'M2 8a6 6 0 1 0 2-4.5M2 2v3h3' },
  { r: 'method', label: 'Method & evidence', icon: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 7v4M8 5v.01' },
];

function routeFromHash(): Route {
  const h = window.location.hash.replace(/^#\/?/, '') as Route;
  return NAV.some((n) => n.r === h) ? h : 'brief';
}

export const STAGE_LABEL: Record<AppState['stage'], string> = {
  scenario: 'Scenario',
  planned: 'Plan drafted',
  approved: 'Approved · in flight',
  measured: 'Measured',
};

export default function App() {
  const [s, setS] = useState<AppState>(load);
  const [route, setRoute] = useState<Route>(routeFromHash);
  const [palette, setPalette] = useState(false);

  useEffect(() => save(s), [s]);
  useEffect(() => {
    const on = () => setRoute(routeFromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
      }
      if (e.key === 'Escape') setPalette(false);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);

  const go = useCallback((r: Route) => {
    window.location.hash = `#${r}`;
    setRoute(r);
    window.scrollTo(0, 0);
  }, []);

  const act: Actions = useMemo(
    () => ({
      go,
      set: (p) => setS((x) => ({ ...x, ...p })),
      generatePlan: () =>
        setS((x) => {
          const plan = E.buildPlan({
            strategy: x.strategy, beliefs: x.beliefs, economics: x.econ, reps: x.reps,
            holdoutRate: x.holdoutRate, explorationShare: x.explorationShare,
            topRatio: E.topTierRatio(quarterUniverse(x.beliefs.quarter)),
          });
          return { ...x, planYaml: E.planToYaml(plan), stage: 'planned' };
        }),
      setPlanYaml: (y) => setS((x) => ({ ...x, planYaml: y, stage: x.stage === 'approved' || x.stage === 'measured' ? x.stage : 'planned' })),
      approve: (c, yaml) =>
        setS((x) => {
          const rec: QuarterRecord = {
            quarter: x.beliefs.quarter,
            version: c.plan.version,
            sha: E.sha256(yaml),
            approvedAt: new Date().toISOString(),
            planYaml: yaml,
            planned: {
              net: c.totals.netContribution, gross: c.totals.grossContribution, netP10: c.totals.netP10, netP90: c.totals.netP90,
              allocated: c.totals.allocated, predIncrementalArr: c.totals.predIncrementalArr,
            },
            beliefsBefore: x.beliefs,
          };
          return { ...x, stage: 'approved', history: [...x.history.filter((h) => h.quarter !== rec.quarter), rec] };
        }),
      closeQuarter: () =>
        setS((x) => {
          const rec = x.history.find((h) => h.quarter === x.beliefs.quarter);
          if (!rec) return x;
          const plan = E.parsePlan(rec.planYaml);
          const u = quarterUniverse(x.beliefs.quarter);
          const c = E.compilePlan(plan, u, rec.beliefsBefore, x.econ);
          const o = E.simulateQuarter(u, c.byId, E.DEFAULT_WORLD, E.seedFrom(rec.sha));
          const est = E.estimateQuarter(c, o, u, rec.beliefsBefore);
          const engage = E.engagementRate(c, o);
          const after = E.updateBeliefs(rec.beliefsBefore, est, engage);
          const updated: QuarterRecord = { ...rec, estimates: est, engage, beliefsAfter: after };
          return { ...x, stage: 'measured', history: x.history.map((h) => (h.quarter === rec.quarter ? updated : h)) };
        }),
      adopt: () =>
        setS((x) => {
          const rec = x.history.find((h) => h.quarter === x.beliefs.quarter);
          if (!rec?.beliefsAfter) return x;
          return { ...x, beliefs: rec.beliefsAfter, stage: 'scenario', planYaml: null };
        }),
      reset: () => {
        const fresh = initialState();
        setS(fresh);
        go('brief');
      },
    }),
    [go],
  );

  const page = (() => {
    switch (route) {
      case 'scenario': return <ScenarioPage s={s} act={act} />;
      case 'plan': return <PlanPage s={s} act={act} />;
      case 'measure': return <MeasurePage s={s} act={act} />;
      case 'learn': return <LearnPage s={s} act={act} />;
      case 'method': return <MethodPage s={s} act={act} />;
      default: return <Brief s={s} act={act} />;
    }
  })();

  return (
    <div className="shell">
      <header className="topbar">
        <div className="crumbs">
          <span className="mark" aria-hidden />
          <span className="crumb-sep">/</span>
          <span className="crumb">Uplift Planner</span>
          <span className="pill" title="An independent proposal prepared for Supabase. Not a Supabase product.">INDEPENDENT CONCEPT</span>
          <span className="crumb-sep">/</span>
          <span className="crumb">2027-Q{s.beliefs.quarter}</span>
          <span className="pill pill-stage">{STAGE_LABEL[s.stage]}</span>
        </div>
        <div className="topbar-right">
          <span className="legend"><Tag p="public" /><Tag p="synthetic" /><Tag p="hypothetical" /></span>
          <button className="search" onClick={() => setPalette(true)}>
            <span>Jump to…</span><kbd>⌘K</kbd>
          </button>
        </div>
      </header>
      <aside className="sidebar">
        <nav>
          {NAV.map((n) => (
            <a key={n.r} href={`#${n.r}`} className={`nav-item ${route === n.r ? 'active' : ''}`} onClick={(e) => { e.preventDefault(); go(n.r); }}>
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d={n.icon} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <span>{n.label}</span>
              {n.step && <span className="nav-step">{n.step}</span>}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <p>Engine runs in your browser. No Supabase data is used. Telemetry is synthetic.</p>
          <ResetButton onReset={act.reset} />
        </div>
      </aside>
      <main className="main">{page}</main>
      {palette && <Palette close={() => setPalette(false)} act={act} s={s} />}
    </div>
  );
}

function Palette({ close, act, s }: { close: () => void; act: Actions; s: AppState }) {
  const [q, setQ] = useState('');
  const [i, setI] = useState(0);
  const items: { label: string; hint: string; run: () => void }[] = [
    ...NAV.map((n) => ({ label: `Go to ${n.label}`, hint: 'Page', run: () => act.go(n.r) })),
    { label: 'Scenario: AI-created databases double', hint: 'Preset', run: () => { act.set({ mult: { ...s.mult, ai: 2 } }); act.go('scenario'); } },
    { label: 'Scenario: platform projects and citizen builders double', hint: 'Preset', run: () => { act.set({ mult: { ...s.mult, platform: 2, citizen: 2 } }); act.go('scenario'); } },
    { label: 'Scenario: reset future assumptions', hint: 'Preset', run: () => act.set({ mult: E.BASE_MULTIPLIERS }) },
    { label: 'Create plan from current scenario', hint: 'Action', run: () => { act.generatePlan(); act.go('plan'); } },
  ];
  const shown = items.filter((x) => x.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="overlay" onClick={close}>
      <div className="palette" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Command palette">
        <input
          autoFocus placeholder="Type a command or page…" value={q}
          onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(shown.length - 1, x + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
            if (e.key === 'Enter' && shown[i]) { shown[i].run(); close(); }
          }}
        />
        <ul>
          {shown.map((x, k) => (
            <li key={x.label} className={k === i ? 'sel' : ''} onMouseEnter={() => setI(k)} onClick={() => { x.run(); close(); }}>
              <span>{x.label}</span><span className="hint">{x.hint}</span>
            </li>
          ))}
          {!shown.length && <li className="muted">No matches</li>}
        </ul>
      </div>
    </div>
  );
}

function ResetButton({ onReset }: { onReset: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return armed ? (
    <span className="row-gap">
      <button className="linkbtn" style={{ color: 'var(--red)' }} onClick={() => { setArmed(false); onReset(); }}>Confirm reset to Q1</button>
      <button className="linkbtn" style={{ color: 'var(--fg-muted)' }} onClick={() => setArmed(false)}>Cancel</button>
    </span>
  ) : (
    <button className="linkbtn" onClick={() => setArmed(true)}>Reset demo</button>
  );
}
