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

## Art/animation pipeline (M1 proof)

- Master Guan Yu reference: `assets-source/guan-yu-master.png` (image model,
  see `assets-source/provenance-idle.json`).
- Idle video: Grok `grok-imagine-video-1.5`, 2 s, decoded to
  `assets-source/frames-idle/` (12 frames).
- Walk / attack videos + packed atlases: see `assets-source/provenance-walk.json`,
  `provenance-attack.json`; runtime override in `src/art/videoAtlas.ts` when
  accepted; otherwise the procedural set ships.
- M1 acceptance bar: at game size, idle → walk → approach → strike → idle
  against a damageable target, facing both directions, over light and dark
  decks, with contact frame matched to the damage tick. Status recorded in
  the PR description with the contact-sheet/screenshot evidence.

## Known limitations (stated honestly)

- Fighter art is stylized procedural canvas work, not illustrated realism —
  see Before/After note in the PR (empty repo: no baseline game existed).
- Music/SFX are synthesized originals, not recorded performances.
- Balance (~6 min clear, ~40 foes) is a tuning budget validated by scripted
  playthroughs, not by blind human playtests yet.
- Headless Chromium proves progression, input, and rendering; feel/readability
  call for a real-browser pass by the owner (two desktop sizes, audio on).
