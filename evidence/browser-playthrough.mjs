// Full-run verification: devtest shortcuts drive section transitions, boss
// phases, victory/results, gameover/continue. Run: node evidence/browser-playthrough.mjs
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
const outDir = path.join(root, 'evidence');
await fs.mkdir(outDir, { recursive: true });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (!url.pathname.startsWith('/assets/') && url.pathname !== '/') {
      res.writeHead(200, { 'content-type': 'text/html' });
      const html = await fs.readFile(path.join(dist, 'index.html'), 'utf8');
      res.end(html);
      return;
    }
    const file = path.join(dist, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    const data = await fs.readFile(file);
    res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' });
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
const plog = (m) => { try { process.stderr.write(`[playthrough] ${m}\n`); } catch { /* ignore */ } };
const state = () => page.evaluate(() => {  const g = window.__game;
  const s = g.scene.getScene('game');
  return {
    ui: s.ui, sec: s.secIndex, foes: s.foes.length, alive: s.foes.filter((f) => f.alive).length,
    bossHp: s.bossRef ? s.bossRef.hp : null, playerHp: s.player ? s.player.hp : null,
    bossX: s.bossRef && s.bossRef.alive ? Math.round(s.bossRef.x) : null,
    bossY: s.bossRef && s.bossRef.alive ? Math.round(s.bossRef.y) : null,
    player: s.player ? { x: Math.round(s.player.x), y: Math.round(s.player.y), state: s.player.state } : null,
    score: s.run.score, continued: s.run.continued, continues: s.run.continues,
    medals: s.run.medals,
  };
});

const report = { steps: {} };
try {
  await page.goto(`http://127.0.0.1:${port}/?devtest=1`, { waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.keyboard.press('a');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2500);
  report.steps.start = await state(); plog('started');

  // Section 2 via F7.
  await page.keyboard.press('F7');
  await page.waitForTimeout(2500);
  report.steps.gangplank = await state(); plog('gangplank');
  await snap('sec2-gangplank.png');

  // Skip to burning deck (F7 x2), screenshot hazards/mast area.
  await page.keyboard.press('F7');
  await page.waitForTimeout(1200);
  await page.keyboard.press('F7');
  await page.waitForTimeout(2500);
  report.steps.burning = await state(); plog('burning');
  await snap('sec4-burning.png');

  // Command deck: boss present, boss bar visible.
  await page.keyboard.press('F7');
  await page.waitForTimeout(1200);
  await page.keyboard.press('F7');
  await page.waitForTimeout(3000);
  report.steps.command = await state(); plog('command');
  await snap('sec6-command.png');

  // Weaken boss, then duel it properly: steer into range + lane, strike,
  // retreat from telegraphs. Ends at victory or after ~60s.
  await page.keyboard.press('F8');
  await page.waitForTimeout(300);
  let end = null;
  let held = null;
  const hold = async (k) => { if (held !== k) { if (held) await page.keyboard.up(held); if (k) await page.keyboard.down(k); held = k; } };
  for (let i = 0; i < 120; i++) {
    const st = await state();
    if (st.ui === 'results') { end = st; break; }
    if (st.ui !== 'play') break;
    if (i === 20) await snap('boss-fight.png');
    // Boss world pos: prefer the live boss, else nearest live foe.
    const tgt = st.bossX != null ? { x: st.bossX, y: st.bossY } : null;
    const px = st.player ? st.player.x : 0;
    const py = st.player ? st.player.y : 0;
    const dx = (tgt ? tgt.x : px) - px;
    const dy = (tgt ? tgt.y : py) - py;
    if (Math.abs(dx) > 70) await hold(dx > 0 ? 'd' : 'a');
    else if (Math.abs(dy) > 14) await hold(dy > 0 ? 's' : 'w');
    else { await hold(null); await page.keyboard.press('j'); }
    await page.waitForTimeout(400);
  }
  await hold(null);
  report.steps.victory = end; plog('victory ' + JSON.stringify(end?.ui));
  await snap('results.png');

  // Results -> retry arcade via A, then defeat path: F9 -> gameover -> continue.
  await page.keyboard.press('a');
  await page.waitForTimeout(2500);
  report.steps.retry = await state(); plog('retry');
  await page.keyboard.press('F9');
  await page.waitForTimeout(1200);
  report.steps.gameover = await state(); plog('gameover');
  await snap('gameover.png');
  await page.keyboard.press('Enter'); // continue at checkpoint
  await page.waitForTimeout(2000);
  report.steps.continued = await state(); plog('continued');

  report.consoleErrors = errors;
  report.ok = !!end && end.ui === 'results'
    && report.steps.retry.ui === 'play'
    && report.steps.gameover.ui === 'gameover'
    && report.steps.continued.ui === 'play'
    && report.steps.continued.continued === true
    && errors.length === 0;
  await fs.writeFile(path.join(outDir, 'browser-playthrough.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
