// Issue #6 follow-up corpse verification: serve a dist build, jump to the
// Gangplank section (?devtest=1 F7), let the first wave spawn (sword + spear),
// defeat the wave (F6), then observe the corpses. On the buggy build the
// spearman's lying sprite is cropped by the atlas cell (only a floating spear
// and a leg fragment render) and every corpse stays on the deck — hovering
// above its shadow — for the whole section. Fixed build: complete lying
// bodies resting on the deck that fade away after a short linger.
// Env: DIST_DIR (default ../dist), OUT_PREFIX (default corpse-before),
// OUT_DIR (default this evidence dir).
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
const prefix = process.env.OUT_PREFIX || 'corpse-before';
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
  await page.goto(`http://127.0.0.1:${port}/?devtest=1`, { waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await page.waitForTimeout(2000);
  await page.keyboard.press('a'); // Arcade
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter'); // begin run (section 1)
  await page.waitForTimeout(1500);
  await page.keyboard.press('F7'); // devtest: jump to Gangplank (section 2)
  await page.waitForTimeout(9000); // intro + first wave spawns (sword, then spear)
  report.shots.spawned = await snap('spawned');
  // Defeat each wave as it spawns (clearing a wave advances to the next).
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('F6'); // devtest: defeat current foes
    if (i === 0) {
      // Capture corpses inside their linger window (fixed build fades them
      // out after ~3.25s of game time), stepped away from the pile.
      await page.waitForTimeout(800);
      await page.keyboard.down('d');
      await page.waitForTimeout(600);
      await page.keyboard.up('d');
      await page.waitForTimeout(200);
      report.shots.corpseEarly = await snap('corpse-early');
      await page.waitForTimeout(1800);
    } else {
      await page.waitForTimeout(2600);
    }
  }
  await page.waitForTimeout(11000); // corpse linger + fade should be over by now
  report.shots.corpseLate = await snap('corpse-late');
} catch (e) {
  report.fatal = String(e?.message ?? e);
} finally {
  await browser.close();
  server.close();
}
console.log(JSON.stringify(report, null, 2));
