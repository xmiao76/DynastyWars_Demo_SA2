// Ember painted/video sprite strip (public/assets/atlas/ember-sprites.png).
// Built by assets-source/build_runtime_sprites_ember.py: uniform 256x256 cells,
// feet baseline y=236, feet anchor x=128. Cells are drawn into the existing
// procedural canvas textures (same keys, same ground lines), so animation code,
// hit timing and facing work unchanged. Guan Yu cells are video-derived
// (Grok grok-imagine-video-1.5); enemy/boss cells are painted stills with baked
// pose transforms. Missing file -> procedural set stays.
//
// Also loads the painted fleet backdrop (fleet-bg.jpg / fleet-title.jpg).

import Phaser from 'phaser';

const CELL = 256;
const BASE_Y = 236;

// Cell order MUST match build_runtime_sprites_ember.py.
const HERO_KEYS = [
  'gy-idle0', 'gy-idle1', 'gy-walk0', 'gy-walk1', 'gy-walk2', 'gy-walk3',
  'gy-atk3s', 'gy-atk3w', 'gy-atk3', 'gy-atk3r',
  // Derived from the same video frames (baked transforms) — builder order.
  'gy-dash', 'gy-air', 'gy-land', 'gy-atk0', 'gy-atk1', 'gy-atk2', 'gy-dashAtk',
  'gy-airAtk0', 'gy-airAtk1', 'gy-cleave', 'gy-hold', 'gy-throw', 'gy-hit',
  'gy-wake', 'gy-down', 'gy-dead', 'gy-win',
];
const ENEMY_POSES = ['idle', 'walk0', 'walk1', 'wind', 'strike', 'hit', 'down', 'dead', 'aim', 'release'];
const ENEMY_PREFIXES = ['sw', 'sp', 'ar', 'br'];
const BOSS_POSES = ['idle', 'walk0', 'walk1', 'wind', 'strike1', 'strike2', 'charge', 'leap', 'guard', 'hit', 'down', 'dead'];
const KEYS: string[] = [
  ...HERO_KEYS,
  ...ENEMY_PREFIXES.flatMap((p) => ENEMY_POSES.map((pose) => `${p}-${pose}`)),
  ...BOSS_POSES.map((pose) => `yj-${pose}`),
];

const CANVAS: Record<string, { w: number; h: number; ground: number }> = {};
for (const k of KEYS) {
  CANVAS[k] = k.startsWith('gy-') || k.startsWith('yj-')
    ? { w: 192, h: 176, ground: 162 }
    : { w: 160, h: 144, ground: 132 };
}

let applied = false;
export function emberSpritesActive(): boolean {
  return applied;
}

/** Queue the ember assets for loading; overrides apply on complete. */
export function loadEmberSprites(scene: Phaser.Scene, onReady?: () => void): void {
  try {
    if (!scene.textures.exists('ember-sprites')) scene.load.image('ember-sprites', 'assets/atlas/ember-sprites.png');
    if (!scene.textures.exists('fleet-bg')) scene.load.image('fleet-bg', 'assets/atlas/fleet-bg.jpg');
    if (!scene.textures.exists('fleet-title')) scene.load.image('fleet-title', 'assets/atlas/fleet-title.jpg');
    scene.load.once(Phaser.Loader.Events.COMPLETE, () => {
      applyEmberSprites(scene);
      try { onReady?.(); } catch { /* backdrop swap is best-effort */ }
    });
    scene.load.start();
  } catch {
    // Procedural set stays.
  }
}

function applyEmberSprites(scene: Phaser.Scene): void {
  if (!scene.textures.exists('ember-sprites')) return;
  let src: unknown = null;
  try {
    src = scene.textures.get('ember-sprites').getSourceImage();
  } catch { return; }
  const img = src as HTMLImageElement | HTMLCanvasElement | null;
  if (!img || !(img as HTMLImageElement).width) return;
  for (let i = 0; i < KEYS.length; i++) {
    const key = KEYS[i];
    if (!scene.textures.exists(key)) continue;
    const { w, h, ground } = CANVAS[key];
    try {
      const tex = scene.textures.get(key) as Phaser.Textures.CanvasTexture;
      const ctx = tex.getContext();
      const s = ground / BASE_Y;
      const dw = CELL * s;
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(img, i * CELL, 0, CELL, CELL, (w - dw) / 2, 0, dw, dw);
      tex.refresh();
    } catch {
      // Keep the procedural frame for this key.
    }
  }
  applied = true;
}
