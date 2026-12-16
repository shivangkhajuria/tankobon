// End-to-end check: loads the built extension into Playwright's Chromium, visits fake
// reading-site pages served locally, and checks what landed in the library and popup.
// Run `npm run build` first.
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..');
const extPath = path.join(root, '.output/chrome-mv3');
const outDir = path.join(root, 'e2e-output');
fs.mkdirSync(outDir, { recursive: true });

const pages = {
  '/manga/solo-leveling/chapter-120/': 'Solo Leveling Chapter 120 - Test Scans',
  '/series/solo-leveling/chapter-121': 'Solo Leveling - Chapter 121 | Other Reader',
  '/comic/view': 'Nano Machine Ep. 5', // no chapter in URL: should ask, not save
  '/blog/post-1': 'My holiday photos',
};
const server = http.createServer((req, res) => {
  const title = pages[new URL(req.url, 'http://x').pathname];
  res.writeHead(title ? 200 : 404, { 'content-type': 'text/html' });
  res.end(`<!doctype html><title>${title ?? 'Not found'}</title><h1>${title ?? ''}</h1>`);
});
await new Promise((r) => server.listen(0, r));
const port = server.address().port;

const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${extPath}`, `--load-extension=${extPath}`],
});
let sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'));
const extId = new URL(sw.url()).host;
// A freshly installed extension needs a moment to register its listeners; events before that are lost.
for (let i = 0; i < 100 && !(await sw.evaluate(() => chrome.tabs.onUpdated.hasListeners())); i++) await new Promise((r) => setTimeout(r, 100));

const failures = [];
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) failures.push(msg); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const badge = (url) => sw.evaluate(async (u) => {
  const [t] = await chrome.tabs.query({ url: u });
  return t ? chrome.action.getBadgeText({ tabId: t.id }) : null;
}, url);

/** Open a page and wait (up to 10s) for the extension to settle on the expected badge. */
async function visit(host, p, expected) {
  const page = await ctx.newPage();
  await page.goto(`http://${host}:${port}${p}${p === '/comic/view' ? '?id=9' : ''}`);
  await wait(1800); // the background waits ~1.5s for titles to settle
  for (let i = 0; i < 40 && (await badge(page.url())) !== expected; i++) await wait(250);
  return page;
}

const library = () => sw.evaluate(async () => {
  const all = await chrome.storage.local.get(null);
  return Object.entries(all).filter(([k]) => k.startsWith('s:')).map(([, v]) => v);
});

// ---------- First run: welcome screen and sample preview ----------
{
  const fr = await ctx.newPage();
  await fr.goto(`chrome-extension://${extId}/newtab.html`);
  await fr.waitForSelector('#empty:not([hidden])');
  check((await fr.locator('.welcome .step').count()) === 3 && (await fr.locator('#tabs').isHidden()), 'first run shows the how-it-works guide');
  await fr.click('#preview-start');
  await fr.waitForSelector('.volume');
  check((await fr.locator('.volume').count()) > 3 && (await fr.locator('#preview-bar').isVisible()), 'sample preview fills the dashboard');
  await fr.locator('.volume a.cover-link').first().click();
  await wait(200);
  check(fr.url().includes('newtab.html') && (await fr.locator('#toast').isVisible()), 'preview links stay put and explain why');
  await fr.locator('#preview-start, #preview-exit').last().click();
  await wait(400);
  check((await fr.locator('#empty').isVisible()) && (await library()).length === 0, 'leaving the preview saves nothing');
  await fr.close();
}

const p1 = await visit('localhost', '/manga/solo-leveling/chapter-120/', '✓');
check((await badge(p1.url())) === '✓', 'chapter page on site A is saved automatically (badge ✓)');

const p2 = await visit('127.0.0.1', '/series/solo-leveling/chapter-121', '✓');
let lib = await library();
check(lib.length === 1, `same series on a second site merges into one entry (got ${lib.length})`);
check(lib[0]?.lastChapter === 121, `latest chapter is 121 (got ${lib[0]?.lastChapter})`);
check(Object.keys(lib[0]?.sites ?? {}).length === 2, 'both sites are kept in the per-site history');

const p3 = await visit('localhost', '/comic/view', '?');
check((await badge(p3.url())) === '?', 'uncertain page asks instead of saving (badge ?)');
check((await library()).length === 1, 'uncertain page was not saved');

const p4 = await visit('localhost', '/blog/post-1', '');
check((await badge(p4.url())) === '', 'normal page is ignored');

// Confirm the uncertain page the way the popup's "Save it" button does.
const popup = await ctx.newPage();
await popup.goto(`chrome-extension://${extId}/popup.html?full=1`);
await popup.evaluate(async (u) => {
  const [t] = await chrome.tabs.query({ url: u });
  await chrome.runtime.sendMessage({ type: 'confirm', tabId: t.id });
}, p3.url());
lib = await library();
check(lib.some((s) => s.title === 'Nano Machine' && s.lastChapter === 5), '"Save it" stores the uncertain chapter');

await popup.reload();
await popup.waitForSelector('#list li');
await popup.click('#list li .series-head .name >> text=Solo Leveling');
const text = await popup.locator('#list').innerText();
check(text.includes('Solo Leveling') && text.includes('Chapter 121') && text.includes('Nano Machine'), 'popup library lists both series');
check(text.includes('localhost') && text.includes('127.0.0.1'), 'popup shows where each chapter was read');
await popup.setViewportSize({ width: 520, height: 420 });
await popup.screenshot({ path: path.join(outDir, 'library.png') });

// ---------- New tab dashboard ----------
const nt = await ctx.newPage();
await nt.setViewportSize({ width: 1280, height: 900 });
await nt.goto(`chrome-extension://${extId}/newtab.html`);
await nt.waitForSelector('.volume');
const tabTo = async (name) => { await nt.click(`#tabs [data-tab="${name}"]`); await wait(150); };
const shelf = await nt.locator('#shelf').innerText();
check(shelf.includes('Solo Leveling') && shelf.includes('121'), 'new tab shelf shows Solo Leveling at chapter 121');
const vol = nt.locator('.volume', { hasText: 'Solo Leveling' });
check((await vol.locator('a.cover-link').getAttribute('href'))?.includes('chapter-121'), 'cover links straight to the last chapter read');
check((await vol.locator('a.next-pill').getAttribute('href'))?.includes('chapter-122'), 'next chapter link is worked out from the URL');
check((await nt.locator('.quick-link').count()) === 2, 'quick links list both reading sites');
const recent = await nt.locator('#recent').innerText();
check(recent.includes('Solo Leveling') && /Chapters 120 → 121/.test(recent), 'home shows recent reading, grouped');
check(await nt.locator('#covers-offer').isVisible(), 'covers are offered, not on by default');

await tabTo('library');
check(nt.url().endsWith('#library') && (await nt.locator('#grid .card').count()) === 2, 'library tab shows a grid of both series');
await nt.locator('#status-filter button', { hasText: 'Completed' }).click();
check((await nt.locator('#grid .card').count()) === 0, 'status filter narrows the grid');
await nt.locator('#status-filter button', { hasText: 'All' }).click();
await nt.selectOption('#sort', 'title');
await wait(400);
check((await nt.locator('#grid .card-title').first().innerText()) === 'Nano Machine', 'sort by title reorders the grid');

await nt.locator('#grid .card', { hasText: 'Solo Leveling' }).locator('.card-cover').click();
await nt.waitForSelector('#detail[open]');
const detail = await nt.locator('#detail').innerText();
check(detail.includes('Solo Leveling') && detail.includes('Chapter 121') && detail.includes('Chapter 120') && detail.includes('127.0.0.1') && detail.includes('Next: Chapter 122'), 'series panel shows chapter history, sites and next chapter');
await nt.locator('#detail .stars button[aria-label="4 stars"]').click();
await nt.locator('#detail .d-note').fill('Reread the tower arc');
await nt.locator('#detail .d-note').blur();
await wait(500);
lib = await library();
const rated = lib.find((s) => s.title === 'Solo Leveling');
check(rated?.rating === 4 && rated?.note === 'Reread the tower arc', 'rating and note are saved from the series panel');
check((await nt.locator('#detail .stars button.on').count()) === 4, 'series panel shows the rating');
await nt.keyboard.press('Escape');
check(!(await nt.locator('#detail').evaluate((d) => d.open)), 'series panel closes with Escape');
check((await nt.locator('#grid .card', { hasText: 'Solo Leveling' }).locator('.card-stars').innerText()).includes('4'), 'grid card shows the rating');
check(await nt.locator('#genre-filter').isHidden(), 'genre filter stays hidden until genres are known');

await nt.click('[data-view="board"]');
await wait(200);
check((await nt.locator('[data-status="reading"] .row').count()) === 2, 'board lists both series under Reading');
await nt.locator('.row', { hasText: 'Nano Machine' }).dragTo(nt.locator('[data-status="completed"]'));
await wait(600);
lib = await library();
check(lib.find((s) => s.title === 'Nano Machine')?.status === 'completed', 'dragging a series to Completed saves its status');
check((await nt.locator('[data-status="completed"] .row').count()) === 1, 'board re-renders with the series in Completed');

await tabTo('history');
const history = await nt.locator('#history').innerText();
check(history.includes('Today') && history.includes('Solo Leveling') && history.includes('Nano Machine'), 'history lists today\'s chapters');
check(/Chapters 120 → 121/.test(history), 'history groups back-to-back chapters of one series');

await tabTo('stats');
check((await nt.locator('.site').count()) === 2, 'reading sites section lists both sites');
check((await nt.locator('#stats .stat').count()) === 5 && (await nt.locator('#stats .stat', { hasText: 'All time' }).innerText()).includes('3 chapters'), 'activity tiles count every chapter');
check((await nt.locator('.heat i.today').getAttribute('class'))?.includes('l4'), 'heatmap marks today as the busiest day');
check((await nt.locator('#more-stats .stat', { hasText: 'Longest binge' }).innerText()).includes('2 chapters'), 'patterns show the longest binge');
check((await nt.locator('#site-chart .bar-row').count()) === 2 && (await nt.locator('#genre-chart').innerText()).includes('Turn covers on'), 'per-site chart, and genres explain they need covers');
await nt.locator('#goal-card input.goal-input').fill('10');
await nt.locator('#goal-card select').selectOption('week');
await wait(600);
const goal = (await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings))?.goal;
check(goal?.target === 10 && goal?.period === 'week', 'reading goal is saved');
check((await nt.locator('#goal-card').innerText()).includes('3 of 10 chapters this week') && (await nt.locator('#goal-mini').innerText()).includes('3 / 10'), 'goal progress shows in Stats and the header');

await tabTo('home');
await nt.fill('#q', 'nano');
await wait(200);
check(nt.url().endsWith('#library') && (await nt.locator('.row').count()) === 1, 'searching from Home jumps to a filtered library');
await nt.fill('#q', '');

await nt.click('#open-settings');
await nt.waitForSelector('#settings[open]');
await nt.locator('#settings [role="radio"]', { hasText: 'Dark' }).click();
await nt.locator('#settings .swatch[aria-label="Teal"]').click();
await nt.locator('#settings input[aria-label="Your name"]').fill('Reader');
await wait(700);
const saved = await sw.evaluate(async () => (await chrome.storage.local.get('settings')).settings);
check(saved?.theme === 'dark' && saved?.accent === 'teal' && saved?.name === 'Reader', 'settings save theme, accent and name');
check((await nt.evaluate(() => document.documentElement.dataset.theme)) === 'dark' && (await nt.locator('#greeting').innerText()).includes('Reader'), 'settings apply at once');
await nt.keyboard.press('Escape');
await nt.locator('#tabs [data-tab="home"]').click();
await nt.screenshot({ path: path.join(outDir, 'newtab.png') });

// ---------- Keyboard shortcuts ----------
await nt.locator('body').click({ position: { x: 5, y: 5 } });
await nt.keyboard.press('g');
await nt.keyboard.press('r');
await wait(200);
check(nt.url().endsWith('#history') && (await nt.locator('#history').isVisible()), 'g then r opens History');
await nt.keyboard.press('Shift+Slash');
check(await nt.locator('#keys').evaluate((d) => d.open), '? shows the shortcut list');
await nt.keyboard.press('Escape');
const firstShelf = (await library()).filter((s) => s.status === 'reading').sort((a, b) => b.lastReadAt - a.lastReadAt)[0];
await Promise.all([nt.waitForURL((u) => u.href === firstShelf.lastUrl, { timeout: 5000 }).catch(() => {}), nt.keyboard.press('1')]);
check(nt.url() === firstShelf.lastUrl, `1 continues the first series on the shelf (${firstShelf.title})`);

await ctx.close();
server.close();
console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll e2e checks passed');
process.exit(failures.length ? 1 : 0);
