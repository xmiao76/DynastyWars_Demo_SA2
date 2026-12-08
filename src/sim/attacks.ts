// Attack data: reach, lane tolerance, startup/active/recovery ticks (60Hz),
// damage, knockback, armor, hit-stop. One hit per target per attack instance.

export interface AttackData {
  id: string;
  startup: number; // ticks before active
  active: number; // active ticks
  recovery: number; // recovery ticks on whiff
  reach: number; // horizontal px in front
  backReach?: number; // px behind (for sweeps)
  lane: number; // depth tolerance px
  airLane?: number; // height tolerance px
  damage: number;
  knockX: number; // knockback px
  knockZ: number; // vertical pop px (airborne height)
  knockdown: boolean;
  hitstop: number; // frozen ticks on connect
  lunge: number; // forward step px over the strike
  armor?: boolean; // attacker armored during active
}

export type PlayerMoveId =
  | 'jab'
  | 'slash'
  | 'rising'
  | 'heavy'
  | 'dashAtk'
  | 'jumpChop'
  | 'jumpSlash'
  | 'cleave'
  | 'pummel'
  | 'throw';

export const PLAYER_MOVES: Record<PlayerMoveId, AttackData> = {
  // Four-hit ground chain, buffered on confirmed hits.
  jab:     { id: 'jab',     startup: 6,  active: 4, recovery: 12, reach: 78,  lane: 26, damage: 12, knockX: 40,  knockZ: 0,   knockdown: false, hitstop: 3, lunge: 14 },
  slash:   { id: 'slash',   startup: 7,  active: 4, recovery: 14, reach: 88,  lane: 28, damage: 14, knockX: 60,  knockZ: 0,   knockdown: false, hitstop: 3, lunge: 18 },
  rising:  { id: 'rising',  startup: 9,  active: 5, recovery: 16, reach: 82,  lane: 28, damage: 16, knockX: 50,  knockZ: 130, knockdown: false, hitstop: 4, lunge: 12 },
  heavy:   { id: 'heavy',   startup: 13, active: 5, recovery: 22, reach: 96,  lane: 32, damage: 24, knockX: 170, knockZ: 90,  knockdown: true,  hitstop: 6, lunge: 26 },
  dashAtk: { id: 'dashAtk', startup: 5,  active: 5, recovery: 18, reach: 90,  lane: 30, damage: 18, knockX: 190, knockZ: 80,  knockdown: true,  hitstop: 5, lunge: 60 },
  jumpChop:{ id: 'jumpChop',startup: 4,  active: 10, recovery: 10, reach: 80,  lane: 30, damage: 16, knockX: 90,  knockZ: 0,   knockdown: false, hitstop: 4, lunge: 10 },
  jumpSlash:{id: 'jumpSlash',startup: 4, active: 10, recovery: 10, reach: 86,  lane: 30, damage: 18, knockX: 120, knockZ: 40,  knockdown: false, hitstop: 4, lunge: 10 },
  // Dragon Cleave: short invulnerable sweep, small HP cost on connect (min 1 HP).
  cleave:  { id: 'cleave',  startup: 8,  active: 6, recovery: 24, reach: 110, backReach: 60, lane: 44, damage: 34, knockX: 220, knockZ: 110, knockdown: true, hitstop: 7, lunge: 20 },
  pummel:  { id: 'pummel',  startup: 4,  active: 3, recovery: 10, reach: 40,  lane: 20, damage: 8,  knockX: 0,   knockZ: 0,   knockdown: false, hitstop: 3, lunge: 0 },
  // Thrown body hits others once each.
  throw:   { id: 'throw',   startup: 6,  active: 30, recovery: 18, reach: 200, lane: 30, damage: 20, knockX: 260, knockZ: 60, knockdown: true, hitstop: 4, lunge: 0 },
};

/** Buffered chain order for grounded J presses. */
export const CHAIN_ORDER: PlayerMoveId[] = ['jab', 'slash', 'rising', 'heavy'];

export type EnemyMoveId = 'swordSlash' | 'spearThrust' | 'arrowShot' | 'bruteSwing' | 'bossSabre1' | 'bossSabre2' | 'bossCharge' | 'bossLeap' | 'bossVolley';

export const ENEMY_MOVES: Record<EnemyMoveId, AttackData> = {
  swordSlash: { id: 'swordSlash', startup: 18, active: 5, recovery: 20, reach: 62, lane: 22, damage: 8,  knockX: 70,  knockZ: 0,  knockdown: false, hitstop: 3, lunge: 10 },
  spearThrust:{ id: 'spearThrust',startup: 26, active: 4, recovery: 24, reach: 108, lane: 14, damage: 10, knockX: 80,  knockZ: 0,  knockdown: false, hitstop: 3, lunge: 8 },
  arrowShot:  { id: 'arrowShot',  startup: 40, active: 2, recovery: 30, reach: 520, lane: 12, damage: 8,  knockX: 40,  knockZ: 0,  knockdown: false, hitstop: 2, lunge: 0 },
  bruteSwing: { id: 'bruteSwing', startup: 34, active: 6, recovery: 40, reach: 92,  lane: 34, damage: 20, knockX: 200, knockZ: 100, knockdown: true, hitstop: 6, lunge: 12, armor: true },
  bossSabre1: { id: 'bossSabre1', startup: 16, active: 5, recovery: 10, reach: 92,  lane: 26, damage: 12, knockX: 90,  knockZ: 0,  knockdown: false, hitstop: 4, lunge: 22 },
  bossSabre2: { id: 'bossSabre2', startup: 12, active: 5, recovery: 22, reach: 96,  lane: 28, damage: 14, knockX: 150, knockZ: 60, knockdown: true,  hitstop: 5, lunge: 26 },
  bossCharge: { id: 'bossCharge', startup: 24, active: 40, recovery: 30, reach: 70,  lane: 22, damage: 18, knockX: 240, knockZ: 110, knockdown: true, hitstop: 6, lunge: 0 },
  bossLeap:   { id: 'bossLeap',   startup: 22, active: 8, recovery: 26, reach: 110, lane: 60, damage: 20, knockX: 180, knockZ: 120, knockdown: true, hitstop: 6, lunge: 0 },
  bossVolley: { id: 'bossVolley', startup: 30, active: 2, recovery: 20, reach: 600, lane: 16, damage: 10, knockX: 60,  knockZ: 0,  knockdown: false, hitstop: 2, lunge: 0 },
};

export interface BodySpec {
  hp: number;
  walkSpeed: number;
  grabResist: boolean;
  score: number;
}

export const ENEMY_BODY: Record<string, BodySpec> = {
  sword:  { hp: 36,  walkSpeed: 95,  grabResist: false, score: 100 },
  spear:  { hp: 44,  walkSpeed: 85,  grabResist: false, score: 150 },
  archer: { hp: 30,  walkSpeed: 80,  grabResist: false, score: 200 },
  brute:  { hp: 120, walkSpeed: 55,  grabResist: true,  score: 400 },
  boss:   { hp: 520, walkSpeed: 130, grabResist: true,  score: 2000 },
};

export const PLAYER_HP = 120;
export const CLEAVE_HP_COST = 6;
