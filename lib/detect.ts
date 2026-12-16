import { normalizeTitle, slugToTitle } from './normalize';

export interface PageInfo {
  url: string;
  title: string;
}

/** Extra signals read from the page DOM by the tracker content script (enhanced sites only). */
export interface DomHints {
  seriesTitle?: string;
  seriesUrl?: string;
  chapterText?: string;
  /** True when the page has a long image strip / reader container. */
  readerLike?: boolean;
}

export interface Detection {
  seriesTitle: string;
  seriesKey: string;
  chapter: number;
  chapterLabel: string;
  domain: string;
  /** Series slug from the URL, used to remember "this path on this site = this series". */
  seriesSlug?: string;
  seriesUrl?: string;
  url: string;
  score: number;
}

/** Sites where "chapter N" in a URL/title is discussion, wiki or metadata, not reading. */
const BLOCKED_HOSTS = [
  'google.', 'bing.com', 'duckduckgo.com', 'search.brave.com', 'yahoo.com',
  'youtube.com', 'reddit.com', 'x.com', 'twitter.com', 'facebook.com', 'instagram.com',
  'tiktok.com', 'discord.com', 'github.com', 'gitlab.com', 'stackoverflow.com',
  'stackexchange.com', 'wikipedia.org', 'fandom.com', 'myanimelist.net', 'anilist.co',
  'mangaupdates.com', 'kitsu.app', 'kitsu.io', 'amazon.', 'goodreads.com',
  'novelupdates.com', 'chatgpt.com', 'claude.ai', 'mail.google.com',
];

const NOVEL_PATH = /(^|\/)(novels?|light-novels?|web-novels?)(\/|$)/i;

const MANGA_WORDS = /manga|manhwa|manhua|comic|toon|scan|webtoon|reader/i;

/** Words that are never a series name on their own. */
const GENERIC_SEGMENTS = new Set([
  'manga', 'manhwa', 'manhua', 'comic', 'comics', 'series', 'title', 'titles', 'read',
  'reader', 'webtoon', 'webtoons', 'chapter', 'chapters', 'viewer', 'en', 'eng', 'raw',
  'online', 'book', 'books', 'season', 'work', 'works', 'g', 'c', 'm', 's',
]);

const TITLE_CHAPTER =
  /(?:\bseason\s*\d+\s*)?(?:\b(?:chapter|chap\.?|ch\.?|episode|ep\.?)\s*#?\s*(\d{1,5}(?:\.\d{1,2})?)|第\s*(\d{1,5})\s*[话話章回])/i;

const URL_PATH_CHAPTER =
  /(?:^|[/_\-.])(?:chapters?|chap|ch|episodes?|ep)[/_\-.]?(\d{1,5})(?:[.\-_](\d{1,2})(?!\d))?(?!\d)/i;

const URL_QUERY_CHAPTER = /[?&](?:chapter|chapter_no|ch|episode_no|episode|ep)=(\d{1,5}(?:\.\d{1,2})?)(?:&|$)/i;

const TITLE_SEPARATORS = /\s+[-|–—•·»:]\s+|\s*\|\s*/;

export function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^(www\d?|m)\./, '');
  } catch {
    return '';
  }
}

export function isBlockedHost(domain: string): boolean {
  return BLOCKED_HOSTS.some((h) => (h.endsWith('.') ? domain.startsWith(h) || domain.includes(`.${h}`) : domain === h || domain.endsWith(`.${h}`)));
}

function formatChapter(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

function chapterFromUrl(url: URL): number | undefined {
  const path = decodeURIComponent(url.pathname).toLowerCase();
  const m = URL_PATH_CHAPTER.exec(path);
  if (m) return Number(m[2] ? `${m[1]}.${m[2]}` : m[1]);
  const q = URL_QUERY_CHAPTER.exec(url.search);
  if (q) return Number(q[1]);
  return undefined;
}

function chapterFromText(text: string): { n: number; label: string; index: number; length: number } | undefined {
  const m = TITLE_CHAPTER.exec(text);
  if (!m) return undefined;
  const n = Number(m[1] ?? m[2]);
  return { n, label: m[0].trim(), index: m.index, length: m[0].length };
}

/** Strip reader-site boilerplate from a title fragment. */
export function cleanSeriesTitle(raw: string): string {
  return raw
    .replace(/^\s*read\s+/i, '')
    .replace(/\s+(?:manga|manhwa|manhua|webtoon|comic)?\s*(?:online)?\s*(?:for\s+)?free\b.*$/i, '')
    .replace(/\s+(?:raw|english|eng|online)\s*$/i, '')
    .replace(/\s*[-|–—:,]+\s*$/, '')
    .replace(/^\s*[-|–—:,]+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const BOILERPLATE = /\b(?:online|free|for|read|english|eng|raw|hd|new|latest|manga|manhwa|manhua|webtoon|comic|scans?|translated)\b/gi;

/** True when real words follow the chapter number in the same title segment (news, discussion threads). */
function hasTrailingProse(title: string, ch: { index: number; length: number }): boolean {
  const rest = title.slice(ch.index + ch.length);
  const segmentRest = rest.split(TITLE_SEPARATORS)[0] ?? '';
  if (/^\s*[:.]/.test(segmentRest)) return false; // "Chapter 120: Arise" is a chapter name
  return segmentRest.replace(BOILERPLATE, '').replace(/[^\p{L}\p{N}]+/gu, '').length > 0;
}

function compact(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function looksLikeSiteName(segment: string, domain: string): boolean {
  const seg = compact(segment);
  if (!seg) return true;
  const label = compact(domain.split('.').slice(-2, -1)[0] ?? domain);
  if (label && (seg.includes(label) || label.includes(seg) || seg.slice(0, 5) === label.slice(0, 5))) return true;
  return /(scans|scanlations?|comics|toons|mangas|webtoons?|translations?|fansubs?|dex)$/i.test(segment.trim());
}

function seriesFromTitle(title: string, domain: string): string | undefined {
  const segments = title.split(TITLE_SEPARATORS).map((s) => s.trim()).filter(Boolean);
  const chIdx = segments.findIndex((s) => TITLE_CHAPTER.test(s));
  if (chIdx === -1) return undefined;

  const chSeg = segments[chIdx]!;
  const ch = chapterFromText(chSeg)!;
  const before = cleanSeriesTitle(chSeg.slice(0, ch.index).replace(/\bseason\s*\d+\s*$/i, ''));
  if (before) return before; // "Solo Leveling Chapter 120": series sits right before the chapter

  const others = segments.filter((_, i) => i !== chIdx);
  const notSite = others.filter((s) => !looksLikeSiteName(s, domain));
  const pick = notSite[0] ?? (others.length > 1 ? others[0] : undefined);
  const cleaned = pick ? cleanSeriesTitle(pick) : '';
  return cleaned || undefined;
}

function cleanSlug(seg: string): string {
  return seg
    .replace(/\.(html?|php)$/i, '')
    .replace(/^\d+[-_]/, '') // "12345-solo-leveling"
    .replace(/[-_](?=[0-9a-f]*\d)[0-9a-f]{6,}$/i, '') // "solo-leveling-fd8ce62d"
    .replace(/[-_]\d+$/, '');
}

function seriesFromPath(url: URL): { slug: string; title: string } | undefined {
  const parts = decodeURIComponent(url.pathname).split('/').filter(Boolean);
  let idx = parts.findIndex((p) => URL_PATH_CHAPTER.test(`/${p.toLowerCase()}`));
  // "/series-slug/chapter/12": the number sits in its own segment (Asura, MangaDex-style readers)
  if (idx === -1) idx = parts.findIndex((p, i) => i + 1 < parts.length && URL_PATH_CHAPTER.test(`/${p.toLowerCase()}/${parts[i + 1]!.toLowerCase()}`));
  if (idx === -1) return undefined;

  const prefix = parts[idx]!.replace(/[-_.]?(?:chapters?|chap|ch|episodes?|ep)[-_.]?\d.*$/i, '');
  const candidates = [prefix, ...parts.slice(0, idx).reverse()];
  for (const c of candidates) {
    const slug = cleanSlug(c ?? '');
    if (slug.length < 2 || GENERIC_SEGMENTS.has(slug.toLowerCase())) continue;
    if (/^[a-z]{0,6}[-_]?\d+$/i.test(slug)) continue; // "manga-ab12345" style ids
    if (/^season[-_]?\d+$/i.test(slug)) continue;
    return { slug: slug.toLowerCase(), title: slugToTitle(slug) };
  }
  return undefined;
}

/**
 * Work out whether a page is a chapter page and, if so, which series and chapter.
 * Returns undefined when nothing chapter-like was found. `score` says how sure we are:
 * >= 4 is recorded automatically, 3 asks the user (unless the site is already confirmed).
 */
export function detect(page: PageInfo, hints: DomHints = {}): Detection | undefined {
  let url: URL;
  try {
    url = new URL(page.url);
  } catch {
    return undefined;
  }
  if (!/^https?:$/.test(url.protocol)) return undefined;
  const domain = domainOf(page.url);
  if (!domain || isBlockedHost(domain)) return undefined;

  const title = (page.title ?? '').trim();
  const urlChapter = chapterFromUrl(url);
  const titleChapter = chapterFromText(title);
  const hintChapter = hints.chapterText ? chapterFromText(hints.chapterText) : undefined;

  const chapter = hintChapter?.n ?? titleChapter?.n ?? urlChapter;
  if (chapter === undefined || Number.isNaN(chapter)) return undefined;

  const path = seriesFromPath(url);
  const hintSeries = hints.seriesTitle ? cleanSeriesTitle(hints.seriesTitle) : undefined;
  let seriesTitle = hintSeries || seriesFromTitle(title, domain) || path?.title;
  if (!seriesTitle) return undefined;

  // Sites like Asura host novels with the same names as their comics: keep them as separate series.
  const novel = NOVEL_PATH.test(url.pathname) || /novel/i.test(domain);
  if (novel && !/\bnovel\b/i.test(seriesTitle)) seriesTitle = `${seriesTitle} (Novel)`;
  const seriesSlug = path && (novel ? `novel:${path.slug}` : path.slug);

  let score = 0;
  if (urlChapter !== undefined) score += 2;
  if (titleChapter) score += 2;
  if (urlChapter !== undefined && titleChapter && urlChapter === titleChapter.n) score += 1;
  if (MANGA_WORDS.test(domain) || MANGA_WORDS.test(url.pathname)) score += 1;
  if (hintSeries) score += 2;
  if (hints.readerLike) score += 1;
  if (titleChapter && hasTrailingProse(title, titleChapter)) score -= 2; // "Chapter 11 bankruptcy"

  const label = hintChapter?.label ?? titleChapter?.label ?? `Chapter ${formatChapter(chapter)}`;

  return {
    seriesTitle,
    seriesKey: normalizeTitle(seriesTitle),
    chapter,
    chapterLabel: label.replace(/\s+/g, ' '),
    domain,
    seriesSlug,
    seriesUrl: hints.seriesUrl,
    url: page.url,
    score,
  };
}

export const AUTO_SCORE = 4;
export const ASK_SCORE = 3;
