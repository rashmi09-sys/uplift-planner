import React from 'react';
import * as E from '../engine';
import type { Actions } from '../App';
import { scenarioInput, type AppState } from '../state';
import { Button, Calc, int, money, pct, RangeBar, Section, signed, Tag, TornadoBar, V } from '../ui/kit';
import { useComputed } from '../ui/useComputed';

function Slider({ label, value, min, max, step, fmt, onChange, help }: {
  label: string; value: number; min: number; max: number; step: number; fmt: (v: number) => string; onChange: (v: number) => void; help?: string;
}) {
  return (
    <label className="field" title={help}>
      <span className="field-label">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="field-val">{fmt(value)}</span>
    </label>
  );
}

const x = (v: number) => `${v.toFixed(2).replace(/\.?0+$/, '')}×`;

export function ScenarioPage({ s, act }: { s: AppState; act: Actions }) {
  const inp = scenarioInput(s);
  const key = JSON.stringify([s.beliefs, s.econ, s.mult, s.reps, s.holdoutRate, s.explorationShare]);
  const { data, busy } = useComputed(() => {
    const strategies = (['uplift_ranked', 'spend_ranked', 'automation_first'] as E.Strategy[]).map((st) => ({ st, c: E.runScenario({ ...inp, strategy: st }) }));
    const sel = strategies.find((z) => z.st === s.strategy)!.c;
    const hires = E.marginalHires(inp, sel);
    return { strategies, sel, hires };
  }, key + s.strategy);
  const { data: sens, busy: sensBusy } = useComputed(() => E.sensitivity(inp), key + s.strategy, 250);

  const m = s.mult;
  const e = s.econ;
  const setM = (p: Partial<E.Multipliers>) => act.set({ mult: { ...m, ...p } });
  const setE = (p: Partial<E.Economics>) => act.set({ econ: { ...e, ...p } });
  const setRep = (r: E.Region, d: number) => act.set({ reps: { ...s.reps, [r]: Math.max(0, Math.min(50, s.reps[r] + d)) } });

  const allNets = data?.strategies.flatMap((z) => [z.c.totals.netP10, z.c.totals.netP90]) ?? [0, 1];
  const nMin = Math.min(0, ...allNets);
  const nMax = Math.max(...allNets);
  const hMin = Math.min(0, ...(data?.hires.map((h) => h.steadyState.p10) ?? [0]));
  const hMax = Math.max(1, ...(data?.hires.map((h) => h.steadyState.p90) ?? [1]));
  const sensMax = sens ? Math.max(...sens.rows.map((r) => Math.max(Math.abs(r.low), Math.abs(r.high)))) : 1;
  const hireByRegion = new Map(data?.hires.map((h) => [h.region, h]));
  const organicShare = (c: E.Compiled) => c.totals.organicOnAllocated / (c.totals.organicOnAllocated + c.totals.predIncrementalArr);

  const presets: { label: string; on: boolean; apply: () => void }[] = [
    { label: 'AI-created DBs ×2', on: m.ai >= 2, apply: () => setM({ ai: 2 }) },
    { label: 'Platform projects ×2', on: m.platform >= 2, apply: () => setM({ platform: 2 }) },
    { label: 'Citizen builders ×2', on: m.citizen >= 2, apply: () => setM({ citizen: 2 }) },
    { label: 'New products +20% uplift', on: m.newProductUplift >= 0.2, apply: () => setM({ newProductUplift: 0.2 }) },
  ];

  return (
    <div className="page page-wide">
      <div className="page-head row">
        <div>
          <h1>Scenario</h1>
          <p className="lede">
            Edit the future and the economics, then compare strategies on <strong>net incremental contribution after commercial cost</strong>.
            Forecasts use current beliefs about uplift. They never use synthetic ground truth.
          </p>
        </div>
        <Button kind="primary" onClick={() => { act.generatePlan(); act.go('plan'); }}>Draft Q{s.beliefs.quarter} plan from this scenario →</Button>
      </div>

      <div className="presets">
        <span className="muted">Futures:</span>
        {presets.map((p) => (
          <button key={p.label} className={`chip ${p.on ? 'chip-on' : ''}`} onClick={p.apply}>{p.label}</button>
        ))}
        <button className="chip" onClick={() => act.set({ mult: E.BASE_MULTIPLIERS })}>Reset futures</button>
      </div>

      <div className="split">
        <aside className="assumptions">
          <h3>Future volumes <Tag p="hypothetical" /></h3>
          <Slider label="AI-created projects" value={m.ai} min={0.5} max={4} step={0.25} fmt={x} onChange={(v) => setM({ ai: v })} help="Multiplier on agent-created prototype volume" />
          <Slider label="AI → production" value={m.aiToProduction} min={0} max={0.1} step={0.005} fmt={(v) => pct(v, 1)} onChange={(v) => setM({ aiToProduction: v })} help="Share of additional agent projects that become scaling production workloads" />
          <Slider label="Platform projects" value={m.platform} min={0.5} max={4} step={0.25} fmt={x} onChange={(v) => setM({ platform: v })} />
          <Slider label="Citizen-builder footprints" value={m.citizen} min={0.5} max={4} step={0.25} fmt={x} onChange={(v) => setM({ citizen: v })} />
          <Slider label="New-product uplift" value={m.newProductUplift} min={-0.2} max={0.5} step={0.05} fmt={(v) => (v >= 0 ? '+' : '') + pct(v)} onChange={(v) => setM({ newProductUplift: v })} help="Relative change in uplift for scaling and enterprise segments" />

          <h3>Economics <Tag p="hypothetical" /></h3>
          <Slider label="Gross margin" value={e.grossMargin} min={0.4} max={0.9} step={0.01} fmt={(v) => pct(v)} onChange={(v) => setE({ grossMargin: v })} />
          <Slider label="Rep fully-loaded cost / yr" value={e.repCostAnnual} min={100000} max={350000} step={5000} fmt={(v) => money(v)} onChange={(v) => setE({ repCostAnnual: v })} />
          <Slider label="Accounts per rep / qtr" value={e.accountsPerRep} min={20} max={120} step={5} fmt={(v) => String(v)} onChange={(v) => setE({ accountsPerRep: v })} />
          <Slider label="Contribution horizon" value={e.horizonMonths} min={6} max={24} step={1} fmt={(v) => `${v} mo`} onChange={(v) => setE({ horizonMonths: v })} help="Months of incremental ARR counted as gross profit" />
          <Slider label="Automation cost / account" value={e.automationCostPerAccount} min={0} max={50} step={1} fmt={(v) => money(v)} onChange={(v) => setE({ automationCostPerAccount: v })} />
          <Slider label="New-hire first-quarter ramp" value={e.rampFirstQuarter} min={0} max={1} step={0.05} fmt={(v) => pct(v)} onChange={(v) => setE({ rampFirstQuarter: v })} />

          <h3>Measurement design</h3>
          <Slider label="Holdout rate" value={s.holdoutRate} min={0.05} max={0.4} step={0.01} fmt={(v) => pct(v)} onChange={(v) => act.set({ holdoutRate: v })} help="Share of the experimental stratum held to automated assistance. Withholds proactive outreach only." />
          <Slider label="Exploration budget" value={s.explorationShare} min={0} max={0.25} step={0.01} fmt={(v) => pct(v)} onChange={(v) => act.set({ explorationShare: v })} help="Share of capacity spent measuring segments currently not covered by humans" />
        </aside>

        <div className="results">
          <Section title="Strategies compared" aside={busy ? <span className="muted">Recomputing…</span> : <><Tag p="hypothetical" /><span className="muted">per quarter</span></>}>
            <table className="tbl">
              <thead>
                <tr>
                  <th style={{ width: 24 }} /><th style={{ minWidth: 280 }}>Strategy</th><th className="num">Human-covered</th><th className="num">Predicted incr. ARR</th>
                  <th className="num">Organic share</th><th className="num">Cost</th><th className="num">Net contribution</th><th>80% interval</th>
                </tr>
              </thead>
              <tbody>
                {data?.strategies.map(({ st, c }) => (
                  <tr key={st} className={st === s.strategy ? 'row-sel' : ''} onClick={() => act.set({ strategy: st })} style={{ cursor: 'pointer' }}>
                    <td><input type="radio" checked={st === s.strategy} onChange={() => act.set({ strategy: st })} aria-label={E.STRATEGY_LABEL[st]} /></td>
                    <td><div>{E.STRATEGY_LABEL[st]}</div><div className="sub">{E.STRATEGY_DESC[st]}</div></td>
                    <td className="num"><V how="Accounts allocated to a rep (main + exploration pools)">{int(c.totals.allocated)}</V></td>
                    <td className="num"><V how="Σ allocated: uplift belief × fit ratio × engagement rate">{money(c.totals.predIncrementalArr)}</V></td>
                    <td className="num"><V how="Organic forecast (prior-period change) ÷ (organic + incremental) on rep-covered accounts">{pct(organicShare(c))}</V></td>
                    <td className="num"><V how={`Reps ${c.totals.reps} × ${money(e.repCostAnnual)}/4 + automation ${int(c.totals.automated)} × ${money(e.automationCostPerAccount)}`}>{money(c.totals.repCost + c.totals.automationCost)}</V></td>
                    <td className="num"><V strong how={`Gross contribution ${money(c.totals.grossContribution)} − rep cost ${money(c.totals.repCost)} − automation ${money(c.totals.automationCost)}`}>{money(c.totals.netContribution)}</V></td>
                    <td><RangeBar lo={c.totals.netP10} mid={c.totals.netContribution} hi={c.totals.netP90} min={nMin} max={nMax} width={120} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data && (
              <p className="note">
                Measurement cost of the selected plan: holding out {pct(s.holdoutRate)} of the experimental stratum forgoes an expected{' '}
                <V how="Σ over stratum holdouts of predicted contribution had they been allocated">{money(data.sel.totals.holdoutOpportunityCost)}</V> this quarter.
                That is the price of knowing, rather than assuming, the uplift.
              </p>
            )}
            <Calc>
              <p><code>value_i = μ_seg × (signal_i / mean signal_seg) × engagement × gross margin × horizon/12</code></p>
              <p><code>net = Σ_allocated value_i − reps × rep cost / 4 − automated accounts × automation cost</code></p>
              <p>μ_seg is the current belief about incremental ARR per engaged account (Learn page). Segments go to humans when expected value per account exceeds rep cost per account ({money(e.repCostAnnual / 4 / e.accountsPerRep)}).
                The 80% interval propagates belief uncertainty with 1,000 draws. The volume of accounts is synthetic, scaled by the future multipliers.</p>
            </Calc>
          </Section>

          <Section title="Capacity and the next hire" aside={<><Tag p="hypothetical" /><Tag p="synthetic" /></>}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Region</th><th className="num">Reps</th><th className="num">Capacity</th><th className="num">Human-worthy demand</th>
                  <th className="num">Covered</th><th className="num">Next rep, steady state</th><th>80% interval</th><th className="num">First quarter</th>
                </tr>
              </thead>
              <tbody>
                {data?.sel.regions.map((r, i) => {
                  const h = hireByRegion.get(r.region)!;
                  const best = data.hires[0].region === r.region;
                  return (
                    <tr key={r.region}>
                      <td style={{ whiteSpace: 'nowrap' }}>{r.region}{best && <span className="badge-best">best next hire</span>}</td>
                      <td className="num">
                        <span className="stepper">
                          <button onClick={() => setRep(r.region, -1)} aria-label={`Remove rep in ${r.region}`}>−</button>
                          <span>{r.reps}</span>
                          <button onClick={() => setRep(r.region, 1)} aria-label={`Add rep in ${r.region}`}>+</button>
                        </span>
                      </td>
                      <td className="num"><V how={`${r.reps} reps × ${e.accountsPerRep} accounts × (1 − exploration ${pct(s.explorationShare)})`}>{int(r.capacity)}</V></td>
                      <td className="num"><V how="Eligible accounts whose predicted value exceeds rep cost per account">{int(r.positiveEv)}</V></td>
                      <td className="num"><V how="Allocated ÷ human-worthy demand">{pct(r.positiveEv ? r.allocated / r.positiveEv : 0)}</V></td>
                      <td className="num"><V strong how="Δ gross contribution from re-running allocation with one more rep, minus one rep-quarter of cost">{signed(h.steadyState.p50)}</V></td>
                      <td><RangeBar lo={h.steadyState.p10} mid={h.steadyState.p50} hi={h.steadyState.p90} min={hMin} max={hMax} width={140} /></td>
                      <td className="num"><V how={`Steady-state Δ gross × ramp ${pct(e.rampFirstQuarter)} − rep-quarter cost`}>{signed(h.firstQuarter.p50)}</V></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="note">
              Regional demand comes from the synthetic population, so the ranking demonstrates the method, not a recommendation for Supabase.
              Supabase's public hiring currently targets German-speaking, AU/NZ and ASEAN markets <a className="ref" href="#method">[P5]</a>.
              With real data, this table answers "where does one more rep create the most incremental contribution after cost?"
            </p>
          </Section>

          <Section title="What the answer is most sensitive to" aside={sensBusy ? <span className="muted">Recomputing…</span> : <span className="muted">Change in net contribution; plan re-optimised for each variant</span>}>
            <table className="tbl">
              <thead><tr><th>Assumption</th><th className="num">Low</th><th style={{ width: 240 }} /><th className="num">High</th></tr></thead>
              <tbody>
                {sens?.rows.map((r) => (
                  <tr key={r.label}>
                    <td>{r.label}</td>
                    <td className="num">{r.lowLabel} <span className={r.low < 0 ? 'neg' : 'pos'}>{signed(r.low)}</span></td>
                    <td><TornadoBar low={r.low} high={r.high} maxAbs={sensMax} /></td>
                    <td className="num">{r.highLabel} <span className={r.high < 0 ? 'neg' : 'pos'}>{signed(r.high)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {sens && <p className="note">Base net contribution {money(sens.base)} per quarter. Rows with a zero effect have no influence under the current assumptions; for example, extra AI-to-production conversion only matters once AI-created volume is above 1×.</p>}
          </Section>
        </div>
      </div>
    </div>
  );
}
