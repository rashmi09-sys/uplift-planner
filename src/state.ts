import * as E from './engine';

export type Stage = 'scenario' | 'planned' | 'approved' | 'measured';

export interface QuarterRecord {
  quarter: number;
  version: string;
  sha: string;
  approvedAt: string;
  planYaml: string;
  planned: { net: number; gross: number; netP10: number; netP90: number; allocated: number; predIncrementalArr: number };
  estimates?: E.SegmentEstimate[];
  engage?: { rate: number; n: number };
  beliefsBefore: E.Beliefs;
  beliefsAfter?: E.Beliefs;
}

export interface AppState {
  stage: Stage;
  beliefs: E.Beliefs;
  econ: E.Economics;
  mult: E.Multipliers;
  reps: Record<E.Region, number>;
  strategy: E.Strategy;
  holdoutRate: number;
  explorationShare: number;
  planYaml: string | null;
  history: QuarterRecord[];
}

export const initialState = (): AppState => ({
  stage: 'scenario',
  beliefs: E.INITIAL_BELIEFS,
  econ: E.DEFAULT_ECONOMICS,
  mult: E.BASE_MULTIPLIERS,
  reps: { ...E.DEFAULT_REPS },
  strategy: 'uplift_ranked',
  holdoutRate: 0.2,
  explorationShare: 0.1,
  planYaml: null,
  history: [],
});

const KEY = 'uplift-planner-v1';
export function load(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...initialState(), ...JSON.parse(raw) };
  } catch {
    /* storage unavailable: start fresh */
  }
  return initialState();
}
export function save(s: AppState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/** The quarter's actual (synthetic) population. Scenarios explore futures; plans execute on this. */
const uniCache = new Map<number, E.Company[]>();
export function quarterUniverse(q: number): E.Company[] {
  let u = uniCache.get(q);
  if (!u) {
    u = E.generateUniverse(E.DEFAULT_WORLD, 1000 + q * 101);
    uniCache.set(q, u);
  }
  return u;
}

export function scenarioInput(s: AppState, over: Partial<E.ScenarioInput> = {}): E.ScenarioInput {
  return {
    world: E.DEFAULT_WORLD,
    mult: s.mult,
    econ: s.econ,
    beliefs: s.beliefs,
    reps: s.reps,
    strategy: s.strategy,
    holdoutRate: s.holdoutRate,
    explorationShare: s.explorationShare,
    seed: 4242 + s.beliefs.quarter,
    ...over,
  };
}
