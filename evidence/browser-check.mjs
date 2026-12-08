// Browser verification for Red Cliffs Ablaze: serves dist/, plays the actual
// game with real keyboard input, screenshots each state, records console/asset
// failures. Run: node evidence/browser-check.mjs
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

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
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
  const p = path.join(outDir, name);
  await page.screenshot({ path: p });
  return p;
};

const report = { url: `http://127.0.0.1:${port}/`, screenshots: {} };
try {
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await page.waitForTimeout(2500);
  report.screenshots.title = await snap('title.png');

  // Title -> Arcade -> Ready.
  await page.keyboard.press('a');
  await page.waitForTimeout(600);
  report.screenshots.ready = await snap('ready.png');

  // Ready -> play.
  await page.keyboard.press('Enter');
  await page.waitForTimeout(2500);
  report.screenshots.intro = await snap('intro.png');
  await page.waitForTimeout(2500);

  // Walk right toward the first soldier, attack.
  await page.keyboard.down('d');
  await page.waitForTimeout(1200);
  await page.keyboard.up('d');
  await page.keyboard.press('j');
  await page.waitForTimeout(400);
  await page.keyboard.press('j');
  await page.waitForTimeout(800);
  report.screenshots.fight = await snap('fight.png');

  // Jump + air attack.
  await page.keyboard.press('k');
  await page.waitForTimeout(250);
  await page.keyboard.press('j');
  await page.waitForTimeout(700);
  report.screenshots.air = await snap('air.png');

  // Pause overlay.
  await page.keyboard.press('p');
  await page.waitForTimeout(400);
  report.screenshots.pause = await snap('pause.png');
  await page.keyboard.press('p');
  await page.waitForTimeout(400);

  report.canvasPresent = await page.evaluate(() => !!document.querySelector('canvas'));
  report.webgl = await page.evaluate(() => {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  });
  report.consoleErrors = errors;
  report.failedRequests = failed;
  report.ok = report.canvasPresent && errors.length === 0 && failed.length === 0;
  await fs.writeFile(path.join(outDir, 'browser-verification.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ok: report.ok, canvasPresent: report.canvasPresent, webgl: report.webgl, consoleErrors: errors, failedRequests: failed }, null, 2));
  if (!report.ok) process.exitCode = 1;
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
}
