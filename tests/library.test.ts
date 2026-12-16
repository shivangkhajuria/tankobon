import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { detect } from '../lib/detect';
import { listSeries, recordRead, removeRead, exportAll, importAll, deleteSeries } from '../lib/library';

const d = (url: string, title: string) => detect({ url, title })!;

describe('library', () => {
  beforeEach(() => fakeBrowser.reset());

  it('merges the same series read on two sites and keeps per-site history', async () => {
    await recordRead(d('https://site-a-scans.com/manga/the-greatest-estate-developer/chapter-100/', 'The Greatest Estate Developer Chapter 100 - Site A Scans'), { at: 1 });
    const r = await recordRead(d('https://otherreader.net/series/greatest-estate-developer/chapter-101', 'Greatest Estate Developer - Chapter 101 | Other Reader'), { at: 2 });
    expect(r.created).toBe(false);
    const s = (await listSeries())[0]!;
    expect(s.lastChapter).toBe(101);
    expect(Object.keys(s.sites).sort()).toEqual(['otherreader.net', 'site-a-scans.com']);
    expect(s.sites['site-a-scans.com']!.lastChapter).toBe(100);
  });

  it('keeps sequels as separate series', async () => {
    await recordRead(d('https://a-scans.com/manga/solo-leveling/chapter-200/', 'Solo Leveling Chapter 200 - A Scans'));
    await recordRead(d('https://a-scans.com/manga/solo-leveling-ragnarok/chapter-3/', 'Solo Leveling: Ragnarok Chapter 3 - A Scans'));
    expect((await listSeries()).length).toBe(2);
  });

  it('keeps a novel apart from the comic with the same name', async () => {
    await recordRead(d('https://asurascans.com/comics/the-legendary-hero-is-an-academy-honors-student-a2cee785/chapter/10', 'The Legendary Hero is an Academy Honors Student Chapter 10 | Asura Scans'));
    await recordRead(d('https://asurascans.com/novels/the-legendary-hero-is-an-academy-honors-student-a2cee785/chapter/50', 'The Legendary Hero is an Academy Honors Student Chapter 50 | Asura Scans'));
    expect((await listSeries()).map((s) => s.title).sort()).toEqual(['The Legendary Hero is an Academy Honors Student', 'The Legendary Hero is an Academy Honors Student (Novel)']);
  });

  it('uses the remembered site slug even when the page title changes', async () => {
    const first = await recordRead(d('https://a-scans.com/manga/nano-machine/chapter-1/', 'Nano Machine Chapter 1 - A Scans'));
    const second = await recordRead(d('https://a-scans.com/manga/nano-machine/chapter-2/', 'NANO MACHINE (Official) Chapter 2 - A Scans'));
    expect(second.series.id).toBe(first.series.id);
    expect(second.via).toBe('slug');
  });

  it('does not move progress backwards when re-reading an old chapter', async () => {
    await recordRead(d('https://a-scans.com/manga/eleceed/chapter-300/', 'Eleceed Chapter 300 - A Scans'), { at: 1 });
    await recordRead(d('https://a-scans.com/manga/eleceed/chapter-12/', 'Eleceed Chapter 12 - A Scans'), { at: 2 });
    const s = (await listSeries())[0]!;
    expect(s.lastChapter).toBe(300);
    expect(s.reads.length).toBe(2);
  });

  it('can undo a read and round-trips through export/import', async () => {
    const r = await recordRead(d('https://a-scans.com/manga/eleceed/chapter-5/', 'Eleceed Chapter 5 - A Scans'));
    await recordRead(d('https://a-scans.com/manga/eleceed/chapter-6/', 'Eleceed Chapter 6 - A Scans'));
    await removeRead(r.series.id, 'https://a-scans.com/manga/eleceed/chapter-6/');
    expect((await listSeries())[0]!.lastChapter).toBe(5);

    const backup = await exportAll();
    await deleteSeries(r.series.id);
    expect(await listSeries()).toEqual([]);
    expect(await importAll(backup)).toBe(1);
    expect((await listSeries())[0]!.title).toBe('Eleceed');
  });
});

describe('covers', () => {
  beforeEach(() => fakeBrowser.reset());

  it('stores a cover, keeps it through export/import, and clears it on rename', async () => {
    const { recordRead, setCover, getSeries, updateSeries, exportAll, importAll, setSettings, getSettings } = await import('@/lib/library');
    expect((await getSettings()).covers).toBe('ask');
    const { series } = await recordRead({ seriesTitle: 'Cover Test', seriesKey: 'cover test', chapter: 1, chapterLabel: 'Chapter 1', domain: 'a.test', url: 'https://a.test/c/1', score: 6 });
    await setCover(series.id, { url: 'https://img.example/1.png', source: 'anilist', sourceId: 1 });
    await setSettings({ covers: 'on' });
    expect((await getSeries(series.id))?.cover?.sourceId).toBe(1);

    const backup = await exportAll();
    await setSettings({ covers: 'off' });
    await importAll(backup);
    expect((await getSettings()).covers).toBe('on');
    expect((await getSeries(series.id))?.cover?.url).toBe('https://img.example/1.png');

    await updateSeries(series.id, { title: 'Renamed Cover Test' });
    const renamed = await getSeries(series.id);
    expect(renamed?.cover).toBeUndefined();
    expect(renamed?.coverCheckedAt).toBeUndefined();
  });
});

describe('ratings and notes', () => {
  beforeEach(() => fakeBrowser.reset());

  it('saves a rating, a note and when a series was completed', async () => {
    const { recordRead, getSeries, updateSeries, getSettings } = await import('@/lib/library');
    const { series } = await recordRead({ seriesTitle: 'Rated', seriesKey: 'rated', chapter: 1, chapterLabel: 'Chapter 1', domain: 'a.test', url: 'https://a.test/c/1', score: 6 });
    await updateSeries(series.id, { rating: 4, note: '  Great art  ' });
    expect(await getSeries(series.id)).toMatchObject({ rating: 4, note: 'Great art' });

    await updateSeries(series.id, { rating: 9 });
    expect((await getSeries(series.id))?.rating).toBeUndefined();
    await updateSeries(series.id, { rating: 3, note: '' });
    const s = await getSeries(series.id);
    expect(s?.rating).toBe(3);
    expect(s?.note).toBeUndefined();

    await updateSeries(series.id, { note: 'x'.repeat(5000) });
    expect((await getSeries(series.id))?.note?.length).toBe(1000);

    await updateSeries(series.id, { status: 'completed' }, 1234);
    expect((await getSeries(series.id))?.completedAt).toBe(1234);
    await updateSeries(series.id, { status: 'completed' }, 9999);
    expect((await getSeries(series.id))?.completedAt).toBe(1234); // unchanged when already completed

    expect((await getSettings()).goal).toEqual({ period: 'year', target: 0 });
  });
});
