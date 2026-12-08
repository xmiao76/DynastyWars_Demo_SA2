// Enemy brains + Yu Jin boss phases. Operates on Fighter sim objects.
// Crowd rules: max 2 melee attackers + 1 ranged attacker at once.
// Enemies approach and position before attacking; no new attacks vs downed player.

import { ENEMY_MOVES, type EnemyMoveId } from './attacks';
import { Fighter, type SimEvent } from './fighter';

export interface AIContext {
  player: Fighter;
  foes: Fighter[];
  x0: number; x1: number; yTop: number; yBot: number;
  events: SimEvent[];
  time: number;
}

export interface BossFlags {
  reinforced: boolean;
  frenzy: boolean;
  lastPatterns: string[];
  hitsTakenWindow: number[];
  burstCooldown: number;
}

export function freshBossFlags(): BossFlags {
  return { reinforced: false, frenzy: false, lastPatterns: [], hitsTakenWindow: [], burstCooldown: 0 };
}

function clampLane(y: number, ctx: AIContext): number {
  return Math.max(ctx.yTop + 8, Math.min(ctx.yBot - 8, y));
}

function meleeSlotsTaken(ctx: AIContext): number {
  let n = 0;
  for (const f of ctx.foes) {
    if (!f.alive || f.kind === 'archer') continue;
    if (f.state === 'attack' && f.move && (f.move.id === 'swordSlash' || f.move.id === 'spearThrust' || f.move.id === 'bruteSwing' || f.move.id.startsWith('boss'))) n++;
  }
  return n;
}

function rangedSlotsTaken(ctx: AIContext): number {
  let n = 0;
  for (const f of ctx.foes) {
    if (!f.alive || f.kind !== 'archer') continue;
    if (f.state === 'attack') n++;
  }
  return n;
}

function stepToward(f: Fighter, tx: number, ty: number, speed: number, dt: number): void {
  const dx = tx - f.x;
  const dy = ty - f.y;
  const d = Math.hypot(dx, dy);
  if (d < 4) return;
  const s = Math.min(d, (speed * dt) / 60);
  f.x += (dx / d) * s;
  f.y += (dy / d) * s;
  if (Math.abs(dx) > 6) f.facing = dx > 0 ? 1 : -1;
}

function facePlayer(f: Fighter, p: Fighter): void {
  f.facing = p.x >= f.x ? 1 : -1;
}

/** Common melee approach: get into reach+lunge then strike if a slot is free. */
function meleeBehavior(
  f: Fighter, moveId: EnemyMoveId, range: number, ctx: AIContext, dt: number,
): void {
  const p = ctx.player;
  if (!p.alive || p.state === 'down' || p.state === 'wake') {
    // Hold position, do not start new attacks on a downed player.
    f.state = 'idle'; f.t = 0;
    return;
  }
  f.aiCooldown -= dt;
  const dx = Math.abs(p.x - f.x);
  const dy = Math.abs(p.y - f.y);
  facePlayer(f, p);
  if (dx > range || dy > 26) {
    f.state = 'walk'; f.t = 0;
    // Preferred spacing: melee slightly offset in depth to set up throws/avoid stacking.
    const wantY = clampLane(p.y + (f.id % 2 === 0 ? -24 : 24), ctx);
    stepToward(f, p.x - f.facing * (range * 0.8), wantY, f.walkSpeed, dt);
    return;
  }
  if (f.aiCooldown > 0) { f.state = 'idle'; return; }
  if (meleeSlotsTaken(ctx) >= 2) { f.state = 'idle'; f.aiCooldown = 30; return; }
  f.startAttack(ENEMY_MOVES[moveId]);
  f.aiCooldown = 90 + (f.id % 40);
  ctx.events.push({ type: 'strike', a: f.id, move: moveId });
}

function archerBehavior(f: Fighter, ctx: AIContext, dt: number): void {
  const p = ctx.player;
  f.aiCooldown -= dt;
  // Keep distance ~380px, drift to player's lane before releasing.
  const dx = p.x - f.x;
  facePlayer(f, p);
  if (Math.abs(dx) < 300) {
    f.state = 'walk'; f.t = 0;
    stepToward(f, f.x - Math.sign(dx) * 60, f.y, f.walkSpeed, dt);
    return;
  }
  if (Math.abs(p.y - f.y) > 10 && f.state !== 'attack') {
    f.state = 'walk'; f.t = 0;
    stepToward(f, f.x, p.y, f.walkSpeed * 0.7, dt);
    return;
  }
  if (f.aiCooldown > 0 || !p.alive || p.state === 'down') { f.state = 'idle'; return; }
  if (rangedSlotsTaken(ctx) >= 1) { f.aiCooldown = 40; f.state = 'idle'; return; }
  f.startAttack(ENEMY_MOVES.arrowShot);
  f.aiCooldown = 200 + (f.id % 60);
  ctx.events.push({ type: 'strike', a: f.id, move: 'arrowShot' });
}

export function updateEnemyAI(f: Fighter, ctx: AIContext, dt: number, boss: BossFlags): void {
  if (!f.alive) return;
  if (f.state === 'spawn') {
    // Walk onstage, then join the fight.
    f.state = 'walk'; f.t = 0;
    return;
  }
  if (f.busy || f.state === 'jump') return;
  // Recover walk/idle drift.
  switch (f.kind) {
    case 'sword': meleeBehavior(f, 'swordSlash', 70, ctx, dt); break;
    case 'spear': meleeBehavior(f, 'spearThrust', 112, ctx, dt); break;
    case 'archer': archerBehavior(f, ctx, dt); break;
    case 'brute': meleeBehavior(f, 'bruteSwing', 96, ctx, dt); break;
    case 'boss': updateBossAI(f, ctx, dt, boss); break;
    default: break;
  }
}

function pickBossPattern(f: Fighter, boss: BossFlags, canCharge: boolean, moves: string[]): string {
  // Prevent three consecutive repeats of one pattern.
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i];
    const L = boss.lastPatterns;
    if (L.length >= 2 && L[L.length - 1] === m && L[L.length - 2] === m) continue;
    if (m === 'charge' && !canCharge) continue;
    boss.lastPatterns.push(m);
    if (boss.lastPatterns.length > 4) boss.lastPatterns.shift();
    return m;
  }
  void f;
  return 'sabre';
}

function updateBossAI(f: Fighter, ctx: AIContext, dt: number, boss: BossFlags): void {
  const p = ctx.player;
  const frac = f.hp / f.maxHp;
  // Latch thresholds so skipping across them in one hit cannot duplicate events.
  if (!boss.reinforced && frac <= 0.6) boss.reinforced = true;
  if (!boss.frenzy && frac <= 0.3) boss.frenzy = true;
  if (boss.burstCooldown > 0) boss.burstCooldown -= dt;

  f.aiCooldown -= dt;
  if (!p.alive || p.state === 'down' || p.state === 'wake') { f.state = 'idle'; return; }
  facePlayer(f, p);
  const dx = Math.abs(p.x - f.x);
  const dy = Math.abs(p.y - f.y);

  if (dx > 130 || dy > 30) {
    // Close distance: walk, or lane charge when aligned and far.
    if (dy < 20 && dx > 260 && dx < 560 && f.aiCooldown <= 0) {
      const pattern = pickBossPattern(f, boss, true, ['sabre', 'charge', 'leap']);
      if (pattern === 'charge') {
        f.startAttack(ENEMY_MOVES.bossCharge);
        (f as { chargeDir?: number }).chargeDir = f.facing;
        f.aiCooldown = boss.frenzy ? 150 : 220;
        ctx.events.push({ type: 'strike', a: f.id, move: 'bossCharge' });
        return;
      }
      if (pattern === 'leap' && (boss.reinforced || boss.frenzy)) {
        // Leap toward the player: brief airborne arc handled in scene via z.
        f.startAttack(ENEMY_MOVES.bossLeap);
        f.vz = 6; f.z = 1;
        f.aiCooldown = 240;
        ctx.events.push({ type: 'strike', a: f.id, move: 'bossLeap' });
        return;
      }
    }
    f.state = 'walk'; f.t = 0;
    stepToward(f, p.x - f.facing * 90, clampLane(p.y, ctx), f.walkSpeed, dt);
    return;
  }
  if (f.aiCooldown > 0) { f.state = 'idle'; return; }
  if (meleeSlotsTaken(ctx) >= 2) { f.aiCooldown = 30; f.state = 'idle'; return; }
  const pattern = pickBossPattern(f, boss, false, ['sabre', 'sabre', 'leap']);
  void pattern;
  // Two-hit sabre sequence: sabre1 chains into sabre2.
  f.startAttack(ENEMY_MOVES.bossSabre1);
  (f as { sabreCombo?: boolean }).sabreCombo = true;
  f.aiCooldown = boss.frenzy ? 90 : 140;
  ctx.events.push({ type: 'strike', a: f.id, move: 'bossSabre1' });
}

/** Called when the boss lands sabre1: chain sabre2. */
export function bossChain(f: Fighter, ctx: AIContext): void {
  if (f.kind !== 'boss') return;
  if ((f as { sabreCombo?: boolean }).sabreCombo) {
    (f as { sabreCombo?: boolean }).sabreCombo = false;
    f.startAttack(ENEMY_MOVES.bossSabre2);
    ctx.events.push({ type: 'strike', a: f.id, move: 'bossSabre2' });
  }
}

/** Anti-stunlock guard burst: own tell + recovery, brief invuln. */
export function bossRegisterHit(f: Fighter, boss: BossFlags, time: number): boolean {
  if (f.kind !== 'boss') return false;
  boss.hitsTakenWindow.push(time);
  while (boss.hitsTakenWindow.length && time - boss.hitsTakenWindow[0] > 150) {
    boss.hitsTakenWindow.shift();
  }
  if (boss.hitsTakenWindow.length >= 6 && boss.burstCooldown <= 0) {
    boss.hitsTakenWindow.length = 0;
    boss.burstCooldown = 600;
    return true;
  }
  return false;
}
