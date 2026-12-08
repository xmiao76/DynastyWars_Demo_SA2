// Procedural sprite factory: data-driven parametric humanoids drawn to canvas
// textures. Coherent, original, game-size art with shared proportions per role.
// AI video-derived atlases (assets/atlas/*) override these keys when present.

import Phaser from 'phaser';

export interface Palette {
  robe: string; trim: string; skin: string; pants: string;
  beard: string | null; helm: string; weapon: string; blade: string;
}

export const PALETTES: Record<string, Palette> = {
  guanyu: { robe: '#1e7a3c', trim: '#d8a93c', skin: '#c96f4a', pants: '#274a2c', beard: '#161616', helm: '#0f5132', weapon: '#6b4226', blade: '#d7dee6' },
  sword:  { robe: '#5b6470', trim: '#9aa3b2', skin: '#d9a06f', pants: '#3c414b', beard: null, helm: '#717a89', weapon: '#4a3a22', blade: '#c9ced6' },
  spear:  { robe: '#7a5c3e', trim: '#caa25e', skin: '#d9a06f', pants: '#4a3b28', beard: '#2c2c2c', helm: '#5e4a30', weapon: '#5a3d22', blade: '#c9ced6' },
  archer: { robe: '#2f4360', trim: '#7fa3c9', skin: '#d9a06f', pants: '#232f45', beard: null, helm: '#3b4f6e', weapon: '#4a3220', blade: '#e8ddc0' },
  brute:  { robe: '#3a3f4a', trim: '#8a8f9a', skin: '#c08a5e', pants: '#2a2d35', beard: '#111111', helm: '#23262e', weapon: '#3a2c1c', blade: '#9aa0aa' },
  yujin:  { robe: '#8c1f28', trim: '#e0b64c', skin: '#d9a06f', pants: '#2b1215', beard: '#1c1c1c', helm: '#191d24', weapon: '#2e2e34', blade: '#dde4ec' },
};

export interface Pose {
  legL: number; legR: number; // leg swing radians (-0.6..0.6)
  lean: number; // torso lean px
  crouch: number; // px to lower body
  armF: number; armB: number; // arm angles radians (0 = down-forward)
  weaponAngle: number; // radians for held weapon
  weaponLift: number; // px raise
  headTilt: number;
  lying: boolean;
  kneel: boolean;
}

const NEUTRAL: Pose = {
  legL: 0, legR: 0, lean: 0, crouch: 0, armF: 0.25, armB: -0.2,
  weaponAngle: -0.5, weaponLift: 0, headTilt: 0, lying: false, kneel: false,
};

function drawHumanoid(
  g: CanvasRenderingContext2D, cx: number, groundY: number,
  pal: Palette, scale: number, pose: Pose,
  opts: { beardLong?: boolean; bladeLen?: number; noWeapon?: boolean; bow?: boolean; hat?: 'crest' | 'straw' | 'hood' | 'spikes' | 'wrap' } = {},
): void {
  const s = scale;
  const OUTLINE = 'rgba(12,10,8,0.85)';
  g.save();
  g.translate(cx, groundY);
  g.scale(s, s);
  const p = { ...NEUTRAL, ...pose };
  if (p.lying) {
    // Prone body: horizontal torso + head, weapon dropped beside.
    g.fillStyle = OUTLINE;
    g.fillRect(-36, -16, 56, 16);
    g.fillStyle = pal.pants;
    g.fillRect(-34, -14, 52, 12);
    g.fillStyle = pal.robe;
    g.fillRect(-6, -20, 30, 18);
    g.fillStyle = OUTLINE;
    g.beginPath(); g.arc(30, -12, 9.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = pal.skin;
    g.beginPath(); g.arc(30, -12, 8, 0, Math.PI * 2); g.fill();
    if (pal.beard) { g.fillStyle = pal.beard; g.fillRect(34, -10, 10, 5); }
    g.restore();
    return;
  }
  const crouch = p.crouch;
  const hipY = -44 + crouch;
  // Legs: dark outline pass, then color pass.
  const swing = 12;
  const legPath = (): void => {
    g.beginPath();
    g.moveTo(-3, hipY);
    g.lineTo(-3 + Math.sin(p.legL) * swing, -4);
    g.moveTo(3, hipY);
    g.lineTo(3 + Math.sin(p.legR) * swing, -4);
  };
  g.lineCap = 'round';
  g.strokeStyle = OUTLINE; g.lineWidth = 11; legPath(); g.stroke();
  g.strokeStyle = pal.pants; g.lineWidth = 8; legPath(); g.stroke();
  // Boots
  g.fillStyle = '#241a12';
  g.beginPath();
  g.ellipse(-3 + Math.sin(p.legL) * swing, -4, 6, 3.4, 0, 0, Math.PI * 2);
  g.ellipse(3 + Math.sin(p.legR) * swing, -4, 6, 3.4, 0, 0, Math.PI * 2);
  g.fill();
  // Torso robe (trapezoid, shaded) with outline.
  const lean = p.lean;
  const torsoPath = (): void => {
    g.beginPath();
    g.moveTo(-11 + lean * 0.4, hipY + 2);
    g.lineTo(11 + lean * 0.4, hipY + 2);
    g.lineTo(8 + lean, hipY - 34);
    g.lineTo(-8 + lean, hipY - 34);
    g.closePath();
  };
  const grad = g.createLinearGradient(-14, 0, 14, 0);
  grad.addColorStop(0, shade(pal.robe, -25));
  grad.addColorStop(0.5, pal.robe);
  grad.addColorStop(1, shade(pal.robe, 18));
  torsoPath();
  g.fillStyle = grad; g.fill();
  g.strokeStyle = OUTLINE; g.lineWidth = 2; torsoPath(); g.stroke();
  // Shoulder guards + belt + trim
  g.fillStyle = shade(pal.helm, -8);
  g.beginPath(); g.arc(-6 + lean, hipY - 30, 6, 0, Math.PI * 2); g.fill();
  g.strokeStyle = OUTLINE; g.lineWidth = 1.5;
  g.beginPath(); g.arc(-6 + lean, hipY - 30, 6, 0, Math.PI * 2); g.stroke();
  g.fillStyle = pal.trim;
  g.fillRect(-11 + lean * 0.4, hipY - 12, 22, 4);
  g.strokeStyle = OUTLINE; g.lineWidth = 1;
  g.strokeRect(-11 + lean * 0.4, hipY - 12, 22, 4);
  g.fillStyle = shade(pal.trim, -20);
  g.fillRect(-8 + lean, hipY - 34, 16, 3);
  // Head with outline + simple eyes.
  const headX = 2 + lean * 0.9; const headY = hipY - 44;
  g.fillStyle = OUTLINE;
  g.beginPath(); g.arc(headX, headY, 10.2, 0, Math.PI * 2); g.fill();
  g.fillStyle = pal.skin;
  g.beginPath(); g.arc(headX, headY, 9, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(20,10,8,0.9)';
  g.beginPath();
  g.arc(headX + 2.5, headY - 1, 1.3, 0, Math.PI * 2);
  g.arc(headX + 6.5, headY - 1, 1.3, 0, Math.PI * 2);
  g.fill();
  // Headgear variants per role.
  const hat = opts.hat;
  g.fillStyle = pal.helm;
  g.strokeStyle = OUTLINE; g.lineWidth = 1.5;
  if (hat === 'straw') {
    // Spearman conical straw hat.
    g.beginPath();
    g.moveTo(headX - 14, headY - 4); g.lineTo(headX + 14, headY - 4); g.lineTo(headX, headY - 18);
    g.closePath(); g.fill(); g.stroke();
  } else if (hat === 'hood') {
    // Archer hood.
    g.beginPath(); g.arc(headX + 1, headY - 1, 10.5, Math.PI * 0.95, Math.PI * 2.05); g.fill(); g.stroke();
    g.fillRect(headX - 10, headY - 2, 5, 12);
  } else if (hat === 'crest') {
    // Sword soldier helm with crest.
    g.beginPath(); g.arc(headX, headY - 2, 9.5, Math.PI, 0); g.fill(); g.stroke();
    g.strokeStyle = '#b03a2e'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(headX, headY - 11); g.lineTo(headX, headY - 17); g.stroke();
  } else if (hat === 'spikes') {
    // Brute spiked helm + shoulder spikes.
    g.beginPath(); g.arc(headX, headY - 2, 10, Math.PI, 0); g.fill(); g.stroke();
    g.fillStyle = shade(pal.helm, 20);
    for (const dx of [-6, 0, 6]) {
      g.beginPath();
      g.moveTo(headX + dx - 2.5, headY - 9); g.lineTo(headX + dx + 2.5, headY - 9); g.lineTo(headX + dx, headY - 15);
      g.closePath(); g.fill(); g.stroke();
    }
  } else if (hat === 'wrap') {
    // Yu Jin commander's wrap + top knot.
    g.beginPath(); g.arc(headX, headY - 2, 9.5, Math.PI, 0); g.fill(); g.stroke();
    g.fillStyle = pal.trim;
    g.beginPath(); g.arc(headX, headY - 11, 3.4, 0, Math.PI * 2); g.fill();
    g.strokeStyle = OUTLINE; g.lineWidth = 1.2;
    g.beginPath(); g.arc(headX, headY - 11, 3.4, 0, Math.PI * 2); g.stroke();
  } else {
    // Default helm band.
    g.beginPath(); g.arc(headX, headY - 2, 9.5, Math.PI, 0); g.fill(); g.stroke();
    g.fillRect(headX - 10, headY - 4, 20, 3);
  }
  // Beard
  if (pal.beard) {
    g.fillStyle = pal.beard;
    const bl = opts.beardLong ? 22 : 9;
    g.beginPath();
    g.moveTo(headX - 5, headY + 5);
    g.lineTo(headX + 6, headY + 5);
    g.lineTo(headX + 2 + p.headTilt * 8, headY + 5 + bl);
    g.lineTo(headX - 2 + p.headTilt * 8, headY + 5 + bl);
    g.closePath(); g.fill();
  }
  // Arms + weapon: outlined arm, skin hand.
  const shX = 2 + lean; const shY = hipY - 30;
  const armLen = 20;
  const fAx = shX + Math.sin(p.armF) * armLen;
  const fAy = shY + Math.cos(p.armF) * armLen * 0.9;
  const bAx = shX - 4 + Math.sin(p.armB) * 14;
  const bAy = shY + 2 + Math.cos(p.armB) * 14;
  g.lineCap = 'round';
  g.strokeStyle = OUTLINE; g.lineWidth = 9;
  g.beginPath(); g.moveTo(shX, shY); g.lineTo(fAx, fAy); g.stroke();
  g.strokeStyle = shade(pal.robe, -18); g.lineWidth = 6.5;
  g.beginPath(); g.moveTo(shX, shY); g.lineTo(fAx, fAy); g.stroke();
  g.strokeStyle = OUTLINE; g.lineWidth = 8;
  g.beginPath(); g.moveTo(shX - 4, shY + 2); g.lineTo(bAx, bAy); g.stroke();
  g.strokeStyle = pal.skin; g.lineWidth = 5.5;
  g.beginPath(); g.moveTo(shX - 4, shY + 2); g.lineTo(bAx, bAy); g.stroke();
  if (!opts.noWeapon) {
    const wx = fAx; const wy = fAy + p.weaponLift;
    const ang = p.weaponAngle;
    const shaftLen = (opts.bladeLen ?? 78);
    g.save();
    g.translate(wx, wy);
    g.rotate(ang);
    if (opts.bow) {
      g.strokeStyle = OUTLINE; g.lineWidth = 6;
      g.beginPath(); g.arc(0, 0, 26, -1.2, 1.2); g.stroke();
      g.strokeStyle = pal.weapon; g.lineWidth = 3.5;
      g.beginPath(); g.arc(0, 0, 26, -1.2, 1.2); g.stroke();
      g.strokeStyle = '#e8e2d0'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(11, -22); g.lineTo(11, 22); g.stroke();
    } else {
      g.strokeStyle = OUTLINE; g.lineWidth = 7;
      g.beginPath(); g.moveTo(-20, 0); g.lineTo(shaftLen - 22, 0); g.stroke();
      g.strokeStyle = pal.weapon; g.lineWidth = 4.5;
      g.beginPath(); g.moveTo(-20, 0); g.lineTo(shaftLen - 22, 0); g.stroke();
      // Blade: steel gradient with dark edge.
      const bg = g.createLinearGradient(0, -9, 0, 9);
      bg.addColorStop(0, '#f4f8fc');
      bg.addColorStop(0.5, pal.blade);
      bg.addColorStop(1, shade(pal.blade, -45));
      const bladePath = (): void => {
        g.beginPath();
        g.moveTo(shaftLen - 22, -4);
        g.lineTo(shaftLen, -9);
        g.lineTo(shaftLen - 6, 0);
        g.lineTo(shaftLen, 9);
        g.lineTo(shaftLen - 22, 4);
        g.closePath();
      };
      bladePath(); g.fillStyle = bg; g.fill();
      g.strokeStyle = OUTLINE; g.lineWidth = 1.5; bladePath(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.6)';
      g.fillRect(shaftLen - 18, -3, 8, 2);
    }
    g.restore();
    // Hand over grip
    g.fillStyle = OUTLINE;
    g.beginPath(); g.arc(wx, wy, 5.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = pal.skin;
    g.beginPath(); g.arc(wx, wy, 4.2, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}
function shade(hex: string, amt: number): string {
  const n = hex.replace('#', '');
  const v = parseInt(n.length === 3 ? n.split('').map((c) => c + c).join('') : n, 16);
  const r = Math.max(0, Math.min(255, (v >> 16) + amt));
  const gg = Math.max(0, Math.min(255, ((v >> 8) & 0xff) + amt));
  const b = Math.max(0, Math.min(255, (v & 0xff) + amt));
  return `#${((r << 16) | (gg << 8) | b).toString(16).padStart(6, '0')}`;
}

type FrameDef = { key: string; pose: Partial<Pose>; opts?: { beardLong?: boolean; bladeLen?: number; noWeapon?: boolean; bow?: boolean } };

// Guan Yu frame set: idle, walk, dash, air, attacks, grapple, reactions.
// atk3s/atk3w/atk3r are procedural placeholders for the heavy chop phases;
// accepted video atlases override them (and idle/walk) in place.
const GUANYU_FRAMES: FrameDef[] = [
  { key: 'idle0', pose: { legL: 0.08, legR: -0.08, weaponAngle: -0.55 } },
  { key: 'idle1', pose: { legL: 0.1, legR: -0.1, crouch: 1.5, weaponAngle: -0.5 } },
  { key: 'atk3s', pose: { legL: 0.2, legR: -0.2, lean: 2, armF: 0.6, weaponAngle: -0.6 } },
  { key: 'atk3w', pose: { legL: 0.25, legR: -0.3, lean: -3, armF: 2.2, weaponAngle: -1.9, weaponLift: -6 } },
  { key: 'walk0', pose: { legL: 0.5, legR: -0.5, lean: 2, armF: 0.4, weaponAngle: -0.45 } },
  { key: 'walk1', pose: { legL: 0.15, legR: -0.15, lean: 2, crouch: 2, weaponAngle: -0.5 } },
  { key: 'walk2', pose: { legL: -0.5, legR: 0.5, lean: 2, armF: 0.15, weaponAngle: -0.55 } },
  { key: 'walk3', pose: { legL: -0.15, legR: 0.15, lean: 2, crouch: 2, weaponAngle: -0.5 } },
  { key: 'dash', pose: { legL: 0.65, legR: -0.65, lean: 9, crouch: 5, armF: 0.9, weaponAngle: 0.15 } },
  { key: 'air', pose: { legL: 0.45, legR: 0.3, lean: 3, armF: 1.2, weaponAngle: -1.4, weaponLift: -4 } },
  { key: 'land', pose: { legL: 0.3, legR: -0.3, crouch: 8, lean: 5, weaponAngle: -0.4 } },
  // jab: shaft thrust forward
  { key: 'atk0', pose: { legL: 0.4, legR: -0.35, lean: 8, armF: 1.5, weaponAngle: 0.05 } },
  // slash: horizontal sweep
  { key: 'atk1', pose: { legL: 0.45, legR: -0.4, lean: 6, crouch: 3, armF: 1.1, weaponAngle: -0.1, weaponLift: 4 } },
  // rising: upward sweep
  { key: 'atk2', pose: { legL: 0.2, legR: -0.5, lean: -4, armF: 2.4, weaponAngle: -2.2, weaponLift: -10 } },
  // heavy: overhead chop (contact frame; s/w/r phase the ready/raise/recover)
  { key: 'atk3', pose: { legL: 0.5, legR: -0.45, lean: 10, crouch: 5, armF: 2.9, weaponAngle: 1.35 } },
  { key: 'atk3r', pose: { legL: 0.4, legR: -0.35, lean: 6, crouch: 3, armF: 1.8, weaponAngle: 0.4 } },
  { key: 'dashAtk', pose: { legL: 0.6, legR: -0.6, lean: 11, crouch: 4, armF: 1.4, weaponAngle: 0.0 } },
  { key: 'airAtk0', pose: { legL: 0.5, legR: 0.2, armF: 2.6, weaponAngle: 1.1 } },
  { key: 'airAtk1', pose: { legL: 0.55, legR: -0.2, lean: 6, armF: 1.2, weaponAngle: -0.05 } },
  { key: 'cleave', pose: { legL: 0.55, legR: -0.55, lean: 4, crouch: 6, armF: 1.57, weaponAngle: 0.0, weaponLift: 0 }, opts: { bladeLen: 92 } },
  { key: 'hold', pose: { legL: 0.25, legR: -0.25, lean: 4, armF: 0.9, armB: 0.9, weaponAngle: -0.9 } },
  { key: 'throw', pose: { legL: 0.5, legR: -0.4, lean: 12, armF: 2.2, armB: 1.4, weaponAngle: -1.2 } },
  { key: 'hit', pose: { legL: -0.25, legR: 0.3, lean: -7, armF: -0.3, weaponAngle: -0.9, headTilt: -0.4 } },
  { key: 'down', pose: { lying: true } },
  { key: 'wake', pose: { legL: 0.2, legR: -0.2, crouch: 10, lean: 3, weaponAngle: -0.6 } },
  { key: 'dead', pose: { lying: true } },
  { key: 'win', pose: { legL: 0.1, legR: -0.1, lean: -3, armF: 2.9, weaponAngle: -1.9, weaponLift: -8 } },
];

const ENEMY_FRAMES: FrameDef[] = [
  { key: 'idle', pose: {} },
  { key: 'walk0', pose: { legL: 0.45, legR: -0.45, lean: 2 } },
  { key: 'walk1', pose: { legL: -0.45, legR: 0.45, lean: 2 } },
  { key: 'wind', pose: { legL: 0.3, legR: -0.3, lean: -5, armF: -0.6, weaponAngle: -1.6 } },
  { key: 'strike', pose: { legL: 0.45, legR: -0.4, lean: 9, armF: 1.5, weaponAngle: 0.05 } },
  { key: 'hit', pose: { lean: -7, armF: -0.4, headTilt: -0.4 } },
  { key: 'down', pose: { lying: true } },
  { key: 'dead', pose: { lying: true } },
  { key: 'aim', pose: { legL: 0.2, legR: -0.2, armF: 1.4, weaponAngle: 0.0 }, opts: { bow: true } },
  { key: 'release', pose: { legL: 0.35, legR: -0.3, lean: 5, armF: 1.5, weaponAngle: 0.05 }, opts: { bow: true } },
];

const BOSS_FRAMES: FrameDef[] = [
  { key: 'idle', pose: { weaponAngle: -0.7 } },
  { key: 'walk0', pose: { legL: 0.45, legR: -0.45, lean: 3, weaponAngle: -0.6 } },
  { key: 'walk1', pose: { legL: -0.45, legR: 0.45, lean: 3, weaponAngle: -0.6 } },
  { key: 'wind', pose: { lean: -6, armF: -0.7, weaponAngle: -1.8 } },
  { key: 'strike1', pose: { legL: 0.5, legR: -0.4, lean: 9, armF: 1.5, weaponAngle: 0.0 } },
  { key: 'strike2', pose: { legL: 0.55, legR: -0.45, lean: 11, crouch: 4, armF: 1.6, weaponAngle: 0.1 } },
  { key: 'charge', pose: { legL: 0.65, legR: -0.65, lean: 12, crouch: 5, armF: 1.3, weaponAngle: 0.2 } },
  { key: 'leap', pose: { legL: 0.5, legR: 0.35, lean: 4, armF: 2.4, weaponAngle: -2.0 } },
  { key: 'guard', pose: { lean: -3, crouch: 6, armF: 0.6, armB: 0.6, weaponAngle: -1.2 } },
  { key: 'hit', pose: { lean: -7, headTilt: -0.3 } },
  { key: 'down', pose: { lying: true } },
  { key: 'dead', pose: { lying: true } },
];

function makeCanvasTexture(
  scene: Phaser.Scene, key: string, w: number, h: number,
  draw: (g: CanvasRenderingContext2D) => void,
): void {
  if (scene.textures.exists(key)) return;
  const tex = scene.textures.createCanvas(key, w, h);
  if (!tex) return;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, w, h);
  draw(ctx);
  tex.refresh();
}

export function frameKey(kind: string, frame: string): string {
  return `${kind}-${frame}`;
}

/** Build every procedural texture. Safe to call once in Boot. */
export function ensureSprites(scene: Phaser.Scene): void {
  const PW = 192; const PH = 176; // player/boss canvas: weapon clearance
  const EW = 160; const EH = 144;
  for (const f of GUANYU_FRAMES) {
    makeCanvasTexture(scene, frameKey('gy', f.key), PW, PH, (g) => {
      drawHumanoid(g, PW / 2, PH - 14, PALETTES.guanyu, 1.05, f.pose as Pose,
        { beardLong: true, bladeLen: 84, ...f.opts });
    });
  }
  const defs: Array<{ kind: string; pal: string; scale: number; blade?: number; hat: 'crest' | 'straw' | 'hood' | 'spikes' }> = [
    { kind: 'sw', pal: 'sword', scale: 0.92, blade: 46, hat: 'crest' },
    { kind: 'sp', pal: 'spear', scale: 0.95, blade: 100, hat: 'straw' },
    { kind: 'ar', pal: 'archer', scale: 0.9, hat: 'hood' },
    { kind: 'br', pal: 'brute', scale: 1.28, blade: 60, hat: 'spikes' },
  ];
  for (const d of defs) {
    for (const f of ENEMY_FRAMES) {
      // Spearmen keep long spear; archers use bow frames; others sword/club.
      const opts = d.kind === 'ar'
        ? { bow: true, hat: d.hat }
        : d.kind === 'sp' ? { bladeLen: 104, hat: d.hat } : { bladeLen: d.blade ?? 46, hat: d.hat };
      makeCanvasTexture(scene, frameKey(d.kind, f.key), EW, EH, (g) => {
        drawHumanoid(g, EW / 2, EH - 12, PALETTES[d.pal], d.scale,
          f.pose as Pose, { ...opts, ...f.opts });
      });
    }
  }
  for (const f of BOSS_FRAMES) {
    makeCanvasTexture(scene, frameKey('yj', f.key), PW, PH, (g) => {
      drawHumanoid(g, PW / 2, PH - 14, PALETTES.yujin, 1.12, f.pose as Pose, { bladeLen: 64, hat: 'wrap', ...f.opts });
    });
  }
  buildProps(scene);
  buildFx(scene);
}

function buildProps(scene: Phaser.Scene): void {
  makeCanvasTexture(scene, 'prop-crate', 56, 48, (g) => {
    g.fillStyle = '#6e4f2c'; g.fillRect(4, 6, 48, 38);
    g.strokeStyle = '#3f2c17'; g.lineWidth = 4; g.strokeRect(4, 6, 48, 38);
    g.beginPath(); g.moveTo(4, 6); g.lineTo(52, 44); g.moveTo(52, 6); g.lineTo(4, 44); g.stroke();
  });
  makeCanvasTexture(scene, 'prop-barrel', 48, 60, (g) => {
    g.fillStyle = '#5e2c14'; g.fillRect(7, 3, 34, 54);
    g.fillStyle = '#7a3b1e'; g.fillRect(8, 4, 32, 52);
    g.fillStyle = '#a8542a'; g.fillRect(8, 4, 10, 52);
    g.fillStyle = 'rgba(255,220,150,0.35)'; g.fillRect(20, 6, 4, 48);
    g.fillStyle = '#2c2c2c'; g.fillRect(6, 12, 36, 5); g.fillRect(6, 43, 36, 5);
    g.strokeStyle = '#1d1008'; g.lineWidth = 2; g.strokeRect(8, 4, 32, 52);
    g.fillStyle = '#ffdd55'; g.font = 'bold 20px sans-serif'; g.fillText('油', 14, 36);
  });
  makeCanvasTexture(scene, 'prop-bun', 36, 28, (g) => {
    const bun = (): void => { g.beginPath(); g.ellipse(18, 16, 14, 10, 0, 0, Math.PI * 2); };
    bun(); g.fillStyle = '#7a5c3a'; g.fill();
    g.save();
    g.translate(0, -1.5);
    bun(); g.fillStyle = '#f3e6cf'; g.fill();
    g.restore();
    g.fillStyle = '#fff8ea'; g.beginPath(); g.ellipse(14, 12, 6, 4, -0.4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c9a06a'; g.beginPath(); g.ellipse(18, 20, 8, 3, 0, 0, Math.PI); g.fill();
  });
  makeCanvasTexture(scene, 'prop-chicken', 44, 32, (g) => {
    const body = (): void => { g.beginPath(); g.ellipse(22, 18, 15, 10, 0.2, 0, Math.PI * 2); };
    body(); g.fillStyle = '#5e3d16'; g.fill();
    g.save(); g.translate(0, -1.5);
    body(); g.fillStyle = '#b5762e'; g.fill();
    g.restore();
    g.fillStyle = '#e0aa5e'; g.beginPath(); g.ellipse(18, 15, 7, 5, -0.3, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#3a2410'; g.lineWidth = 5; g.beginPath(); g.moveTo(34, 22); g.lineTo(40, 28); g.stroke();
    g.strokeStyle = '#eee'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(34, 22); g.lineTo(40, 28); g.stroke();
  });
  makeCanvasTexture(scene, 'prop-heal', 44, 40, (g) => {
    g.fillStyle = '#4a1515'; g.fillRect(5, 13, 34, 24);
    g.fillStyle = '#8c2f2f'; g.fillRect(6, 14, 32, 22);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(8, 15, 5, 20);
    g.fillStyle = '#d8a93c'; g.fillRect(6, 14, 32, 5);
    g.fillStyle = '#fff'; g.fillRect(19, 20, 6, 12); g.fillRect(15, 23, 14, 6);
  });
  makeCanvasTexture(scene, 'prop-arrow', 40, 10, (g) => {
    g.strokeStyle = '#caa25e'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(2, 5); g.lineTo(32, 5); g.stroke();
    g.fillStyle = '#dde4ec'; g.beginPath(); g.moveTo(32, 1); g.lineTo(40, 5); g.lineTo(32, 9); g.closePath(); g.fill();
  });
}

function buildFx(scene: Phaser.Scene): void {
  makeCanvasTexture(scene, 'fx-spark', 48, 48, (g) => {
    g.strokeStyle = '#ffe27a'; g.lineWidth = 4; g.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.beginPath();
      g.moveTo(24 + Math.cos(a) * 6, 24 + Math.sin(a) * 6);
      g.lineTo(24 + Math.cos(a) * 20, 24 + Math.sin(a) * 20);
      g.stroke();
    }
    g.fillStyle = '#fff'; g.beginPath(); g.arc(24, 24, 6, 0, Math.PI * 2); g.fill();
  });
  makeCanvasTexture(scene, 'fx-fire', 64, 64, (g) => {
    const grad = g.createRadialGradient(32, 40, 4, 32, 40, 30);
    grad.addColorStop(0, '#fff6c8'); grad.addColorStop(0.4, '#ffb13c');
    grad.addColorStop(0.75, '#e0521e'); grad.addColorStop(1, 'rgba(160,30,10,0)');
    g.fillStyle = grad;
    g.beginPath(); g.ellipse(32, 38, 28, 26, 0, 0, Math.PI * 2); g.fill();
  });
  makeCanvasTexture(scene, 'fx-shadow', 72, 20, (g) => {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.beginPath(); g.ellipse(36, 10, 32, 8, 0, 0, Math.PI * 2); g.fill();
  });
  makeCanvasTexture(scene, 'fx-warn', 96, 48, (g) => {
    g.fillStyle = 'rgba(255,60,40,0.4)';
    g.beginPath(); g.ellipse(48, 24, 44, 20, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ff5040'; g.lineWidth = 3; g.setLineDash([8, 6]);
    g.beginPath(); g.ellipse(48, 24, 44, 20, 0, 0, Math.PI * 2); g.stroke();
  });
  makeCanvasTexture(scene, 'fx-go', 96, 48, (g) => {
    g.fillStyle = '#37d067';
    g.beginPath(); g.moveTo(8, 8); g.lineTo(60, 8); g.lineTo(60, 0);
    g.lineTo(92, 24); g.lineTo(60, 48); g.lineTo(60, 40); g.lineTo(8, 40);
    g.closePath(); g.fill();
    g.fillStyle = '#0a3d1c'; g.font = 'bold 22px sans-serif'; g.fillText('GO', 20, 32);
  });
  // Scrolling river foam strip.
  makeCanvasTexture(scene, 'tex-foam', 128, 12, (g) => {
    g.clearRect(0, 0, 128, 12);
    g.fillStyle = 'rgba(150,190,220,0.5)';
    for (let x = 0; x < 128; x += 16) {
      g.fillRect(x, 3, 9, 2);
      g.fillRect(x + 6, 7, 6, 2);
    }
  });
  // Night-fire sky gradient for the title screen.
  makeCanvasTexture(scene, 'tex-sky', 64, 270, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 270);
    grad.addColorStop(0, '#05070f');
    grad.addColorStop(0.55, '#101a2e');
    grad.addColorStop(0.8, '#4a1e12');
    grad.addColorStop(1, '#8c3a14');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 270);
  });
  // Soft warm glow (deck fire-light + title backdrop).
  makeCanvasTexture(scene, 'tex-glow', 128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, 'rgba(255,170,80,0.55)');
    grad.addColorStop(0.6, 'rgba(200,90,30,0.22)');
    grad.addColorStop(1, 'rgba(120,40,10,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
  // Ember particle + smoke puff.
  makeCanvasTexture(scene, 'fx-ember', 12, 12, (g) => {
    g.fillStyle = '#ffca6a';
    g.beginPath(); g.arc(6, 6, 4, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff3cf';
    g.beginPath(); g.arc(6, 6, 2, 0, Math.PI * 2); g.fill();
  });
  makeCanvasTexture(scene, 'fx-smoke', 64, 64, (g) => {
    const grad = g.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(30,28,30,0.5)');
    grad.addColorStop(1, 'rgba(30,28,30,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  });
}
