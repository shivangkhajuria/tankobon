import { describe, expect, it } from 'vitest';
import { sampleLibrary } from '@/lib/sample';
import { allReads, rhythmToday } from '@/lib/stats';

describe('sample library', () => {
  const now = new Date(2026, 11, 16, 9).getTime();
  const lib = sampleLibrary(now);

  it('only uses invented .example sites and drawn covers', () => {
    expect(lib.length).toBeGreaterThan(5);
    for (const e of allReads(lib)) expect(new URL(e.url).hostname.endsWith('.example')).toBe(true);
    for (const s of lib) expect(s.cover?.url).toBe('');
  });

  it('is consistent and shows every feature', () => {
    for (const s of lib) {
      expect(s.reads[0]!.url).toBe(s.lastUrl);
      expect(s.reads.every((r) => r.at <= now)).toBe(true);
    }
    expect(rhythmToday(lib, now).map((x) => x.series.title)).toEqual(['Paper Crane Detective']);
    expect(lib.some((s) => s.rating) && lib.some((s) => s.note) && lib.some((s) => s.status === 'completed')).toBe(true);
    expect(sampleLibrary(now)).toEqual(lib); // deterministic
  });
});
