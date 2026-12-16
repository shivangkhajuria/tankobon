import { browser } from 'wxt/browser';
import type { Cover } from './covers';
import type { Detection } from './detect';
import { normalizeTitle, similarity } from './normalize';

export type Status = 'reading' | 'completed' | 'dropped' | 'plan';
export type SiteMode = 'auto' | 'enhanced' | 'off';

export interface Read {
  chapter: number;
  label: string;
  domain: string;
  url: string;
  at: number;
}

export interface SiteProgress {
  lastChapter: number;
  lastLabel: string;
  lastUrl: string;
  lastReadAt: number;
  seriesUrl?: string;
}

export interface Series {
  id: string;
  title: string;
  /** Normalized titles this series is known by (first = canonical). */
  keys: string[];
  status: Status;
  lastChapter: number;
  lastLabel: string;
  lastUrl: string;
  lastReadAt: number;
  createdAt: number;
  sites: Record<string, SiteProgress>;
  reads: Read[];
  /** Cover art from AniList (optional, opt-in). */
  cover?: Cover;
  /** When a cover lookup last ran, found or not, so it isn't repeated every time. */
  coverCheckedAt?: number;
  /** Your rating, 1–5 stars. */
  rating?: number;
  /** A short private note. */
  note?: string;
  /** When the status last became Completed. */
  completedAt?: number;
}

export type SeriesPatch = Partial<Pick<Series, 'title' | 'status' | 'rating' | 'note'>>;
export const NOTE_MAX = 1000;

export interface Index {
  /** normalized title -> series id */
  byKey: Record<string, string>;
  /** "domain|slug" -> series id */
  bySlug: Record<string, string>;
}

export interface SiteState {
  mode: SiteMode;
  /** User confirmed this site is a reader, so medium-confidence pages are recorded. */
  confirmed?: boolean;
}

export const FUZZY_THRESHOLD = 0.88;

/** Host permission patterns for a site (covers www. and other subdomains). */
export const originsFor = (domain: string) => [`*://${domain}/*`, `*://*.${domain}/*`];
const SERIES_PREFIX = 's:';
const INDEX_KEY = 'index';
const SITES_KEY = 'sites';
const SETTINGS_KEY = 'settings';

export type HomeSection = 'quickLinks' | 'goal' | 'rhythm' | 'shelf' | 'recent' | 'dust' | 'added';

export interface Settings {
  /** Real cover art via AniList: 'ask' until the user decides. */
  covers: 'ask' | 'on' | 'off';
  // New tab dashboard preferences
  theme: 'auto' | 'light' | 'dark' | 'ink';
  accent: 'hanko' | 'indigo' | 'teal' | 'forest' | 'amber' | 'sakura';
  clock: 'auto' | '12' | '24' | 'off';
  /** Shown in the greeting ("Good evening, Name"). */
  name: string;
  density: 'comfortable' | 'compact';
  /** Blurred cover of the last-read series behind the header. */
  backdrop: boolean;
  sections: Record<HomeSection, boolean>;
  libraryView: 'grid' | 'board';
  librarySort: 'recent' | 'title' | 'chapters' | 'added' | 'rating';
  /** Chapter target per period; 0 = no goal. */
  goal: { period: 'week' | 'month' | 'year'; target: number };
}
export const DEFAULT_SETTINGS: Settings = {
  covers: 'ask',
  theme: 'auto',
  accent: 'hanko',
  clock: 'auto',
  name: '',
  density: 'comfortable',
  backdrop: true,
  sections: { quickLinks: true, goal: true, rhythm: true, shelf: true, recent: true, dust: true, added: true },
  libraryView: 'grid',
  librarySort: 'recent',
  goal: { period: 'year', target: 0 },
};

const store = () => browser.storage.local;

// All writes go through one queue so concurrent tab events can't clobber each other.
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

async function getIndex(): Promise<Index> {
  const { [INDEX_KEY]: idx } = await store().get(INDEX_KEY);
  return (idx as Index) ?? { byKey: {}, bySlug: {} };
}

export async function getSeries(id: string): Promise<Series | undefined> {
  const key = SERIES_PREFIX + id;
  const { [key]: s } = await store().get(key);
  return s as Series | undefined;
}

export async function listSeries(): Promise<Series[]> {
  const all = await store().get(null);
  return Object.entries(all)
    .filter(([k]) => k.startsWith(SERIES_PREFIX))
    .map(([, v]) => v as Series)
    .sort((a, b) => b.lastReadAt - a.lastReadAt);
}

export async function getSites(): Promise<Record<string, SiteState>> {
  const { [SITES_KEY]: sites } = await store().get(SITES_KEY);
  return (sites as Record<string, SiteState>) ?? {};
}

export async function getSite(domain: string): Promise<SiteState> {
  return (await getSites())[domain] ?? { mode: 'auto' };
}

export async function getSettings(): Promise<Settings> {
  const { [SETTINGS_KEY]: v } = await store().get(SETTINGS_KEY);
  const saved = (v ?? {}) as Partial<Settings>;
  return { ...DEFAULT_SETTINGS, ...saved, sections: { ...DEFAULT_SETTINGS.sections, ...saved.sections }, goal: { ...DEFAULT_SETTINGS.goal, ...saved.goal } };
}

export function setSettings(patch: Partial<Settings>): Promise<Settings> {
  return serial(async () => {
    const next = { ...(await getSettings()), ...patch };
    await store().set({ [SETTINGS_KEY]: next });
    return next;
  });
}

/** Save a cover lookup result (undefined = looked, nothing confident found). */
export function setCover(id: string, cover: Cover | undefined, at = Date.now()): Promise<void> {
  return serial(async () => {
    const s = await getSeries(id);
    if (!s) return;
    s.cover = cover;
    s.coverCheckedAt = at;
    await store().set({ [SERIES_PREFIX + s.id]: s });
  });
}

export function setSite(domain: string, patch: Partial<SiteState>): Promise<SiteState> {
  return serial(async () => {
    const sites = await getSites();
    const next = { ...(sites[domain] ?? { mode: 'auto' as SiteMode }), ...patch };
    sites[domain] = next;
    await store().set({ [SITES_KEY]: sites });
    return next;
  });
}

function slugKey(domain: string, slug: string) {
  return `${domain}|${slug}`;
}

/** Find which existing series a detection belongs to: site slug, exact title, then fuzzy title. */
export async function findMatch(d: Pick<Detection, 'domain' | 'seriesSlug' | 'seriesKey'>, index?: Index): Promise<{ id: string; via: 'slug' | 'key' | 'fuzzy' } | undefined> {
  const idx = index ?? (await getIndex());
  if (d.seriesSlug) {
    const id = idx.bySlug[slugKey(d.domain, d.seriesSlug)];
    if (id) return { id, via: 'slug' };
  }
  const exact = idx.byKey[d.seriesKey];
  if (exact) return { id: exact, via: 'key' };

  let best: { id: string; score: number } | undefined;
  const isNovel = (k: string) => / novel$/.test(k);
  for (const [key, id] of Object.entries(idx.byKey)) {
    if (isNovel(key) !== isNovel(d.seriesKey)) continue; // never fuzzy-merge a comic with its novel
    const score = similarity(key, d.seriesKey);
    if (score >= FUZZY_THRESHOLD && (!best || score > best.score)) best = { id, score };
  }
  return best && { id: best.id, via: 'fuzzy' };
}

function newId(): string {
  return crypto.randomUUID();
}

function applyRead(s: Series, d: Detection, at: number) {
  const read: Read = { chapter: d.chapter, label: d.chapterLabel, domain: d.domain, url: d.url, at };
  // One entry per chapter per site; re-reading just refreshes it.
  s.reads = s.reads.filter((r) => !(r.chapter === d.chapter && r.domain === d.domain));
  s.reads.push(read);

  const site = s.sites[d.domain];
  if (!site || d.chapter >= site.lastChapter) {
    s.sites[d.domain] = {
      lastChapter: d.chapter,
      lastLabel: d.chapterLabel,
      lastUrl: d.url,
      lastReadAt: at,
      seriesUrl: d.seriesUrl ?? site?.seriesUrl,
    };
  } else {
    site.lastReadAt = at;
  }
  if (d.chapter >= s.lastChapter) {
    s.lastChapter = d.chapter;
    s.lastLabel = d.chapterLabel;
    s.lastUrl = d.url;
  }
  s.lastReadAt = at;
}

export interface RecordResult {
  series: Series;
  created: boolean;
  via?: 'slug' | 'key' | 'fuzzy' | 'forced';
}

/**
 * Save a chapter read. Matches it to an existing series (or `forceSeriesId`), creating one
 * if needed, and teaches the index this site's slug and title so the next match is exact.
 */
export function recordRead(d: Detection, opts: { forceSeriesId?: string; at?: number } = {}): Promise<RecordResult> {
  return serial(async () => {
    const at = opts.at ?? Date.now();
    const idx = await getIndex();
    const match = opts.forceSeriesId ? { id: opts.forceSeriesId, via: 'forced' as const } : await findMatch(d, idx);

    let series = match ? await getSeries(match.id) : undefined;
    const created = !series;
    if (!series) {
      series = {
        id: newId(),
        title: d.seriesTitle,
        keys: [d.seriesKey],
        status: 'reading',
        lastChapter: d.chapter,
        lastLabel: d.chapterLabel,
        lastUrl: d.url,
        lastReadAt: at,
        createdAt: at,
        sites: {},
        reads: [],
      };
    }
    applyRead(series, d, at);

    if (!series.keys.includes(d.seriesKey)) series.keys.push(d.seriesKey);
    if (!idx.byKey[d.seriesKey]) idx.byKey[d.seriesKey] = series.id;
    if (d.seriesSlug) idx.bySlug[slugKey(d.domain, d.seriesSlug)] = series.id;

    await store().set({ [SERIES_PREFIX + series.id]: series, [INDEX_KEY]: idx });
    return { series, created, via: created ? undefined : match?.via };
  });
}

/** Undo a single read (used by "Fix" before re-recording it under the right series/chapter). */
export function removeRead(seriesId: string, url: string): Promise<void> {
  return serial(async () => {
    const s = await getSeries(seriesId);
    if (!s) return;
    s.reads = s.reads.filter((r) => r.url !== url);
    if (s.reads.length === 0) {
      await deleteSeriesUnlocked(seriesId);
      return;
    }
    recomputeLatest(s);
    await store().set({ [SERIES_PREFIX + s.id]: s });
  });
}

function recomputeLatest(s: Series) {
  s.sites = {};
  const sorted = [...s.reads].sort((a, b) => a.at - b.at);
  s.lastChapter = -Infinity;
  for (const r of sorted) {
    const site = s.sites[r.domain];
    if (!site || r.chapter >= site.lastChapter) {
      s.sites[r.domain] = { lastChapter: r.chapter, lastLabel: r.label, lastUrl: r.url, lastReadAt: r.at, seriesUrl: site?.seriesUrl };
    } else site.lastReadAt = r.at;
    if (r.chapter >= s.lastChapter) {
      s.lastChapter = r.chapter;
      s.lastLabel = r.label;
      s.lastUrl = r.url;
    }
  }
  s.lastReadAt = sorted.at(-1)?.at ?? s.lastReadAt;
}

export function updateSeries(id: string, patch: SeriesPatch, at = Date.now()): Promise<Series | undefined> {
  return serial(async () => {
    const s = await getSeries(id);
    if (!s) return undefined;
    const idx = await getIndex();
    if (patch.title && patch.title !== s.title) {
      s.cover = undefined; // renamed: look the cover up again under the new title
      s.coverCheckedAt = undefined;
      const key = normalizeTitle(patch.title);
      s.title = patch.title;
      if (!s.keys.includes(key)) s.keys.unshift(key);
      idx.byKey[key] = s.id;
    }
    if (patch.status && patch.status !== s.status) {
      s.status = patch.status;
      if (patch.status === 'completed') s.completedAt = at;
    }
    if ('rating' in patch) {
      const r = Math.round(Number(patch.rating));
      if (r >= 1 && r <= 5) s.rating = r;
      else delete s.rating; // 0 or nothing clears it
    }
    if ('note' in patch) {
      const note = String(patch.note ?? '').trim().slice(0, NOTE_MAX);
      if (note) s.note = note;
      else delete s.note;
    }
    await store().set({ [SERIES_PREFIX + s.id]: s, [INDEX_KEY]: idx });
    return s;
  });
}

async function deleteSeriesUnlocked(id: string) {
  const idx = await getIndex();
  for (const [k, v] of Object.entries(idx.byKey)) if (v === id) delete idx.byKey[k];
  for (const [k, v] of Object.entries(idx.bySlug)) if (v === id) delete idx.bySlug[k];
  await store().remove(SERIES_PREFIX + id);
  await store().set({ [INDEX_KEY]: idx });
}

export function deleteSeries(id: string): Promise<void> {
  return serial(() => deleteSeriesUnlocked(id));
}

export interface ExportFile {
  app: 'tankobon';
  version: 1;
  exportedAt: string;
  series: Series[];
  index: Index;
  sites: Record<string, SiteState>;
  settings?: Settings;
}

export async function exportAll(): Promise<ExportFile> {
  return { app: 'tankobon', version: 1, exportedAt: new Date().toISOString(), series: await listSeries(), index: await getIndex(), sites: await getSites(), settings: await getSettings() };
}

/** Replace the library with an export file. */
export function importAll(data: ExportFile): Promise<number> {
  return serial(async () => {
    if (data?.app !== 'tankobon' || !Array.isArray(data.series)) throw new Error('Not a Tankobon export file');
    await store().clear();
    const entries: Record<string, unknown> = { [INDEX_KEY]: data.index ?? { byKey: {}, bySlug: {} }, [SITES_KEY]: data.sites ?? {}, ...(data.settings ? { [SETTINGS_KEY]: data.settings } : {}) };
    for (const s of data.series) entries[SERIES_PREFIX + s.id] = s;
    await store().set(entries);
    return data.series.length;
  });
}
