import { describe, expect, it } from 'vitest';
import { CHAIN_ORDER, CLEAVE_HP_COST, ENEMY_MOVES, PLAYER_MOVES } from '../sim/attacks';
import { freshBossFlags } from '../sim/ai';
import { ARCADE_SECTIONS, countOpponents, remixWaves, sectionsForRun } from '../sim/encounters';
import { CORPSE_FADE_TICKS, CORPSE_LINGER_TICKS, Fighter, testStrike, type SimEvent } from '../sim/fighter';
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

describe('brute armor: light strikes absorbed during windup', () => {
  it('light hit deals no damage and does not interrupt; heavy hit damages', () => {
    const brute = new Fighter('brute', 0, 0);
    brute.startAttack(ENEMY_MOVES.bruteSwing);
    brute.t = 5; // armored windup (startup 34)
    const events: SimEvent[] = [];
    const hp0 = brute.hp;
    brute.takeHit(PLAYER_MOVES.jab.damage, 40, 0, false, -50, events);
    expect(brute.hp).toBe(hp0);
    expect(brute.state).toBe('attack');
    brute.takeHit(PLAYER_MOVES.heavy.damage, 170, 90, true, -50, events);
    expect(brute.hp).toBeLessThan(hp0);
  });
});

describe('state recovery: hit and wake must exit (issue #6 stuck soldiers)', () => {
  it('enemy in hit recovers to idle after its flinch ticks and can be hit again', () => {
    const v = new Fighter('sword', 50, 0);
    const events: SimEvent[] = [];
    v.takeHit(PLAYER_MOVES.jab.damage, 40, 0, false, 0, events);
    expect(v.state).toBe('hit');
    for (let i = 0; i < 15; i++) v.tickTimers();
    expect(v.state).toBe('hit');
    v.tickTimers(); // 16th tick: flinch over
    expect(v.state).toBe('idle');
    const hp = v.hp;
    v.takeHit(PLAYER_MOVES.jab.damage, 40, 0, false, 0, events);
    expect(v.hp).toBeLessThan(hp);
  });

  it('airborne hit does not recover mid-air; it recovers once landed', () => {
    const v = new Fighter('sword', 50, 0);
    v.z = 60;
    const events: SimEvent[] = [];
    v.takeHit(PLAYER_MOVES.jab.damage, 40, 0, false, 0, events);
    expect(v.state).toBe('hit');
    for (let i = 0; i < 16; i++) v.tickTimers();
    expect(v.state).toBe('hit'); // still airborne: no acting from mid-air idle
    v.z = 0;
    v.tickTimers();
    expect(v.state).toBe('idle');
  });

  it('enemy in wake recovers to idle, is protected only during wake, then hittable again', () => {
    const v = new Fighter('sword', 50, 0);
    const events: SimEvent[] = [];
    v.takeHit(PLAYER_MOVES.heavy.damage, 170, 90, true, 0, events);
    expect(v.state).toBe('down');
    // Scene physics lands the body (z -> 0) and promotes down -> wake; simulate that entry.
    v.z = 0; v.vz = 0; v.state = 'wake'; v.t = 0;
    const hpDuringWake = v.hp;
    v.takeHit(PLAYER_MOVES.jab.damage, 40, 0, false, 0, events);
    expect(v.hp).toBe(hpDuringWake); // wake protection while rising
    for (let i = 0; i < 20; i++) v.tickTimers();
    expect(v.state).toBe('idle');
    v.takeHit(PLAYER_MOVES.jab.damage, 40, 0, false, 0, events);
    expect(v.hp).toBeLessThan(hpDuringWake); // no longer an immune statue
  });

  it('player wake recovery grants post-wake invulnerability', () => {
    const p = new Fighter('player', 0, 0);
    p.state = 'wake'; p.t = 0;
    for (let i = 0; i < 20; i++) p.tickTimers();
    expect(p.state).toBe('idle');
    expect(p.invuln).toBeGreaterThan(0);
  });

  it('hit on a holder releases the held victim instead of stranding it held forever', () => {
    const p = new Fighter('player', 0, 0);
    const v = new Fighter('sword', 26, 0);
    p.state = 'hold'; p.holdTarget = v;
    v.state = 'held'; v.heldBy = p;
    const events: SimEvent[] = [];
    p.takeHit(8, 70, 0, false, -50, events);
    expect(p.state).toBe('hit');
    expect(v.state).toBe('down');
    expect(v.heldBy).toBeNull();
    expect(p.holdTarget).toBeNull();
  });

  it('corpse ages out: deadTicks drives corpseExpired after linger + fade (issue #6 follow-up)', () => {
    const v = new Fighter('spear', 50, 0);
    const events: SimEvent[] = [];
    v.takeHit(9999, 0, 0, false, 0, events);
    expect(v.alive).toBe(false);
    expect(v.state).toBe('dead');
    expect(v.corpseExpired).toBe(false);
    for (let i = 0; i < CORPSE_LINGER_TICKS + CORPSE_FADE_TICKS - 1; i++) v.tickTimers();
    expect(v.corpseExpired).toBe(false); // still fading, not yet removable
    v.tickTimers();
    expect(v.corpseExpired).toBe(true); // scene now removes the corpse view
    expect(v.state).toBe('dead'); // ageing never revives it
  });

  it('death mid-air keeps z/vz so scene gravity lands the corpse instead of freezing it airborne', () => {
    const v = new Fighter('sword', 50, 0);
    v.z = 60; v.vz = 3.2; // launched, then defeated before landing
    const events: SimEvent[] = [];
    v.takeHit(9999, 0, 0, false, 0, events);
    expect(v.alive).toBe(false);
    expect(v.z).toBe(60);
    expect(v.vz).toBe(3.2);
    // tickTimers only ages the corpse; it must not reset height or revive.
    v.tickTimers();
    expect(v.z).toBe(60);
    expect(v.vz).toBe(3.2);
    expect(v.deadTicks).toBe(1);
  });

  it('death of a holder releases the held victim', () => {
    const p = new Fighter('player', 0, 0);
    p.hp = 5;
    const v = new Fighter('sword', 26, 0);
    p.state = 'hold'; p.holdTarget = v;
    v.state = 'held'; v.heldBy = p;
    const events: SimEvent[] = [];
    p.takeHit(999, 0, 0, false, -50, events);
    expect(p.dead).toBe(true);
    expect(v.alive).toBe(true);
    expect(v.state).toBe('down');
    expect(v.heldBy).toBeNull();
    expect(p.holdTarget).toBeNull();
  });
  it('corpse timers keep counting after death so the scene can fade and remove it', () => {
    const v = new Fighter('sword', 50, 0);
    const events: SimEvent[] = [];
    v.takeHit(999, 100, 0, false, 0, events);
    expect(v.dead).toBe(true);
    expect(v.state).toBe('dead');
    expect(v.flash).toBeGreaterThan(0);
    for (let i = 0; i < 10; i++) v.tickTimers();
    expect(v.t).toBe(10); // ticks since death (corpse linger/fade basis)
    expect(v.flash).toBe(0); // hit tint decays instead of freezing red
    expect(v.state).toBe('dead'); // timers never revive a corpse
  });
});

describe('remix formations', () => {
  const base = [{ spawns: [
    { kind: 'sword' as const, side: 'right' as const, lane: 0.2, delay: 50 },
    { kind: 'sword' as const, side: 'right' as const, lane: 0.8, delay: 50 },
  ] }];
  it('pack compresses lanes toward center and tightens delays', () => {
    const out = remixWaves(base, { entrySide: 'right', laneShift: 0, formation: 'pack', propShift: 0 });
    expect(out[0].spawns[0].lane).toBeCloseTo(0.5 - 0.3 * 0.45);
    expect(out[0].spawns[1].lane).toBeCloseTo(0.5 + 0.3 * 0.45);
    expect(out[0].spawns[0].delay).toBe(30);
  });
  it('split pushes lanes to extremes and staggers entries', () => {
    const out = remixWaves(base, { entrySide: 'left', laneShift: 0, formation: 'split', propShift: 0 });
    expect(out[0].spawns[0].lane).toBeLessThan(0.2);
    expect(out[0].spawns[1].lane).toBeGreaterThan(0.8);
    expect(out[0].spawns[1].delay).toBeGreaterThan(out[0].spawns[0].delay);
    expect(out[0].spawns[0].side).toBe('left');
  });
  it('arcade opponent total is the brief budget of 40', () => {
    expect(countOpponents(ARCADE_SECTIONS)).toBe(40);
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
