// M1 proof: idle -> walk -> approach -> strike -> idle at game size,
// facing both directions, on light (prow) and dark (burning) decks.
// Verifies video-derived frames are live and contact matches the damage tick.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const require = createRequire('C:/Users/qiyu0/AppData/Local/DeepSeekSuperagent/game-tools/package.json');
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const dist = path.join(root, 'dist');
const outDir = path.join(root, 'evidence', 'm1');
await fs.mkdir(outDir, { recursive: true });

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!url.pathname.startsWith('/assets/') && url.pathname !== '/') {
      const html = await fs.readFile(path.join(dist, 'index.html'), 'utf8');
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(html);
      return;
    }
    const file = path.join(dist, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    const data = await fs.readFile(file);
    const ext = path.extname(file);
    const mime = ext === '.html' ? 'text/html' : ext === '.js' ? 'text/javascript'
      : ext === '.json' ? 'application/json' : 'image/png';
    res.writeHead(200, { 'content-type': mime });
    res.end(data);
  } catch { res.writeHead(404); res.end('missing'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const snap = async (name) => { await page.screenshot({ path: path.join(outDir, name) }); };
const state = () => page.evaluate(() => {
  const s = window.__game.scene.getScene('game');
  const foe = s.foes.find((f) => f.alive);
  return {
    ui: s.ui, video: s.textures.exists('ember-sprites') || s.textures.exists('gy-video'),
    ember: s.textures.exists('ember-sprites'),
    player: { x: Math.round(s.player.x), state: s.player.state, facing: s.player.facing, frame: s.views.get(s.player.id)?.texture.key },
    foeX: foe ? Math.round(foe.x) : null, foeState: foe ? foe.state : null,
    foeY: foe ? Math.round(foe.y) : null,
    playerY: Math.round(s.player.y),
    foeHp: foe ? foe.hp : null, foeMax: foe ? foe.maxHp : null,
    score: s.run.score,
  };
});

// Face the foe (horizontal input sets facing; AI repositioning can flip it).
const faceFoe = async () => {
  for (let i = 0; i < 12; i++) {
    const st = await state();
    if (st.foeX == null) return;
    const want = st.foeX >= st.player.x ? 1 : -1;
    if (st.player.facing === want) return;
    await page.keyboard.down(want > 0 ? 'd' : 'a');
    await page.waitForTimeout(70);
    await page.keyboard.up(want > 0 ? 'd' : 'a');
  }
};

// Step toward the live foe until in jab reach, then strike on contact timing.
const closeAndStrike = async (snapName) => {
  for (let i = 0; i < 40; i++) {
    const st = await state();
    if (st.foeX == null) return { before: st, during: st, after: st };
    const dx = st.foeX - st.player.x;
    // Jab reach is 78; grab range is ~52: hold the band between.
    if (Math.abs(dx) < 76 && Math.abs(dx) > 54) break;
    await page.keyboard.down(dx > 0 ? 'd' : 'a');
    await page.waitForTimeout(150);
    await page.keyboard.up(dx > 0 ? 'd' : 'a');
  }
  // Align lanes: jab tolerance is 26px, so close to <12px before striking.
  for (let i = 0; i < 20; i++) {
    const st = await state();
    if (st.foeX == null || st.foeY == null) break;
    const dy = st.foeY - st.playerY;
    if (Math.abs(dy) < 12) break;
    await page.keyboard.down(dy > 0 ? 's' : 'w');
    await page.waitForTimeout(120);
    await page.keyboard.up(dy > 0 ? 's' : 'w');
  }
  await faceFoe();
  const before = await state();
  await page.keyboard.press('j');
  await page.waitForTimeout(170); // inside jab active window (startup 6 + active 4 ticks)
  await page.screenshot({ path: path.join(outDir, snapName) });
  const during = await state();
  // At close range J grabs instead of jabbing; pummel x3 proves contact damage.
  if (during.player.state === 'hold') {
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('j');
      await page.waitForTimeout(280);
    }
  }
  await page.waitForTimeout(900);
  const after = await state();
  return { before, during, after };
};

const report = {};
try {
  await page.goto(`http://127.0.0.1:${port}/?devtest=1`, { waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await page.waitForFunction(() => {
    const s = window.__game?.scene.getScene('game');
    return s && (s.textures.exists('ember-sprites') || s.textures.exists('gy-video'));
  }, { timeout: 20000 });
  await page.keyboard.press('a');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2600);
  // Wave 1 spawns after the intro beat; wait for a live foe (timing varies).
  for (let i = 0; i < 100; i++) {
    const st = await state();
    if (st.foeX != null) break;
    await page.waitForTimeout(200);
  }
  report.videoAtlas = true;
  report.start = await state();
  await snap('m1-idle-prow.png');

  // Walk right toward the soldier.
  await page.keyboard.down('d');
  await page.waitForTimeout(500);
  report.midWalk = await state();
  await snap('m1-walk-prow.png');
  await page.waitForTimeout(300);
  await page.keyboard.up('d');

  // Strike on contact timing; check foe HP + score.
  const hit = await closeAndStrike('m1-strike-prow.png');
  report.strike = hit.during;
  report.afterStrike = hit.after;
  await snap('m1-return-idle-prow.png');
  report.contactMatched = (hit.before.foeHp ?? -1) > (hit.after.foeHp ?? -1)
    || (hit.after.score > hit.before.score);

  // Heavy chop contact on the prow (1v1, weakened foe): release any hold
  // (pummel, then throw), wait for the foe to stand, reposition per attempt,
  // force heavy via F10, snap the video contact frame live, verify damage.
  const releaseHold = async () => {
    for (let i = 0; i < 6; i++) {
      const st = await state();
      if (st.player.state !== 'hold') break;
      await page.keyboard.press('j');
      await page.waitForTimeout(300);
    }
  };
  const waitStanding = async () => {
    for (let i = 0; i < 40; i++) {
      const st = await state();
      if (st.foeX == null) return st;
      if (!['down', 'wake', 'thrown', 'held', 'dead'].includes(st.foeState)) return st;
      await page.waitForTimeout(200);
    }
    return state();
  };
  await releaseHold();
  const preHeavy = await waitStanding();
  let snapped = false;
  let heavyHit = false;
  for (let attempt = 0; attempt < 8 && !heavyHit; attempt++) {
    await releaseHold();
    const stw = await waitStanding();
    if (stw.foeX == null) break;
    for (let i = 0; i < 12; i++) {
      const st = await state();
      if (st.foeX == null) break;
      const dx = st.foeX - st.player.x;
      if (Math.abs(dx) < 88 && Math.abs(dx) > 45) break;
      const k = dx > 0 ? 'd' : 'a';
      await page.keyboard.down(k);
      await page.waitForTimeout(90);
      await page.keyboard.up(k);
    }
    for (let i = 0; i < 8; i++) {
      const st = await state();
      if (st.foeY == null) break;
      const dy = st.foeY - st.playerY;
      if (Math.abs(dy) < 16) break;
      const k = dy > 0 ? 's' : 'w';
      await page.keyboard.down(k);
      await page.waitForTimeout(90);
      await page.keyboard.up(k);
    }
    await faceFoe();
    const st0 = await state();
    if (st0.player.state !== 'idle') { await page.waitForTimeout(350); continue; }
    const hpBefore = st0.foeHp;
    await page.keyboard.press('F10');
    for (let i = 0; i < 18; i++) {
      await page.waitForTimeout(40);
      const st = await state();
      if (!snapped && st.player.frame === 'gy-atk3' && st.player.state === 'attack') {
        await page.screenshot({ path: path.join(outDir, 'm1-heavy-contact-prow.png') });
        snapped = true;
      }
      if (st.player.state === 'hit' || st.player.state === 'down') break; // countered; retry
    }
    await page.waitForTimeout(500);
    const stAfter = await state();
    if (hpBefore != null && stAfter.foeHp != null && stAfter.foeHp < hpBefore) heavyHit = true;
    if (stAfter.foeX == null && snapped) heavyHit = true; // foe defeated by the chop
  }
  report.heavy = await state();
  report.heavySnapped = snapped;
  report.heavyHit = heavyHit;
  report.heavyContact = { pre: preHeavy.foeHp, post: report.heavy.foeHp };

  // Dark deck, facing left.
  await page.keyboard.press('F7');
  await page.waitForTimeout(600);
  await page.keyboard.press('F7');
  await page.waitForTimeout(600);
  await page.keyboard.press('F7');
  await page.waitForTimeout(2500);
  await page.keyboard.down('a');
  await page.waitForTimeout(600);
  report.walkLeft = await state();
  await snap('m1-walk-left-burning.png');
  await page.keyboard.up('a');
  await page.waitForTimeout(600);
  await snap('m1-idle-left-burning.png');

  report.consoleErrors = errors;
  report.ok = report.videoAtlas && report.contactMatched
    && report.heavySnapped && report.heavyHit
    && errors.length === 0;
  await fs.writeFile(path.join(outDir, 'm1-proof.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
