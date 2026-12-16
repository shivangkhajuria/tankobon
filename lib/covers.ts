import { normalizeTitle, similarity } from './normalize';

/** Cover art found for a series. Only the series title is ever sent to look it up. */
export interface Cover {
  url: string;
  color?: string;
  source: 'anilist';
  sourceId: number;
  sourceUrl?: string;
  /** AniList genres, fetched in the same request (e.g. "Action", "Fantasy"). */
  genres?: string[];
}

export interface AniListMedia {
  id: number;
  format: string | null;
  title: { romaji: string | null; english: string | null; native: string | null };
  synonyms: string[] | null;
  coverImage: { large: string | null; extraLarge: string | null; color: string | null } | null;
  siteUrl: string | null;
  genres?: string[] | null;
}

const ENDPOINT = 'https://graphql.anilist.co';
const QUERY = `query ($search: String) {
  Page(perPage: 6) {
    media(search: $search, type: MANGA, sort: SEARCH_MATCH, isAdult: false) {
      id format synonyms siteUrl genres
      title { romaji english native }
      coverImage { large extraLarge color }
    }
  }
}`;

/** How close a title must be to one of AniList's names to count as the same series. */
export const COVER_MATCH = 0.86;

/** "Solo Leveling (Novel)" -> search "Solo Leveling" for a novel. */
function splitNovel(title: string): { search: string; novel: boolean } {
  const novel = /\(novel\)\s*$/i.test(title);
  const search = title
    .replace(/\s*\(novel\)\s*$/i, '')
    .replace(/[‘’ʼ`´]/g, "'") // AniList's search finds nothing for "Reader’s" but works for "Reader's"
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .trim();
  return { search, novel };
}

/** Pick the AniList entry whose names best match the title; undefined unless it's a confident match. */
export function pickCover(title: string, results: AniListMedia[]): Cover | undefined {
  const { search, novel } = splitNovel(title);
  const key = normalizeTitle(search);
  let best: { m: AniListMedia; score: number } | undefined;
  for (const m of results) {
    if (!m.coverImage?.large && !m.coverImage?.extraLarge) continue;
    if ((m.format === 'NOVEL') !== novel) continue; // never put a novel cover on a comic, or the reverse
    const names = [m.title.english, m.title.romaji, m.title.native, ...(m.synonyms ?? [])].filter(Boolean) as string[];
    const score = Math.max(...names.map((n) => similarity(key, normalizeTitle(n))));
    if (score >= COVER_MATCH && (!best || score > best.score)) best = { m, score };
  }
  if (!best) return undefined;
  const c = best.m.coverImage!;
  return {
    url: (c.extraLarge ?? c.large)!,
    color: c.color ?? undefined,
    source: 'anilist',
    sourceId: best.m.id,
    sourceUrl: best.m.siteUrl ?? undefined,
    genres: (best.m.genres ?? []).filter((g) => typeof g === 'string').slice(0, 8),
  };
}

export class RateLimited extends Error {
  constructor(public retryAfterMs: number) {
    super('AniList rate limit');
  }
}

/** Look up a series' cover on AniList. Sends only the title. */
export async function lookupCover(title: string, fetchImpl: typeof fetch = fetch): Promise<Cover | undefined> {
  const res = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { search: splitNovel(title).search } }),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (res.status === 429) throw new RateLimited(Number(res.headers.get('Retry-After') ?? 60) * 1000);
  if (res.status === 404) return undefined; // AniList answers 404 when nothing matches
  if (!res.ok) throw new Error(`AniList ${res.status}`);
  const json = (await res.json()) as { data?: { Page?: { media?: AniListMedia[] } } };
  return pickCover(title, json.data?.Page?.media ?? []);
}
