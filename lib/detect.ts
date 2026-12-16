import { normalizeTitle, similarity, slugToTitle } from './normalize';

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

const NUM = String.raw`(\d{1,5}(?:\.\d{1,2})?)(?:[a-z](?![a-z]))?`;
const TITLE_CHAPTER = new RegExp(
  [
    // "Chapter 12", "Ch. 12.5", "Ep 3", "Season 2 Ep. 5", plus fr/es/pt/it/de/tr/vi/id words
    String.raw`(?:\bseason\s*\d+\s*)?\b(?:chapter|chapitre|cap[ií]tulo|capitolo|kapitel|b[öo]l[üu]m|chương|chuong|bab|chap\.?|ch\.?|episode|epis[óo]dio|eps?\.?)\s*(?:[-:]\s*)?#?\s*${NUM}`,
    String.raw`第\s*${NUM}\s*[话話章回]`, // 第12话 / 第26.2話 (zh/ja)
    String.raw`(?:제\s*)?(?<![\d.])${NUM}\s*화`, // 제157화 (ko)
    String.raw`\[#${NUM}\]`, // "[#190] Title" (MANGA Plus)
    String.raw`(?:^|\s[-|–—:]\s*)#\s*${NUM}(?![\w])`, // "Title - # 1"
  ].join('|'),
  'i',
);

const URL_PATH_CHAPTER =
  /(?:^|[/_\-.])(?:chapters?|chap|ch|episodes?|ep)[/_\-.]?(\d{1,5})(?:[.\-_](\d{1,2})(?!\d))?(?!\d)/i;
/** "/c001/", "/c126/1.html" (Mangafox, MangaHome, MangaKatana style) */
const URL_C_SEGMENT = /\/c(\d{1,5})(?:\.(\d{1,2}))?(?=\/|\.html?$|$)/i;
/** "/di272hua" = 第272话 in pinyin */
const URL_PINYIN = /(?:^|[/_-])di[-_]?(\d{1,5})[-_]?(?:hua|hui|zhang)(?=$|[/_.-])/i;
/** Reader URLs whose chapter id is opaque: "/chapter/nxnmjx", "/read/51236", "/c/9kGei", "/viewer/1031285" */
const READER_PATH = /\/(?:chapters?|chapter-detail|read|reader|viewer|episodes?|c|ch)\/[^/]+/i;

const URL_QUERY_CHAPTER = /[?&](?:chapter|chapter_no|ch|episode_no|episode|ep)=(\d{1,5}(?:\.\d{1,2})?)(?:&|$)/i;

const TITLE_SEPARATORS = /\s+[-|–—•·»:⋆★☆~]\s+|\s*\|\s*/;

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

function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function segmentHasChapter(seg: string): boolean {
  const p = `/${seg.toLowerCase()}`;
  return URL_PATH_CHAPTER.test(p) || URL_C_SEGMENT.test(p) || URL_PINYIN.test(p);
}

function chapterFromUrl(url: URL): number | undefined {
  const path = safeDecode(url.pathname).toLowerCase();
  for (const re of [URL_PATH_CHAPTER, URL_C_SEGMENT, URL_PINYIN]) {
    const m = re.exec(path);
    if (m) return Number(m[2] ? `${m[1]}.${m[2]}` : m[1]);
  }
  const q = URL_QUERY_CHAPTER.exec(url.search);
  if (q) return Number(q[1]);
  return undefined;
}

/** A bare number ending the path ("/one-night-morning/128", "Read1_One_Piece_1201"): weak evidence only. */
function weakNumberFromUrl(url: URL): number | undefined {
  const last = safeDecode(url.pathname).replace(/\/+$/, '').split('/').pop() ?? '';
  const m = /(?:^|[-_])(\d{1,4})(?:\.html?)?$/.exec(last);
  return m ? Number(m[1]) : undefined;
}

function chapterFromText(text: string): { n: number; label: string; index: number; length: number } | undefined {
  const m = TITLE_CHAPTER.exec(text);
  if (!m) return undefined;
  const n = Number(m.slice(1).find((g) => g !== undefined));
  const lead = /^\s*[-|–—:]\s*/.exec(m[0])?.[0].length ?? 0; // "- # 1" match includes the separator
  return { n, label: m[0].slice(lead).trim(), index: m.index + lead, length: m[0].length - lead };
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Find a slug's words in the tab title to recover real casing/punctuation ("kodomo x otona" -> "Kodomo x Otona"). */
function slugInTitle(slugTitle: string, title: string): string | undefined {
  const words = slugTitle.split(/\s+/).filter(Boolean);
  if (words.length === 0) return undefined;
  const m = new RegExp(words.map(escapeRe).join(String.raw`[\W_]*`), 'i').exec(title);
  return m?.[0].trim();
}

/** Strip reader-site boilerplate from a title fragment. */
export function cleanSeriesTitle(raw: string): string {
  const t = raw
    .replace(/^\s*read\s+(?:(?:manga|manhwa|manhua|webtoon)\s+(?=\S))?/i, '') // "Read Manga X" but keep "Manga de Wakaru"
    .replace(/^\s*(?:manga|manhwa|manhua|webtoon)\s*:\s*/i, '') // "Manga: The Wizard's Notes"
    .replace(/\s+(?:manga|manhwa|manhua|webtoon|comic)?\s*(?:online)?\s*(?:for\s+)?free\b.*$/i, '')
    .replace(/\s+(?:en\s+)?(?:español|espanol|vf|vostfr|english|eng|indonesia|raw|online)\s*$/i, '')
    .replace(/\s+(?:manga|manhwa|manhua|webtoon)\s*$/i, '') // "Read X Manga Chapter 5"
    .replace(/\s*[-|–—:,]+\s*$/, '')
    .replace(/^\s*[-|–—:,]+\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  const trimmed = trimBrackets(t);
  // Nothing but boilerplate left ("RAW", "Read Manga") is not a title
  return trimmed.replace(/\b(?:raw|read|manga|manhwa|manhua|online|free|english|scans?)\b/gi, '').replace(/[^\p{L}\p{N}]+/gu, '') ? trimmed : '';
}

const PAIRS: Record<string, string> = { '(': ')', '[': ']', '【': '】', '（': '）', '「': '」', '『': '』' };

/** Drop brackets left dangling at either end ("Raw 【" -> "Raw") but keep balanced ones ("Ranker's Return (Remake)"). */
function trimBrackets(input: string): string {
  let t = input.trim();
  for (let changed = true; changed && t; ) {
    changed = false;
    const first = t[0]!;
    const last = t.at(-1)!;
    if (PAIRS[first] && !t.includes(PAIRS[first]!)) (t = t.slice(1).trim()), (changed = true);
    else if (Object.values(PAIRS).includes(last)) {
      const open = Object.keys(PAIRS).find((k) => PAIRS[k] === last)!;
      if (!t.includes(open)) (t = t.slice(0, -1).trim()), (changed = true);
    }
  }
  return t;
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
  if (!seg) return false; // non-Latin text (Japanese/Korean/Chinese titles) is not a site name
  const label = compact(domain.split('.').slice(-2, -1)[0] ?? domain);
  if (label && (seg.includes(label) || label.includes(seg) || seg.slice(0, 5) === label.slice(0, 5))) return true;
  return /(scans|scanlations?|comics|toons|mangas|webtoons?|translations?|fansubs?|dex)$/i.test(segment.trim());
}

function seriesFromTitle(title: string, domain: string): string | undefined {
  const segments = title.split(TITLE_SEPARATORS).map((s) => s.trim()).filter(Boolean);
  const chIdx = segments.findIndex((s) => TITLE_CHAPTER.test(s));
  if (chIdx === -1) {
    // The chapter marker itself spans a separator ("X Chapter - 1"): take what precedes it
    const whole = chapterFromText(title);
    return (whole && cleanSeriesTitle(title.slice(0, whole.index))) || undefined;
  }

  const chSeg = segments[chIdx]!;
  const ch = chapterFromText(chSeg)!;
  const before = cleanSeriesTitle(chSeg.slice(0, ch.index).replace(/(?:\bseason\s*\d+|\d+\s*부|第\s*\d+\s*季)\s*$/i, ''));
  if (before) {
    // "One Night – Morning Chapter 128": the title itself contained a separator
    const lead = segments.slice(0, chIdx).filter((x) => !looksLikeSiteName(x, domain) && cleanSeriesTitle(x));
    const repeats = lead.some((x) => normalizeTitle(x).includes(normalizeTitle(before)) || /\d\s*$/.test(x));
    if (lead.length && lead.length === chIdx && !repeats) {
      const m = new RegExp(`${escapeRe(segments[0]!)}[\\s\\S]*?${escapeRe(chSeg.slice(0, ch.index).trimEnd())}`).exec(title);
      if (m) return cleanSeriesTitle(m[0]);
    }
    return before; // "Solo Leveling Chapter 120": series sits right before the chapter
  }
  const rest = chSeg.slice(ch.index + ch.length);
  // "[#190] MARRIAGETOXIN", "第174话-Series", "Chapter 79-Timid Palette" (but not "Chapter 57: Chapter Name")
  if (/^[[#]/.test(ch.label) || /^\s*[-–—|]/.test(rest)) {
    const after = cleanSeriesTitle(rest);
    if (after) return after;
  }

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
  const parts = safeDecode(url.pathname).split('/').filter(Boolean);
  let idx = parts.findIndex(segmentHasChapter);
  // "/series-slug/chapter/12": the number sits in its own segment (Asura, MangaDex-style readers)
  if (idx === -1) idx = parts.findIndex((p, i) => i + 1 < parts.length && URL_PATH_CHAPTER.test(`/${p.toLowerCase()}/${parts[i + 1]!.toLowerCase()}`));
  // "/one-night-morning/128": a bare number after the series slug
  if (idx === -1 && /^\d{1,4}(?:\.html?)?$/.test(parts.at(-1) ?? '')) idx = parts.length - 1;
  if (idx === -1) return undefined;

  const prefix = parts[idx]!.replace(/[-_.]?(?:chapters?|chap|ch|episodes?|ep)[-_.]?\d.*$/i, '').replace(/^(?:c\d+|di[-_]?\d+[-_]?(?:hua|hui|zhang)|\d+)(?:\.html?)?$/i, '');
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
  const weakChapter = urlChapter === undefined ? weakNumberFromUrl(url) : undefined;
  const titleChapter = chapterFromText(title);
  const hintChapter = hints.chapterText ? chapterFromText(hints.chapterText) : undefined;

  const chapter = hintChapter?.n ?? titleChapter?.n ?? urlChapter ?? weakChapter;
  if (chapter === undefined || Number.isNaN(chapter)) return undefined;

  const path = seriesFromPath(url);
  const hintSeries = hints.seriesTitle ? cleanSeriesTitle(hints.seriesTitle) : undefined;
  const titleSeries = seriesFromTitle(title, domain);
  const pathInTitle = path ? slugInTitle(path.title, title) : undefined;
  let seriesTitle = hintSeries || titleSeries || pathInTitle || path?.title;
  if (!seriesTitle) return undefined;

  // Sites like Asura host novels with the same names as their comics: keep them as separate series.
  const novel = NOVEL_PATH.test(url.pathname) || /novel/i.test(domain);
  if (novel && !/\bnovel\b/i.test(seriesTitle)) seriesTitle = `${seriesTitle} (Novel)`;
  const seriesSlug = path && (novel ? `novel:${path.slug}` : path.slug);

  const mangaSignal = MANGA_WORDS.test(domain) || MANGA_WORDS.test(url.pathname) || /(?:^|[.-])raws?/.test(domain); // rawkuma, raw1001, rawfree…
  const readerPath = READER_PATH.test(url.pathname);
  const urlNumber = urlChapter ?? weakChapter;
  let score = 0;
  if (urlChapter !== undefined) score += 2;
  if (titleChapter) score += 2;
  if (titleChapter && urlNumber !== undefined && urlNumber === titleChapter.n) score += 1; // URL and title agree
  else if (!titleChapter && urlChapter !== undefined && new RegExp(`(?<![\\d.])0*${urlChapter}(?![\\d.])`).test(title)) score += 1; // "Series 12 - Read Series 12"
  if (mangaSignal) score += 1;
  if (readerPath && urlChapter === undefined && titleChapter) score += 1; // opaque reader URL + chapter title
  if ((mangaSignal || readerPath) && path && (pathInTitle || (titleSeries && similarity(normalizeTitle(path.title), normalizeTitle(titleSeries)) >= 0.8))) score += 1; // URL slug matches the title
  if (hintSeries) score += 2;
  if (hints.readerLike) score += 1;
  // "Chapter 11 bankruptcy": prose after the number on a non-reading site
  if (titleChapter && !mangaSignal && !readerPath && hasTrailingProse(title, titleChapter)) score -= 2;
  // Only a bare trailing number in the URL: never enough to save on its own
  if (!titleChapter && !hintChapter && urlChapter === undefined) score = Math.min(score, 1);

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
