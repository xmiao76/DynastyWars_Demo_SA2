// Issue #6 state-recovery verification: serve a dist build, play Prow with
// real keyboard input, Dragon-Cleave the first swordsman (34 dmg leaves a
// 36 HP swordsman at 2 HP, knocked down), then observe wake recovery and
// follow-up hits. On the buggy build the swordsman stays frozen in wake
// (immune) and jab follow-ups never damage it; corpses also keep their red
// hit tint forever. Env: DIST_DIR (default ../dist), OUT_PREFIX
// (default issue6-after), OUT_DIR (default this evidence dir).
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const require = createRequire('C:/Users/qiyu0/AppData/Local/DeepSeekSuperagent/game-tools/package.json');
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = process.env.DIST_DIR ? path.resolve(process.env.DIST_DIR) : path.resolve(here, '..', 'dist');
const outDir = process.env.OUT_DIR ? path.resolve(process.env.OUT_DIR) : here;
const prefix = process.env.OUT_PREFIX || 'issue6-after';
await fs.mkdir(outDir, { recursive: true });

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let file = path.join(dist, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(dist)) { res.writeHead(403); res.end(); return; }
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
const failed = [];
page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400) failed.push({ url: r.url(), status: r.status() }); });

const snap = async (name) => {
  const p = path.join(outDir, `${prefix}-${name}.png`);
  await page.screenshot({ path: p });
  return p;
};

const report = { dist, shots: {}, errors, failedAssets: failed };
try {
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await page.waitForTimeout(2000);
  await page.keyboard.press('a'); // Arcade
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter'); // begin run
  await page.waitForTimeout(2800); // intro banner + first spawn approach

  // Walk right toward the incoming swordsman and Dragon Cleave (J+K) on a
  // ~1.4s wall-clock cycle (headless game time runs slower than wall time).
  // Cleave deals 34 damage vs the swordsman's 36 HP: a connect knocks it
  // down and leaves it at 2 HP. Repeated attempts guarantee one connects
  // once the foe is in reach; after that, buggy and fixed builds diverge
  // (wake statue vs recovery + follow-up damage).
  await page.keyboard.down('d');
  await page.waitForTimeout(700);
  await page.keyboard.up('d');
  for (let i = 0; i < 14; i++) {
    await page.keyboard.down('j');
    await page.keyboard.down('k');
    await page.waitForTimeout(120);
    await page.keyboard.up('j');
    await page.keyboard.up('k');
    await page.waitForTimeout(1100);
    if (i === 3) report.shots.early = await snap('early');
    if (i === 7) report.shots.mid = await snap('mid');
    if (i === 11) report.shots.late = await snap('late');
  }

  // Follow up with jabs. Buggy: wake foe immune, HP stays 2/36.
  // Fixed: recovered foe takes the jab and dies; corpse tint clears.
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('j');
    await page.waitForTimeout(320);
  }
  await page.waitForTimeout(600);
  report.shots.afterJabs = await snap('after-jabs');

  // Corpse persistence check (issue #6 follow-up): stop fighting and wait
  // well past any reasonable corpse linger (headless game time runs slower
  // than wall time, so wait generously). Buggy: defeated soldiers remain
  // visible, floating in their fall pose, indefinitely. Fixed: corpses
  // settle to the deck and disappear.
  await page.waitForTimeout(14000);
  report.shots.corpseLate = await snap('corpse-late');
} catch (e) {
  report.fatal = String(e?.message ?? e);
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(report, null, 2));
