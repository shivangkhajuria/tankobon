// Builds the Chrome Web Store images in store/images/ from the built extension (run `npm run build` first).
// Uses invented series titles, official reading sites and drawn covers, so no third-party
// artwork or unofficial sites appear in the listing.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const ext = path.join(root, '.output/chrome-mv3');
const outDir = path.join(root, 'store/images');
const rawDir = path.join(outDir, '.raw');
fs.mkdirSync(rawDir, { recursive: true });
if (!fs.existsSync(path.join(ext, 'manifest.json'))) throw new Error('Run `npm run build` first');

// ---------- Demo library ----------
const H = 3600e3;
const D = 24 * H;
const now = Date.now();
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const demo = [
  // title, site, chapter, last read (ago), status, second site
  ['The Ninth Moon Swordsman', 'mangadex.org', 87, 2 * H, 'reading', ['webtoons.com', 80]],
  ['Ramen After Midnight', 'webtoons.com', 142, 5 * H, 'reading'],
  ['Cartographer of Ashes', 'mangaplus.shueisha.co.jp', 64, 20 * H, 'reading', ['mangadex.org', 58]],
  ['Starfall Academy', 'tapas.io', 211, 1.2 * D, 'reading'],
  ['My Rival Is the Dungeon', 'globalcomix.com', 39, 2 * D, 'reading'],
  ['Petals on the Ice Rink', 'webtoons.com', 96, 3 * D, 'reading'],
  ['Ghost Line Express', 'mangadex.org', 173, 5 * D, 'reading'],
  ['Iron Bloom', 'comikey.com', 52, 19 * D, 'reading'],
  ['The Archivist’s Apprentice', 'mangadex.org', 12, 9 * D, 'plan'],
  ['Quiet Hours at Café Lune', 'webtoons.com', 33, 14 * D, 'plan'],
  ['Salt & Thunder', 'mangaplus.shueisha.co.jp', 120, 40 * D, 'completed'],
  ['Tidebound', 'tapas.io', 88, 70 * D, 'completed'],
  ['Clockwork Heirs', 'globalcomix.com', 21, 90 * D, 'dropped'],
];

function library() {
  const entries = {};
  for (const [title, domain, ch, age, status, also] of demo) {
    const id = crypto.randomUUID();
    const at = now - age;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const url = (c) => `https://${domain}/title/${slug}/chapter-${c}`;
    const reads = [];
    let t = at;
    let c = ch;
    let left = 1 + Math.floor(rnd() * 4);
    const count = status === 'reading' ? 30 + Math.floor(rnd() * 40) : 14;
    for (let i = 0; i < count && c > 0; i++, c--) {
      const onAlso = also && rnd() < 0.25;
      reads.push({ chapter: c, label: `Chapter ${c}`, domain: onAlso ? also[0] : domain, url: onAlso ? `https://${also[0]}/title/${slug}/chapter-${c}` : url(c), at: t });
      if (--left > 0) t -= (6 + rnd() * 14) * 60e3;
      else {
        left = 1 + Math.floor(rnd() * 6);
        const day = new Date(t - (1 + Math.floor(rnd() * rnd() * 8)) * D);
        day.setHours([20, 21, 22, 23, 19, 13, 8][Math.floor(rnd() * 7)], Math.floor(rnd() * 60));
        t = day.getTime();
      }
    }
    const sites = { [domain]: { lastChapter: ch, lastLabel: `Chapter ${ch}`, lastUrl: url(ch), lastReadAt: at } };
    if (also) sites[also[0]] = { lastChapter: also[1], lastLabel: `Chapter ${also[1]}`, lastUrl: `https://${also[0]}/title/${slug}/chapter-${also[1]}`, lastReadAt: at - 6 * D };
    entries[`s:${id}`] = {
      id, title, keys: [title.toLowerCase()], status,
      lastChapter: ch, lastLabel: `Chapter ${ch}`, lastUrl: url(ch), lastReadAt: at,
      createdAt: Math.min(...reads.map((r) => r.at)), sites, reads,
    };
  }
  entries.settings = { covers: 'off' };
  return entries;
}

// ---------- Raw captures ----------
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  deviceScaleFactor: 2,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
const extId = new URL(sw.url()).host;
await sw.evaluate((e) => chrome.storage.local.set(e), library());

const p = await ctx.newPage();
await p.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
const raw = (name) => path.join(rawDir, `${name}.png`);
const newtab = async (width, height) => {
  await p.setViewportSize({ width, height });
  await p.goto(`chrome-extension://${extId}/newtab.html`);
  await p.waitForSelector('.volume');
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(400);
};

await newtab(1280, 760);
await p.evaluate(() => document.querySelectorAll('main > :not(.hero, #continue)').forEach((el) => (el.style.display = 'none')));
await p.screenshot({ path: raw('dashboard') });

const shoot = async (selector, name, pad = 0) => {
  const box = await p.locator(selector).boundingBox();
  await p.screenshot({ path: raw(name), fullPage: true, clip: { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad } });
};
await newtab(1280, 900);
await shoot('#activity-wrap', 'activity', 16);
await p.evaluate(() => { document.querySelector('#history-wrap').style.maxHeight = '760px'; document.querySelector('#history-wrap').style.overflow = 'hidden'; });
await shoot('#split', 'history', 16);
await shoot('#board-wrap', 'board', 16);

await newtab(1280, 800);
await p.locator('.row', { hasText: 'Ramen After Midnight' }).locator('.sub').first().click();
await p.waitForSelector('#detail[open]');
await p.locator('#detail .d-close').blur();
await p.evaluate(() => document.activeElement?.blur());
await p.waitForTimeout(300);
await p.screenshot({ path: raw('detail') });

await p.setViewportSize({ width: 400, height: 600 });
await p.goto(`chrome-extension://${extId}/popup.html`);
await p.waitForSelector('.series-head');
await p.locator('.series-head', { hasText: 'The Ninth Moon Swordsman' }).click();
await p.waitForTimeout(300);
await p.screenshot({ path: raw('popup') });
await ctx.close();

// ---------- Framed images ----------
const b64 = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
const icon = b64(path.join(root, 'public/icon/128.png'));
const css = `
  html,body{margin:0}
  body{width:var(--w);height:var(--h);overflow:hidden;position:relative;background:#f5f0e6;color:#16151a;
    font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased}
  .tone{position:absolute;inset:0 0 auto auto;width:70%;height:80%;
    background:radial-gradient(rgba(22,21,26,.09) 1.3px,transparent 1.7px) 0 0/13px 13px;
    mask-image:radial-gradient(ellipse at top right,#000 10%,transparent 70%)}
  .cap{position:absolute;left:0;right:0;top:34px;text-align:center}
  .cap h1{margin:0;font-size:38px;font-weight:800;letter-spacing:-.025em}
  .cap p{margin:8px 0 0;font-size:19px;color:#6d675c}
  .area{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center}
  .shot{flex:none;border-radius:14px;overflow:hidden;
    box-shadow:0 2px 6px rgba(40,30,10,.08),0 30px 70px -24px rgba(40,30,10,.45);border:1px solid #e2d9c7;background:#fffdf8}
  .shot img{display:block;width:100%}
  .brand{position:absolute;left:28px;bottom:22px;display:flex;align-items:center;gap:10px;font-weight:800;font-size:18px}
  .brand img{width:30px;height:30px}
  .accent{color:#d93b22}`;

const page = await chromium.launch({ channel: 'chromium' }).then((b) => b.newPage({ deviceScaleFactor: 1 }));
async function frame(file, { w = 1280, h = 800, title, sub, img, top = 150, width = 1100, height, crop = 'top' }) {
  await page.setViewportSize({ width: w, height: h });
  const fit = height ? `height:${height}px;` : '';
  await page.setContent(`<style>${css}:root{--w:${w}px;--h:${h}px}.shot img{${height ? `height:100%;object-fit:cover;object-position:${crop};` : ''}}</style>
    <div class="tone"></div>
    <div class="cap"><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>
    <div class="area" style="top:${top}px;${height ? '' : 'padding-bottom:30px'}"><div class="shot" style="width:${width}px;${fit}"><img src="${b64(raw(img))}"></div></div>`);
  await page.screenshot({ path: path.join(outDir, file) });
}

await frame('screenshot-1-dashboard.png', { title: 'Pick up where you left off, <span class="accent">on any site</span>', sub: 'Your new tab shows every series you’re reading, at the chapter you’re on.', img: 'dashboard', top: 140, width: 1040, height: 618 });
await frame('screenshot-2-history.png', { title: 'Every chapter, with the date and time', sub: 'A history of what you read, grouped by day, with the sites you read it on.', img: 'history', top: 140, width: 1100, height: 630 });
await frame('screenshot-3-stats.png', { title: 'Streaks, stats and a year of reading', sub: 'See how much you read, and when.', img: 'activity', top: 170, width: 1180 });
await frame('screenshot-4-board.png', { title: 'Organise your library by dragging', sub: 'Reading, Plan to read, Completed, Dropped. Click a series for its full history.', img: 'board', top: 140, width: 1180, height: 630 });
await frame('screenshot-5-popup.png', { title: 'Your library, one click away', sub: 'Every site you read a series on, with continue links and timestamps.', img: 'popup', top: 140, width: 400, height: 620 });

// Promo tiles
await page.setViewportSize({ width: 440, height: 280 });
await page.setContent(`<style>${css}:root{--w:440px;--h:280px}
  .t{position:absolute;left:34px;top:40px;right:20px}
  .t img{width:64px;height:64px;display:block;margin-bottom:14px}
  .t h1{margin:0;font-size:40px;font-weight:850;letter-spacing:-.03em}
  .t p{margin:4px 0 0;font-size:17px;color:#6d675c;line-height:1.3}
  .vols{position:absolute;right:28px;top:34px;display:flex;gap:9px;transform:rotate(-6deg)}
  .v{width:62px;height:93px;border-radius:3px 7px 7px 3px;box-shadow:inset 6px 0 0 rgba(0,0,0,.18),0 10px 20px -10px rgba(0,0,0,.5);color:#fff;font:800 22px ui-sans-serif,system-ui;display:flex;align-items:flex-end;justify-content:flex-end;padding:6px 8px;box-sizing:border-box}
  </style><div class="tone"></div>
  <div class="t"><img src="${icon}"><h1>Tankobon</h1><p>Remember every chapter,<br>on any site.</p></div>
  <div class="vols">${[[12, 87], [205, 142], [150, 64]].map(([hue, n]) => `<div class="v" style="background:linear-gradient(160deg,hsl(${hue} 46% 46%),hsl(${hue + 30} 48% 26%))">${n}</div>`).join('')}</div>`);
await page.screenshot({ path: path.join(outDir, 'promo-small.png') });

await page.setViewportSize({ width: 1400, height: 560 });
await page.setContent(`<style>${css}:root{--w:1400px;--h:560px}
  .t{position:absolute;left:80px;top:150px;width:480px}
  .t img{width:84px;height:84px;display:block;margin-bottom:20px}
  .t h1{margin:0;font-size:64px;font-weight:850;letter-spacing:-.035em}
  .t p{margin:10px 0 0;font-size:24px;color:#6d675c;line-height:1.35}
  .shot{position:absolute;right:-60px;top:70px;width:780px}</style>
  <div class="tone"></div>
  <div class="t"><img src="${icon}"><h1>Tankobon</h1><p>Never lose your place in a manga, manhwa or webtoon again.</p></div>
  <div class="shot"><img src="${b64(raw('dashboard'))}"></div>`);
await page.screenshot({ path: path.join(outDir, 'promo-marquee.png') });
await page.context().browser().close();

fs.rmSync(rawDir, { recursive: true });
console.log('Store images written to store/images/');
