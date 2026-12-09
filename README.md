# Red Cliffs Ablaze · 赤壁烽火

A single-player browser beat ’em up. You are **Guan Yu 关羽**, fighting with a
guandao across the burning, chained fleet at **Red Cliffs**. One hero, one
fleet stage, five deck encounters, then a duel with **Yu Jin 于禁** on the
command deck. Victory opens results with **Retry Arcade**, **Play Remix**, or
**Title**.

Built with TypeScript + Vite + Phaser. No backend, no accounts, no runtime AI
calls. All art ships with the game; all sound is synthesized at runtime.

> **Live demo:** <https://dynasty-wars-demo-sa2.pages.dev/>

> [!IMPORTANT]
> This is an experimental project developed with DeepSeek SuperAgent using
> the affordable model Muse-Ember-1.1. Note that the result is not as good as
> that of the relatively expensive model, Muse-Wonder-full-1.0-contributor.

## Play

```sh
npm install
npm run dev      # local development server
npm run build    # type-check + production bundle in dist/
npm run preview  # serve the production bundle locally
npm test         # unit tests (sim rules: hits, chains, medals, seeds)
```

Open the local URL in a desktop browser (Chrome/Edge recommended, 960×540 or
larger window). Click once if audio does not start — browsers require a user
gesture for sound.

### Controls

| Input | Action |
| --- | --- |
| WASD / Arrows | Move along the deck and across its depth |
| Double-tap ←/→ | Dash |
| J (ground) | Strike — chains jab → slash → rising → heavy on confirmed hits |
| J during dash | Dash knockdown attack |
| K | Jump · J in air: chop (still) / slash (moving) |
| Near foe + J | Grab · J pummels (×3) · ←/→+J throws (thrown bodies hit others) |
| J+K | Dragon Cleave 青龙斩 — invulnerable sweep, costs 6 HP on connect (min 1 HP) |
| Walk over food | Heal when hurt (bun 包子 / chicken 烧鸡 / feast 酒肉) |
| ENTER | Confirm / retry · P or ESC — pause · M — mute |

Brutes and Yu Jin resist grabs (visible 霸体 feedback). Oil barrels explode and
hurt **both sides** — one barrel defeating two foes earns the Deck Tactician
medal. Thrown soldiers hitting two foes earn Line Breaker. Beating Yu Jin
without taking damage in the command deck earns Steady Nerve.

### Modes and records

- **Arcade**: fixed formations, hazards, food. No-continue clears set the ranked best.
- **Remix**: decks 2–5 use seeded variants (entry side, lanes, formation, props).
  Results show the seed; retry the same seed or roll a new one.
- Mute, medals, and personal bests (Arcade + per-seed Remix) persist in
  `localStorage`. Corrupt or disabled storage never blocks retries.

### Development shortcuts

Open with `?devtest=1` for verification shortcuts (not part of play):
F6 clears the current section's foes, F7 jumps to the next section,
F8 weakens the boss to 1 HP, F9 defeats the player (tests game-over),
F10 forces a heavy chop (tests the video contact frame).

## Project layout

```
src/
  main.ts            Phaser boot (960×540, FIT scale)
  scenes/GameScene.ts  title → ready → intro → battles → boss → results;
                       fixed 60 Hz sim, camera locks, HUD, pause/gameover/victory
  sim/
    fighter.ts       positions (x / lane / height), states, hit/hurt, one-hit-per-instance
    attacks.ts       reach/lane/startup/active/recovery/damage/knockback/hit-stop data
    ai.ts            approach-and-position brains, attack slots (2 melee + 1 ranged),
                     Yu Jin phases with latched thresholds, guard burst
    encounters.ts    fixed Arcade layouts + seeded Remix variants (data only)
    run.ts           score, medals, ranks, checkpoints/continue rollback, records
  art/
    sprites.ts       procedural canvas textures (data-driven humanoids, props, FX)
    videoAtlas.ts    optional video-derived atlas override (see assets docs)
  audio/audio.ts     synthesized SFX + stage/boss music (no audio files)
  sim/game.test.ts   unit tests
evidence/            browser screenshots + verification JSON (not shipped)
assets-source/       master art, generation records, original clips, frames,
                     atlases (development only; only approved runtime atlases ship)
public/assets/atlas/  approved runtime video atlases (if accepted; else procedural)
```

## Verification

- `npm run typecheck`-equivalent (`tsc --noEmit`), `npm test`, `npm run build`.
- `node evidence/browser-check.mjs` — serves `dist/`, plays with real keyboard
  input (title → ready → fight → jump → pause), screenshots, zero console errors.
- `node evidence/browser-playthrough.mjs` — section transitions, boss, victory,
  results, retry (`?devtest=1`).
- See `evidence/browser-verification.json`, `browser-playthrough.json`, and
  `docs/VERIFICATION.md` for runs, screenshots, and known limitations.

## Manual Cloudflare Pages deployment (owner-operated)

1. `npm run build`.
2. Upload the contents of `dist/` to a Cloudflare Pages project (static, no
   build command needed). No environment variables, no functions, no redirects.
3. The game serves itself from relative paths (`./` base) — any static host works.

## Art and audio provenance

- Guan Yu hero frames (idle, walk, heavy-chop phases): video-derived from the
  project's image/video subscriptions — `assets-source/guan-yu-master.png`,
  Grok `grok-imagine-video-1.5` clips, packed atlases, reproducible build in
  `assets-source/build_runtime_atlas.py` → `public/assets/atlas/gy-video.png`
  (see `assets-source/provenance-*.json` for providers, models, prompts,
  settings, and accepted caveats). All other fighters, scenery, props, and FX:
  original procedural canvas textures (`src/art/`).
- Ember reimplementation (this branch): new painted masters for Guan Yu, all
  four enemy roles, Yu Jin, and the fleet panorama, plus fresh
  Grok `grok-imagine-video-1.5` idle/walk/attack clips (attempt 1 each).
  Reproducible build: `assets-source/build_runtime_sprites_ember.py` →
  `public/assets/atlas/ember-sprites.png` + `fleet-bg.jpg`/`fleet-title.jpg`;
  provenance in `assets-source/provenance-ember*.json`, audit in
  `docs/REIMPLEMENTATION.md`. The ember strip overrides the procedural/older
  video textures in place (`src/art/emberSprites.ts`); enemies/Yu Jin are
  painted stills with baked pose transforms — see the limitations there.
- Music and SFX: 100% synthesized in code (`src/audio/audio.ts`). No samples,
  no licensed material.
