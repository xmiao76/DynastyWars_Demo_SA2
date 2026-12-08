# Ember reimplementation — audit against the original brief

Ticket: reimplement `xmiao76/DynastyWars_Demo_SA2#1` ("Red Cliffs Ablaze")
with the new Executor model (Muse Ember 1.1).

## Baseline

- Baseline revision: `main` @ `2cc0749` (merged PRs #2, #3, #4) — the previous
  executor's complete playable build. Before screenshots preserved verbatim
  in `evidence/baseline-main/` (from `evidence/*.png` + `evidence/live/`).
- Baseline verified fresh on this ticket before changes: `tsc --noEmit` clean,
  `vitest` 7/7, `vite build` OK.
- This branch keeps the proven simulation/encounter architecture (it already
  met most mechanics in the brief) and reimplements the parts that did not
  meet the release bar, above all §3/§8 visual quality, plus mechanic gaps
  found by audit. Nothing was rewritten from scratch where the baseline
  already satisfied the brief — verified, not assumed.

## Capability inventory (tested this session, 2026-12-08)

| Capability | Result |
| --- | --- |
| Image generation (subscription `image_generate`, gpt-image-2) | Works. 7 masters accepted on attempt 1 (Guan Yu, 4 enemies, Yu Jin, fleet panorama). |
| Reference image conditioning | Works via `video-from-file.mjs` helper (local file → Grok). |
| Image-to-video (`video_generate` via helper, grok-imagine-video-1.5) | Works. Idle/walk/attack clips, attempt 1 each, 16:9 480p, decoded locally before use. |
| Start/end-frame control | **Not available** in the installed video tool (no such arguments). |
| Frame extraction / chroma key / atlas packing | Works (`asset-pipeline.py`). Contact sheets inspected per action. |
| rembg segmentation | Installed but not used (prior finding: damages thin weapons; chroma preserved blades better). |
| Browser automation (Playwright Chromium) | Works against local `dist/`; used for smoke, M1 proof, and full playthrough below. |

## Audit: brief requirement → baseline status → action

| Brief section | Baseline | Ember action |
| --- | --- | --- |
| §1 scope/run loop (title→ready→intro→5 decks→boss→results; defeat continue/retry/title; pause without reload) | Implemented | Verified in browser; unchanged |
| §2 stack (TS+Vite+Phaser, dev/test/build/preview) | Implemented | Verified clean checkout build/test |
| §3 master reference + video pipeline | Master + idle/walk/heavy only; other hero poses procedural (style clash mid-combo) | **New master** (attempt 1) + **new idle/walk/attack video** (attempt 1 each, ≤3 budget); all 26 hero pose keys now derive from the video frames |
| §3 enemy/boss coverage | Procedural stick-figure style fighters | **Painted masters per role** chroma-cut into runtime sprites with baked pose transforms (rock/bob/lying). Limitation: stills, not per-frame video |
| §3 fleet scenery (6 deck compositions) | Flat code-drawn decks/water; title had broken black ship bars | **Painted panorama** backdrop (parallax tile + title), richer plank rendering, fire-glow toned down |
| §4 movement/combat (60 Hz fixed tick, x/y/z, one-hit-per-instance, chain, dash, jump, grab/pummel/throw, Dragon Cleave HP floor, food, buffers, J+K priority) | Implemented with unit tests | Verified; added focus-loss input clear (held keys could stick after tab-away) |
| §4 brute armor ("absorb light strikes during windup") | Bug: HP was deducted before the armor check (absorbed hits still damaged) | **Fixed**: light strikes (≤14) fully absorbed in windup; heavy strikes damage without flinch. Unit test added |
| §4 air attacks (height vs depth) | Hardcoded 80px height tolerance | Uses per-move `airLane` when defined |
| §5 six sections, counts 6/7/8/8/8 + boss+2, hazards, crowd caps (2 melee + 1 ranged), no attacks vs downed | Implemented in data + AI | Verified counts: `countOpponents` corrected 39→40 (boss reinforcement pair). Boss volley + double charge found in scene code and exercised in playthrough |
| §6 Arcade/Remix, 2+ variants decks 2–5, seed display/retry/new-seed | Implemented, but Remix `formation` field was dead data (never applied) | **Implemented**: pack (compressed lanes, tighter delays), split (extreme lanes, staggered), plus existing side/lane/prop shifts. Unit tests added |
| §6 score/ranks/medals/checkpoint continue rollback/records | Implemented + tested | Verified in playthrough (Steady Nerve earned; continue rolled back, continues+1) |
| §7 milestones M0–M6 | M0–M5 evidence existed; M1/M6 visuals were the weak point | M1 re-proven with new atlas (`browser-m1.mjs`); M6 presentation redone (title/decks/fighters) |
| §8 verification (typecheck/tests/build, HTTP serve, relative paths, no runtime AI/credentials) | Scripts existed | Re-run on final build: 11/11 tests, zero console errors, zero failed requests (see VERIFICATION.md) |

## What shipped in this branch

- `public/assets/atlas/ember-sprites.png` — 79-cell strip (27 hero video/derived,
  40 enemy, 12 boss), built reproducibly by
  `assets-source/build_runtime_sprites_ember.py`. Provenance:
  `assets-source/provenance-ember.json` + `provenance-ember-sprites.json`.
- `public/assets/atlas/fleet-bg.jpg`, `fleet-title.jpg` — painted panorama crops.
- `src/art/emberSprites.ts` — loader applying the strip into the existing
  texture keys (procedural fallback intact; older `gy-video` strip remains as
  second fallback). `src/art/videoAtlas.ts` now defers to the ember strip.
- Sim fixes: brute armor absorption, Remix formations, opponent count,
  per-move air tolerance; focus-loss input clear in `GameScene`.
- Deck rendering polish (row shading/grain/nails, rail shadow), toned fire glows,
  painted backdrop in `buildSectionBackdrop`, panorama title (broken ship-bar
  silhouettes removed).

## Known limitations (honest)

- Enemies and Yu Jin are painted stills with baked pose transforms, not
  frame-by-frame video animation like Guan Yu. Their attacks read via pose
  rock + lunge + existing slash/projectile FX. Guan Yu's non-idle/walk/heavy
  poses are transforms of video frames, not dedicated clips per move.
- Spear tips crop at sprite-cell edges (height-fit choice); the shaft still
  reads as a long leveled spear.
- Attack clip apex frames graze the blade tip at frame top; runtime picks avoid them.
- Balance (~6 min, 40 foes) validated by scripted/headless playthroughs and
  unit tests, not by blind human playtests. Feel/readability still warrant a
  real-browser owner pass at two desktop sizes with audio on.
- Music/SFX remain synthesized originals (no recorded performances).
