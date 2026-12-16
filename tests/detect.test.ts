import { describe, expect, it } from 'vitest';
import { detect, AUTO_SCORE } from '../lib/detect';
import { normalizeTitle, similarity } from '../lib/normalize';

const cases: Array<[string, string, string, number]> = [
  // [url, tab title, expected series, expected chapter]
  ['https://asuracomic.net/series/solo-leveling-ragnarok-fd8ce62d/chapter/45', 'Solo Leveling: Ragnarok Chapter 45 - Asura Scans', 'Solo Leveling: Ragnarok', 45],
  ['https://example-scans.com/manga/the-greatest-estate-developer/chapter-120/', 'The Greatest Estate Developer - Chapter 120 - Example Scans', 'The Greatest Estate Developer', 120],
  ['https://example-scans.com/manga/nano-machine/chapter-180-5/', 'Nano Machine Chapter 180.5 | Example Scans', 'Nano Machine', 180.5],
  ['https://www.webtoons.com/en/fantasy/tower-of-god/season-3-ep-133/viewer?title_no=95&episode_no=550', 'Tower of God - Season 3 Ep. 133 | WEBTOON', 'Tower of God', 133],
  ['https://mangadex.org/chapter/0b2f8f1e-1111-2222-3333-444455556666/1', 'Ch. 12 - Omniscient Reader - MangaDex', 'Omniscient Reader', 12],
  ['https://bato.to/title/12345-tomb-raider-king/998877-ch_210', 'Tomb Raider King - Chapter 210 - Bato.To', 'Tomb Raider King', 210],
  ['https://reader.example.net/read-lookism-chapter-500/', 'Read Lookism Chapter 500 Online Free - Example', 'Lookism', 500],
  ['https://unknownsite.xyz/omniscient-readers-viewpoint/ch-200', '', "Omniscient Readers Viewpoint", 200],
];

describe('detect', () => {
  it.each(cases)('%s', (url, title, series, chapter) => {
    const d = detect({ url, title });
    expect(d).toBeDefined();
    expect(d!.seriesTitle).toBe(series);
    expect(d!.chapter).toBe(chapter);
  });

  it('learns the series slug when the chapter number has its own URL segment (Asura)', () => {
    const d = detect({ url: 'https://asurascans.com/comics/damn-reincarnation-a2cee785/chapter/1', title: 'Damn Reincarnation Chapter 1 - Read Online | Asura Scans' })!;
    expect(d.seriesTitle).toBe('Damn Reincarnation');
    expect(d.seriesSlug).toBe('damn-reincarnation');
  });

  it('marks novels so they stay apart from the comic', () => {
    const d = detect({ url: 'https://asurascans.com/novels/absolute-domination-a2cee785/chapter/3', title: 'Absolute Domination Chapter 3 | Asura Scans' })!;
    expect(d.seriesTitle).toBe('Absolute Domination (Novel)');
    expect(d.seriesSlug).toBe('novel:absolute-domination');
  });

  it('is confident on typical scan sites', () => {
    expect(detect({ url: cases[1]![0], title: cases[1]![1] })!.score).toBeGreaterThanOrEqual(AUTO_SCORE);
  });

  it('ignores non-reading pages', () => {
    expect(detect({ url: 'https://www.reddit.com/r/manga/comments/x/disc_solo_leveling_chapter_120/', title: 'Solo Leveling Chapter 120 discussion' })).toBeUndefined();
    expect(detect({ url: 'https://example.com/news/company-files-chapter-11', title: 'Company files Chapter 11 bankruptcy' })!.score).toBeLessThan(AUTO_SCORE);
    expect(detect({ url: 'https://doc.rust-lang.org/book/ch03-01-variables.html', title: 'Variables and Mutability - The Rust Programming Language' })?.score ?? 0).toBeLessThan(3);
    expect(detect({ url: 'https://asuracomic.net/series/solo-leveling', title: 'Solo Leveling - Asura Scans' })).toBeUndefined();
  });

  it('prefers DOM hints for the series name', () => {
    const d = detect(
      { url: 'https://x.com.example/r/abc/12', title: 'Episode 12' },
      { seriesTitle: 'Eleceed', chapterText: 'Episode 12', readerLike: true },
    );
    expect(d!.seriesTitle).toBe('Eleceed');
    expect(d!.score).toBeGreaterThanOrEqual(AUTO_SCORE);
  });
});

describe('normalize', () => {
  it('matches titles that differ only in articles and punctuation', () => {
    expect(normalizeTitle('The Greatest Estate Developer')).toBe(normalizeTitle('Greatest Estate-Developer!'));
  });
  it('keeps sequels apart', () => {
    expect(similarity(normalizeTitle('Solo Leveling'), normalizeTitle('Solo Leveling: Ragnarok'))).toBeLessThan(0.88);
  });
  it('tolerates small typos', () => {
    expect(similarity(normalizeTitle("Omniscient Reader's Viewpoint"), normalizeTitle('Omniscient Readers Viewpoint'))).toBeGreaterThanOrEqual(0.88);
  });
});
