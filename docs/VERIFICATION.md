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

## Known limitations (stated honestly)

- Fighter art is stylized procedural canvas work, not illustrated realism —
  see Before/After note in the PR (empty repo: no baseline game existed).
- Music/SFX are synthesized originals, not recorded performances.
- Balance (~6 min clear, ~40 foes) is a tuning budget validated by scripted
  playthroughs, not by blind human playtests yet.
- Headless Chromium proves progression, input, and rendering; feel/readability
  call for a real-browser pass by the owner (two desktop sizes, audio on).
