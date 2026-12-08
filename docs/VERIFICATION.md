# Verification report — Red Cliffs Ablaze

Date: 2026-12-08. Owner builds from a clean checkout with `npm install`,
`npm run build`, `npm run preview`.

## Automated checks (all passing)

| Check | Command / script | Result |
| --- | --- | --- |
| Type-check | `npx tsc --noEmit` | clean |
| Unit tests | `npx vitest run` | 7/7 pass — one-hit-per-instance, chain order, cleave HP floor, boss threshold latches, continue rollback, rank gating, Remix seed determinism |
| Production build | `npm run build` | `dist/` bundles, no errors (one chunk-size warning: Phaser, expected) |
| Browser smoke | `node evidence/browser-check.mjs` | title → ready → fight → jump/air → pause; screenshots; **zero console errors, zero failed requests** |
| Browser playthrough | `node evidence/browser-playthrough.mjs` | sections 1→6 via `?devtest=1` skips, boss duel, victory → results, retry, defeat → game over → continue; **zero console errors** |

Raw reports: `evidence/browser-verification.json`, `evidence/browser-playthrough.json`.
Screenshots: `evidence/title.png`, `ready.png`, `fight.png`, `air.png`,
`pause.png`, `sec2-gangplank.png`, `sec4-burning.png`, `sec6-command.png`,
`boss-fight.png`, `results.png`, `gameover.png`.

## Hands-on acceptance (played in headless Chromium, real key input)

1. Title → A (Arcade) → Ready → ENTER: intro banner, first swordsman enters
   from the right, J strikes connect, K jump + air J works, P pauses/resumes.
2. `?devtest=1` run: F7 through all six decks; burning-deck mast warning +
   fall observed; command deck locks with Yu Jin + boss bar; F8 + blade hits
   defeat him (reinforcement signal fires on the 60% latch); results show
   score breakdown, rank, best, and all three medals; A retries Arcade fresh.
3. Defeat path: F9 → game-over panel with checkpoint name → ENTER continues in
   the same encounter with score rolled back and `continues +1`.
4. Remix: `sectionsForRun` unit test proves same-seed determinism and
   cross-seed variation; decks 2–5 carry the · 谋 marker in-game.

## Art/animation pipeline (M1 proof — PASSING)

- Master Guan Yu reference: `assets-source/guan-yu-master.png` (image model,
  see `assets-source/provenance-idle.json`).
- Motion clips: Grok `grok-imagine-video-1.5` idle / walk / attack (2 s each),
  decoded and verified (`provenance-idle/walk/attack.json`, 3/3 attempts used
  per action; walk blade-tip edge touch and attack apex headroom graze
  documented as accepted caveats).
- Packed transparent atlases: `assets-source/atlas/{idle,walk,attack}/`
  (chroma key, fixed 528×560 canvases, shared ground-y 551, contact sheets
  verified: no magenta spill, identity consistent).
- Runtime: `assets-source/build_runtime_atlas.py` selects representative frames
  into `public/assets/atlas/gy-video.png` (10 cells, 745 KB, ships in `dist/`);
  `src/art/videoAtlas.ts` overrides the procedural gy-idle/walk/heavy-contact
  textures in place (same keys, ground line, hit timing). Missing file →
  procedural fallback, zero console errors.
- `node evidence/browser-m1.mjs`: idle → walk → approach → strike → idle at
  game size, facing both directions, on light (prow) and dark (burning) decks;
  video atlas live, jab contact matched (foe 36→24, score), heavy video
  contact frame `gy-atk3` snapped mid-active with defeat (0/36, Combo 2);
  **0 console errors**. Shots: `evidence/m1/` + `m1-proof.json`.

## Visual completion pass (owner feedback “looks bad / uncompleted”)

Live deployment inspected via screenshots: the game worked, but read as
placeholder art (flat deck, line-drawn water, black title void, horizon hidden
behind the HUD). Fixes, all verified in headless Chromium with zero console
errors:

- Fighters: dark outline passes on limbs/torso/arms, steel-gradient blades
  with edges, eyes, role headgear (sword crest, spear straw hat, archer hood,
  brute spiked helm, Yu Jin wrap), shoulder guards, outlined food/barrel props.
- Decks: staggered plank joints, highlights, gold edge trim, iron hull bands
  with rivets, night-river gradient bands, scrolling foam strips, rigging
  lines, warm fire-light wash + rising embers + drifting smoke on burning
  decks, visible burning-ship horizon below the HUD bar.
- Title: night-fire sky, burning horizon, hero portrait (same video texture
  as in-game, swaps live when the atlas loads), red 赤壁 seal.
- Re-ran: `tsc`, `vitest` 7/7, `vite build`, `browser-check.mjs` (title/fight/
  air/pause, 0 errors), `browser-playthrough.mjs` with a steering boss duel
  (victory → results → retry → defeat → continue, 0 errors).

## Ember reimplementation pass (2026-12-08, this branch)

Baseline `main` @ `2cc0749` verified first (typecheck clean, 7/7 tests, build OK);
Before screenshots preserved in `evidence/baseline-main/`. Audit and capability
inventory: `docs/REIMPLEMENTATION.md`. Highlights: new Guan Yu master + fresh
Grok idle/walk/attack video (attempt 1/action, contact sheets in
`assets-source/ember-atlas/*/contact-sheet.png`), painted enemy/boss/panorama
masters, 79-cell runtime strip (`assets-source/build_runtime_sprites_ember.py`),
brute-armor absorption fix, working Remix formations, focus-loss input clear.

Final-build checks on this branch:

| Check | Result |
| --- | --- |
| `npm run typecheck` | clean |
| `npm test` | 11/11 pass (adds brute armor, Remix pack/split formations, 40-opponent budget) |
| `npm run build` | OK (Phaser chunk-size warning only) |
| `node evidence/browser-check.mjs` | ok:true — title/ready/fight/jump/pause, **zero console errors, zero failed requests** |
| `node evidence/browser-playthrough.mjs` | ok:true — sections 1→6, boss victory (Steady Nerve earned), results, retry, defeat→continue rollback, **zero console errors** |
| `node evidence/browser-m1.mjs` | ok:true — ember strip live; idle→walk (video frames)→grab/pummel contact (foe 36→12)→throw release→heavy chop snapped + damage (score 140), walk-left on burning deck; zero console errors. Shots: `evidence/m1/` |

After screenshots (this branch): `evidence/title.png` (painted fleet panorama +
video hero), `fight.png`, `sec2-gangplank.png`, `sec4-burning.png`,
`sec6-command.png` (painted Yu Jin + boss bar), `results.png`.

## Known limitations (stated honestly)

- Non-hero fighters are now painted stills with baked pose transforms (not
  per-frame video); Guan Yu is video-derived for idle/walk/heavy and
  video-frame-derived transforms for his other poses. Spear tips crop at
  sprite-cell edges.
- Music/SFX are synthesized originals, not recorded performances.
- Balance (~6 min clear, ~40 foes) is a tuning budget validated by scripted
  playthroughs, not by blind human playtests yet.
- Headless Chromium proves progression, input, and rendering; feel/readability
  call for a real-browser pass by the owner (two desktop sizes, audio on).
