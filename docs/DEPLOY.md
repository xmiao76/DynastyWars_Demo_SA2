# Deploy to Cloudflare Pages — `dynasty-wars-demo-sa2`

The game is a static Vite build with no backend, so Cloudflare Pages serves it
directly. The live hostname `https://dynasty-wars-demo-sa2.pages.dev/` does not
resolve yet (confirmed NXDOMAIN on 2026-12-08), so the Pages project still has
to be created once by the repository owner. No worker performed a live deploy:
there are no Cloudflare credentials in this repository, and nothing here can
deploy on its own.

## Merge order

1. Merge the game first: **PR #2** (`Red Cliffs Ablaze`, branch
   `agent/red-cliffs-ablaze-29f3a2ba2245`) into `main`.
2. Then merge the deploy-config PR from
   `agent/deploy-cloudflare-sa2-f874055f09fd` into `main`.
   (This PR adds only the three files listed below — no game code — so it
   applies cleanly on top of PR #2.)

## One-time Pages setup (owner, ~5 minutes)

1. Open the Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages**
   → **Connect to Git**.
2. Select the GitHub repository `xmiao76/DynastyWars_Demo_SA2`.
3. When prompted for the project name, enter `dynasty-wars-demo-sa2` so the
   site is served at `https://dynasty-wars-demo-sa2.pages.dev/`.
4. Production branch: `main`.
5. Build settings:
   - **Build command:** `npm run build` (runs `tsc --noEmit && vite build`)
   - **Build output directory:** `dist`
   - **Node version:** `20` (this repo pins it with `.node-version`; you can
     also set the `NODE_VERSION=20` environment variable in Pages)
   - **Root directory:** `/` (repository root)
6. No environment variables, secrets, Functions, or redirects are needed.
7. Press **Save and Deploy**. Pages builds `main` and publishes it. Every later
   push to `main` redeploys automatically; PR branches get preview URLs.

## What this PR adds

| File | Why |
| --- | --- |
| `public/_headers` | Long-cache the immutable hashed bundle under `/assets/*`; Pages copies everything in `public/` to the site root, so this ships as `_headers`. |
| `.node-version` | Pins Node 20 for the Pages build environment. |
| `docs/DEPLOY.md` | This file — the repeatable setup record. |

No game code is changed. The Vite config already uses `base: './'` with
`outDir: 'dist'`, so the built `index.html` references `./assets/...` and
works both on the `pages.dev` subdomain and on preview URLs.

## Local verification (done for the game revision in PR #2)

```sh
npm install
npm run build    # type-check + production bundle in dist/
npm run preview  # serve dist/ at http://localhost:4173 for a final smoke test
```

The bundle was verified as `dist/index.html` + `dist/assets/*.js` +
`dist/assets/atlas/gy-video.png` with zero console errors in headless-Chromium
title/fight/pause and full playthrough runs (see `docs/VERIFICATION.md` and
`evidence/` on the game branch). After Pages deploys, open
`https://dynasty-wars-demo-sa2.pages.dev/`, click through title → fight →
pause, and confirm audio starts after one click (browser autoplay policy).
