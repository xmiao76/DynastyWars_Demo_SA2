// Run state: score, combo, medals, ranks, records, checkpoints, continue rollback.

export interface MedalState {
  lineBreaker: boolean; // one thrown soldier hits 2+ enemies
  deckTactician: boolean; // one barrel explosion defeats 2+ enemies
  steadyNerve: boolean | null; // boss defeated without damage in command deck; null = undecided
}

export interface ScoreBreakdown {
  defeats: number;
  throwThrough: number;
  barrelHits: number;
  bossPunish: number;
  noDamageBonus: number;
}

export interface RunStats {
  score: number;
  bestCombo: number;
  kills: number;
  continues: number;
  continued: boolean;
  clearTimeTicks: number;
  breakdown: ScoreBreakdown;
  medals: MedalState;
  bossDamaged: boolean; // player took damage during command deck
}

export function freshRun(): RunStats {
  return {
    score: 0, bestCombo: 0, kills: 0, continues: 0, continued: false,
    clearTimeTicks: 0,
    breakdown: { defeats: 0, throwThrough: 0, barrelHits: 0, bossPunish: 0, noDamageBonus: 0 },
    medals: { lineBreaker: false, deckTactician: false, steadyNerve: null },
    bossDamaged: false,
  };
}

export interface Checkpoint {
  sectionIndex: number;
  score: number;
  kills: number;
  breakdown: ScoreBreakdown;
  bestCombo: number;
  // Medal progress that must roll back on continue is stored separately.
  medals: MedalState;
}

export function makeCheckpoint(sectionIndex: number, run: RunStats): Checkpoint {
  return {
    sectionIndex,
    score: run.score,
    kills: run.kills,
    breakdown: { ...run.breakdown },
    bestCombo: run.bestCombo,
    medals: { ...run.medals },
  };
}

export function rollbackTo(run: RunStats, cp: Checkpoint): void {
  run.score = cp.score;
  run.kills = cp.kills;
  run.breakdown = { ...cp.breakdown };
  run.bestCombo = cp.bestCombo;
  run.medals = { ...cp.medals };
  run.continues++;
  run.continued = true;
}

/** Rank thresholds calibrated for a ~6-minute first clear. */
export function rankFor(score: number, continued: boolean): { rank: string; next: number | null } {
  if (continued) return score >= 4000
    ? { rank: 'C · 勇', next: null }
    : { rank: 'D · 卒', next: 4000 };
  if (score >= 12000) return { rank: 'S · 武圣', next: null };
  if (score >= 9000) return { rank: 'A · 虎将', next: 12000 };
  if (score >= 6000) return { rank: 'B · 骁骑', next: 9000 };
  if (score >= 3500) return { rank: 'C · 勇', next: 6000 };
  return { rank: 'D · 卒', next: 3500 };
}

const LS_PREFIX = 'rca1:';

export function loadBest(key: string): number {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    if (!raw) return 0;
    const v = parseInt(raw, 10);
    return Number.isFinite(v) && v > 0 ? v : 0;
  } catch { return 0; }
}

export function saveBest(key: string, score: number): void {
  try { localStorage.setItem(LS_PREFIX + key, String(score)); } catch { /* unavailable */ }
}

export function loadMedals(): MedalState {
  try {
    const raw = localStorage.getItem(LS_PREFIX + 'medals');
    if (!raw) return { lineBreaker: false, deckTactician: false, steadyNerve: null };
    const p = JSON.parse(raw) as Partial<MedalState>;
    return {
      lineBreaker: !!p.lineBreaker,
      deckTactician: !!p.deckTactician,
      steadyNerve: typeof p.steadyNerve === 'boolean' ? p.steadyNerve : null,
    };
  } catch { return { lineBreaker: false, deckTactician: false, steadyNerve: null }; }
}

export function saveMedals(m: MedalState): void {
  try {
    localStorage.setItem(LS_PREFIX + 'medals', JSON.stringify({
      lineBreaker: m.lineBreaker, deckTactician: m.deckTactician, steadyNerve: m.steadyNerve,
    }));
  } catch { /* unavailable */ }
}
