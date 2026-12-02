# Memo: planning GTM in incremental revenue

**To:** Rory Wilding · **Re:** an extension of Supabase's uplift philosophy into planning · **Live demo:** see link

**The idea.** Supabase already compensates product-led sales on incremental uplift over a control group, not on all revenue from accounts reps touch. That is unusually disciplined. Planning decisions usually run on a different currency: where to hire, which segments get humans, what targets to set. Those are usually made on gross revenue or account size. In a business where most revenue arrives self-serve and ~70% of new databases are created by agents, gross figures can make reps look valuable exactly where revenue would have arrived anyway.

**What I built.** A working planning engine with a review UI. It answers seven questions with traceable numbers:

1. **Where to hire next:** the marginal net contribution of one more rep per region, ramp-adjusted, with an interval.
2. **Who benefits from humans:** segments whose effect per engaged account clears break-even with 90% confidence.
3. **Who should get automation:** segments that don't clear break-even, with a small randomised exploration budget so the answer can change.
4. **Where effort chases organic revenue:** the organic share of forecast growth on rep-covered accounts, by strategy.
5. **If AI-created databases double:** automated volume, human-worthy demand vs capacity, and the net effect (driven mainly by AI-to-production conversion).
6. **As platforms, citizen builders and new products grow:** re-optimised plans, the new best hire, and a sensitivity ranking of what matters.
7. **How each quarter improves the next:** measured effects update the beliefs that drive the next plan; planned vs measured error is tracked.

**Why the method holds up.** The plan is a YAML file that compiles to account-level assignments.
- **Ranking and stratum:** eligible accounts are ranked on pre-treatment data, and the experimental stratum is fixed before randomisation.
- **Randomisation:** holdouts are drawn in blocks by an auditable hash, and only then is capacity allocated. That keeps the comparison valid even when capacity, not chance, decides who gets a rep.
- **Estimates:** both the effect of assignment (ITT) and the effect of engagement (CACE) are estimated.
- **Checks:** overflow accounts are a placebo check, and interval coverage is tested against known truth.
- **Developer trust:** holdouts withhold proactive outreach only. Support, product and pricing are never affected.

**What it is not.** Customer data is synthetic, generated with known ground truth to validate the estimators. Economics are editable assumptions. It makes no claim about Supabase's numbers or about how Supabase currently plans. It is designed to plug into the existing HubSpot / BigQuery / Hightouch / Hex stack.

**Proposed first 30 days with real data.**
1. Encode the current plan as code (shadow mode).
2. Reproduce today's uplift readout exactly.
3. Add one randomised stratum to the largest trigger segment at a 10–20% holdout.
4. Produce a first capacity curve for the regions Supabase is hiring in.

**One question I'd want to learn from you:** how the current control group is formed, and at what unit (org or company). Everything else builds on that.
