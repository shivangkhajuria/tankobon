// Renders store/icon.svg to public/icon/<size>.png (WXT adds them to the manifest).
// Small sizes use almost no padding so they stay legible in the toolbar; 128 follows the
// Chrome Web Store guide (96px artwork inside 16px of transparent padding).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const svg = fs.readFileSync(path.join(root, 'store/icon.svg'), 'utf8');
const sizes = { 16: 0, 32: 1, 48: 2, 96: 6, 128: 16 };
const outDir = path.join(root, 'public/icon');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chromium' });
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const [size, pad] of Object.entries(sizes)) {
  const n = Number(size);
  await page.setViewportSize({ width: n, height: n });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;margin:${pad}px;width:${n - 2 * pad}px;height:${n - 2 * pad}px}</style>${svg}`);
  await page.screenshot({ path: path.join(outDir, `${n}.png`), omitBackground: true });
}
await browser.close();
console.log('icons written to public/icon/');
