import type { Series, Status } from './library';

/**
 * A made-up library for the first-run preview. Titles and sites are invented
 * (sites use the reserved .example domain), and nothing here is ever saved.
 */
const SAMPLE: Array<{ title: string; site: string; chapter: number; hoursAgo: number; status: Status; rating?: number; genres: string[]; note?: string; weekly?: boolean }> = [
  { title: 'Moonlit Blade Academy', site: 'webtoon.example', chapter: 87, hoursAgo: 2, status: 'reading', rating: 5, genres: ['Action', 'Fantasy'], note: 'Season 2 starts at chapter 80.' },
  { title: 'The Last Lighthouse Keeper', site: 'reader.example', chapter: 142, hoursAgo: 20, status: 'reading', rating: 4, genres: ['Drama', 'Mystery'] },
  { title: 'Paper Crane Detective', site: 'comics.example', chapter: 36, hoursAgo: 0, status: 'reading', genres: ['Mystery', 'Comedy'], weekly: true },
  { title: 'Starfall Courier', site: 'webtoon.example', chapter: 213, hoursAgo: 50, status: 'reading', rating: 4, genres: ['Adventure', 'Sci-Fi'] },
  { title: 'Hollow Mountain Kitchen', site: 'reader.example', chapter: 58, hoursAgo: 75, status: 'reading', genres: ['Slice of Life', 'Comedy'] },
  { title: 'Second-Rank Sorcerer', site: 'comics.example', chapter: 301, hoursAgo: 20 * 24, status: 'reading', rating: 3, genres: ['Fantasy', 'Action'] },
  { title: 'Tidebound', site: 'webtoon.example', chapter: 12, hoursAgo: 6 * 24, status: 'plan', genres: ['Adventure', 'Romance'] },
  { title: 'Clockwork Orchard', site: 'reader.example', chapter: 120, hoursAgo: 40 * 24, status: 'completed', rating: 5, genres: ['Drama', 'Fantasy'] },
  { title: 'Neon Alley Strikers', site: 'comics.example', chapter: 44, hoursAgo: 70 * 24, status: 'dropped', rating: 2, genres: ['Sports', 'Action'] },
];

const H = 3600e3;
const DAY = 24 * H;

export function sampleLibrary(now = Date.now()): Series[] {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  return SAMPLE.map((x, n) => {
    const slug = x.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const url = (c: number) => `https://${x.site}/series/${slug}/chapter-${c}`;
    const reads: Series['reads'] = [];
    if (x.weekly) {
      // Read on this weekday every week, a little earlier than now: shows the "usually read today" reminder.
      const last = new Date(now - 7 * DAY);
      last.setHours(20, 30, 0, 0);
      for (let w = 0; w < 8; w++) reads.push({ chapter: x.chapter - w, label: `Chapter ${x.chapter - w}`, domain: x.site, url: url(x.chapter - w), at: last.getTime() - w * 7 * DAY });
    } else {
      let t = now - x.hoursAgo * H - n * 60e3;
      let left = 1 + Math.floor(rnd() * 4);
      const count = x.status === 'reading' ? 18 + Math.floor(rnd() * 20) : 12;
      for (let i = 0, c = x.chapter; i < count && c > 0; i++, c--) {
        reads.push({ chapter: c, label: `Chapter ${c}`, domain: x.site, url: url(c), at: t });
        if (--left > 0) t -= (8 + rnd() * 12) * 60e3;
        else {
          left = 1 + Math.floor(rnd() * 5);
          const d = new Date(t - (1 + Math.floor(rnd() * 4)) * DAY);
          d.setHours([19, 20, 21, 22, 8, 13][Math.floor(rnd() * 6)]!, Math.floor(rnd() * 60));
          t = d.getTime();
        }
      }
    }
    const last = reads[0]!;
    const s: Series = {
      id: `sample-${n}`,
      title: x.title,
      keys: [x.title.toLowerCase()],
      status: x.status,
      lastChapter: last.chapter,
      lastLabel: last.label,
      lastUrl: last.url,
      lastReadAt: last.at,
      createdAt: reads[reads.length - 1]!.at,
      sites: { [x.site]: { lastChapter: last.chapter, lastLabel: last.label, lastUrl: last.url, lastReadAt: last.at } },
      reads,
      // Genres only (no image): covers stay drawn in the preview.
      cover: { url: '', source: 'anilist', sourceId: 0, genres: x.genres },
    };
    if (x.rating) s.rating = x.rating;
    if (x.note) s.note = x.note;
    if (x.status === 'completed') s.completedAt = last.at;
    return s;
  });
}
