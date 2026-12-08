// Fixed-tick (60Hz) fighter simulation. Rendering-independent.
// Positions: x = horizontal, y = ground depth (lane), z = airborne height.
// Shadows sit at (x, y); bodies draw at (x, y - z), sorted by y.

import { AttackData, BodySpec, ENEMY_BODY, PLAYER_HP } from './attacks';

export type FighterKind = 'player' | 'sword' | 'spear' | 'archer' | 'brute' | 'boss';

export type FighterState =
  | 'idle' | 'walk' | 'dash' | 'jump'
  | 'attack' | 'hit' | 'down' | 'wake' | 'held' | 'hold' | 'thrown'
  | 'dead' | 'victory' | 'spawn';

/** Ticks in 'hit' before recovering to idle (grounded only). */
export const HIT_RECOVERY_TICKS = 16;
/** Ticks in 'wake' (getting up, invulnerable) before recovering to idle. */
export const WAKE_RECOVERY_TICKS = 20;
/** Post-wake invulnerability granted to the player only. */
export const WAKE_INVULN_TICKS = 50;
/** Ticks an enemy corpse rests on the deck before it starts to fade. */
export const CORPSE_LINGER_TICKS = 150;
/** Ticks an enemy corpse fades out before it is removed. */
export const CORPSE_FADE_TICKS = 45;

export interface SimEvent {
  type:
    | 'strike' // attack became active
    | 'hit' // attack damaged a target
    | 'whiff' // attack ended with no connect
    | 'knockdown' | 'defeat' | 'grab' | 'pummel' | 'throw' | 'throwHit'
    | 'cleaveCost' | 'grabResist' | 'wake' | 'land';
  a?: number; // actor id
  b?: number; // target id
  move?: string;
  damage?: number;
  x?: number; y?: number;
}

let nextId = 1;
export function resetFighterIds(): void { nextId = 1; }

export class Fighter {
  id = nextId++;
  kind: FighterKind;
  x = 0; y = 0; z = 0; vz = 0;
  facing: 1 | -1 = 1;
  hp: number; maxHp: number;
  state: FighterState = 'spawn';
  t = 0; // ticks in state
  move: AttackData | null = null;
  struck = new Set<number>();
  didHit = false;
  bufferedChain: null | string = null;
  invuln = 0;
  flash = 0;
  // grab links
  holdTarget: Fighter | null = null; // this fighter holds victim
  heldBy: Fighter | null = null; // this fighter is held
  // thrown body
  thrownBy: Fighter | null = null;
  thrownStruck = new Set<number>();
  throwDir: 1 | -1 = 1;
  // enemy AI
  aiCooldown = 0;
  aiPlan: string | null = null;
  attackSlot = false; // holds a melee attack slot
  walkSpeed: number;
  grabResist: boolean;
  dead = false;
  // jump
  airMove: AttackData | null = null;
  airStruck = new Set<number>();
  airDidHit = false;
  // movement intent (set by controller/AI each tick)
  mx = 0; my = 0;
  wantDash = false;
  // downed wake protection
  downTicks = 0;
  // ticks spent dead (drives corpse fade/removal for enemies)
  deadTicks = 0;

  constructor(kind: FighterKind, x: number, y: number) {
    this.kind = kind;
    this.x = x; this.y = y;
    if (kind === 'player') {
      this.maxHp = PLAYER_HP; this.walkSpeed = 175; this.grabResist = false;
    } else {
      const spec: BodySpec = ENEMY_BODY[kind];
      this.maxHp = spec.hp; this.walkSpeed = spec.walkSpeed; this.grabResist = spec.grabResist;
    }
    this.hp = this.maxHp;
  }

  get isPlayer(): boolean { return this.kind === 'player'; }
  get alive(): boolean { return !this.dead; }
  get busy(): boolean {
    return this.state === 'attack' || this.state === 'hit' || this.state === 'down'
      || this.state === 'held' || this.state === 'hold' || this.state === 'thrown'
      || this.state === 'dead' || this.state === 'wake';
  }
  get vulnerable(): boolean {
    return this.alive && this.state !== 'down' && this.state !== 'wake'
      && this.state !== 'held' && this.invuln <= 0;
  }
  /** Enemy corpse has lingered and faded out; the scene removes its view. */
  get corpseExpired(): boolean {
    return !this.alive && this.deadTicks >= CORPSE_LINGER_TICKS + CORPSE_FADE_TICKS;
  }

  /** Begin an attack instance. */
  startAttack(move: AttackData): void {
    this.move = move;
    this.struck.clear();
    this.didHit = false;
    this.state = 'attack';
    this.t = 0;
  }

  /** Active window? */
  get striking(): boolean {
    if (this.state !== 'attack' || !this.move) return false;
    return this.t >= this.move.startup && this.t < this.move.startup + this.move.active;
  }

  get attackDone(): boolean {
    if (this.state !== 'attack' || !this.move) return true;
    return this.t >= this.move.startup + this.move.active + this.move.recovery;
  }

  /** Drop any held victim to the ground (holder hit, downed, or defeated).
   *  Without this the victim would remain 'held' — unhittable and AI-frozen —
   *  forever, because only the holder's own 'hold' state ever released it. */
  private releaseHeldVictim(): void {
    const v = this.holdTarget;
    if (!v) return;
    this.holdTarget = null;
    if (v.heldBy === this) v.heldBy = null;
    if (v.alive && v.state === 'held') {
      v.state = 'down';
      v.t = 0;
      v.downTicks = 0;
      v.vz = 0;
    }
  }

  /** Apply damage; returns true if this hit defeats. */
  takeHit(dmg: number, kx: number, kz: number, knockdown: boolean, fromX: number, events: SimEvent[]): boolean {
    if (!this.alive || this.invuln > 0) return false;
    if (this.state === 'down' || this.state === 'wake') return false;
    // Brute armor: light strikes are absorbed during the armored windup
    // (no damage, no flinch). Heavy strikes damage but do not flinch.
    const armoredWindup = this.kind === 'brute' && this.state === 'attack'
      && this.move?.armor === true && this.t < this.move.startup;
    if (armoredWindup && dmg <= 14) {
      this.flash = 2;
      return false;
    }
    this.hp -= dmg;
    this.flash = 4;
    const dir: 1 | -1 = this.x >= fromX ? 1 : -1;
    if (this.hp <= 0) {
      this.hp = 0;
      this.dead = true;
      this.state = 'dead';
      this.t = 0;
      this.deadTicks = 0;
      this.move = null;
      this.airMove = null;
      this.thrownBy = null;
      this.releaseHeldVictim();
      this.x += dir * Math.min(kx, 120);
      if (this.heldBy) { this.heldBy.holdTarget = null; this.heldBy = null; }
      events.push({ type: 'defeat', a: this.id, x: this.x, y: this.y });
      return true;
    }
    // Held victims take pummel damage without leaving the grab.
    if (this.state === 'held') return false;
    if (knockdown || kz > 0) {
      this.releaseHeldVictim();
      this.move = null;
      this.airMove = null;
      this.thrownBy = null;
      this.state = 'down';
      this.t = 0;
      this.downTicks = 0;
      this.vz = Math.max(kz / 60, 3.2);
      this.z = Math.max(this.z, 1);
      this.x += dir * Math.min(kx * 0.4, 60);
      (this as { knockVx?: number }).knockVx = dir * (kx / 60);
      events.push({ type: 'knockdown', a: this.id, x: this.x, y: this.y });
    } else {
      // Brute armor: absorb light strikes during windup without flinching.
      if (this.kind === 'brute' && this.state === 'attack' && this.move?.armor && this.t < this.move.startup) {
        return false;
      }
      this.releaseHeldVictim();
      this.move = null;
      this.airMove = null;
      this.thrownBy = null;
      this.state = 'hit';
      this.t = 0;
      this.x += dir * Math.min(kx * 0.25, 30);
    }
    return false;
  }

  tickTimers(): void {
    if (this.invuln > 0) this.invuln--;
    if (this.flash > 0) this.flash--;
    this.t++;
    // Timed recovery out of hit/wake, shared by player and enemies. The
    // player scene code checks the same thresholds to block input, but the
    // exit itself must live here: enemy AI skips busy states (hit/wake are
    // busy), so without this enemies stayed in hit forever, or in wake
    // forever — wake is invulnerable, leaving an unhittable statue.
    // Hit recovery additionally waits for landing so nobody acts mid-air.
    if (!this.alive) { this.deadTicks++; return; }
    if (this.state === 'hit' && this.t >= HIT_RECOVERY_TICKS && this.z <= 0) {
      this.state = 'idle';
      this.t = 0;
    } else if (this.state === 'wake' && this.t >= WAKE_RECOVERY_TICKS) {
      this.state = 'idle';
      this.t = 0;
      if (this.isPlayer) this.invuln = Math.max(this.invuln, WAKE_INVULN_TICKS);
    }
  }
}

/** Hit-test one attack instance against a list of victims. */
export function testStrike(
  atk: Fighter,
  move: AttackData,
  victims: Fighter[],
  events: SimEvent[],
  opts: { thrownBody?: boolean } = {},
): void {
  for (const v of victims) {
    if (v.id === atk.id || !v.alive) continue;
    if (atk.struck.has(v.id)) continue;
    if (v.state === 'down' || v.state === 'wake' || v.state === 'held') continue;
    if (v.invuln > 0) continue;
    // Suspend attacks vs downed player handled by caller; general rule here too.
    const dx = (v.x - atk.x) * atk.facing;
    const back = move.backReach ?? 8;
    if (dx < -back || dx > move.reach) continue;
    if (Math.abs(v.y - atk.y) > move.lane) continue;
    if (Math.abs(v.z - atk.z) > (move.airLane ?? 80)) continue;
    atk.struck.add(v.id);
    atk.didHit = true;
    const defeated = v.takeHit(move.damage, move.knockX, move.knockZ, move.knockdown, atk.x, events);
    events.push({
      type: opts.thrownBody ? 'throwHit' : 'hit',
      a: atk.id, b: v.id, move: move.id, damage: move.damage, x: v.x, y: v.y,
    });
    void defeated;
  }
}

/** Thrown flying body damages others once each. */
export function testThrownBody(body: Fighter, victims: Fighter[], move: AttackData, events: SimEvent[]): void {
  for (const v of victims) {
    if (v.id === body.id || !v.alive) continue;
    if (body.thrownStruck.has(v.id)) continue;
    // The thrower is immune to their own thrown victim.
    if (body.thrownBy && v.id === body.thrownBy.id) continue;
    if (v.state === 'down' || v.state === 'wake' || v.state === 'held') continue;
    if (Math.abs(v.x - body.x) > 46) continue;
    if (Math.abs(v.y - body.y) > move.lane) continue;
    if (Math.abs(v.z - body.z) > 90) continue;
    body.thrownStruck.add(v.id);
    const defeated = v.takeHit(move.damage, move.knockX, 40, true, body.x - body.throwDir * 10, events);
    events.push({ type: 'throwHit', a: body.thrownBy?.id ?? body.id, b: v.id, move: 'throw', damage: move.damage, x: v.x, y: v.y });
    void defeated;
  }
}
