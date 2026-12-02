import React from 'react';
import * as E from '../engine';
import type { Actions } from '../App';
import type { AppState } from '../state';
import { EVIDENCE } from '../evidence';
import { money, pct, Section, Tag } from '../ui/kit';

export function MethodPage({ s }: { s: AppState; act: Actions }) {
  const w = E.DEFAULT_WORLD;
  return (
    <div className="page">
      <div className="page-head">
        <h1>Method & evidence</h1>
        <p className="lede">How every number is produced, what is assumed, and what is public. This is written for a reviewer who wants to break it.</p>
      </div>

      <Section title="Data provenance">
        <table className="tbl">
          <tbody>
            <tr><td style={{ width: 130 }}><Tag p="public" /></td><td>Facts about Supabase from public sources, cited below as [P1]–[P8]. They provide context only and never feed a calculation.</td></tr>
            <tr><td><Tag p="synthetic" /></td><td>A simulated population of {E.SEGMENTS.reduce((x, sg) => x + w.segments[sg].count, 0).toLocaleString()} trigger-qualified companies per quarter, with hidden true uplift. Company ids are synthetic (<span className="mono">syn-00001</span>…). No real company is given synthetic metrics.</td></tr>
            <tr><td><Tag p="hypothetical" /></td><td>Forecasts from editable assumptions (margin, rep cost, volumes) combined with current beliefs. They are not Supabase figures.</td></tr>
          </tbody>
        </table>
      </Section>

      <Section title="Estimands">
        <ul className="plain">
          <li><strong>ITT:</strong> the effect of <em>assignment</em> to human coverage within the pre-registered stratum.</li>
          <li><strong>CACE:</strong> the effect of <em>actual engagement</em> for accounts whose engagement depends on assignment, estimated by Wald/IV (ITT ÷ difference in engagement rates). Inbound help to holdouts is always given and is treated as non-compliance.</li>
          <li><strong>Planning value:</strong> CACE × expected engagement × gross margin × horizon − cost. Net incremental contribution, not gross ARR.</li>
          <li>Effects are identified <strong>within the stratum</strong>, i.e. the accounts a plan would actually staff. Extrapolating to lower-ranked accounts assumes uplift scales with the observable fit signal (assumption A3). The exploration budget and next quarter's stratum test it.</li>
        </ul>
      </Section>

      <Section title="Design choices and the weaknesses they correct">
        <table className="tbl">
          <thead><tr><th>Earlier design</th><th>Weakness</th><th>Now</th></tr></thead>
          <tbody>
            <tr><td>Hash-based holdout on every human-covered account, then allocate</td><td>Capacity covers only the top ranks. Comparing allocated accounts with holdouts across all ranks confounds rank with treatment.</td><td>The stratum (top ⌈capacity ÷ (1−h)⌉ ranks) is fixed before randomising, with block randomisation inside it. Overflow becomes a placebo check.</td></tr>
            <tr><td>A single uplift number</td><td>Mixes the effect of assignment with the effect of engagement</td><td>ITT and CACE are reported separately, and engagement is measured.</td></tr>
            <tr><td>Gross incremental ARR</td><td>Ignores rep, automation and measurement cost</td><td>Net contribution after rep and automation cost. Holdout opportunity cost is shown before approval.</td></tr>
            <tr><td>Segments never staffed are never measured</td><td>Beliefs about them can never be corrected</td><td>An exploration budget ({pct(s.explorationShare)} default) randomises inside uncovered segments.</td></tr>
            <tr><td>Point-estimate decisions</td><td>Over-confident coverage changes</td><td>Decisions compare the 90% interval with break-even. "Undecided" is a first-class answer.</td></tr>
            <tr><td>Trusting the interval</td><td>Untested uncertainty</td><td>Coverage is validated on repeated synthetic quarters, in the app (Measure) and in automated tests.</td></tr>
          </tbody>
        </table>
      </Section>

      <Section title="Assumptions">
        <ol className="plain">
          <li><strong>A1.</strong> No interference: one account's coverage does not change another's outcome. Enterprise accounts spanning several orgs are treated as one unit.</li>
          <li><strong>A2.</strong> Holdouts withhold proactive outreach only. Support, product and pricing are identical.</li>
          <li><strong>A3.</strong> Within a segment, uplift is proportional to the observable fit signal (used for ranking and extrapolation, not for estimation).</li>
          <li><strong>A4.</strong> Two-quarter ARR change is the outcome, and the contribution horizon converts it to gross profit ({s.econ.horizonMonths} months, editable).</li>
          <li><strong>A5.</strong> The winsorisation cap is fixed in the plan before outcomes are observed.</li>
          <li><strong>A6.</strong> In the synthetic world, faster-growing accounts are both more helpable and grow more organically (√fit), so naive comparisons are biased, as they plausibly would be in real usage data.</li>
        </ol>
        <p className="note">Synthetic world parameters (per segment: count / mean ARR / organic 2-qtr change / true uplift):</p>
        <table className="tbl">
          <tbody>
            {E.SEGMENTS.map((sg) => (
              <tr key={sg}><td>{E.SEGMENT_LABEL[sg]}</td><td className="sub">{E.SEGMENT_DEF[sg]}</td><td className="num">{w.segments[sg].count.toLocaleString()}</td><td className="num">{money(w.segments[sg].baseArr)}</td><td className="num">{money(w.segments[sg].organic)}</td><td className="num">{money(w.segments[sg].tau)}</td></tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Production integration contract">
        <table className="tbl">
          <thead><tr><th>Input</th><th>Source (public stack [P6])</th><th>Grain</th></tr></thead>
          <tbody>
            <tr><td>Account features and fit signals</td><td>BigQuery (dbt model)</td><td>company × day</td></tr>
            <tr><td>Org → company resolution</td><td>BigQuery</td><td>org</td></tr>
            <tr><td>Engagement (touches)</td><td>HubSpot activities via existing ingestion</td><td>activity</td></tr>
            <tr><td>Outcomes</td><td>Billing</td><td>company × quarter</td></tr>
            <tr><td>Output: owner, territory, holdout flag</td><td>Hightouch → HubSpot company properties; PLS workflows read the holdout flag</td><td>company</td></tr>
          </tbody>
        </table>
        <p className="note">Plans are YAML files in Git, in keeping with Supabase's stated direction of machine-readable artifacts in version control [P7]. Metadata and aggregates only: no table contents and no end-user data.</p>
      </Section>

      <Section title="Public evidence">
        <table className="tbl">
          <tbody>
            {EVIDENCE.map((e) => (
              <tr key={e.id}>
                <td className="mono" style={{ width: 40 }}>{e.id}</td>
                <td>{e.claim}<div className="sub"><a href={e.url} target="_blank" rel="noreferrer">{e.source}</a> · {e.date}</div></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Limitations">
        <ul className="plain">
          <li>Synthetic results show that the engine recovers known truth. They say nothing about the size of Supabase's uplift or the right region to hire in.</li>
          <li>Small segments need several quarters or pooling to reach decision-grade precision. The interval shows this honestly.</li>
          <li>How Supabase currently forms control groups, defines accounts and plans capacity is not public. This concept is built to plug into existing practice, not to replace it.</li>
        </ul>
      </Section>
    </div>
  );
}
