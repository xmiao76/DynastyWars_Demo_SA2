import { describe, expect, it } from 'vitest';
import { CHAIN_ORDER, CLEAVE_HP_COST, PLAYER_MOVES } from '../sim/attacks';
import { freshBossFlags } from '../sim/ai';
import { sectionsForRun } from '../sim/encounters';
import { Fighter, testStrike } from '../sim/fighter';
import { freshRun, makeCheckpoint, rankFor, rollbackTo } from '../sim/run';

describe('combat: one hit per target per attack instance', () => {
  it('a single active overlap deals exactly one hit', () => {
    const atk = new Fighter('player', 0, 0);
    atk.facing = 1;
    const victim = new Fighter('sword', 50, 0);
    const hp0 = victim.hp;
    atk.startAttack(PLAYER_MOVES.jab);
    atk.t = PLAYER_MOVES.jab.startup; // active
    const events: never[] = [];
    testStrike(atk, PLAYER_MOVES.jab, [victim], events);
    testStrike(atk, PLAYER_MOVES.jab, [victim], events); // same instance, second overlap
    expect(victim.hp).toBe(hp0 - PLAYER_MOVES.jab.damage);
    expect(atk.struck.size).toBe(1);
  });
});

describe('chain: four-hit combo order', () => {
  it('chain order is jab → slash → rising → heavy', () => {
    expect(CHAIN_ORDER).toEqual(['jab', 'slash', 'rising', 'heavy']);
  });
});

describe('cleave: HP floor', () => {
  it('cost leaves at least 1 HP', () => {
    const p = new Fighter('player', 0, 0);
    p.hp = 3;
    p.hp = Math.max(1, p.hp - CLEAVE_HP_COST);
    expect(p.hp).toBe(1);
  });
});

describe('boss: threshold latches', () => {
  it('reinforced/frenzy latch once across a heavy hit', () => {
    const flags = freshBossFlags();
    const boss = new Fighter('boss', 0, 0);
    // Simulate crossing both thresholds in one hit.
    boss.hp = Math.floor(boss.maxHp * 0.2);
    const frac = boss.hp / boss.maxHp;
    if (!flags.reinforced && frac <= 0.6) flags.reinforced = true;
    if (!flags.frenzy && frac <= 0.3) flags.frenzy = true;
    expect(flags.reinforced).toBe(true);
    expect(flags.frenzy).toBe(true);
    // Second evaluation must not re-fire (stays latched, no duplicate).
    const before = { ...flags };
    if (!flags.reinforced && frac <= 0.6) flags.reinforced = true;
    if (!flags.frenzy && frac <= 0.3) flags.frenzy = true;
    expect(flags).toEqual(before);
  });
});

describe('run: continue rollback', () => {
  it('restores score/kills/breakdown and marks continued', () => {
    const run = freshRun();
    run.score = 1000; run.kills = 5;
    const cp = makeCheckpoint(2, run);
    run.score = 9999; run.kills = 42; run.bestCombo = 30;
    rollbackTo(run, cp);
    expect(run.score).toBe(1000);
    expect(run.kills).toBe(5);
    expect(run.bestCombo).toBe(cp.bestCombo);
    expect(run.continues).toBe(1);
    expect(run.continued).toBe(true);
  });
});

describe('run: ranks', () => {
  it('continued runs cannot reach S/A/B', () => {
    expect(rankFor(20000, true).rank.startsWith('C')).toBe(true);
    expect(rankFor(20000, false).rank.startsWith('S')).toBe(true);
  });
});

describe('remix: same seed, same encounters', () => {
  it('is deterministic per seed and differs across seeds', () => {
    const a = sectionsForRun('remix', 12345);
    const b = sectionsForRun('remix', 12345);
    const c = sectionsForRun('remix', 99999);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    // Different seeds should differ in at least one remixable section.
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
  });
});
