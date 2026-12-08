// Inspect the LIVE deployment for visual defects. Read-only screenshots.
import { createRequire } from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('C:/Users/qiyu0/AppData/Local/DeepSeekSuperagent/game-tools/package.json');
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, 'live');
await fs.mkdir(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
const failed = [];
page.on('pageerror', (e) => errors.push(String(e.message ?? e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('response', (r) => { if (r.status() >= 400) failed.push({ url: r.url(), status: r.status() }); });
try {
  await page.goto('https://dynasty-wars-demo-sa2.pages.dev/', { waitUntil: 'load', timeout: 45000 });
  await page.waitForSelector('canvas', { timeout: 20000 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: path.join(outDir, 'live-title.png') });
  await page.keyboard.press('a');
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(3000);
  await page.screenshot({ path: path.join(outDir, 'live-fight.png') });
  await page.keyboard.down('d');
  await page.waitForTimeout(1500);
  await page.keyboard.up('d');
  await page.keyboard.press('j');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, 'live-strike.png') });
  const info = await page.evaluate(() => {
    const s = window.__game?.scene.getScene('game');
    return {
      ui: s?.ui, video: s ? s.textures.exists('gy-video') : null,
      url: location.href,
    };
  });
  console.log(JSON.stringify({ info, consoleErrors: errors, failedRequests: failed }, null, 2));
} finally {
  await browser.close();
}
