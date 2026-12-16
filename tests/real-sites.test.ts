import { describe, expect, it } from 'vitest';
import { detect, ASK_SCORE, AUTO_SCORE } from '../lib/detect';
import sites from './fixtures/real-sites.json';

// Chapter pages (URL + tab title) captured from the manga/manhwa sites listed on everythingmoe.com
// in Dec 2026. Guards against detector changes that break a real site.
describe('real reading sites', () => {
  it.each(sites)('$site', ({ url, title, series, chapter, auto }) => {
    const d = detect({ url, title });
    expect(d?.seriesTitle).toBe(series);
    expect(d?.chapter).toBe(chapter);
    expect(d!.score).toBeGreaterThanOrEqual(auto ? AUTO_SCORE : ASK_SCORE);
  });
});
