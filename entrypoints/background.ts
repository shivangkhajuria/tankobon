import { browser, type Browser } from 'wxt/browser';
import { ASK_SCORE, AUTO_SCORE, detect, domainOf, type Detection } from '@/lib/detect';
import { normalizeTitle } from '@/lib/normalize';
import * as lib from '@/lib/library';
import { originsFor } from '@/lib/library';
import type { Message, TabState, TabView } from '@/lib/messages';
import { lookupCover, RateLimited } from '@/lib/covers';

const TRACKER_JS = '/content-scripts/tracker.js';
const tabKey = (id: number) => `tab:${id}`;
const scriptId = (domain: string) => `tracker-${domain}`;

// Per-tab state lives in session storage so it survives the service worker being stopped.
async function getTabState(tabId: number): Promise<TabState | undefined> {
  const k = tabKey(tabId);
  return (await browser.storage.session.get(k))[k] as TabState | undefined;
}
async function setTabState(tabId: number, state: TabState) {
  await browser.storage.session.set({ [tabKey(tabId)]: state });
  await paintBadge(tabId, state);
}

async function paintBadge(tabId: number, state: TabState) {
  const badge = {
    saved: { text: '✓', color: '#16a34a', title: `Saved: ${state.detection?.seriesTitle} · ${state.detection?.chapterLabel}` },
    ask: { text: '?', color: '#d97706', title: 'Looks like a chapter. Open Tankobon to save it.' },
    watching: { text: '…', color: '#2563eb', title: 'Tankobon will save this chapter once you read it.' },
    off: { text: '', color: '#000', title: 'Tankobon is paused on this site.' },
    none: { text: '', color: '#000', title: 'Tankobon' },
  }[state.status];
  try {
    await browser.action.setBadgeText({ tabId, text: badge.text });
    await browser.action.setBadgeBackgroundColor({ tabId, color: badge.color });
    await browser.action.setTitle({ tabId, title: badge.title });
  } catch {
    // tab closed
  }
}

function threshold(site: lib.SiteState) {
  // Sites the user confirmed or enhanced are known readers, so a URL-only match is enough.
  return site.confirmed || site.mode === 'enhanced' ? 2 : AUTO_SCORE;
}

async function save(tabId: number, d: Detection, forceSeriesId?: string) {
  const prev = await getTabState(tabId);
  if (prev?.status === 'saved' && prev.url === d.url && prev.seriesId && !forceSeriesId) return; // title-only change
  const { series, created } = await lib.recordRead(d, { forceSeriesId });
  await setTabState(tabId, { url: d.url, status: 'saved', detection: d, seriesId: series.id });
  if (created) void fetchCovers();
}

/** URL/title based detection for every tab (sites in "auto" mode). */
async function inspectTab(tab: Browser.tabs.Tab) {
  if (tab.id === undefined || !tab.url) return;
  const domain = domainOf(tab.url);
  if (!domain) return;
  const site = await lib.getSite(domain);
  const prev = await getTabState(tab.id);
  if (prev?.url === tab.url && prev.status === 'saved') return;

  if (site.mode === 'off') return setTabState(tab.id, { url: tab.url, status: 'off' });
  if (site.mode === 'enhanced') return; // the page tracker reports for these sites

  const d = detect({ url: tab.url, title: tab.title ?? '' });
  if (!d) return setTabState(tab.id, { url: tab.url, status: 'none' });
  if (d.score >= threshold(site)) return save(tab.id, d);
  if (d.score >= ASK_SCORE) return setTabState(tab.id, { url: tab.url, status: 'ask', detection: d });
  return setTabState(tab.id, { url: tab.url, status: 'none' });
}

// Titles often settle a moment after the URL changes (especially on single-page readers).
const pending = new Map<number, ReturnType<typeof setTimeout>>();
function scheduleInspect(tabId: number) {
  clearTimeout(pending.get(tabId));
  pending.set(
    tabId,
    setTimeout(async () => {
      pending.delete(tabId);
      const tab = await browser.tabs.get(tabId).catch(() => undefined); // tab may have closed
      if (!tab) return;
      try {
        await inspectTab(tab);
      } catch (e) {
        console.warn('[tankobon] could not check tab', tab.url, e);
      }
    }, 1500),
  );
}

// ---------- Cover art (opt-in) ----------

const COVER_GAP_MS = 2500; // AniList allows roughly 30 requests a minute
const COVER_RECHECK_MS = 30 * 864e5; // retry series that had no confident match after 30 days
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let coverRun: Promise<void> | undefined;

/** Needs a lookup: no cover yet (rechecked monthly), or a cover saved before genres were fetched. */
const needsLookup = (s: lib.Series) => (s.cover ? !s.cover.genres : !s.coverCheckedAt || Date.now() - s.coverCheckedAt > COVER_RECHECK_MS);

/** Look up missing covers (and genres) one at a time. Only series titles are sent, and only when covers are on. */
function fetchCovers(): Promise<void> {
  coverRun ??= (async () => {
    try {
      const todo = (await lib.listSeries()).filter(needsLookup);
      for (const s of todo) {
        if ((await lib.getSettings()).covers !== 'on') return; // turned off mid-way
        try {
          const found = await lookupCover(s.title);
          // Backfilling genres: keep the cover already found even if this search comes back empty.
          await lib.setCover(s.id, found ?? (s.cover ? { ...s.cover, genres: [] } : undefined));
        } catch (e) {
          if (e instanceof RateLimited) {
            await sleep(Math.min(e.retryAfterMs, 60_000));
            continue;
          }
          console.warn('[tankobon] cover lookup failed; will retry later', e);
          return; // offline or AniList down: try again on the next trigger
        }
        await sleep(COVER_GAP_MS);
      }
    } finally {
      coverRun = undefined;
    }
  })();
  return coverRun;
}

async function registerTracker(domain: string) {
  const existing = await browser.scripting.getRegisteredContentScripts({ ids: [scriptId(domain)] });
  if (existing.length) return;
  await browser.scripting.registerContentScripts([
    { id: scriptId(domain), matches: originsFor(domain), js: [TRACKER_JS], runAt: 'document_idle', persistAcrossSessions: true },
  ]);
}

async function unregisterTracker(domain: string) {
  try {
    await browser.scripting.unregisterContentScripts({ ids: [scriptId(domain)] });
  } catch {
    // was not registered
  }
}

/** Re-register trackers on startup (Firefox does not persist them) and drop ones whose permission was revoked. */
async function syncTrackers() {
  const sites = await lib.getSites();
  for (const [domain, s] of Object.entries(sites)) {
    if (s.mode !== 'enhanced') continue;
    const granted = await browser.permissions.contains({ origins: originsFor(domain) });
    if (granted) await registerTracker(domain).catch(() => undefined);
    else await lib.setSite(domain, { mode: 'auto' });
  }
}

async function handle(msg: Message, sender: Browser.runtime.MessageSender): Promise<unknown> {
  switch (msg.type) {
    case 'getTab': {
      const tab = await getTabState(msg.tabId);
      const t = await browser.tabs.get(msg.tabId).catch(() => undefined);
      const domain = t?.url ? domainOf(t.url) : undefined;
      const view: TabView = {
        tab,
        domain,
        site: domain ? await lib.getSite(domain) : undefined,
        series: tab?.seriesId ? await lib.getSeries(tab.seriesId) : undefined,
      };
      return view;
    }
    case 'confirm': {
      const tab = await getTabState(msg.tabId);
      if (!tab?.detection) return false;
      await lib.setSite(tab.detection.domain, { confirmed: true });
      await save(msg.tabId, tab.detection);
      return true;
    }
    case 'fix': {
      const tab = await getTabState(msg.tabId);
      const t = await browser.tabs.get(msg.tabId);
      if (!t.url) return false;
      const base = tab?.detection ?? detect({ url: t.url, title: t.title ?? '' });
      if (tab?.status === 'saved' && tab.seriesId) await lib.removeRead(tab.seriesId, t.url);
      const d: Detection = {
        domain: domainOf(t.url),
        url: t.url,
        score: 10,
        seriesSlug: base?.seriesSlug,
        seriesUrl: base?.seriesUrl,
        seriesTitle: msg.seriesTitle.trim(),
        seriesKey: normalizeTitle(msg.seriesTitle),
        chapter: msg.chapter,
        chapterLabel: base && base.chapter === msg.chapter ? base.chapterLabel : `Chapter ${msg.chapter}`,
      };
      await lib.setSite(d.domain, { confirmed: true });
      await save(msg.tabId, d, msg.seriesId ?? (await lib.findMatch(d))?.id ?? undefined);
      return true;
    }
    case 'setMode': {
      await lib.setSite(msg.domain, { mode: msg.mode, ...(msg.mode === 'enhanced' ? { confirmed: true } : {}) });
      if (msg.mode === 'enhanced') {
        await registerTracker(msg.domain);
        if (msg.tabId !== undefined) {
          await browser.scripting.executeScript({ target: { tabId: msg.tabId }, files: [TRACKER_JS] }).catch(() => undefined);
        }
      } else {
        await unregisterTracker(msg.domain);
        if (msg.tabId !== undefined) {
          await browser.storage.session.remove(tabKey(msg.tabId));
          scheduleInspect(msg.tabId);
        }
      }
      return true;
    }
    case 'pageSeen':
    case 'pageRead': {
      const tabId = sender.tab?.id;
      if (tabId === undefined) return false;
      const site = await lib.getSite(domainOf(msg.page.url));
      if (site.mode !== 'enhanced') return false;
      const d = detect(msg.page, msg.hints);
      if (!d || d.score < threshold(site)) return setTabState(tabId, { url: msg.page.url, status: 'none' });
      if (msg.type === 'pageSeen') {
        const prev = await getTabState(tabId);
        if (prev?.url === d.url && prev.status === 'saved') return true;
        return setTabState(tabId, { url: d.url, status: 'watching', detection: d });
      }
      return save(tabId, d);
    }
    case 'updateSeries': {
      const s = await lib.updateSeries(msg.id, msg.patch);
      if (msg.patch.title) void fetchCovers();
      return s;
    }
    case 'setSettings': {
      const next = await lib.setSettings(msg.patch);
      if (next.covers === 'on') void fetchCovers();
      return next;
    }
    case 'fetchCovers':
      if ((await lib.getSettings()).covers === 'on') void fetchCovers();
      return true;
    case 'deleteSeries':
      return lib.deleteSeries(msg.id);
    case 'export':
      return lib.exportAll();
    case 'import':
      return lib.importAll(msg.data);
  }
}

export default defineBackground(() => {
  browser.tabs.onUpdated.addListener((tabId, info) => {
    if (info.url || info.title || info.status === 'complete') scheduleInspect(tabId);
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    void browser.storage.session.remove(tabKey(tabId));
  });
  browser.runtime.onMessage.addListener((msg: Message, sender, sendResponse) => {
    handle(msg, sender).then(sendResponse, (e) => sendResponse({ error: String(e) }));
    return true; // keep the channel open for the async reply
  });
  browser.runtime.onStartup.addListener(() => void syncTrackers());
  browser.runtime.onInstalled.addListener(() => void syncTrackers());
  browser.permissions.onRemoved?.addListener(() => void syncTrackers());
});
