import { describe, expect, it } from 'vitest';
import type { Series } from '@/lib/library';
import { allReads, byWeekday, finishedIn, genreBreakdown, goalProgress, longestBinge, periodBounds, perSite, rhythm, rhythmToday, weekdayOf } from '@/lib/stats';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const series = (title: string, times: number[], extra: Partial<Series> = {}): Series =>
  ({
    id: title,
    title,
    keys: [title.toLowerCase()],
    status: 'reading',
    lastChapter: times.length,
    lastLabel: `Chapter ${times.length}`,
    lastUrl: 'https://x.test/',
    lastReadAt: Math.max(...times),
    createdAt: Math.min(...times),
    sites: {},
    reads: times.map((t, i) => ({ chapter: i + 1, label: `Chapter ${i + 1}`, domain: i % 2 ? 'b.test' : 'a.test', url: 'https://x.test/', at: t })),
    ...extra,
  }) as Series;

const now = at(2026, 12, 16, 20); // a Wednesday

describe('reading rhythm', () => {
  it('finds the weekday a series is usually read on', () => {
    expect(weekdayOf(now)).toBe(2);
    const wed = series('Eleceed', [at(2026, 11, 25), at(2026, 12, 2), at(2026, 12, 9), at(2026, 12, 5)]);
    expect(rhythm(wed, now)).toEqual({ weekday: 2, weeks: 3 });
    expect(rhythmToday([wed], now).map((x) => x.series.title)).toEqual(['Eleceed']);
  });

  it('says nothing without a clear pattern, or once read today', () => {
    expect(rhythm(series('Few', [at(2026, 12, 2), at(2026, 12, 9)]), now)).toBeUndefined();
    expect(rhythm(series('Mixed', [at(2026, 12, 2), at(2026, 12, 9), at(2026, 12, 3), at(2026, 12, 4), at(2026, 12, 5), at(2026, 12, 6)]), now)).toBeUndefined();
    const readToday = series('Done', [at(2026, 11, 25), at(2026, 12, 2), at(2026, 12, 9), at(2026, 12, 16, 9)]);
    expect(rhythmToday([readToday], now)).toEqual([]);
    expect(rhythmToday([series('Old', [at(2026, 11, 25), at(2026, 12, 2), at(2026, 12, 9)], { status: 'completed' })], now)).toEqual([]);
  });
});

describe('reading goal', () => {
  it('works out week, month and year bounds', () => {
    expect(periodBounds('week', now)).toEqual({ start: at(2026, 12, 14, 0), end: at(2026, 12, 21, 0) });
    expect(periodBounds('month', now)).toEqual({ start: at(2026, 12, 1, 0), end: at(2027, 1, 1, 0) });
    expect(periodBounds('year', now)).toEqual({ start: at(2026, 1, 1, 0), end: at(2027, 1, 1, 0) });
  });

  it('counts chapters in the period and the even pace', () => {
    const entries = allReads([series('A', [at(2026, 12, 13), at(2026, 12, 14), at(2026, 12, 15), at(2026, 12, 16, 9)])]);
    const g = goalProgress(entries, 'week', 14, now);
    expect(g.done).toBe(3);
    expect(g.pace).toBe(Math.round((14 * (now - at(2026, 12, 14, 0))) / (7 * 864e5)));
  });
});

describe('more stats', () => {
  const a = series('A', [at(2026, 12, 14, 8), at(2026, 12, 14, 9), at(2026, 12, 14, 10), at(2026, 12, 15)], { cover: { url: 'https://i/', source: 'anilist', sourceId: 1, genres: ['Action', 'Fantasy'] } });
  const b = series('B', [at(2026, 12, 16, 9)], { cover: { url: 'https://i/', source: 'anilist', sourceId: 2, genres: ['Action'] } });
  const entries = allReads([a, b, series('C', [at(2026, 12, 13)])]);

  it('counts chapters per site and per weekday', () => {
    expect(perSite(entries)).toEqual([['a.test', 4], ['b.test', 2]]);
    expect(byWeekday(entries)).toEqual([3, 1, 1, 0, 0, 0, 1]);
  });

  it('finds the longest binge', () => {
    expect(longestBinge(entries)).toMatchObject({ chapters: 3, day: at(2026, 12, 14, 0) });
    expect(longestBinge(entries)!.series.title).toBe('A');
    expect(longestBinge([])).toBeUndefined();
  });

  it('lists series finished this year', () => {
    const done = series('D', [at(2025, 6, 1)], { status: 'completed', completedAt: at(2026, 3, 1) });
    const old = series('E', [at(2025, 6, 1)], { status: 'completed' });
    expect(finishedIn([done, old, a], 2026).map((s) => s.title)).toEqual(['D']);
  });

  it('breaks chapters down by genre', () => {
    expect(genreBreakdown(entries)).toEqual([
      { genre: 'Action', chapters: 5, series: 2 },
      { genre: 'Fantasy', chapters: 4, series: 1 },
    ]);
  });
});
