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
  // title, site, chapter, last read (ago), status, second site, extras
  ['The Ninth Moon Swordsman', 'mangadex.org', 87, 2 * H, 'reading', ['webtoons.com', 80], { rating: 5, genres: ['Action', 'Fantasy', 'Drama'] }],
  ['Ramen After Midnight', 'webtoons.com', 142, 5 * H, 'reading', null, { rating: 5, genres: ['Slice of Life', 'Comedy', 'Romance'], note: 'Season 3 starts at chapter 120. The bonus chapters are on the official app only.' }],
  ['Cartographer of Ashes', 'mangaplus.shueisha.co.jp', 64, 20 * H, 'reading', ['mangadex.org', 58], { rating: 4, genres: ['Adventure', 'Fantasy', 'Mystery'] }],
  ['Starfall Academy', 'tapas.io', 211, 1.2 * D, 'reading', null, { rating: 4, genres: ['Action', 'Fantasy', 'Comedy'] }],
  ['My Rival Is the Dungeon', 'globalcomix.com', 39, 2 * D, 'reading', null, { genres: ['Comedy', 'Adventure'] }],
  ['Petals on the Ice Rink', 'webtoons.com', 96, 7 * D, 'reading', null, { rating: 4, genres: ['Sports', 'Romance', 'Drama'], weekly: true }],
  ['Ghost Line Express', 'mangadex.org', 173, 5 * D, 'reading', null, { rating: 3, genres: ['Mystery', 'Supernatural', 'Action'] }],
  ['Iron Bloom', 'comikey.com', 52, 19 * D, 'reading', null, { genres: ['Sci-Fi', 'Action'] }],
  ['The Archivist’s Apprentice', 'mangadex.org', 12, 9 * D, 'plan', null, { genres: ['Fantasy', 'Mystery'] }],
  ['Quiet Hours at Café Lune', 'webtoons.com', 33, 14 * D, 'plan', null, { genres: ['Slice of Life', 'Romance'] }],
  ['Salt & Thunder', 'mangaplus.shueisha.co.jp', 120, 40 * D, 'completed', null, { rating: 5, genres: ['Adventure', 'Drama'] }],
  ['Tidebound', 'tapas.io', 88, 70 * D, 'completed', null, { rating: 4, genres: ['Adventure', 'Fantasy'] }],
  ['Clockwork Heirs', 'globalcomix.com', 21, 90 * D, 'dropped', null, { rating: 2, genres: ['Sci-Fi', 'Drama'] }],
];

function library() {
  const entries = {};
  for (const [title, domain, ch, age, status, also, extra = {}] of demo) {
    const id = crypto.randomUUID();
    const at = now - age;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const url = (c) => `https://${domain}/title/${slug}/chapter-${c}`;
    const reads = [];
    let t = at;
    let c = ch;
    let left = 1 + Math.floor(rnd() * 4);
    const count = status === 'reading' ? 30 + Math.floor(rnd() * 40) : 14;
    if (extra.weekly) {
      // Read on today's weekday every week (the "usually read today" reminder).
      const last = new Date(at);
      last.setHours(20, 30, 0, 0);
      for (let w = 0; w < 10; w++) for (let k = 0; k < 2 && c > 0; k++, c--) reads.push({ chapter: c, label: `Chapter ${c}`, domain, url: url(c), at: last.getTime() - w * 7 * D - k * 12 * 60e3 });
    }
    for (let i = 0; !extra.weekly && i < count && c > 0; i++, c--) {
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
      // Genres only: covers stay drawn, so no publisher artwork appears.
      cover: { url: '', source: 'anilist', sourceId: 0, genres: extra.genres ?? [] },
      ...(extra.rating && { rating: extra.rating }),
      ...(extra.note && { note: extra.note }),
      ...(status === 'completed' && { completedAt: at }),
    };
  }
  entries.settings = { covers: 'off', goal: { period: 'week', target: 20 } };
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
await p.evaluate(() => document.querySelector('#home-split').remove());
await p.screenshot({ path: raw('dashboard') });

const shoot = async (selector, name, pad = 0) => {
  const box = await p.locator(selector).boundingBox();
  await p.screenshot({ path: raw(name), fullPage: true, clip: { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad } });
};
const tab = async (name) => {
  await p.click(`#tabs [data-tab="${name}"]`);
  await p.waitForTimeout(300);
};

// Library grid, highest rated first
await newtab(1280, 900);
await tab('library');
await p.selectOption('#sort', 'rating');
await p.waitForTimeout(300);
await p.evaluate(() => { document.querySelector('#tabs').style.visibility = 'hidden'; const g = document.querySelector('#panel-library'); g.style.maxHeight = '700px'; g.style.overflow = 'hidden'; });
await shoot('#panel-library', 'library', 16);

// Stats: tiles, goal and patterns
await p.evaluate(() => (document.querySelector('#tabs').style.visibility = ''));
await tab('stats');
await p.evaluate(() => { document.querySelector('#tabs').style.position = 'static'; for (const s of ['.heat-card', '#sites-wrap']) document.querySelector(s).remove(); });
await shoot('#panel-stats', 'stats', 16);

// Series panel with rating, genres, note and next chapter
await newtab(1280, 800);
await tab('library');
await p.locator('#grid .card', { hasText: 'Ramen After Midnight' }).locator('.card-cover').click();
await p.waitForSelector('#detail[open]');
await p.evaluate(() => document.activeElement?.blur());
await p.mouse.move(5, 5);
await p.waitForTimeout(300);
await p.screenshot({ path: raw('detail') });

await p.setViewportSize({ width: 400, height: 600 });
await p.goto(`chrome-extension://${extId}/popup.html`);
await p.waitForSelector('.series-head');
await p.locator('.series-head', { hasText: 'The Ninth Moon Swordsman' }).click();
await p.waitForTimeout(300);
await p.screenshot({ path: raw('popup') });

// Extra views for the GitHub README (not uploaded to the store)
await p.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
await newtab(1280, 760);
await p.evaluate(() => document.querySelector('#home-split').remove());
await p.screenshot({ path: raw('dark') });
await p.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
await newtab(1280, 800);
await p.click('#open-settings');
await p.waitForSelector('#settings[open]');
await p.evaluate(() => document.activeElement?.blur());
await p.waitForTimeout(300);
await p.screenshot({ path: raw('settings') });
await sw.evaluate(() => chrome.storage.local.clear());
await p.setViewportSize({ width: 1280, height: 760 });
await p.goto(`chrome-extension://${extId}/newtab.html`);
await p.waitForSelector('#empty:not([hidden])');
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(400);
await p.screenshot({ path: raw('welcome') });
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
await frame('screenshot-2-library.png', { title: 'Your whole library at a glance', sub: 'Sort it, filter by status, site or genre, and rate what you read.', img: 'library', top: 140, width: 1100, height: 630 });
await frame('screenshot-3-series.png', { title: 'Every chapter, with the date and time', sub: 'Ratings, private notes, every site you read it on, and a one-click next chapter.', img: 'detail', top: 140, width: 1040, height: 618 });
await frame('screenshot-4-stats.png', { title: 'Streaks, goals and reading patterns', sub: 'Set a chapter goal and see when, where and what you read most.', img: 'stats', top: 130, width: 900 });
await frame('screenshot-5-popup.png', { title: 'Your library, one click away', sub: 'Every site you read a series on, with continue links and timestamps.', img: 'popup', top: 140, width: 400, height: 620 });
fs.mkdirSync(path.join(outDir, 'github'), { recursive: true });
await frame('github/dark.png', { title: 'Easy on the eyes at night', sub: 'Light, dark and black-and-white ink themes, with six accent colours.', img: 'dark', top: 140, width: 1040, height: 618 });
await frame('github/settings.png', { title: 'Make it yours', sub: 'Theme, clock, your name, a reading goal, and which sections to show.', img: 'settings', top: 140, width: 1040, height: 618 });
await frame('github/welcome.png', { title: 'Nothing to set up', sub: 'Read a chapter anywhere and it appears here. Or try it with a sample library first.', img: 'welcome', top: 140, width: 1040, height: 618 });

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
