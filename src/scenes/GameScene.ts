// GameScene: title → ready → intro → fleet battles → boss → results.
// Fixed 60Hz simulation tick, rendering-independent. All UI in English with
// bilingual names. Pause/restart work without reload.

import Phaser from 'phaser';
import { audio } from '../audio/audio';
import { ensureSprites, frameKey } from '../art/sprites';
import { loadVideoAtlas } from '../art/videoAtlas';
import { emberSpritesActive, loadEmberSprites } from '../art/emberSprites';
import { CHAIN_ORDER, CLEAVE_HP_COST, ENEMY_BODY, PLAYER_MOVES, type PlayerMoveId } from '../sim/attacks';
import { bossChain, bossRegisterHit, freshBossFlags, updateEnemyAI, type AIContext, type BossFlags } from '../sim/ai';
import { ARCADE_SECTIONS, countOpponents, sectionsForRun, type PropSpec, type SectionSpec } from '../sim/encounters';
import { CORPSE_FADE_TICKS, CORPSE_LINGER_TICKS, Fighter, HIT_RECOVERY_TICKS, WAKE_INVULN_TICKS, WAKE_RECOVERY_TICKS, resetFighterIds, testStrike, testThrownBody, type SimEvent } from '../sim/fighter';
import { freshRun, loadBest, loadMedals, makeCheckpoint, rankFor, rollbackTo, saveBest, saveMedals, type Checkpoint, type RunStats } from '../sim/run';

type Mode = 'arcade' | 'remix';
type UiState = 'title' | 'ready' | 'play' | 'pause' | 'gameover' | 'results';

interface Prop extends PropSpec { id: number; sprite: Phaser.GameObjects.Image; taken: boolean; hp: number; fuse: number }
interface Arrow { spr: Phaser.GameObjects.Image; x: number; y: number; vx: number; live: boolean; volley: boolean }
interface FloatText { obj: Phaser.GameObjects.Text; ttl: number }

const VIEW_W = 960;
const VIEW_H = 540;

/** Extra downward offset for lying (down/dead/thrown) sprites, per kind.
 *  The baked ember lying cells are mid-fall poses whose body mass sits
 *  above the feet baseline (measured gaps ~12-31 game px by kind), so at
 *  z=0 they read as hovering over their shadow. Dropping by roughly that
 *  gap grounds the body on its shadow (weapon/feet tips may dip a few px
 *  into the deck). Ember-only: the procedural lying pose already rests on
 *  the ground line. (Conflict resolution with PR #9, which measured the
 *  same gaps and gated its drop the same way.) */
const LYING_DROP_PX: Record<Fighter['kind'], number> = {
  player: 20, sword: 12, spear: 12, archer: 12, brute: 10, boss: 24,
};

export class GameScene extends Phaser.Scene {
  private mode: Mode = 'arcade';
  private seed = 1;
  private sections: SectionSpec[] = ARCADE_SECTIONS;
  private ui: UiState = 'title';
  private uiPause = false;

  private player!: Fighter;
  private foes: Fighter[] = [];
  private views = new Map<number, Phaser.GameObjects.Sprite>();
  private shadows = new Map<number, Phaser.GameObjects.Image>();
  private nameTags = new Map<number, Phaser.GameObjects.Text>();
  private props: Prop[] = [];
  private arrows: Arrow[] = [];
  private floats: FloatText[] = [];

  private secIndex = 0;
  private waveIndex = 0;
  private waveTick = 0;
  private spawnedFlags: boolean[] = [];
  private sectionTick = 0;
  private introTick = 0;
  private goShown = false;
  private exitOpen = false;
  private bossFlags: BossFlags = freshBossFlags();
  private bossRef: Fighter | null = null;
  private reinforcedSpawned = false;
  private volleyTick = 0;
  private chargesDone = 0;

  private run: RunStats = freshRun();
  private checkpoint: Checkpoint | null = null;
  private combo = 0;
  private comboTick = 0;
  private lastHitName = '';
  private lastHitHp = '';
  private playerDamageInCommand = false;
  private throwVictims = new Map<number, number>(); // thrown body id -> victims hit
  private lastPunishTick = -9999;

  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private devtest = false;
  private acc = 0;
  private lastTime = 0;
  private freeze = 0;
  private shake = 0;
  private facing: 1 | -1 = 1;
  private jumpHeld = false;
  private lastTapDir = 0; private lastTapTick = -9999;
  private bufferedJ = -9999; private bufferedK = -9999;
  private jHeld = false; private kHeld = false;
  private tick = 0;

  // UI objects
  private hud!: Phaser.GameObjects.Container;
  private hpBar!: Phaser.GameObjects.Graphics;
  private bossBar!: Phaser.GameObjects.Graphics;
  private hudTexts!: Record<string, Phaser.GameObjects.Text>;
  private overlay!: Phaser.GameObjects.Container;
  private titleArt!: Phaser.GameObjects.Container;
  private overlayTitle!: Phaser.GameObjects.Text;
  private overlayBody!: Phaser.GameObjects.Text;
  private overlayHint!: Phaser.GameObjects.Text;
  private banner!: Phaser.GameObjects.Text;
  private bannerSub!: Phaser.GameObjects.Text;
  private goSpr!: Phaser.GameObjects.Image;
  private bossName!: Phaser.GameObjects.Text;
  private sectionLayer!: Phaser.GameObjects.Container;
  private foamStrips: Phaser.GameObjects.TileSprite[] = [];
  private titleSky: Phaser.GameObjects.Image | null = null;
  private fleetTile: Phaser.GameObjects.TileSprite | null = null;

  private addEmbersSmoke(c: Phaser.GameObjects.Container, sec: SectionSpec): void {
    // Rising embers.
    for (let i = 0; i < 22; i++) {
      const ex = sec.x0 + 60 + Math.random() * (sec.x1 - sec.x0 - 120);
      const ember = this.add.image(ex, sec.yBot - 20 - Math.random() * 200, 'fx-ember')
        .setScale(0.5 + Math.random() * 0.7).setAlpha(0.9);
      c.add(ember);
      this.tweens.add({
        targets: ember, y: ember.y - 130 - Math.random() * 80, alpha: 0,
        duration: 1800 + Math.random() * 1600, repeat: -1, delay: Math.random() * 2000,
        onRepeat: () => { ember.y = sec.yBot - 20; ember.alpha = 0.9; },
      });
    }
    // Low drifting smoke.
    for (let i = 0; i < 4; i++) {
      const smoke = this.add.image(sec.x0 + 200 + i * 350, sec.yTop - 60, 'fx-smoke')
        .setScale(3 + (i % 2)).setAlpha(0.7);
      c.add(smoke);
      this.tweens.add({
        targets: smoke, x: smoke.x + (i % 2 === 0 ? 90 : -90),
        duration: 6000 + i * 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
      });
    }
  }
  private mastWarn: Phaser.GameObjects.Image[] = [];
  private mastFall: Array<{ x: number; y: number; w: number; tick: number; spr: Phaser.GameObjects.Image }> = [];

  constructor() { super('game'); }

  init(): void {
    try {
      this.devtest = new URLSearchParams(window.location.search).has('devtest');
    } catch { this.devtest = false; }
  }

  create(): void {
    resetFighterIds();
    ensureSprites(this);
    // Video-derived Guan Yu frames override the procedural set when accepted.
    loadVideoAtlas(this);
    // Ember painted/video strip overrides again when present (wins over the
    // older gy-video strip); also swaps in the painted fleet backdrop.
    loadEmberSprites(this, () => this.swapEmberBackdrop());
    this.cameras.main.setBounds(0, 0, 9200, VIEW_H);
    this.buildHud();
    this.buildOverlay();
    this.showTitle();
  }

  // ---------------------------------------------------------- setup ----
  private buildHud(): void {
    this.hud = this.add.container(0, 0).setScrollFactor(0).setDepth(1000);
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.45);
    bg.fillRect(0, 0, VIEW_W, 64);
    this.hpBar = this.add.graphics();
    this.bossBar = this.add.graphics();
    const mk = (x: number, y: number, size = 15, color = '#ffffff') =>
      this.add.text(x, y, '', { fontFamily: '"Noto Sans SC","Microsoft YaHei",sans-serif', fontSize: `${size}px`, color }).setScrollFactor(0);
    this.hudTexts = {
      hp: mk(12, 6, 15), score: mk(12, 26, 15, '#ffd766'),
      combo: mk(220, 6, 16, '#7dff9a'), foe: mk(220, 26, 14, '#ffb3a6'),
      section: mk(430, 6, 15, '#9ad1ff'), time: mk(430, 26, 14, '#cccccc'),
      boss: mk(640, 6, 15, '#ff8a8a'), mute: mk(880, 44, 12, '#888888'),
    };
    this.bossName = mk(640, 26, 13, '#ffb3a6');
    this.hud.add([bg, this.hpBar, this.bossBar, ...Object.values(this.hudTexts), this.bossName]);
    this.bossBar.setVisible(false);
    this.bossName.setVisible(false);
    this.hud.setVisible(false);
  }

  /** Swap procedural sky/backdrop for the painted fleet panorama once loaded. */
  private swapEmberBackdrop(): void {
    try {
      if (this.titleSky && this.textures.exists('fleet-title')) {
        this.titleSky.setTexture('fleet-title').setDisplaySize(VIEW_W, VIEW_H);
      }
      if (this.fleetTile && this.textures.exists('fleet-bg')) {
        this.fleetTile.setTexture('fleet-bg');
      }
    } catch { /* procedural backdrop stays */ }
  }

  private buildOverlay(): void {
    this.overlay = this.add.container(0, 0).setScrollFactor(0).setDepth(2000).setVisible(false);
    const dim = this.add.rectangle(VIEW_W / 2, VIEW_H / 2, VIEW_W, VIEW_H, 0x000000, 0.72);
    // Title art: night-fire sky, burning horizon, hero portrait (behind text).
    this.titleArt = this.add.container(0, 0);
    const sky = this.add.image(VIEW_W / 2, VIEW_H / 2, 'tex-sky').setDisplaySize(VIEW_W, VIEW_H);
    this.titleSky = sky;
    this.titleArt.add(sky);
    // Painted fleet panorama (fleet-title.jpg) replaces the sky via
    // swapEmberBackdrop once loaded; the procedural sky is the fallback.
    const portrait = this.add.image(770, 360, frameKey('gy', 'idle0')).setScale(1.5).setAlpha(0.85);
    this.titleArt.add(portrait);
    const seal = this.add.text(835, 95, '赤壁', {
      fontFamily: '"Noto Sans SC","Microsoft YaHei",serif', fontSize: '56px', color: '#c0392b',
    }).setAlpha(0.85);
    this.titleArt.add(seal);
    this.overlayTitle = this.add.text(VIEW_W / 2, 120, '', {
      fontFamily: '"Noto Sans SC","Microsoft YaHei",sans-serif', fontSize: '40px', color: '#ffd766',
    }).setOrigin(0.5);
    this.overlayBody = this.add.text(VIEW_W / 2, 195, '', {
      fontFamily: '"Noto Sans SC","Microsoft YaHei",sans-serif', fontSize: '17px', color: '#ffffff', align: 'center', lineSpacing: 8,
    }).setOrigin(0.5, 0);
    this.overlayHint = this.add.text(VIEW_W / 2, 500, '', {
      fontFamily: '"Noto Sans SC","Microsoft YaHei",sans-serif', fontSize: '15px', color: '#9ad1ff', align: 'center',
    }).setOrigin(0.5, 0);
    this.overlay.add([dim, this.titleArt, this.overlayTitle, this.overlayBody, this.overlayHint]);
    this.banner = this.add.text(VIEW_W / 2, 150, '', {
      fontFamily: '"Noto Sans SC","Microsoft YaHei",sans-serif', fontSize: '34px', color: '#ffd766',
      stroke: '#000', strokeThickness: 5,
    }).setOrigin(0.5).setScrollFactor(0).setDepth(1500).setVisible(false);
    this.bannerSub = this.add.text(VIEW_W / 2, 195, '', {
      fontFamily: '"Noto Sans SC","Microsoft YaHei",sans-serif', fontSize: '16px', color: '#ffffff',
      stroke: '#000', strokeThickness: 4,
    }).setOrigin(0.5).setScrollFactor(0).setDepth(1500).setVisible(false);
    this.goSpr = this.add.image(VIEW_W - 120, 120, 'fx-go').setScrollFactor(0).setDepth(1500).setVisible(false);
  }

  // ---------------------------------------------------------- flow ----
  private showTitle(): void {
    this.ui = 'title';
    this.hud.setVisible(false);
    this.overlay.setVisible(true);
    this.overlayTitle.setText('Red Cliffs Ablaze · 赤壁烽火');
    this.overlayBody.setText(
      'Winter, 208 CE. Guan Yu 关羽 boards the chained fleet alone.\n\n' +
      'A Warriors-of-Fate-style beat ’em up: one hero, one fleet,\n' +
      'five decks of soldiers — then Yu Jin 于禁 on the command deck.\n\n' +
      'Original art and synthesized sound. Headphones optional.\n' +
      `Opponents in Arcade: ~${countOpponents(ARCADE_SECTIONS)} (with reinforcements) · Target ~6 min`,
    );
    this.overlayHint.setText('M — mute · A — Arcade fixed run · R — Remix seeded run');
  }

  private showReady(): void {
    this.ui = 'ready';
    this.titleArt.setVisible(true);
    this.overlay.setVisible(true);
    this.overlayTitle.setText(this.mode === 'arcade' ? 'Ready · 出战' : `Ready · 谋 ${this.seed}`);
    this.overlayBody.setText(
      'Guan Yu 关羽 — Green Dragon Crescent Blade 青龙偃月刀\n\n' +
      'WASD / Arrows — move    Double-tap ←/→ — dash\n' +
      'J — strike (chain ×4 on hit)    K — jump (J in air: chop/slash)\n' +
      'Near foe + J / ←→+J — grab · pummel ×3 / throw\n' +
      'J+K — Dragon Cleave 青龙斩 (costs 6 HP on hit, min 1 HP)\n' +
      'Walk over food to heal · Oil barrels explode (both sides!)\n' +
      'P / ESC — pause    M — mute',
    );
    this.overlayHint.setText('ENTER — begin the run      T — back to title');
  }

  private startRun(): void {
    this.sections = sectionsForRun(this.mode, this.seed);
    this.run = freshRun();
    this.combo = 0; this.comboTick = 0;
    this.secIndex = 0;
    this.tick = 0;
    this.checkpoint = null;
    this.bossFlags = freshBossFlags();
    this.bossRef = null;
    this.reinforcedSpawned = false;
    this.playerDamageInCommand = false;
    this.lastHitName = ''; this.lastHitHp = '';
    this.overlay.setVisible(false);
    this.hud.setVisible(true);
    this.ui = 'play';
    this.enterSection(0);
    audio.unlock();
    audio.startMusic('stage');
  }

  private enterSection(i: number): void {
    this.secIndex = i;
    const sec = this.sections[i];
    // Clear old (kill looping backdrop tweens with their targets).
    this.tweens.killAll();
    for (const f of this.foes) this.destroyFighterView(f);
    this.foes = [];
    for (const p of this.props) p.sprite.destroy();
    this.props = [];
    for (const a of this.arrows) a.spr.destroy();
    this.arrows = [];
    for (const w of this.mastWarn) w.destroy();
    this.mastWarn = [];
    for (const m of this.mastFall) m.spr.destroy();
    this.mastFall = [];
    if (this.sectionLayer) this.sectionLayer.destroy();
    this.buildSectionBackdrop(sec);
    // Checkpoint snapshot at encounter entry.
    this.checkpoint = makeCheckpoint(i, this.run);
    // Player
    if (!this.player || !this.views.has(this.player.id)) {
      this.player = new Fighter('player', sec.x0 + 220, (sec.yTop + sec.yBot) / 2);
      this.makeView(this.player, 'gy');
    } else {
      this.player.x = sec.x0 + 220;
      this.player.y = (sec.yTop + sec.yBot) / 2;
      this.player.z = 0; this.player.vz = 0;
      this.player.state = 'idle'; this.player.t = 0;
      this.player.hp = this.player.maxHp;
      this.player.heldBy = null; this.player.holdTarget = null;
    }
    this.facing = 1;
    this.waveIndex = 0; this.waveTick = 0;
    this.spawnedFlags = sec.waves.map(() => false);
    // Wave/hazard one-shot flags live on shared section data: reset them so
    // retries, continues, and section jumps replay cleanly.
    for (const w of sec.waves) for (const s of w.spawns) delete (s as { done?: boolean }).done;
    for (const hz of sec.hazards) delete (hz as { warned?: boolean }).warned;
    this.sectionTick = 0;
    this.introTick = 110;
    this.goShown = false; this.exitOpen = false;
    this.goSpr.setVisible(false);
    this.volleyTick = 0;
    if (sec.id === 'command') {
      this.playerDamageInCommand = false;
      this.bossFlags = freshBossFlags();
      audio.startMusic('boss');
    }
    this.banner.setText(sec.name).setVisible(true);
    this.bannerSub.setText(sec.intro).setVisible(true);
    this.cameras.main.setBounds(sec.x0, 0, sec.x1 - sec.x0, VIEW_H);
    this.cameras.main.centerOn(this.player.x, VIEW_H / 2);
  }

  private buildSectionBackdrop(sec: SectionSpec): void {
    const c = this.add.container(0, 0).setDepth(-10);
    this.sectionLayer = c;
    this.foamStrips = [];
    const w = sec.x1 - sec.x0;
    const burning = sec.id === 'burning' || sec.id === 'foredeck' || sec.id === 'command';
    // Painted burning-fleet panorama above the deck (parallax-scrolled in
    // syncViews). Falls back to procedural gradient bands + horizon ships.
    const upperH = sec.yTop - 16;
    this.fleetTile = null;
    if (this.textures.exists('fleet-bg')) {
      const tile = this.add.tileSprite(sec.x0 + w / 2, upperH / 2, w, upperH, 'fleet-bg');
      tile.setAlpha(0.97);
      this.fleetTile = tile;
      c.add(tile);
    } else {
      // Night river: deep gradient band above the deck.
      const band = this.add.graphics();
      band.fillGradientStyle(0x060b16, 0x060b16, 0x14283e, 0x14283e, 1);
      band.fillRect(sec.x0, 0, w, upperH);
      c.add(band);
      // Distant burning ships on the horizon (kept below the HUD bar).
      for (let m = 0; m < 4; m++) {
        const hx = sec.x0 + 120 + m * ((w - 240) / 3);
        const hull = this.add.graphics();
        hull.fillStyle(0x0a0d14, 1);
        hull.fillRect(hx - 110, 92, 220, 26);
        hull.fillTriangle(hx - 110, 92, hx - 140, 102, hx - 110, 118);
        hull.fillTriangle(hx + 110, 92, hx + 140, 102, hx + 110, 118);
        hull.fillRect(hx - 8, 60, 12, 34); // far mast
        c.add(hull);
        const glow = this.add.image(hx, 88, 'tex-glow').setDisplaySize(220, 110).setAlpha(0.8);
        this.tweens.add({ targets: glow, alpha: 0.55, duration: 700 + m * 130, yoyo: true, repeat: -1 });
        c.add(glow);
      }
    }
    // Water band below the deck.
    {
      const rh = VIEW_H - sec.yBot;
      if (rh > 0) {
        const band = this.add.graphics();
        band.fillGradientStyle(0x060b16, 0x060b16, 0x14283e, 0x14283e, 1);
        band.fillRect(sec.x0, sec.yBot + 32, w, rh);
        c.add(band);
      }
      // Drifting foam strips on the lower water.
      for (let i = 0; i < 3; i++) {
        const fy = sec.yBot + 58 + i * 12;
        if (fy > VIEW_H - 8) continue;
        const foam = this.add.tileSprite(sec.x0 + w / 2, fy, w, 12, 'tex-foam').setAlpha(0.5);
        c.add(foam);
        this.foamStrips.push(foam);
      }
    }
    // Hull sides with iron bands and rivets.
    const hull = this.add.graphics();
    hull.fillStyle(0x3a2415, 1);
    hull.fillRect(sec.x0, sec.yTop - 60, w, 44);
    hull.fillRect(sec.x0, sec.yBot + 16, w, 26);
    hull.lineStyle(3, 0x1f130a, 1);
    for (let x = sec.x0; x < sec.x1; x += 90) {
      hull.lineBetween(x, sec.yTop - 60, x, sec.yTop - 16);
    }
    hull.fillStyle(0x23262e, 1);
    hull.fillRect(sec.x0, sec.yTop - 22, w, 6);
    hull.fillStyle(0x8a8f9a, 0.5);
    for (let x = sec.x0 + 20; x < sec.x1; x += 60) hull.fillCircle(x, sec.yTop - 19, 1.6);
    c.add(hull);
    // Deck planks with per-section tint, staggered butt joints, edge trim.
    const tints = [0x6b4a2c, 0x5e4028, 0x6b4a2c, 0x54371f, 0x64452a, 0x4a3220];
    const tint = tints[ARCADE_SECTIONS.findIndex((s) => s.id === sec.id)] ?? 0x6b4a2c;
    const deck = this.add.graphics();
    deck.fillStyle(tint, 1);
    deck.fillRect(sec.x0, sec.yTop - 16, w, sec.yBot - sec.yTop + 32);
    let row = 0;
    for (let y = sec.yTop - 16; y < sec.yBot + 16; y += 14, row++) {
      // Alternating row shading + grain streaks so planks read as wood.
      if (row % 2 === 1) {
        deck.fillStyle(0x000000, 0.10);
        deck.fillRect(sec.x0, y, w, 14);
      }
      deck.fillStyle(0x000000, 0.06);
      for (let gx = sec.x0 + ((row * 173) % 900); gx < sec.x1; gx += 700) {
        deck.fillRect(gx, y + 4 + (row % 3) * 2, 90, 1.5);
      }
      deck.lineStyle(1.5, 0x000000, 0.38);
      deck.lineBetween(sec.x0, y, sec.x1, y);
      const off = (row % 2) * 60;
      for (let x = sec.x0 + off; x < sec.x1; x += 120) {
        deck.lineStyle(1.5, 0x000000, 0.3);
        deck.lineBetween(x, y, x, Math.min(y + 14, sec.yBot + 16));
        // Nail heads at butt joints.
        deck.fillStyle(0x1a120a, 0.7);
        deck.fillCircle(x + 3, y + 7, 1.4);
      }
      // Plank highlight.
      deck.lineStyle(1, 0xffffff, 0.09);
      deck.lineBetween(sec.x0, y + 2, sec.x1, y + 2);
    }
    // Soft shadow under the far rail + warm pool near the near edge.
    deck.fillStyle(0x000000, 0.18);
    deck.fillRect(sec.x0, sec.yTop - 16, w, 10);
    deck.fillStyle(0xff9a3c, burning ? 0.10 : 0.04);
    deck.fillRect(sec.x0, sec.yBot + 2, w, 14);
    deck.lineStyle(3, 0xd8a93c, 0.5);
    deck.lineBetween(sec.x0, sec.yTop - 16, sec.x1, sec.yTop - 16);
    deck.lineBetween(sec.x0, sec.yBot + 16, sec.x1, sec.yBot + 16);
    c.add(deck);
    // Warm fire-light wash over burning decks.
    if (burning) {
      const wash = this.add.image(sec.x0 + w / 2, (sec.yTop + sec.yBot) / 2, 'tex-glow')
        .setDisplaySize(w * 0.9, 340).setAlpha(0.5);
      c.add(wash);
    }
    // Masts with rigging + banners + fire glow
    const idx = ARCADE_SECTIONS.findIndex((s) => s.id === sec.id);
    for (let m = 0; m < 3; m++) {
      const mx = sec.x0 + 250 + m * ((w - 500) / 2) + (idx * 37) % 120;
      const pole = this.add.graphics();
      pole.fillStyle(0x2a1c0e, 1);
      pole.fillRect(mx, 60, 16, sec.yTop - 110);
      pole.fillStyle(0x4a3018, 1);
      pole.fillRect(mx + 2, 60, 8, sec.yTop - 110);
      pole.lineStyle(1, 0x000000, 0.4);
      for (let ry = 80; ry < sec.yTop - 110; ry += 26) pole.lineBetween(mx, ry, mx + 16, ry);
      c.add(pole);
      // Rigging lines to the hull.
      const rig = this.add.graphics();
      rig.lineStyle(1, 0x1a120a, 0.8);
      rig.lineBetween(mx + 8, 70, mx - 120, sec.yTop - 16);
      rig.lineBetween(mx + 8, 70, mx + 120, sec.yTop - 16);
      c.add(rig);
      const flagColor = sec.id === 'command' ? 0x8c1f28 : 0xa8341f;
      const flag = this.add.graphics();
      flag.fillStyle(flagColor, 1);
      flag.fillTriangle(mx + 16, 66, mx + 90, 78, mx + 16, 92);
      flag.lineStyle(1, 0x000000, 0.5);
      flag.strokeTriangle(mx + 16, 66, mx + 90, 78, mx + 16, 92);
      c.add(flag);
    }
    // Burning glow on later decks
    if (burning) {
      for (let m = 0; m < 5; m++) {
        const fx = sec.x0 + 150 + m * ((w - 300) / 4);
        const fire = this.add.image(fx, sec.yBot + 8, 'fx-fire').setScale(1.25).setAlpha(0.6);
        this.tweens.add({ targets: fire, alpha: 0.4, scale: 1.5, duration: 400 + m * 60, yoyo: true, repeat: -1 });
        c.add(fire);
      }
      this.addEmbersSmoke(c, sec);
    }
    // Props
    let pid = 1;
    for (const ps of sec.props) {
      const key = ps.kind === 'crate' ? 'prop-crate' : ps.kind === 'barrel' ? 'prop-barrel'
        : ps.kind === 'bun' ? 'prop-bun' : ps.kind === 'chicken' ? 'prop-chicken' : 'prop-heal';
      const spr = this.add.image(ps.x, ps.y, key);
      c.add(spr);
      this.props.push({ ...ps, id: pid++, sprite: spr, taken: false, hp: ps.kind === 'crate' ? 10 : ps.kind === 'barrel' ? 8 : 1, fuse: -1 });
    }
    // Hazard fire patches
    for (const hz of sec.hazards) {
      if (hz.kind !== 'fire') continue;
      const f = this.add.image(hz.x, hz.y, 'fx-fire').setDisplaySize(hz.w * 1.4, 70).setAlpha(0.85);
      this.tweens.add({ targets: f, alpha: 0.6, duration: 350, yoyo: true, repeat: -1 });
      c.add(f);
    }
  }

  // ---------------------------------------------------------- views ----
  private makeView(f: Fighter, prefix: string): void {
    const spr = this.add.sprite(f.x, f.y, frameKey(prefix, 'idle'));
    spr.setScale(prefix === 'br' ? 1.15 : 1);
    const sh = this.add.image(f.x, f.y, 'fx-shadow').setScale(0.9, 0.9);
    this.views.set(f.id, spr);
    this.shadows.set(f.id, sh);
    if (!f.isPlayer) {
      const tag = this.add.text(f.x, f.y - 130, '', {
        fontFamily: 'sans-serif', fontSize: '11px', color: '#ffcfcf',
      }).setOrigin(0.5).setVisible(false);
      this.nameTags.set(f.id, tag);
    }
    void prefix;
  }

  private destroyFighterView(f: Fighter): void {
    this.views.get(f.id)?.destroy();
    this.shadows.get(f.id)?.destroy();
    this.nameTags.get(f.id)?.destroy();
    this.views.delete(f.id);
    this.shadows.delete(f.id);
    this.nameTags.delete(f.id);
  }

  private prefixOf(f: Fighter): string {
    if (f.kind === 'player') return 'gy';
    if (f.kind === 'sword') return 'sw';
    if (f.kind === 'spear') return 'sp';
    if (f.kind === 'archer') return 'ar';
    if (f.kind === 'brute') return 'br';
    return 'yj';
  }

  private frameFor(f: Fighter): string {
    const p = this.prefixOf(f);
    if (f.state === 'dead' || f.state === 'down') return frameKey(p, 'down');
    if (f.state === 'hit') return frameKey(p, 'hit');
    if (f.state === 'wake') {
      if (p === 'gy') return frameKey(p, 'wake');
      return frameKey(p, 'idle');
    }
    if (f.state === 'jump') {
      if (p === 'gy') return this.playerAirFrame();
      if (p === 'yj') return frameKey(p, 'leap');
      return frameKey(p, 'walk0');
    }
    if (f.state === 'dash') return frameKey(p === 'gy' ? 'gy' : p, p === 'gy' ? 'dash' : 'walk0');
    if (f.state === 'hold') return frameKey('gy', 'hold');
    if (f.state === 'held') return frameKey(p, 'hit');
    if (f.state === 'thrown') return frameKey(p, 'down');
    if (f.state === 'attack' && f.move) {
      const id = f.move.id;
      if (p === 'gy') {
        // Heavy chop phases through the video-derived frames when present
        // (procedural placeholders otherwise): ready → raise → contact → recover.
        if (id === 'heavy' && f.move) {
          const su = f.move.startup;
          const au = f.move.active;
          const phase = f.t < su / 2 ? 'atk3s' : f.t < su ? 'atk3w' : f.t < su + au ? 'atk3' : 'atk3r';
          return frameKey('gy', phase);
        }
        const map: Record<string, string> = {
          jab: 'atk0', slash: 'atk1', rising: 'atk2', dashAtk: 'dashAtk',
          jumpChop: 'airAtk0', jumpSlash: 'airAtk1', cleave: 'cleave', pummel: 'atk0', throw: 'throw',
        };
        return frameKey('gy', map[id] ?? 'atk0');
      }
      if (p === 'yj') {
        if (id === 'bossCharge') return frameKey('yj', 'charge');
        if (id === 'bossLeap') return frameKey('yj', 'leap');
        if (id === 'bossSabre2') return frameKey('yj', 'strike2');
        if (f.t < f.move.startup) return frameKey('yj', 'wind');
        return frameKey('yj', 'strike1');
      }
      if (p === 'ar') return frameKey('ar', f.t < f.move.startup ? 'aim' : 'release');
      if (f.t < f.move.startup) return frameKey(p, 'wind');
      return frameKey(p, 'strike');
    }
    if (f.state === 'victory') return frameKey('gy', 'win');
    if (f.state === 'walk') {
      const cyc = Math.floor(this.tick / 10) % 4;
      if (p === 'gy') return frameKey('gy', `walk${cyc}`);
      if (p === 'yj') return frameKey('yj', cyc % 2 === 0 ? 'walk0' : 'walk1');
      return frameKey(p, cyc % 2 === 0 ? 'walk0' : 'walk1');
    }
    // idle breathing: two frames
    if (p === 'gy') return frameKey('gy', Math.floor(this.tick / 30) % 2 === 0 ? 'idle0' : 'idle1');
    return frameKey(p, 'idle');
  }

  private playerAirFrame(): string {
    if (this.player.airMove) return frameKey('gy', this.player.airMove.id === 'jumpChop' ? 'airAtk0' : 'airAtk1');
    return frameKey('gy', this.player.vz > 0 ? 'air' : 'land');
  }

  // ---------------------------------------------------------- input ----
  private readKeys(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    if (!this.keys) {
      this.keys = kb.addKeys('W,A,S,D,J,K,P,M,ENTER,ESC,UP,DOWN,LEFT,RIGHT,T,A,R,N') as Record<string, Phaser.Input.Keyboard.Key>;
      kb.on('keydown', () => audio.unlock());
      // Clear held input on focus loss so fighters never stick after tabbing away.
      window.addEventListener('blur', () => {
        if (this.keys) for (const k of Object.values(this.keys)) k.isDown = false;
        this.bufferedJ = -9999; this.bufferedK = -9999;
      });
    }
    const just = (k: Phaser.Input.Keyboard.Key) => Phaser.Input.Keyboard.JustDown(k);
    if (just(this.keys.M)) {
      audio.unlock();
      const muted = audio.toggleMute();
      this.hudTexts.mute.setText(muted ? 'M: unmute' : 'M: mute');
    }
    if (this.ui === 'title') {
      if (just(this.keys.A)) { this.mode = 'arcade'; audio.uiSelect(); this.showReady(); }
      else if (just(this.keys.R)) { this.mode = 'remix'; this.seed = (Math.random() * 90000 + 10000) | 0; audio.uiSelect(); this.showReady(); }
      return;
    }
    if (this.ui === 'ready') {
      if (just(this.keys.ENTER)) { audio.uiSelect(); this.startRun(); }
      else if (just(this.keys.T)) { audio.uiMove(); this.showTitle(); }
      return;
    }
    if (this.ui === 'gameover' || this.ui === 'results') { this.handleEndKeys(just); return; }
    if (just(this.keys.ENTER) && (this.ui === 'play')) { /* confirm / GO faster */ }
    // Development shortcuts (?devtest=1): section/boss skipping for verification.
    if (this.devtest && this.ui === 'play') {
      const F6 = kb.addKey('F6');
      const F7 = kb.addKey('F7');
      const F8 = kb.addKey('F8');
      if (Phaser.Input.Keyboard.JustDown(F6)) {
        for (const f of this.foes) {
          if (f.alive && !f.isPlayer) {
            f.hp = 0; f.dead = true; f.state = 'dead'; f.t = 0;
            this.tickEvents.push({ type: 'defeat', a: f.id, x: f.x, y: f.y });
          }
        }
      }
      if (Phaser.Input.Keyboard.JustDown(F7)) {
        const next = Math.min(this.secIndex + 1, this.sections.length - 1);
        for (const s of this.sections[next]?.waves ?? []) for (const sp of s.spawns) delete (sp as { done?: boolean }).done;
        this.enterSection(next);
        return;
      }
      if (Phaser.Input.Keyboard.JustDown(F8) && this.bossRef?.alive) {
        this.bossRef.hp = 1;
      }
      const F9 = kb.addKey('F9');
      if (Phaser.Input.Keyboard.JustDown(F9) && this.player.alive) {
        this.player.takeHit(99999, 0, 0, false, this.player.x + 10, this.tickEvents);
        if (!this.player.alive) { this.player.state = 'dead'; this.player.t = 0; }
      }
      const F10 = kb.addKey('F10');
      if (Phaser.Input.Keyboard.JustDown(F10) && this.player.alive && !this.player.busy) {
        this.player.startAttack(PLAYER_MOVES.heavy);
        audio.swing();
      }
    }
    if (just(this.keys.P) || just(this.keys.ESC)) {
      if (this.ui === 'play') { this.ui = 'pause'; this.showPause(); }
      else if (this.ui === 'pause') { this.ui = 'play'; this.overlay.setVisible(false); }
    }
    if (this.ui === 'pause') {
      if (just(this.keys.ENTER)) { this.ui = 'play'; this.overlay.setVisible(false); }
      else if (just(this.keys.T)) { audio.setMusicOff(); this.teardownToTitle(); }
      return;
    }
  }

  private showPause(): void {
    this.overlay.setVisible(true);
    this.titleArt.setVisible(false);
    this.overlayTitle.setText('Paused · 暂停');
    this.overlayBody.setText(
      'WASD / Arrows — move    Double-tap ←/→ — dash\n' +
      'J — strike chain    K — jump    J+K — Dragon Cleave\n' +
      'Grab: near foe + J · Pummel J ×3 · Throw with ←/→+J',
    );
    this.overlayHint.setText('ENTER / P — resume      T — quit to title');
  }

  private handleEndKeys(just: (k: Phaser.Input.Keyboard.Key) => boolean): void {
    const K = this.keys;
    if (this.ui === 'gameover') {
      if (just(K.ENTER)) this.doContinue();
      else if (just(K.R)) this.startRun();
      else if (just(K.T)) { audio.setMusicOff(); this.teardownToTitle(); }
    } else {
      if (just(K.A)) { this.mode = 'arcade'; this.startRun(); }
      else if (just(K.R)) {
        // R: remix → retry same seed; arcade → play remix with a new seed.
        this.doResultsKey();
      } else if (just(K.N)) {
        // N: brand-new remix seed.
        this.mode = 'remix'; this.seed = (Math.random() * 90000 + 10000) | 0;
        this.startRun();
      } else if (just(K.T)) { audio.setMusicOff(); this.teardownToTitle(); }
    }
  }

  private doResultsKey(): void {
    // R on results: remix → retry same seed; arcade → play remix new seed.
    if (this.mode === 'arcade') { this.mode = 'remix'; this.seed = (Math.random() * 90000 + 10000) | 0; }
    this.startRun();
  }

  private teardownToTitle(): void {
    for (const f of this.foes) this.destroyFighterView(f);
    this.foes = [];
    if (this.player) this.destroyFighterView(this.player);
    for (const p of this.props) p.sprite.destroy();
    this.props = [];
    for (const a of this.arrows) a.spr.destroy();
    this.arrows = [];
    if (this.sectionLayer) this.sectionLayer.destroy();
    this.bossRef = null;
    this.showTitle();
  }

  // ---------------------------------------------------------- loop ----
  update(_t: number, delta: number): void {
    this.readKeys();
    if (this.ui !== 'play') return;
    this.acc += delta;
    let steps = 0;
    while (this.acc >= 1000 / 60 && steps < 4) {
      this.acc -= 1000 / 60;
      this.simTick();
      steps++;
    }
    if (steps === 4) this.acc = 0;
    this.syncViews();
  }

  private simTick(): void {
    this.tick++;
    if (this.freeze > 0) { this.freeze--; return; }
    if (this.introTick > 0) {
      this.introTick--;
      if (this.introTick === 0) { this.banner.setVisible(false); this.bannerSub.setVisible(false); }
    }
    const sec = this.sections[this.secIndex];
    this.sectionTick++;
    this.run.clearTimeTicks++;

    const p = this.player;
    if (!p) return;
    // --- wave spawning ---
    if (this.introTick <= 0 && this.waveIndex < sec.waves.length) {
      const wave = sec.waves[this.waveIndex];
      if (!this.spawnedFlags[this.waveIndex]) {
        this.spawnedFlags[this.waveIndex] = true;
        this.waveTick = 0;
      }
      this.waveTick++;
      let allSpawned = true;
      for (const s of wave.spawns) {
        if (s.delay > this.waveTick) { allSpawned = false; continue; }
        if ((s as { done?: boolean }).done) continue;
        (s as { done?: boolean }).done = true;
        this.spawnFoe(s.kind, s.side, s.lane, sec);
      }
      const waveAlive = this.foes.some((f) => f.alive && (f as { wave?: number }).wave === this.waveIndex);
      const pending = wave.spawns.some((s) => !(s as { done?: boolean }).done);
      if (allSpawned && !pending && !waveAlive && this.foes.every((f) => !f.alive || (f as { wave?: number }).wave !== this.waveIndex)) {
        // Reset done flags for potential revisit? Waves run once; advance.
        this.waveIndex++;
        this.waveTick = 0;
      }
    }
    // Boss reinforcement + volley
    if (sec.id === 'command' && this.bossRef?.alive) {
      const bf = this.bossFlags;
      if (bf.reinforced && !this.reinforcedSpawned) {
        this.reinforcedSpawned = true;
        this.spawnFoe('sword', 'left', 0.3, sec);
        this.spawnFoe('spear', 'right', 0.7, sec);
        this.addFloat(this.bossRef.x, this.bossRef.y - 150, 'Yu Jin signals! 伏兵!', '#ff8a8a');
        audio.volley();
      }
      if (bf.reinforced) {
        this.volleyTick++;
        if (this.volleyTick % 420 === 0) this.fireVolley(sec);
      }
    }

    // --- player control ---
    this.updatePlayer(sec);

    // --- enemies ---
    const ctx: AIContext = {
      player: p, foes: this.foes, x0: sec.x0, x1: sec.x1,
      yTop: sec.yTop, yBot: sec.yBot, events: [], time: this.tick,
    };
    const simEvents: SimEvent[] = [];
    ctx.events = simEvents;
    for (const f of this.foes) {
      if (!f.alive) {
        // Corpses still tick physics: flash decays (no permanent red tint)
        // and a fighter defeated mid-air falls to the deck instead of
        // hovering forever. Dead is terminal — physics never revives it.
        // Run it for every dead fighter regardless of state label, so a
        // corpse can never be stranded airborne by a state-string mismatch.
        this.updateFighterPhysics(f, sec, simEvents);
        continue;
      }
      updateEnemyAI(f, ctx, 1, this.bossFlags);
      this.updateFighterPhysics(f, sec, simEvents);
    }
    // Corpse cleanup: enemy corpses fade after a short linger, then are
    // removed entirely instead of lying on the deck for the whole section.
    // (The boss corpse stays for the victory screen.)
    for (const f of this.foes) {
      if (f.corpseExpired && f.kind !== 'boss') this.destroyFighterView(f);
    }
    this.foes = this.foes.filter((f) => !(f.corpseExpired && f.kind !== 'boss'));
    this.updateFighterPhysics(p, sec, simEvents);

    // --- strikes ---
    this.resolveStrikes(p, simEvents);
    for (const f of this.foes) {
      if (!f.alive || f.state !== 'attack' || !f.move || !f.striking) continue;
      if (f.kind === 'archer') {
        if (f.t === f.move.startup) this.fireArrow(f, sec);
        continue;
      }
      testStrike(f, f.move, [p, ...this.propsAsVictims()], simEvents);
    }
    // Thrown bodies
    for (const f of [...this.foes, p]) {
      if (f.state === 'thrown') {
        const move = PLAYER_MOVES.throw;
        testThrownBody(f, [...this.foes, p], move, simEvents);
        this.trackThrow(f);
      }
    }
    // Attack-end chaining (player + boss sabre)
    this.resolveAttackEnds(p, simEvents);
    for (const f of this.foes) {
      if (f.kind === 'boss' && f.state === 'attack' && f.move && f.attackDone) {
        if (f.move.id === 'bossSabre1') bossChain(f, ctx);
        else if (f.move.id === 'bossCharge') this.onBossChargeEnd(f, sec);
        else { f.state = 'idle'; f.t = 0; }
      } else if (f.state === 'attack' && f.move && f.attackDone) {
        if (!f.didHit) simEvents.push({ type: 'whiff', a: f.id, move: f.move.id });
        f.state = 'idle'; f.t = 0;
      }
    }

    // --- projectiles ---
    this.updateArrows(sec, simEvents);
    // --- hazards / props ---
    this.updateHazards(sec, simEvents);
    this.updateProps(sec, simEvents);
    // --- timers/fx ---
    this.updateFx();

    // --- events → presentation/audio/score ---
    this.handleEvents(simEvents);

    // --- combo decay ---
    if (this.comboTick > 0) {
      this.comboTick--;
      if (this.comboTick === 0) this.combo = 0;
    }

    // --- section clear / exit ---
    this.checkSectionClear(sec);
    // --- mast falls ---
    this.updateMasts(sec, simEvents);

    // --- defeat / victory ---
    if (!p.alive && this.ui === 'play') this.onPlayerDown();
    if (this.bossRef && !this.bossRef.alive && this.ui === 'play') this.onVictory();
  }

  private propsAsVictims(): Fighter[] {
    // Barrels/crates as pseudo-fighters handled separately; attacks test props directly.
    return [];
  }

  private spawnFoe(kind: Fighter['kind'], side: 'left' | 'right', lane: number, sec: SectionSpec): void {
    const x = side === 'left' ? this.player.x - 420 : this.player.x + 420;
    const cx = Math.max(sec.x0 + 60, Math.min(sec.x1 - 60, x));
    const y = sec.yTop + lane * (sec.yBot - sec.yTop);
    const f = new Fighter(kind, cx, y);
    (f as { wave?: number }).wave = this.waveIndex;
    f.state = 'spawn'; f.t = 0;
    f.aiCooldown = 60 + ((this.tick + f.id * 13) % 60);
    f.invuln = 30;
    this.foes.push(f);
    this.makeView(f, this.prefixOf(f));
    if (kind === 'boss') {
      this.bossRef = f;
      this.bossName.setVisible(true);
      this.bossBar.setVisible(true);
      this.addFloat(cx, y - 150, 'Yu Jin 于禁', '#ff8a8a');
    }
  }

  // ---------------------------------------------------------- player ----
  private moveInput(): { x: number; y: number } {
    const K = this.keys;
    let x = 0, y = 0;
    if (K.A.isDown || K.LEFT.isDown) x -= 1;
    if (K.D.isDown || K.RIGHT.isDown) x += 1;
    if (K.W.isDown || K.UP.isDown) y -= 1;
    if (K.S.isDown || K.DOWN.isDown) y += 1;
    return { x, y };
  }

  private updatePlayer(sec: SectionSpec): void {
    const p = this.player;
    const K = this.keys;
    const mv = this.moveInput();
    p.tickTimers();

    // J+K chord has priority; consume either key.
    const jDown = Phaser.Input.Keyboard.JustDown(K.J);
    const kDown = Phaser.Input.Keyboard.JustDown(K.K);
    if (jDown) this.bufferedJ = this.tick;
    if (kDown) this.bufferedK = this.tick;
    const chord = this.tick - this.bufferedJ < 8 && this.tick - this.bufferedK < 8;

    // Facing from horizontal input (even mid-attack for throw direction read later).
    if (mv.x !== 0 && !p.busy) this.facing = mv.x > 0 ? 1 : -1;
    p.facing = this.facing;

    switch (p.state) {
      case 'dead': return;
      case 'hit': if (p.t >= HIT_RECOVERY_TICKS && p.z <= 0) { p.state = 'idle'; p.t = 0; } return;
      case 'down': {
        p.downTicks++;
        // Thrown/hit physics continue in updateFighterPhysics; wake after landing.
        if (p.z <= 0 && p.downTicks > 45) {
          p.state = 'wake'; p.t = 0;
          this.addEvent({ type: 'wake', a: p.id });
        }
        return;
      }
      case 'wake': if (p.t >= WAKE_RECOVERY_TICKS) { p.state = 'idle'; p.t = 0; p.invuln = Math.max(p.invuln, WAKE_INVULN_TICKS); } return;
      case 'held': return; // victim waits
      case 'hold': {
        // Pummel with J (up to 3), throw with direction+J (priority).
        const victim = p.holdTarget;
        if (!victim || !victim.alive) { p.holdTarget = null; p.state = 'idle'; p.t = 0; return; }
        if (jDown) {
          if (mv.x !== 0) this.doThrow(sec);
          else this.doPummel();
        }
        return;
      }
      case 'thrown': return; // physics handles
      case 'attack': {
        // Buffered chain: J during last 12 ticks of recovery.
        if (jDown) this.bufferedJ = this.tick;
        if (kDown && p.z > 0) { /* air attacks are single */ }
        return; // resolved in resolveAttackEnds
      }
      case 'jump': {
        this.applyAirMove(mv, sec);
        this.applyJumpPhysics(p, mv, sec);
        if (jDown) {
          const move = (mv.x !== 0 || mv.y !== 0) ? PLAYER_MOVES.jumpSlash : PLAYER_MOVES.jumpChop;
          p.airMove = move;
          p.airStruck.clear(); p.airDidHit = false;
          audio.swing();
        }
        if (p.z <= 0 && p.vz <= 0) {
          p.z = 0; p.vz = 0;
          p.state = 'idle'; p.t = 0;
          p.airMove = null;
          this.bufferedJ = -9999; // landing clears stale air-attack input
        }
        return;
      }
      default: break;
    }

    // Grounded, free.
    if (chord && this.tick - this.bufferedJ < 8) {
      this.bufferedJ = -9999; this.bufferedK = -9999;
      p.startAttack(PLAYER_MOVES.cleave);
      p.invuln = Math.max(p.invuln, PLAYER_MOVES.cleave.startup + PLAYER_MOVES.cleave.active);
      audio.cleave();
      return;
    }
    if (kDown && p.z <= 0) {
      p.state = 'jump'; p.t = 0;
      p.vz = 7.2;
      p.z = 1;
      p.airMove = null; p.airStruck.clear(); p.airDidHit = false;
      return;
    }
    if (jDown) {
      // Grab check first: vulnerable soldier in range.
      const v = this.grabCandidate();
      if (v) { this.startGrab(v); return; }
      // Dash attack when striking out of a dash.
      if (p.state === 'dash') {
        p.startAttack(PLAYER_MOVES.dashAtk);
        audio.swing();
        return;
      }
      p.startAttack(PLAYER_MOVES.jab);
      audio.swing();
      return;
    }
    // Double-tap dash on ground.
    if (mv.x !== 0) {
      if (Phaser.Input.Keyboard.JustDown(mv.x < 0 ? K.A : K.D) || Phaser.Input.Keyboard.JustDown(mv.x < 0 ? K.LEFT : K.RIGHT)) {
        if (mv.x === this.lastTapDir && this.tick - this.lastTapTick < 18) {
          p.state = 'dash'; p.t = 0;
          p.invuln = Math.max(p.invuln, 8);
          this.lastTapTick = -9999;
          audio.swing();
          return;
        }
        this.lastTapDir = mv.x;
        this.lastTapTick = this.tick;
      }
    }
    if (mv.x !== 0 || mv.y !== 0) {
      // Dash state movement handled when entering via double-tap only; here walk.
      if (p.state === 'dash') {
        p.x += this.facing * 6.5;
        p.y = Math.max(sec.yTop, Math.min(sec.yBot, p.y + mv.y * 2.2));
        if (jDown) { p.startAttack(PLAYER_MOVES.dashAtk); audio.swing(); return; }
        if (p.t > 16) { p.state = 'idle'; p.t = 0; }
        p.x = Math.max(sec.x0 + 30, Math.min(sec.x1 - 30, p.x));
        return;
      }
      p.state = 'walk'; p.t = 0;
      const sp = p.walkSpeed / 60;
      p.x += mv.x * sp;
      p.y += mv.y * sp * 0.75;
      p.x = Math.max(sec.x0 + 30, Math.min(sec.x1 - 30, p.x));
      p.y = Math.max(sec.yTop, Math.min(sec.yBot, p.y));
    } else {
      if (p.state === 'dash') {
        p.x += this.facing * 6.5;
        p.x = Math.max(sec.x0 + 30, Math.min(sec.x1 - 30, p.x));
        if (p.t > 16) { p.state = 'idle'; p.t = 0; }
        return;
      }
      p.state = 'idle';
    }
  }

  private applyAirMove(_mv: { x: number; y: number }, _sec: SectionSpec): void {
    void _mv; void _sec;
  }

  private applyJumpPhysics(p: Fighter, mv: { x: number; y: number }, sec: SectionSpec): void {
    const sp = p.walkSpeed / 60;
    p.x += mv.x * sp * 0.9;
    p.y += mv.y * sp * 0.6;
    p.x = Math.max(sec.x0 + 30, Math.min(sec.x1 - 30, p.x));
    p.y = Math.max(sec.yTop, Math.min(sec.yBot, p.y));
    if (mv.x !== 0) this.facing = mv.x > 0 ? 1 : -1;
    p.facing = this.facing;
  }

  private grabCandidate(): Fighter | null {
    const p = this.player;
    let best: Fighter | null = null;
    let bestD = 52;
    for (const f of this.foes) {
      if (!f.alive || f.vulnerable === false) continue;
      if (f.state === 'down' || f.state === 'wake' || f.state === 'held' || f.state === 'thrown') continue;
      const d = Math.hypot(f.x - p.x, (f.y - p.y) * 1.6);
      if (d < bestD && Math.abs(f.z - p.z) < 60) { bestD = d; best = f; }
    }
    return best;
  }

  private startGrab(v: Fighter): void {
    const p = this.player;
    if (v.grabResist) {
      this.addEvent({ type: 'grabResist', a: p.id, b: v.id, x: v.x, y: v.y });
      audio.grab();
      // Visible feedback: small pushback, no hold.
      v.x += p.facing * 14;
      return;
    }
    p.state = 'hold'; p.t = 0;
    p.holdTarget = v;
    (v as { pummels?: number }).pummels = 0; // fresh grab: full pummel count
    v.state = 'held'; v.t = 0; v.heldBy = p;
    v.x = p.x + p.facing * 26; v.y = p.y; v.z = 0;
    this.addEvent({ type: 'grab', a: p.id, b: v.id, x: v.x, y: v.y });
    audio.grab();
  }

  private doPummel(): void {
    const p = this.player;
    const v = p.holdTarget;
    if (!v) return;
    const n = (v as { pummels?: number }).pummels ?? 0;
    if (n >= 3) { this.doThrow(this.sections[this.secIndex]); return; }
    (v as { pummels?: number }).pummels = n + 1;
    const defeated = v.takeHit(PLAYER_MOVES.pummel.damage, 0, 0, false, p.x, this.pendingEvents());
    this.addEvent({ type: 'pummel', a: p.id, b: v.id, damage: PLAYER_MOVES.pummel.damage, x: v.x, y: v.y });
    this.registerPlayerHit(v, PLAYER_MOVES.pummel.damage, defeated);
    audio.hit();
    if (!v.alive) { p.holdTarget = null; p.state = 'idle'; p.t = 0; }
  }

  private doThrow(sec: SectionSpec): void {
    void sec;
    const p = this.player;
    const v = p.holdTarget;
    if (!v) return;
    p.holdTarget = null;
    v.heldBy = null;
    v.state = 'thrown'; v.t = 0;
    v.thrownBy = p;
    v.thrownStruck.clear();
    v.throwDir = p.facing;
    v.facing = p.facing;
    (v as { throwVx?: number }).throwVx = p.facing * 9;
    v.vz = 3.4; v.z = Math.max(v.z, 2);
    this.throwVictims.set(v.id, 0);
    this.addEvent({ type: 'throw', a: p.id, b: v.id, x: v.x, y: v.y });
    audio.throwSfx();
    p.state = 'idle'; p.t = 0;
    p.startAttack(PLAYER_MOVES.throw);
    // Throw attack instance is a short pose; resolve end quickly.
    p.move = PLAYER_MOVES.throw;
  }

  private pendingEvents(): SimEvent[] {
    // Events raised from synchronous helpers merge into the current tick list.
    return this.tickEvents;
  }
  private tickEvents: SimEvent[] = [];
  private addEvent(e: SimEvent): void { this.tickEvents.push(e); }

  // ---------------------------------------------------------- physics ----
  private updateFighterPhysics(f: Fighter, sec: SectionSpec, events: SimEvent[]): void {
    if (f.state !== 'attack' && f.state !== 'hold' && f.state !== 'held') f.tickTimers();
    else f.t++;
    if (f.invuln > 0 && f.state === 'attack') f.invuln--;
    if (f.flash > 0) f.flash--;
    // Safety net: a held victim whose holder left 'hold' by any path that
    // bypasses takeHit (guard burst, defeat, direct state changes) drops to
    // down instead of staying held — unhittable and frozen — forever.
    if (f.state === 'held' && (!f.heldBy || f.heldBy.holdTarget !== f || !f.heldBy.alive || f.heldBy.state !== 'hold')) {
      if (f.heldBy && f.heldBy.holdTarget === f) f.heldBy.holdTarget = null;
      f.heldBy = null;
      f.state = 'down'; f.t = 0; f.downTicks = 0; f.vz = 0;
    }
    // Clamp inside section.
    f.x = Math.max(sec.x0 + 24, Math.min(sec.x1 - 24, f.x));
    if (f.state !== 'thrown') f.y = Math.max(sec.yTop, Math.min(sec.yBot, f.y));
    // Gravity for airborne.
    if (f.z > 0 || f.vz !== 0) {
      f.z += f.vz;
      f.vz -= 0.5;
      if (f.z <= 0) {
        f.z = 0; f.vz = 0;
        if (f.state === 'thrown') {
          f.state = 'down'; f.t = 0; f.downTicks = 0;
          events.push({ type: 'land', a: f.id, x: f.x, y: f.y });
        }
      }
    }
    // Enemy jump landing (player jump is landed in updatePlayer). Enemies
    // do not jump today, but a jump state must never be a dead end.
    if (!f.isPlayer && f.state === 'jump' && f.z <= 0 && f.vz <= 0) {
      f.state = 'idle'; f.t = 0;
    }
    // Thrown flight.
    if (f.state === 'thrown') {
      const vx = (f as { throwVx?: number }).throwVx ?? 0;
      f.x += vx;
      (f as { throwVx?: number }).throwVx = vx * 0.985;
      if (Math.abs(vx) < 0.6 && f.z <= 0) { f.state = 'down'; f.t = 0; f.downTicks = 0; }
    }
    // Down drift from knockback.
    if (f.state === 'down') {
      const kv = (f as { knockVx?: number }).knockVx ?? 0;
      f.x += kv;
      (f as { knockVx?: number }).knockVx = kv * 0.94;
      f.y = Math.max(sec.yTop, Math.min(sec.yBot, f.y));
      f.downTicks++;
      if (f.z <= 0 && f.downTicks > 50 && f.alive) {
        f.state = 'wake'; f.t = 0;
        events.push({ type: 'wake', a: f.id });
      }
      if (!f.alive) { /* stays down as corpse */ }
    }
    // Boss charge movement.
    if (f.kind === 'boss' && f.state === 'attack' && f.move?.id === 'bossCharge' && f.t >= f.move.startup) {
      const dir = ((f as { chargeDir?: 1 | -1 }).chargeDir ?? f.facing) as 1 | -1;
      f.x += dir * 7.5;
      f.facing = dir;
      if (f.x <= sec.x0 + 50 || f.x >= sec.x1 - 50) {
        // Hit the arena wall: end charge.
        f.t = 9999;
      }
    }
    // Boss leap arc toward player.
    if (f.kind === 'boss' && f.state === 'attack' && f.move?.id === 'bossLeap') {
      if (f.t < f.move.startup) {
        const p = this.player;
        const dx = p.x - f.x;
        f.x += Math.sign(dx) * 2;
      } else if (f.t < f.move.startup + f.move.active) {
        const p = this.player;
        f.x += (p.x - f.x) * 0.08;
        f.y += (p.y - f.y) * 0.08;
      }
    }
    // Enemy walk anim timer + spawn entry.
    if (f.state === 'spawn') { f.state = 'idle'; f.t = 0; }
  }

  private resolveStrikes(p: Fighter, events: SimEvent[]): void {
    // Player ground strikes.
    if (p.state === 'attack' && p.move && p.striking && p.z <= 0) {
      const foes = this.foes.filter((f) => f.alive);
      testStrike(p, p.move, foes, events);
      this.damageProps(p, p.move, events);
    }
    // Player air attack.
    if (p.state === 'jump' && p.airMove && !p.airDidHit) {
      const before = p.airStruck.size;
      const pseudo = new Fighter('player', p.x, p.y);
      pseudo.facing = p.facing; pseudo.z = p.z;
      pseudo.struck = p.airStruck;
      testStrike(pseudo, p.airMove, this.foes.filter((f) => f.alive), events);
      p.airStruck = pseudo.struck;
      if (p.airStruck.size > before) {
        p.airDidHit = true;
        p.didHit = true;
      }
    }
    // Lunge step during startup->active.
    if (p.state === 'attack' && p.move && p.t < p.move.startup && p.z <= 0) {
      const sec = this.sections[this.secIndex];
      p.x += p.facing * (p.move.lunge / Math.max(1, p.move.startup));
      p.x = Math.max(sec.x0 + 30, Math.min(sec.x1 - 30, p.x));
    }
  }

  private damageProps(p: Fighter, move: { id: string; reach: number; backReach?: number; lane: number }, events: SimEvent[]): void {
    for (const pr of this.props) {
      if (pr.taken || (pr.kind !== 'crate' && pr.kind !== 'barrel')) continue;
      const spr = pr.sprite;
      if (!spr.active) continue;
      const dx = (pr.x - p.x) * p.facing;
      if (dx < -8 || dx > move.reach) continue;
      if (Math.abs(pr.y - p.y) > move.lane + 10) continue;
      pr.hp -= move.id === 'cleave' ? 99 : 12;
      events.push({ type: 'hit', a: p.id, move: move.id, x: pr.x, y: pr.y });
      if (pr.hp <= 0) this.breakProp(pr, events);
    }
  }

  private breakProp(pr: Prop, events: SimEvent[]): void {
    pr.taken = true;
    pr.sprite.destroy();
    if (pr.kind === 'crate') {
      events.push({ type: 'defeat', x: pr.x, y: pr.y });
      // Crates may drop a bun.
      if (pr.x % 2 === 0 || true) this.dropFood('bun', pr.x, pr.y + 10);
      audio.hit();
    } else if (pr.kind === 'barrel') {
      pr.fuse = 12;
      audio.volley();
    }
  }

  private dropFood(kind: 'bun' | 'chicken' | 'healBig', x: number, y: number): void {
    const key = kind === 'bun' ? 'prop-bun' : kind === 'chicken' ? 'prop-chicken' : 'prop-heal';
    const spr = this.add.image(x, y, key);
    this.sectionLayer.add(spr);
    this.props.push({ kind, x, y, id: 1000 + this.props.length, sprite: spr, taken: false, hp: 1, fuse: -1 });
  }

  private resolveAttackEnds(p: Fighter, events: SimEvent[]): void {
    if (p.state !== 'attack' || !p.move) return;
    if (!p.attackDone) {
      // Boss sabre1 chains on active-end regardless; player chains at end too.
      if (p.move.id === 'bossSabre1' && p.t === p.move.startup + p.move.active) {
        // (player never uses this; kept symmetric)
      }
      return;
    }
    const finished = p.move.id;
    const hadHit = p.didHit;
    if (!hadHit) events.push({ type: 'whiff', a: p.id, move: finished });
    if (finished === 'throw') { p.state = 'idle'; p.t = 0; p.move = null; return; }
    // Chain to next on confirmed hit with buffered (or fresh) J.
    const idx = CHAIN_ORDER.indexOf(finished as PlayerMoveId);
    const wantNext = this.tick - this.bufferedJ < 14;
    if (hadHit && idx >= 0 && idx < CHAIN_ORDER.length - 1 && wantNext) {
      this.bufferedJ = -9999;
      const next = CHAIN_ORDER[idx + 1];
      p.startAttack(PLAYER_MOVES[next]);
      audio.swing();
    } else {
      // Miss (or chain end): visible recovery already included; return to idle.
      p.state = 'idle'; p.t = 0; p.move = null;
    }
  }

  private onBossChargeEnd(f: Fighter, sec: SectionSpec): void {
    // Frenzy double charge: visible turn, then a second pass with longer recovery.
    if (this.bossFlags.frenzy && this.chargesDone % 2 === 0) {
      this.chargesDone++;
      (f as { chargeDir?: number }).chargeDir = ((f as { chargeDir?: number }).chargeDir ?? f.facing) as 1 | -1;
      (f as { chargeDir?: number }).chargeDir = (((f as { chargeDir?: number }).chargeDir ?? 1) * -1) as 1 | -1;
      f.facing = (f as { chargeDir?: number }).chargeDir as 1 | -1;
      f.startAttack({ ...f.move!, recovery: 46 });
      this.addFloat(f.x, f.y - 150, 'Turn! 回马!', '#ffb3a6');
      void sec;
      return;
    }
    this.chargesDone++;
    f.state = 'idle'; f.t = 0;
  }

  // ---------------------------------------------------------- projectiles ----
  private fireArrow(f: Fighter, _sec: SectionSpec): void {
    const spr = this.add.image(f.x + f.facing * 30, f.y - 60, 'prop-arrow');
    spr.setFlipX(f.facing < 0);
    this.sectionLayer.add(spr);
    this.arrows.push({ spr, x: spr.x, y: spr.y, vx: f.facing * 7, live: true, volley: false });
    audio.arrow();
  }

  private fireVolley(sec: SectionSpec): void {
    // Marked arrow volley: 3 lanes around the player with warning shadows first.
    const p = this.player;
    for (let i = -1; i <= 1; i++) {
      const y = Math.max(sec.yTop + 10, Math.min(sec.yBot - 10, p.y + i * 34));
      const warn = this.add.image(p.x + 40, y, 'fx-warn');
      this.sectionLayer.add(warn);
      this.mastWarn.push(warn);
      this.timeDelayed(50, () => {
        warn.destroy();
        const spr = this.add.image(p.x + 320, y - 160, 'prop-arrow').setAngle(55);
        this.sectionLayer.add(spr);
        this.arrows.push({ spr, x: p.x + 320, y, vx: -6, live: true, volley: true });
        spr.y = y - 160;
      });
    }
    this.addFloat(p.x, p.y - 170, 'Volley! 箭雨!', '#ffb3a6');
    audio.volley();
  }

  private timeDelayed(ticks: number, fn: () => void): void {
    this.time.delayedCall(ticks * (1000 / 60), fn);
  }

  private updateArrows(sec: SectionSpec, events: SimEvent[]): void {
    const p = this.player;
    for (const a of this.arrows) {
      if (!a.live) continue;
      if (a.volley) {
        a.spr.y += 5.5;
        a.y = a.spr.y;
        if (a.spr.y >= p.y - 40 && a.spr.y <= p.y + 40 && Math.abs(a.spr.x - p.x) < 30) {
          // resolved below
        }
        if (a.spr.y >= (a as { ty?: number }).ty! || a.spr.y > sec.yBot) {
          // Volley arrows land at target lane: store target on creation.
        }
      } else {
        a.x += a.vx;
        a.spr.x = a.x;
      }
      // Hit player?
      const ay = a.volley ? a.spr.y : a.y;
      const ax = a.volley ? a.spr.x : a.x;
      if (p.alive && p.invuln <= 0 && p.state !== 'down' && p.state !== 'wake' && Math.abs(ax - p.x) < 26 && Math.abs(ay - (p.y - 50)) < 60) {
        a.live = false; a.spr.destroy();
        const defeated = p.takeHit(8, 40, 0, false, ax + 10, events);
        events.push({ type: 'hit', a: -1, b: p.id, move: 'arrowShot', damage: 8, x: p.x, y: p.y });
        if (sec.id === 'command') this.playerDamageInCommand = true;
        this.combo = 0;
        audio.hurt();
        void defeated;
        continue;
      }
      if (!a.volley && (a.x < sec.x0 - 40 || a.x > sec.x1 + 40)) { a.live = false; a.spr.destroy(); }
      if (a.volley && a.spr.y > sec.yBot + 20) { a.live = false; a.spr.destroy(); }
    }
    this.arrows = this.arrows.filter((a) => a.live);
  }

  // ---------------------------------------------------------- hazards ----
  private updateHazards(sec: SectionSpec, events: SimEvent[]): void {
    // Fire patches damage both sides standing inside.
    for (const hz of sec.hazards) {
      if (hz.kind !== 'fire') continue;
      if (this.tick % 30 !== 0) continue;
      const victims = [this.player, ...this.foes].filter((f) => f.alive && f.z <= 10);
      for (const f of victims) {
        if (Math.abs(f.x - hz.x) < hz.w / 2 && Math.abs(f.y - hz.y) < hz.h / 2 + 20) {
          const defeated = f.takeHit(hz.damage, 20, 0, false, hz.x, events);
          events.push({ type: 'hit', move: 'fire', b: f.id, damage: hz.damage, x: f.x, y: f.y });
          if (f.isPlayer) {
            if (sec.id === 'command') this.playerDamageInCommand = true;
            this.combo = 0;
            audio.hurt();
          }
          void defeated;
        }
      }
    }
    // Schedule mast warnings once (independent of fire patches).
    for (const m of sec.hazards) {
      if (m.kind !== 'mast' || (m as { warned?: boolean }).warned) continue;
      if (this.sectionTick >= m.atTick) {
        (m as { warned?: boolean }).warned = true;
        const warn = this.add.image(m.x, m.y, 'fx-warn').setDisplaySize(m.w * 1.3, 70);
        this.sectionLayer.add(warn);
        this.mastWarn.push(warn);
        this.addFloat(m.x, m.y - 90, 'Mast falling! 桅杆!', '#ffd766');
        audio.mast();
        this.timeDelayed(90, () => {
          warn.destroy();
          this.dropMast(m.x, m.y, m.w, m.damage);
        });
      }
    }
  }

  private dropMast(x: number, y: number, w: number, damage: number): void {
    const spr = this.add.image(x, y - 60, 'prop-crate').setDisplaySize(w, 40).setAngle(8);
    this.sectionLayer.add(spr);
    this.mastFall.push({ x, y, w, tick: 40, spr });
    audio.mast();
    this.cameras.main.shake(150, 0.012);
    const events = this.tickEvents;
    for (const f of [this.player, ...this.foes]) {
      if (!f.alive || f.z > 40) continue;
      if (Math.abs(f.x - x) < w / 2 && Math.abs(f.y - y) < 60) {
        const defeated = f.takeHit(damage, 120, 80, true, x, events);
        events.push({ type: 'hit', move: 'mast', b: f.id, damage, x: f.x, y: f.y });
        if (f.isPlayer) {
          if (this.sections[this.secIndex].id === 'command') this.playerDamageInCommand = true;
          this.combo = 0;
          audio.hurt();
        } else {
          this.registerPlayerHit(f, damage, defeated);
        }
        void defeated;
      }
    }
  }

  private updateMasts(_sec: SectionSpec, _events: SimEvent[]): void {
    for (const m of this.mastFall) {
      m.tick--;
      m.spr.setAlpha(Math.max(0, m.tick / 40));
      if (m.tick <= 0) m.spr.destroy();
    }
    this.mastFall = this.mastFall.filter((m) => m.tick > 0);
  }

  private updateProps(sec: SectionSpec, events: SimEvent[]): void {
    const p = this.player;
    // Barrel fuse → explosion hurts both sides.
    for (const pr of this.props) {
      if (pr.kind !== 'barrel' || pr.taken || pr.fuse < 0) continue;
      pr.fuse--;
      if (pr.fuse === 0) {
        pr.taken = true;
        pr.sprite.destroy();
        const boom = this.add.image(pr.x, pr.y - 20, 'fx-fire').setScale(3);
        this.sectionLayer.add(boom);
        this.timeDelayed(20, () => boom.destroy());
        audio.barrel();
        this.freeze = Math.max(this.freeze, 4);
        this.cameras.main.shake(200, 0.02);
        let defeats = 0;
        for (const f of [p, ...this.foes]) {
          if (!f.alive) continue;
          if (Math.hypot(f.x - pr.x, (f.y - pr.y) * 1.4) > 130) continue;
          const wasAlive = f.alive;
          const defeated = f.takeHit(55, 160, 90, true, pr.x, events);
          events.push({ type: 'hit', a: p.id, b: f.id, move: 'barrel', damage: 55, x: f.x, y: f.y });
          if (!f.isPlayer) {
            this.registerPlayerHit(f, 55, defeated);
            if (wasAlive && !f.alive) defeats++;
          } else {
            if (sec.id === 'command') this.playerDamageInCommand = true;
            this.combo = 0;
          }
          void defeated;
        }
        if (defeats >= 2) {
          this.run.medals.deckTactician = true;
          this.run.score += 500;
          this.run.breakdown.barrelHits += 500;
          this.addFloat(pr.x, pr.y - 120, 'Deck Tactician! 火破!', '#ffd766');
        } else if (defeats === 1) {
          this.run.score += 150;
          this.run.breakdown.barrelHits += 150;
        }
      }
    }
    // Food pickup when eligible.
    for (const pr of this.props) {
      if (pr.taken) continue;
      if (pr.kind !== 'bun' && pr.kind !== 'chicken' && pr.kind !== 'healBig') continue;
      if (Math.hypot(p.x - pr.x, (p.y - pr.y) * 1.6) > 34 || p.z > 20) continue;
      if (p.hp >= p.maxHp) continue; // leave food on the ground until needed
      const heal = pr.kind === 'bun' ? 25 : pr.kind === 'chicken' ? 45 : 70;
      p.hp = Math.min(p.maxHp, p.hp + heal);
      pr.taken = true;
      pr.sprite.destroy();
      this.addFloat(p.x, p.y - 120, `+${heal} ${pr.kind === 'bun' ? 'Steamed bun 包子' : pr.kind === 'chicken' ? 'Roast chicken 烧鸡' : 'Herbal feast 酒肉'}`, '#7dff9a');
      audio.pickup();
      events.push({ type: 'hit', move: 'pickup', b: p.id, x: p.x, y: p.y });
    }
  }

  private trackThrow(body: Fighter): void {
    const n = this.throwVictims.get(body.id) ?? 0;
    // Count via struck set size changes.
    const total = body.thrownStruck.size;
    if (total !== n) {
      this.throwVictims.set(body.id, total);
      if (total >= 2 && !this.run.medals.lineBreaker) {
        this.run.medals.lineBreaker = true;
        this.run.score += 400;
        this.run.breakdown.throwThrough += 400;
        this.addFloat(body.x, body.y - 140, 'Line Breaker! 横扫!', '#ffd766');
      }
    }
  }

  private registerPlayerHit(victim: Fighter, damage: number, defeated: boolean): void {
    this.combo++;
    this.comboTick = 180;
    this.run.bestCombo = Math.max(this.run.bestCombo, this.combo);
    const spec = ENEMY_BODY[victim.kind];
    this.lastHitName = this.nameOf(victim.kind);
    this.lastHitHp = `${Math.max(0, victim.hp)}/${victim.maxHp}`;
    if (defeated) {
      this.run.kills++;
      this.run.score += spec?.score ?? 100;
      this.run.breakdown.defeats += spec?.score ?? 100;
      if (this.combo >= 5) {
        const bonus = this.combo * 10;
        this.run.score += bonus;
      }
    } else {
      this.run.score += 10;
    }
    // Clean boss punish: hitting the boss during its recovery.
    if (victim.kind === 'boss' && victim.state === 'attack' && victim.move
      && victim.t > victim.move.startup + victim.move.active
      && this.tick - this.lastPunishTick > 300) {
      this.lastPunishTick = this.tick;
      this.run.score += 200;
      this.run.breakdown.bossPunish += 200;
      this.addFloat(victim.x, victim.y - 160, 'Punish! 反击!', '#7dff9a');
    }
    void damage;
  }

  private nameOf(kind: Fighter['kind']): string {
    if (kind === 'sword') return 'Swordsman 刀兵';
    if (kind === 'spear') return 'Spearman 枪兵';
    if (kind === 'archer') return 'Archer 弓兵';
    if (kind === 'brute') return 'Brute 力士';
    if (kind === 'boss') return 'Yu Jin 于禁';
    return '';
  }

  // ---------------------------------------------------------- events ----
  private handleEvents(events: SimEvent[]): void {
    for (const e of this.tickEvents) events.push(e);
    this.tickEvents = [];
    for (const e of events) {
      switch (e.type) {
        case 'strike': audio.swing(); break;
        case 'hit': {
          const target = e.b === this.player.id ? this.player : this.foes.find((f) => f.id === e.b);
          if (e.b === this.player.id) break; // player-hurt sound handled at damage site
          if (target && !target.isPlayer) {
            const defeated = !target.alive;
            this.registerPlayerHit(target, e.damage ?? 0, defeated);
            // Boss latch + guard burst registration.
            if (target.kind === 'boss') {
              const burst = bossRegisterHit(target, this.bossFlags, this.tick);
              if (burst) {
                target.invuln = 70;
                this.addFloat(target.x, target.y - 160, 'Guard burst! 护体!', '#ff8a8a');
                audio.guardBurst();
                // Shove the player off.
                const p = this.player;
                if (Math.abs(p.x - target.x) < 130 && Math.abs(p.y - target.y) < 60) {
                  p.x += (p.x >= target.x ? 1 : -1) * 90;
                  if (p.state !== 'down') { p.state = 'hit'; p.t = 0; }
                  this.combo = 0;
                }
              }
            }
          }
          this.freeze = Math.max(this.freeze, e.move === 'heavy' || e.move === 'cleave' ? 5 : 3);
          this.shake = Math.max(this.shake, e.move === 'cleave' ? 5 : 3);
          this.spark(e.x ?? 0, (e.y ?? 0) - 60);
          audio.hit();
          if (e.move === 'cleave' && target && !target.isPlayer && this.player.hp > 1) {
            // One small HP cost per connecting cleave (foe hits only, min 1 HP).
            this.player.hp = Math.max(1, this.player.hp - CLEAVE_HP_COST);
            this.tickEvents.push({ type: 'cleaveCost', a: this.player.id });
          }
          break;
        }
        case 'throwHit': {
          const target = e.b === this.player.id ? this.player : this.foes.find((f) => f.id === e.b);
          if (target && !target.isPlayer) {
            this.registerPlayerHit(target, e.damage ?? 0, !target.alive);
            this.run.score += 50;
            this.run.breakdown.throwThrough += 50;
          } else if (e.b === this.player.id) {
            this.combo = 0;
            audio.hurt();
          }
          this.freeze = Math.max(this.freeze, 3);
          this.spark(e.x ?? 0, (e.y ?? 0) - 50);
          audio.knockdown();
          break;
        }
        case 'knockdown': audio.knockdown(); break;
        case 'defeat': {
          const target = this.foes.find((f) => f.id === e.a);
          if (target && !target.isPlayer) audio.defeat();
          break;
        }
        case 'grabResist':
          this.addFloat(e.x ?? 0, (e.y ?? 0) - 130, 'Resists! 霸体', '#ffb3a6');
          break;
        case 'grab': case 'pummel': case 'throw': break;
        case 'whiff': break;
        case 'wake': break;
        case 'land': break;
        case 'cleaveCost':
          this.addFloat(this.player.x, this.player.y - 130, `-${CLEAVE_HP_COST} 青龙斩`, '#ffb3a6');
          break;
      }
    }
  }

  private spark(x: number, y: number): void {
    const s = this.add.image(x, y, 'fx-spark').setDepth(500).setScale(0.7);
    this.sectionLayer.add(s);
    this.tweens.add({ targets: s, scale: 1.3, alpha: 0, duration: 160, onComplete: () => s.destroy() });
  }

  private addFloat(x: number, y: number, text: string, color: string): void {
    const t = this.add.text(x, y, text, {
      fontFamily: '"Noto Sans SC","Microsoft YaHei",sans-serif', fontSize: '16px', color,
      stroke: '#000', strokeThickness: 4,
    }).setOrigin(0.5).setDepth(900);
    this.sectionLayer.add(t);
    this.floats.push({ obj: t, ttl: 90 });
  }

  private updateFx(): void {
    for (const f of this.floats) {
      f.ttl--;
      f.obj.y -= 0.5;
      if (f.ttl <= 0) f.obj.destroy();
    }
    this.floats = this.floats.filter((f) => f.ttl > 0);
  }

  // ---------------------------------------------------------- clear ----
  private checkSectionClear(sec: SectionSpec): void {
    if (this.exitOpen) {
      // Walk to the right edge to advance.
      if (this.player.x > sec.x1 - 80) {
        if (sec.id === 'command') return; // victory handled on boss defeat
        // Reset one-shot wave flags for the next section (spawn specs are shared data).
        for (const s of this.sections[this.secIndex + 1]?.waves ?? []) {
          for (const sp of s.spawns) delete (sp as { done?: boolean }).done;
        }
        this.enterSection(this.secIndex + 1);
      }
      return;
    }
    const wavesDone = this.waveIndex >= sec.waves.length;
    const foesAlive = this.foes.some((f) => f.alive);
    if (wavesDone && !foesAlive && this.introTick <= 0 && sec.id !== 'command') {
      this.exitOpen = true;
      if (!this.goShown) {
        this.goShown = true;
        this.goSpr.setVisible(true);
        this.addFloat(this.player.x + 120, this.player.y - 140, 'GO! 前进!', '#37d067');
        audio.uiSelect();
      }
    }
  }

  private onPlayerDown(): void {
    this.ui = 'gameover';
    audio.gameOver();
    audio.setMusicOff();
    this.overlay.setVisible(true);
    this.titleArt.setVisible(false);
    this.overlayTitle.setText('Defeated · 败北');
    const cp = this.checkpoint;
    this.overlayBody.setText(
      `Fell in ${this.sections[this.secIndex].name}.\n\n` +
      `Score ${this.run.score} · Kills ${this.run.kills} · Best combo ${this.run.bestCombo}\n` +
      `Checkpoint: ${cp ? this.sections[cp.sectionIndex].name : 'none'} (score rolls back, continues +1)`,
    );
    this.overlayHint.setText('ENTER — Continue (checkpoint)      R — full Retry      T — Title');
  }

  private doContinue(): void {
    if (!this.checkpoint) { this.startRun(); return; }
    const cp = this.checkpoint;
    rollbackTo(this.run, cp);
    const sec = this.sections[cp.sectionIndex];
    // Reset wave one-shot flags so the encounter replays cleanly.
    for (const w of sec.waves) for (const s of w.spawns) delete (s as { done?: boolean }).done;
    if (sec.id === 'command') { this.bossFlags = freshBossFlags(); this.reinforcedSpawned = false; }
    this.bossRef = null;
    this.ui = 'play';
    this.overlay.setVisible(false);
    // Respawn player fresh at checkpoint.
    if (this.player) this.destroyFighterView(this.player);
    this.player = new Fighter('player', sec.x0 + 220, (sec.yTop + sec.yBot) / 2);
    this.makeView(this.player, 'gy');
    this.facing = 1;
    this.combo = 0;
    // Re-enter section without overwriting the checkpoint we just rolled back to.
    const keep = this.checkpoint;
    this.enterSection(cp.sectionIndex);
    this.checkpoint = keep;
    audio.startMusic(sec.id === 'command' ? 'boss' : 'stage');
  }

  private onVictory(): void {
    // Steady Nerve: no damage taken during the command-deck encounter.
    this.run.medals.steadyNerve = !this.playerDamageInCommand;
    if (!this.playerDamageInCommand) {
      this.run.score += 1000;
      this.run.breakdown.noDamageBonus += 1000;
    }
    this.player.state = 'victory'; this.player.t = 0;
    this.ui = 'results';
    audio.victory();
    audio.setMusicOff();
    // Persist records.
    const key = this.mode === 'arcade' ? 'best:arcade' : `best:remix:${this.seed}`;
    const prevBest = loadBest(key);
    const isBest = !this.run.continued && this.run.score > prevBest;
    if (isBest) saveBest(key, this.run.score);
    const medals = loadMedals();
    medals.lineBreaker = medals.lineBreaker || this.run.medals.lineBreaker;
    medals.deckTactician = medals.deckTactician || this.run.medals.deckTactician;
    if (this.run.medals.steadyNerve) medals.steadyNerve = true;
    saveMedals(medals);

    const mins = Math.floor(this.run.clearTimeTicks / 3600);
    const secs = Math.floor((this.run.clearTimeTicks % 3600) / 60);
    const { rank, next } = rankFor(this.run.score, this.run.continued);
    const b = this.run.breakdown;
    const medalLine = (ok: boolean | null, name: string) =>
      `${ok ? '◆' : '◇'} ${name}`;
    this.overlay.setVisible(true);
    this.titleArt.setVisible(false);
    this.overlayTitle.setText('Victory · 凯旋');
    this.overlayBody.setText(
      `Yu Jin has fallen. The fleet burns. 胜!\n` +
      `Time ${mins}:${String(secs).padStart(2, '0')} · Kills ${this.run.kills} · Best combo ${this.run.bestCombo} · Continues ${this.run.continues}\n` +
      `Defeats ${b.defeats} · Throw-through ${b.throwThrough} · Barrel ${b.barrelHits} · Punish ${b.bossPunish} · No-damage ${b.noDamageBonus}\n` +
      `Score ${this.run.score} · Rank ${rank}${next ? ` (next ${next})` : ''} · Best ${Math.max(prevBest, isBest ? this.run.score : prevBest)}\n\n` +
      `${medalLine(this.run.medals.lineBreaker, 'Line Breaker 一掷三连: one throw hits 2 foes')}\n` +
      `${medalLine(this.run.medals.deckTactician, 'Deck Tactician 火破双杀: one barrel defeats 2 foes')}\n` +
      `${medalLine(this.run.medals.steadyNerve, 'Steady Nerve 完胜: beat Yu Jin undamaged')}\n` +
      `${this.run.continued ? '(Continued run: ranked best needs a no-continue Arcade clear)' : ''}`,
    );
    this.overlayHint.setText(
      this.mode === 'arcade'
        ? 'A — Retry Arcade      R — Play Remix (new seed)      T — Title'
        : `R — Retry Seed ${this.seed}      N — New Seed      A — Arcade      T — Title`,
    );
    // Extra key for remix new seed handled below via keyboard check in readKeys? Use handleEndKeys remap:
    void 0;
  }

  // ---------------------------------------------------------- views sync ----
  private syncViews(): void {
    const all = this.player ? [this.player, ...this.foes] : [...this.foes];
    for (const f of all) {
      const spr = this.views.get(f.id);
      const sh = this.shadows.get(f.id);
      if (!spr || !sh) continue;
      spr.setTexture(this.frameFor(f));
      spr.setFlipX(f.facing < 0);
      // Lying poses (incl. corpses) rest their bulk above the ground line
      // on the ember strip; drop them onto their shadow. Ember-only (see
      // LYING_DROP_PX). Corpse fade/removal is sim-driven via deadTicks
      // (sweep in simTick), so defeated soldiers actually disappear
      // instead of floating in their fall pose for the whole section.
      const lying = f.state === 'down' || f.state === 'dead' || f.state === 'thrown';
      const poseDrop = lying && emberSpritesActive() ? LYING_DROP_PX[f.kind] : 0;
      spr.setPosition(f.x, f.y - 60 - f.z + poseDrop);
      let alpha = f.invuln > 0 && f.alive && this.tick % 8 < 4 ? 0.5 : 1;
      if (!f.alive && !f.isPlayer && f.kind !== 'boss') {
        const remain = CORPSE_LINGER_TICKS + CORPSE_FADE_TICKS - f.deadTicks;
        alpha = Math.max(0, Math.min(1, remain / CORPSE_FADE_TICKS));
      }
      spr.setAlpha(alpha);
      sh.setAlpha(alpha);
      spr.setTint(f.flash > 0 ? 0xff6666 : 0xffffff);
      sh.setPosition(f.x, f.y + 2);
      sh.setScale(0.9 - Math.min(0.4, f.z / 300), 0.9 - Math.min(0.4, f.z / 300));
      spr.setDepth(f.y + (f.z > 0 ? 50 : 0));
      sh.setDepth(f.y - 1);
      const tag = this.nameTags.get(f.id);
      if (tag) {
        if (!f.isPlayer && f.alive && f.hp < f.maxHp) {
          tag.setVisible(true);
          tag.setText(`${this.nameOf(f.kind)} ${Math.max(0, f.hp)}/${f.maxHp}`);
          tag.setPosition(f.x, f.y - 140 - f.z);
        } else tag.setVisible(false);
      }
    }
    // Camera follows player, clamped to section.
    const sec = this.sections[this.secIndex];
    for (const foam of this.foamStrips) foam.tilePositionX -= 0.35;
    // Panorama parallax: scrolls slower than the world.
    if (this.fleetTile && this.player) {
      this.fleetTile.tilePositionX = Math.floor(this.player.x * 0.35) % 1400;
    }
    if (this.player) {
      const cx = Math.max(sec.x0 + VIEW_W / 2 - 100, Math.min(sec.x1 - VIEW_W / 2 + 100, this.player.x + 80 * this.facing));
      this.cameras.main.centerOn(cx, VIEW_H / 2);
    }
    if (this.shake > 0) {
      this.cameras.main.shake(80, 0.004 * this.shake);
      this.shake = 0;
    }
    this.syncHud(sec);
  }

  private syncHud(sec: SectionSpec): void {
    const p = this.player;
    if (!p) return;
    const T = this.hudTexts;
    T.hp.setText(`Guan Yu 关羽 HP ${Math.max(0, Math.ceil(p.hp))}/${p.maxHp}`);
    T.score.setText(`Score ${this.run.score}`);
    T.combo.setText(this.combo > 1 ? `Combo ${this.combo} 连!` : '');
    T.foe.setText(this.lastHitName ? `${this.lastHitName} ${this.lastHitHp}` : '');
    T.section.setText(`${sec.name}  ${this.secIndex + 1}/6`);
    const t = Math.floor(this.run.clearTimeTicks / 60);
    T.time.setText(`Time ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}  Foes ${this.run.kills}`);
    T.mute.setText(audio.muted ? 'M: unmute' : 'M: mute');
    // HP bar
    this.hpBar.clear();
    this.hpBar.fillStyle(0x330000, 1);
    this.hpBar.fillRect(12, 44, 180, 10);
    this.hpBar.fillStyle(0x37d067, 1);
    this.hpBar.fillRect(12, 44, 180 * Math.max(0, p.hp / p.maxHp), 10);
    // Boss bar
    if (this.bossRef?.alive) {
      this.bossBar.setVisible(true);
      this.bossName.setVisible(true);
      this.bossName.setText('Yu Jin 于禁');
      this.bossBar.clear();
      this.bossBar.fillStyle(0x330000, 1);
      this.bossBar.fillRect(640, 44, 220, 10);
      this.bossBar.fillStyle(0xd63d3d, 1);
      this.bossBar.fillRect(640, 44, 220 * Math.max(0, this.bossRef.hp / this.bossRef.maxHp), 10);
    } else {
      this.bossBar.setVisible(false);
      this.bossName.setVisible(false);
    }
    // GO arrow follows screen edge.
    if (this.goShown && this.exitOpen) {
      this.goSpr.setVisible(true);
      this.goSpr.x = VIEW_W - 120;
    } else this.goSpr.setVisible(false);
  }
}
