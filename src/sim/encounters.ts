// Encounter director data: deck bounds, camera locks, waves, hazards,
// boss thresholds, fixed Arcade + seeded Remix variants.
// Wave layouts are data so balance changes are easy to replay.

import type { FighterKind } from './fighter';

export type PropKind = 'crate' | 'barrel' | 'bun' | 'chicken' | 'healBig';

export interface SpawnSpec {
  kind: FighterKind;
  side: 'left' | 'right';
  lane: number; // 0..1 across deck depth
  delay: number; // ticks after wave start
}

export interface WaveSpec {
  spawns: SpawnSpec[];
}

export interface HazardSpec {
  kind: 'fire' | 'mast';
  x: number; // world x center
  y: number; // lane center
  w: number; h: number;
  atTick: number; // when it triggers (mast) / appears (fire)
  damage: number;
}

export interface PropSpec {
  kind: PropKind;
  x: number; y: number;
}

export interface SectionSpec {
  id: string;
  name: string; // English + Chinese shown in intro banner
  x0: number; x1: number; // world bounds
  yTop: number; yBot: number; // lane band
  waves: WaveSpec[];
  hazards: HazardSpec[];
  props: PropSpec[];
  intro: string;
}

export interface RemixVariant {
  entrySide: 'left' | 'right' | 'both';
  laneShift: number; // -1..1 lane offset applied to spawns
  formation: 'line' | 'pack' | 'split';
  propShift: number; // px shift for props
}

const S = (kind: FighterKind, side: 'left' | 'right', lane: number, delay = 0): SpawnSpec =>
  ({ kind, side, lane, delay });

export function remixWaves(base: WaveSpec[], v: RemixVariant): WaveSpec[] {
  return base.map((w) => ({
    spawns: w.spawns.map((s, idx) => {
      const side = v.entrySide === 'both' ? s.side : v.entrySide;
      let lane = s.lane + v.laneShift * 0.2;
      let delay = s.delay;
      if (v.formation === 'pack') {
        // Tight cluster near the lane center, entries close together.
        lane = 0.5 + (lane - 0.5) * 0.45;
        delay = Math.round(delay * 0.6);
      } else if (v.formation === 'split') {
        // Push lanes toward the deck extremes; staggered entries.
        lane = lane < 0.5 ? lane * 0.6 : 1 - (1 - lane) * 0.6;
        delay += (idx % 2) * 30;
      }
      lane = Math.max(0.05, Math.min(0.95, lane));
      return { ...s, side, lane, delay };
    }),
  }));
}

function remixProps(base: PropSpec[], v: RemixVariant): PropSpec[] {
  return base.map((p) => ({ ...p, x: p.x + v.propShift }));
}

// ---- Fixed Arcade layouts (tuning budget from the brief) ----

const PROW: SectionSpec = {
  id: 'prow', name: 'Prow · 船头',
  x0: 0, x1: 1500, yTop: 300, yBot: 470,
  intro: 'Red Cliffs, winter 208. Guan Yu boards the chained fleet alone.',
  waves: [
    { spawns: [S('sword', 'right', 0.5, 20)] },
    { spawns: [S('sword', 'right', 0.3, 10), S('sword', 'right', 0.7, 50)] },
    { spawns: [S('sword', 'left', 0.4, 10), S('sword', 'right', 0.6, 30), S('sword', 'right', 0.2, 70)] },
  ],
  hazards: [],
  props: [
    { kind: 'crate', x: 900, y: 350 },
    { kind: 'bun', x: 950, y: 380 },
  ],
};

const GANGPLANK: SectionSpec = {
  id: 'gangplank', name: 'Gangplank · 跳板',
  x0: 1500, x1: 3000, yTop: 320, yBot: 450,
  intro: 'A narrow bridge between burning hulls. Spears wait across the gap.',
  waves: [
    { spawns: [S('sword', 'right', 0.5, 10), S('spear', 'right', 0.3, 60)] },
    { spawns: [S('sword', 'left', 0.6, 10), S('spear', 'right', 0.5, 40), S('sword', 'right', 0.2, 80)] },
    { spawns: [S('spear', 'right', 0.7, 10), S('spear', 'left', 0.3, 50)] },
  ],
  hazards: [],
  props: [{ kind: 'bun', x: 2100, y: 400 }],
};

const ARCHER_DECK: SectionSpec = {
  id: 'archers', name: 'Archer Deck · 箭船',
  x0: 3000, x1: 4600, yTop: 290, yBot: 480,
  intro: 'Archers loose from behind a screen of blades. Oil burns nearby.',
  waves: [
    { spawns: [S('sword', 'right', 0.4, 10), S('sword', 'right', 0.6, 40), S('archer', 'right', 0.5, 20)] },
    { spawns: [S('sword', 'left', 0.5, 10), S('spear', 'right', 0.3, 30), S('archer', 'right', 0.7, 20)] },
    { spawns: [S('spear', 'right', 0.6, 10), S('sword', 'right', 0.4, 40)] },
  ],
  hazards: [],
  props: [
    { kind: 'barrel', x: 3800, y: 360 },
    { kind: 'barrel', x: 3900, y: 420 },
    { kind: 'crate', x: 3400, y: 400 },
  ],
};

const BURNING: SectionSpec = {
  id: 'burning', name: 'Burning Deck · 火船',
  x0: 4600, x1: 6200, yTop: 290, yBot: 480,
  intro: 'Fire takes the deck. A mast is about to fall — watch its shadow.',
  waves: [
    { spawns: [S('sword', 'right', 0.4, 10), S('spear', 'right', 0.6, 50)] },
    { spawns: [S('sword', 'left', 0.3, 10), S('spear', 'right', 0.5, 40), S('archer', 'right', 0.7, 20)] },
    { spawns: [S('brute', 'right', 0.5, 30), S('sword', 'right', 0.2, 10), S('archer', 'left', 0.8, 60)] },
  ],
  hazards: [
    { kind: 'fire', x: 5100, y: 380, w: 130, h: 60, atTick: 0, damage: 6 },
    { kind: 'fire', x: 5600, y: 430, w: 130, h: 60, atTick: 0, damage: 6 },
    { kind: 'mast', x: 5400, y: 385, w: 220, h: 46, atTick: 300, damage: 30 },
  ],
  props: [{ kind: 'chicken', x: 5000, y: 350 }],
};

const FOREDECK: SectionSpec = {
  id: 'foredeck', name: 'Flagship Foredeck · 前甲板',
  x0: 6200, x1: 7800, yTop: 290, yBot: 480,
  intro: 'The command deck is close. Hold the big heal for the duel ahead.',
  waves: [
    { spawns: [S('brute', 'right', 0.5, 20), S('sword', 'right', 0.3, 10)] },
    { spawns: [S('spear', 'right', 0.4, 10), S('archer', 'right', 0.7, 20), S('sword', 'left', 0.5, 50)] },
    { spawns: [S('brute', 'right', 0.6, 30), S('archer', 'right', 0.3, 20), S('spear', 'left', 0.5, 40)] },
  ],
  hazards: [
    { kind: 'fire', x: 6800, y: 400, w: 120, h: 55, atTick: 0, damage: 6 },
  ],
  props: [{ kind: 'healBig', x: 7400, y: 380 }],
};

const COMMAND: SectionSpec = {
  id: 'command', name: 'Command Deck · 指挥台',
  x0: 7800, x1: 9200, yTop: 290, yBot: 480,
  intro: 'Yu Jin 于禁 waits on the command deck. End it.',
  waves: [
    { spawns: [S('boss', 'right', 0.5, 30)] },
  ],
  hazards: [],
  props: [],
};

export const ARCADE_SECTIONS: SectionSpec[] = [PROW, GANGPLANK, ARCHER_DECK, BURNING, FOREDECK, COMMAND];

export const REMIX_VARIANTS: RemixVariant[] = [
  { entrySide: 'left', laneShift: 1, formation: 'pack', propShift: -120 },
  { entrySide: 'both', laneShift: -1, formation: 'split', propShift: 120 },
  { entrySide: 'right', laneShift: 0.5, formation: 'line', propShift: 60 },
];

/** Sections 2-5 (index 1..4) get seeded Remix variants; 1 and 6 stay fixed. */
export function sectionsForRun(mode: 'arcade' | 'remix', seed: number): SectionSpec[] {
  if (mode === 'arcade') return ARCADE_SECTIONS;
  const out: SectionSpec[] = [];
  // Simple deterministic pick: one variant per remixable section from seed.
  let s = seed >>> 0;
  const pick = (): RemixVariant => {
    s = (Math.imul(s ^ (s >>> 15), 1 | s) + 0x6d2b79f5) | 0;
    return REMIX_VARIANTS[((s >>> 0) % REMIX_VARIANTS.length + REMIX_VARIANTS.length) % REMIX_VARIANTS.length];
  };
  ARCADE_SECTIONS.forEach((sec, i) => {
    if (i >= 1 && i <= 4) {
      const v = pick();
      out.push({
        ...sec,
        waves: remixWaves(sec.waves, v),
        props: remixProps(sec.props, v),
        name: sec.name + ' · 谋',
      });
    } else {
      out.push(sec);
    }
  });
  return out;
}

/** Total opponent count for HUD calibration (Arcade). */
export function countOpponents(sections: SectionSpec[]): number {
  let n = 0;
  for (const s of sections) for (const w of s.waves) n += w.spawns.length;
  return n + 2; // + boss reinforcement pair (sword + spear on the 60% latch, spawned by the scene)
}
