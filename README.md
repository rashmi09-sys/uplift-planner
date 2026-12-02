# Uplift Planner

An independent concept for Supabase GTM: **commercial planning measured in incremental contribution, with randomised holdouts built into every plan.**

> Supabase already compensates product-led sales on incremental uplift over a control group ([First Round Review, Jun 2026](https://review.firstround.com/how-supabase-became-the-essential-infrastructure-for-the-ai-era-paul-copplestone-co-founder-ceo/)). This prototype extends that philosophy from compensation into planning: territories, coverage, targets and hiring.

**Workflow:** strategic question → scenario → plan (YAML) → projected net incremental contribution → allocation → approval → measurement → learning → next quarter.

## What is real, synthetic, hypothetical

| | |
|---|---|
| **Real** | The engine: plan parser/validator, deterministic compiler, stratified randomisation, capacity allocation, ITT/CACE estimators with CUPED, placebo checks, Bayesian updating, scenario model, sensitivity analysis, marginal-hire analysis. |
| **Synthetic** | The company population (12,000 trigger-qualified companies per quarter, ids `syn-xxxxx`) and their outcomes, generated with **known ground-truth uplift** so estimators can be validated. No real company is given synthetic metrics. |
| **Hypothetical** | Economics (margin, rep cost, accounts per rep, horizon) and future volumes, all editable in the UI. |
| **Public** | Context facts about Supabase, cited in-app (Method & evidence). None is used as a model input. |

No Supabase internal data or metric is used or implied.

## Methodology (short)

1. **Rank** eligible accounts on pre-treatment data only.
2. **Fix the stratum** before randomising: the top ⌈capacity ÷ (1 − h)⌉ ranks per region.
3. **Randomise** in blocks of consecutive ranks, with exactly round(h·block) holdouts per block chosen by a hash of (salt, id). The draw is reproducible and auditable.
4. **Allocate** reps to treatment-arm accounts in rank order.
5. **Estimate** ITT (effect of assignment) and CACE (effect of engagement, Wald/IV) inside the stratum. Overflow accounts outside the stratum serve as a placebo check and are never compared with allocated accounts.
6. **Decide** with the 90% interval against the break-even effect per engaged account. "Undecided" is a valid outcome.
7. **Learn:** a normal–normal update of segment beliefs. An exploration budget randomises inside segments that are not staffed, so wrong beliefs get corrected.

Holdouts withhold **proactive outreach only**. Support, product and pricing are unchanged, and inbound help is always given (measured as non-compliance). The plan parser rejects anything else.

## Run

```bash
npm install
npm test        # 27 engine tests, including estimator calibration over 150 synthetic quarters
npm run dev     # http://localhost:5173
npm run build   # static site in dist/
```

## Tests cover

- Every company assigned exactly once; capacity never exceeded; holdouts never staffed.
- Stratum identical under any salt (fixed before randomisation); exact holdout share per block.
- Deterministic compile and simulation.
- YAML round-trip; validation rejects unknown segments, bad rates, and any holdout that withholds more than proactive outreach.
- 90% interval coverage of the true effect (conservative by design for the in-sample estimand), bias below 35% of one SE, placebo false-alarm rate near the nominal 10%.
- Naive "rep-covered vs everyone else" comparisons overstate the effect where organic growth correlates with rank.
- Scenario forecasts are unchanged when hidden truth is tampered with (they never read it).

## Structure

```
src/engine/   world · plan · compile · simulate · estimate · scenario · calibration (pure TS, no UI)
src/pages/    Brief · Scenario · Plan · Measure · Learn · Method
tests/        engine.test.ts
```

## Production path

Replace `simulate.ts` with quarter-end billing outcomes, and `generateUniverse` with a BigQuery contract (account features, org→company resolution, HubSpot touches). Publish `owner / territory / holdout` to HubSpot via Hightouch. Plans live as YAML in Git and are approved by pull request.
