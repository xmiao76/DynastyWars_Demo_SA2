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
    ui: s.ui, video: s.textures.exists('gy-video'),
    player: { x: Math.round(s.player.x), state: s.player.state, frame: s.views.get(s.player.id)?.texture.key },
    foeX: foe ? Math.round(foe.x) : null,
    foeY: foe ? Math.round(foe.y) : null,
    playerY: Math.round(s.player.y),
    foeHp: foe ? foe.hp : null, foeMax: foe ? foe.maxHp : null,
    score: s.run.score,
  };
});

// Step toward the live foe until in jab reach, then strike on contact timing.
const closeAndStrike = async (snapName) => {
  for (let i = 0; i < 40; i++) {
    const st = await state();
    if (st.foeX == null) return st;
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
  const before = await state();
  await page.keyboard.press('j');
  await page.waitForTimeout(170); // inside jab active window (startup 6 + active 4 ticks)
  await page.screenshot({ path: path.join(outDir, snapName) });
  const during = await state();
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
    return s && s.textures.exists('gy-video');
  }, { timeout: 20000 });
  await page.keyboard.press('a');
  await page.waitForTimeout(300);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2600);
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

  // Heavy chop contact on the prow (1v1, weakened foe): force heavy via F10,
  // poll for the video contact frame and snap it live, verify damage.
  const preHeavy = await state();
  const foeForHeavy = preHeavy.foeX;
  if (foeForHeavy != null) {
    for (let i = 0; i < 20; i++) {
      const st = await state();
      if (st.foeX == null) break;
      const dx = st.foeX - st.player.x;
      if (Math.abs(dx) < 95 && Math.abs(dx) > 40) break;
      await page.keyboard.down(dx > 0 ? 'd' : 'a');
      await page.waitForTimeout(150);
      await page.keyboard.up(dx > 0 ? 'd' : 'a');
    }
  }
  for (let i = 0; i < 20; i++) {
    const st = await state();
    if (st.foeX == null || st.foeY == null) break;
    const dy = st.foeY - st.playerY;
    if (Math.abs(dy) < 12) break;
    await page.keyboard.down(dy > 0 ? 's' : 'w');
    await page.waitForTimeout(120);
    await page.keyboard.up(dy > 0 ? 's' : 'w');
  }
  let snapped = false;
  for (let attempt = 0; attempt < 6 && !snapped; attempt++) {
    const st0 = await state();
    if (st0.player.state !== 'idle') { await page.waitForTimeout(400); continue; }
    await page.keyboard.press('F10');
    for (let i = 0; i < 15 && !snapped; i++) {
      await page.waitForTimeout(40);
      const st = await state();
      if (st.player.frame === 'gy-atk3' && st.player.state === 'attack') {
        await page.screenshot({ path: path.join(outDir, 'm1-heavy-contact-prow.png') });
        snapped = true;
      }
      if (st.player.state === 'hit' || st.player.state === 'down') break; // countered; retry
    }
  }
  report.heavy = await state();
  report.heavySnapped = snapped;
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
    && report.heavySnapped && report.heavy.score > preHeavy.score
    && errors.length === 0;
  await fs.writeFile(path.join(outDir, 'm1-proof.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
