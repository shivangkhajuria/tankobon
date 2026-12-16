import { describe, expect, it } from 'vitest';
import type { Series } from '@/lib/library';
import { allReads, dayKey, heatmap, level, perDay, streaks, timeOfDay, topSeries } from '@/lib/stats';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();
const series = (title: string, times: number[]): Series =>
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
    reads: times.map((t, i) => ({ chapter: i + 1, label: `Chapter ${i + 1}`, domain: 'x.test', url: 'https://x.test/', at: t })),
  }) as Series;

describe('stats', () => {
  const now = at(2026, 12, 16, 20);

  it('flattens reads newest first and counts per local day', () => {
    const lib = [series('A', [at(2026, 12, 15), at(2026, 12, 16, 9)]), series('B', [at(2026, 12, 16, 8)])];
    const all = allReads(lib);
    expect(all.map((e) => e.series.title)).toEqual(['A', 'B', 'A']);
    expect(perDay(all).get(dayKey(now))).toBe(2);
  });

  it('counts the current streak, even before reading today', () => {
    const days = perDay(allReads([series('A', [at(2026, 12, 13), at(2026, 12, 14), at(2026, 12, 15)])]));
    expect(streaks(days, now)).toEqual({ current: 3, best: 3 });
  });

  it('resets the current streak after a missed day but keeps the best', () => {
    const days = perDay(allReads([series('A', [at(2026, 12, 1), at(2026, 12, 2), at(2026, 12, 3), at(2026, 12, 4), at(2026, 12, 16, 7)])]));
    expect(streaks(days, now)).toEqual({ current: 1, best: 4 });
    expect(streaks(new Map(), now)).toEqual({ current: 0, best: 0 });
  });

  it('builds a Monday-first heatmap ending this week, with no future days', () => {
    const grid = heatmap(perDay(allReads([series('A', [at(2026, 12, 16, 9), at(2026, 12, 16, 10)])])), 4, now);
    expect(grid).toHaveLength(4);
    expect(grid.every((w) => w.length === 7)).toBe(true);
    expect(new Date(grid[0]![0]!.day).getDay()).toBe(1); // Monday
    const last = grid[3]!; // 16 Dec 2026 is a Wednesday
    expect(last[2]).toEqual({ day: at(2026, 12, 16, 0), count: 2 });
    expect(last.slice(3)).toEqual([null, null, null, null]);
  });

  it('scales heat levels to the busiest day', () => {
    expect([0, 1, 5, 10].map((c) => level(c, 10))).toEqual([0, 1, 2, 4]);
    expect(level(3, 0)).toBe(0);
  });

  it('names the reading time and the top series', () => {
    const night = series('Night', [1, 2, 3, 4, 5].map((d) => at(2026, 12, d, 23)));
    const day = series('Day', [at(2026, 12, 6, 14)]);
    const all = allReads([night, day]);
    expect(timeOfDay(all)).toBe('Night owl');
    expect(timeOfDay(all.slice(0, 2))).toBeUndefined();
    expect(topSeries(all, at(2026, 12, 1, 0))).toEqual({ series: night, chapters: 5 });
    expect(topSeries(all, at(2026, 12, 6, 0))).toEqual({ series: day, chapters: 1 });
  });
});
