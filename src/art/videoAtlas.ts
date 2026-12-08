// Optional video-derived Guan Yu frames. The packed runtime strip
// (public/assets/atlas/gy-video.png, built by assets-source/build_runtime_atlas.py)
// overrides matching procedural canvas textures in place: same keys, same
// ground line, so animation code, hit timing, and facing work unchanged.
// If the file is missing or fails to load, the procedural set stays.

import Phaser from 'phaser';

// Strip layout: 10 cells of 264x280 in this order.
const CELLS: Array<{ cell: number; key: string }> = [
  { cell: 0, key: 'gy-idle0' },
  { cell: 1, key: 'gy-idle1' },
  { cell: 2, key: 'gy-walk0' },
  { cell: 3, key: 'gy-walk1' },
  { cell: 4, key: 'gy-walk2' },
  { cell: 5, key: 'gy-walk3' },
  { cell: 6, key: 'gy-atk3s' }, // heavy chop: ready
  { cell: 7, key: 'gy-atk3w' }, // heavy chop: raise apex
  { cell: 8, key: 'gy-atk3' }, // heavy chop: contact
  { cell: 9, key: 'gy-atk3r' }, // heavy chop: recover
];

const CW = 264;
const CH = 280;
const SCALE = 0.58; // 264*0.58=153 wide, 280*0.58=162 tall on the 192x176 canvas
const DX = 19; // centers the figure (feet x = 19 + 132*0.58 ≈ 96)
const DY = 2; // feet y = 2 + 275.5*0.58 ≈ 162 = canvas ground line

export function videoFramesActive(scene: Phaser.Scene): boolean {
  return scene.textures.exists('gy-video');
}

/** Queue the strip for loading (call from create); overrides apply on complete. */
export function loadVideoAtlas(scene: Phaser.Scene): void {
  if (scene.textures.exists('gy-video')) {
    applyVideoFrames(scene);
    return;
  }
  try {
    scene.load.image('gy-video', 'assets/atlas/gy-video.png');
    scene.load.once(Phaser.Loader.Events.COMPLETE, () => applyVideoFrames(scene));
    scene.load.start();
  } catch {
    // Procedural set stays.
  }
}

function applyVideoFrames(scene: Phaser.Scene): void {
  // Ember strip (newer painted/video set) wins over this older strip.
  if (scene.textures.exists('ember-sprites')) return;
  if (!scene.textures.exists('gy-video')) return;
  let src: unknown = null;
  try {
    src = scene.textures.get('gy-video').getSourceImage();
  } catch { return; }
  const img = src as HTMLImageElement | HTMLCanvasElement | null;
  if (!img || !(img as HTMLImageElement).width) return;
  for (const { cell, key } of CELLS) {
    if (!scene.textures.exists(key)) continue;
    try {
      const tex = scene.textures.get(key) as Phaser.Textures.CanvasTexture;
      const ctx = tex.getContext();
      ctx.clearRect(0, 0, 192, 176);
      ctx.drawImage(img, cell * CW, 0, CW, CH, DX, DY, CW * SCALE, CH * SCALE);
      tex.refresh();
    } catch {
      // Keep the procedural frame for this key.
    }
  }
}
