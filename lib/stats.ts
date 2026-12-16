import type { Read, Series } from './library';

/** A read together with the series it belongs to. */
export interface Entry extends Read {
  series: Series;
}

const DAY = 864e5;

/** Local calendar day, as "YYYY-MM-DD". */
export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Midnight (local) of the day containing ts. */
export const startOfDay = (ts: number) => new Date(ts).setHours(0, 0, 0, 0);

/** Every logged chapter across the library, newest first. */
export function allReads(library: Series[]): Entry[] {
  return library.flatMap((series) => series.reads.map((r) => ({ ...r, series }))).sort((a, b) => b.at - a.at);
}

/** Chapters per local day. */
export function perDay(entries: Entry[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of entries) m.set(dayKey(e.at), (m.get(dayKey(e.at)) ?? 0) + 1);
  return m;
}

/** Days in a row with at least one chapter. The current streak still counts if today has none yet but yesterday does. */
export function streaks(days: Map<string, number>, now = Date.now()): { current: number; best: number } {
  const keys = [...days.keys()].sort();
  let best = 0;
  let run = 0;
  let prev: number | undefined;
  for (const k of keys) {
    const t = new Date(`${k}T12:00:00`).getTime(); // noon avoids daylight-saving edges
    run = prev !== undefined && Math.round((t - prev) / DAY) === 1 ? run + 1 : 1;
    best = Math.max(best, run);
    prev = t;
  }
  let current = 0;
  let t = startOfDay(now);
  if (!days.has(dayKey(t))) t -= DAY;
  while (days.has(dayKey(t + DAY / 2))) {
    current++;
    t -= DAY;
  }
  return { current, best };
}

export type TimeOfDay = 'Early bird' | 'Daytime reader' | 'Evening reader' | 'Night owl';

/** When most chapters get read. */
export function timeOfDay(entries: Entry[]): TimeOfDay | undefined {
  if (entries.length < 5) return undefined;
  const buckets: Record<TimeOfDay, number> = { 'Early bird': 0, 'Daytime reader': 0, 'Evening reader': 0, 'Night owl': 0 };
  for (const e of entries) {
    const h = new Date(e.at).getHours();
    buckets[h >= 5 && h < 10 ? 'Early bird' : h >= 10 && h < 18 ? 'Daytime reader' : h >= 18 && h < 23 ? 'Evening reader' : 'Night owl']++;
  }
  return (Object.entries(buckets) as [TimeOfDay, number][]).sort((a, b) => b[1] - a[1])[0]![0];
}

/** The series with the most chapters read since `since`. */
export function topSeries(entries: Entry[], since: number): { series: Series; chapters: number } | undefined {
  const counts = new Map<Series, number>();
  for (const e of entries) if (e.at >= since) counts.set(e.series, (counts.get(e.series) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  return top && { series: top[0], chapters: top[1] };
}

/**
 * Heatmap grid: `weeks` columns of 7 days (Monday first), ending with the current week.
 * Days after today are left out (null).
 */
export function heatmap(days: Map<string, number>, weeks: number, now = Date.now()): Array<Array<{ day: number; count: number } | null>> {
  const today = startOfDay(now);
  const dow = (new Date(today).getDay() + 6) % 7; // Monday = 0
  const firstMonday = new Date(today);
  firstMonday.setDate(firstMonday.getDate() - dow - (weeks - 1) * 7);
  const grid: Array<Array<{ day: number; count: number } | null>> = [];
  for (let w = 0; w < weeks; w++) {
    const col: Array<{ day: number; count: number } | null> = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(firstMonday);
      date.setDate(firstMonday.getDate() + w * 7 + d);
      const day = date.getTime();
      col.push(day > today ? null : { day, count: days.get(dayKey(day)) ?? 0 });
    }
    grid.push(col);
  }
  return grid;
}

/** 0-4 intensity, scaled to the busiest day so light and heavy readers both get a useful map. */
export function level(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((count / max) * 4))) as 1 | 2 | 3 | 4;
}

// ---------- Group 2: rhythm, goal, breakdowns ----------

/** Monday-first weekday index (Monday = 0 … Sunday = 6). */
export const weekdayOf = (ts: number) => (new Date(ts).getDay() + 6) % 7;
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

/**
 * The weekday a series is usually read on, from your own history: at least 3 different weeks
 * on that day, and at least half of the series' reading days in the last 12 weeks.
 */
export function rhythm(series: Series, now = Date.now()): { weekday: number; weeks: number } | undefined {
  const since = startOfDay(now) - 84 * DAY;
  const days = new Set(series.reads.filter((r) => r.at >= since).map((r) => dayKey(r.at)));
  if (days.size < 3) return undefined;
  const byWeekday = Array.from({ length: 7 }, () => 0);
  for (const k of days) byWeekday[weekdayOf(new Date(`${k}T12:00:00`).getTime())]!++;
  const best = byWeekday.indexOf(Math.max(...byWeekday));
  const weeks = byWeekday[best]!;
  return weeks >= 3 && weeks / days.size >= 0.5 ? { weekday: best, weeks } : undefined;
}

/** Series you usually read on today's weekday and haven't read yet today. */
export function rhythmToday(library: Series[], now = Date.now()): Array<{ series: Series; weeks: number }> {
  const today = weekdayOf(now);
  const todayKey = dayKey(now);
  return library
    .filter((s) => s.status === 'reading' && dayKey(s.lastReadAt) !== todayKey)
    .map((series) => ({ series, r: rhythm(series, now) }))
    .filter((x) => x.r?.weekday === today)
    .map((x) => ({ series: x.series, weeks: x.r!.weeks }))
    .sort((a, b) => b.weeks - a.weeks);
}

export type GoalPeriod = 'week' | 'month' | 'year';

/** Start and end of the current goal period (local time). */
export function periodBounds(period: GoalPeriod, now = Date.now()): { start: number; end: number } {
  const d = new Date(startOfDay(now));
  if (period === 'week') {
    const start = d.getTime() - weekdayOf(now) * DAY;
    return { start, end: new Date(start + 7.5 * DAY).setHours(0, 0, 0, 0) };
  }
  if (period === 'month') return { start: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), end: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() };
  return { start: new Date(d.getFullYear(), 0, 1).getTime(), end: new Date(d.getFullYear() + 1, 0, 1).getTime() };
}

/** Progress towards a chapter goal: done so far, and where you'd be at an even pace. */
export function goalProgress(entries: Entry[], period: GoalPeriod, target: number, now = Date.now()): { done: number; target: number; pace: number; start: number; end: number } {
  const { start, end } = periodBounds(period, now);
  const done = entries.filter((e) => e.at >= start && e.at < end).length;
  const pace = Math.round((target * (now - start)) / (end - start));
  return { done, target, pace, start, end };
}

/** Chapters per site, most first. */
export function perSite(entries: Entry[]): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const e of entries) m.set(e.domain, (m.get(e.domain) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
}

/** Most chapters of one series read in a single day. */
export function longestBinge(entries: Entry[]): { series: Series; day: number; chapters: number } | undefined {
  const m = new Map<string, { series: Series; day: number; chapters: number }>();
  for (const e of entries) {
    const k = `${e.series.id}|${dayKey(e.at)}`;
    const b = m.get(k) ?? { series: e.series, day: startOfDay(e.at), chapters: 0 };
    b.chapters++;
    m.set(k, b);
  }
  return [...m.values()].sort((a, b) => b.chapters - a.chapters || b.day - a.day)[0];
}

/** Chapters per weekday, Monday first. */
export function byWeekday(entries: Entry[]): number[] {
  const out = Array.from({ length: 7 }, () => 0);
  for (const e of entries) out[weekdayOf(e.at)]!++;
  return out;
}

/** Series marked Completed during the given year (falls back to the last read for older entries). */
export function finishedIn(library: Series[], year: number): Series[] {
  return library.filter((s) => s.status === 'completed' && new Date(s.completedAt ?? s.lastReadAt).getFullYear() === year);
}

/** Chapters and series per genre (only series with genres from AniList count). */
export function genreBreakdown(entries: Entry[]): Array<{ genre: string; chapters: number; series: number }> {
  const m = new Map<string, { chapters: number; series: Set<string> }>();
  for (const e of entries) {
    for (const g of e.series.cover?.genres ?? []) {
      const b = m.get(g) ?? { chapters: 0, series: new Set<string>() };
      b.chapters++;
      b.series.add(e.series.id);
      m.set(g, b);
    }
  }
  return [...m].map(([genre, b]) => ({ genre, chapters: b.chapters, series: b.series.size })).sort((a, b) => b.chapters - a.chapters || a.genre.localeCompare(b.genre));
}
