// PUBLIC evidence used for context. No figure below is used as an input to the synthetic world.
export interface Evidence { id: string; claim: string; source: string; url: string; date: string }

export const EVIDENCE: Evidence[] = [
  {
    id: 'P1',
    claim: 'Supabase describes a product-led sales motion: usage triggers prompt an offer of help, and reps are compensated on incremental uplift over a control group rather than on all revenue from touched accounts.',
    source: 'First Round Review, interview with Paul Copplestone',
    url: 'https://review.firstround.com/how-supabase-became-the-essential-infrastructure-for-the-ai-era-paul-copplestone-co-founder-ceo/',
    date: '2026-06-25',
  },
  {
    id: 'P2',
    claim: 'Supabase reports adding more than 1M users and nearly 5M databases a month, with around 70% of new databases created by agents or AI-driven tools.',
    source: 'Supabase funding and Turso announcement (as reposted)',
    url: 'https://supabase.com/blog/supabase-is-acquiring-turso',
    date: '2026-10-02',
  },
  {
    id: 'P3',
    claim: 'Supabase for Platforms lets AI app builders provision backends on behalf of users. Platform-created projects are owned by the platform until a user claims them.',
    source: 'Supabase blog; Bolt support docs',
    url: 'https://supabase.com/blog/supabase-for-platforms',
    date: '2025–2026',
  },
  {
    id: 'P4',
    claim: 'Public customer stories describe enterprises where many non-technical employees build software on Supabase, and teams that each run their own project.',
    source: 'Supabase customer stories (eXp Realty, delight.ai)',
    url: 'https://supabase.com/customers/exprealty',
    date: '2025-12 / 2026-07',
  },
  {
    id: 'P5',
    claim: 'Open commercial roles include Account Executives for German-speaking markets, AU/NZ and ASEAN, plus Japanese-speaking database support.',
    source: 'supabase.com/careers',
    url: 'https://supabase.com/careers',
    date: 'viewed 2026-12-02',
  },
  {
    id: 'P6',
    claim: 'The GTM stack named in public postings: HubSpot, BigQuery, Hightouch, Hex; GTM Engineering owns product-led-sales trigger infrastructure.',
    source: 'Supabase job postings (GTM, Strategic Planning; GTM Engineer)',
    url: 'https://jobs.ashbyhq.com/supabase/1dfafad5-e177-4d31-bc94-e8b6d0a7a046',
    date: '2026',
  },
  {
    id: 'P7',
    claim: 'Supabase is building an AI-native internal operating system in which working artifacts are machine-readable files in version control.',
    source: 'Supabase posting: Head of AI Native Operations',
    url: 'https://supabase.com/careers',
    date: '2026-10',
  },
  {
    id: 'P8',
    claim: 'Uplift modelling estimates the incremental effect of a treatment for an individual or segment, as opposed to predicting conversion.',
    source: 'Chen et al., CausalML (Uber), arXiv:2002.11631',
    url: 'https://arxiv.org/abs/2002.11631',
    date: '2020',
  },
];
