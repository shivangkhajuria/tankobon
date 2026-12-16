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

  // Real tab titles collected from the sites listed on everythingmoe.com (Dec 2026)
  const real: Array<[string, string, string, number]> = [
    ['https://www.mangahome.com/manga/kodomo_x_otona_no_houteishiki/c001', 'Kodomo x Otona no Houteishiki 1 - Read Kodomo x Otona no Houteishiki 1', 'Kodomo x Otona no Houteishiki', 1],
    ['https://fanfox.net/manga/vigilante_boku_no_hero_academia_illegals/c126/1.html', 'Vigilante Boku no Hero Academia Illegals 126 - Read Vigilante Boku no Hero Academia Illegals Chapter 126 Online', 'Vigilante Boku no Hero Academia Illegals', 126],
    ['https://mangakatana.com/manga/my-neighbor-kurokawa-san.27388/c57', 'Chapter 57: What a Face to Make - My Neighbor Kurokawa-san', 'My Neighbor Kurokawa-san', 57],
    ['https://mangaplus.shueisha.co.jp/viewer/1031285', '[#190] MARRIAGETOXIN | MANGA Plus', 'MARRIAGETOXIN', 190],
    ['https://atsu.moe/read/rEK6/YBO6y', 'Yuko, the Ghost in My Room - # 1', 'Yuko, the Ghost in My Room', 1],
    ['https://www.mangakawaii.fr/manga/sonic-comic/6', 'Sonic Comic — Chapitre 6 en VF | MangaKawaii', 'Sonic Comic', 6],
    ['https://manhwaweb.ws/manhwa/the-unlimited-bacteriomancer-3468/chapter-1', 'The Unlimited Bacteriomancer Capítulo 1 en Español | ManhwaWeb', 'The Unlimited Bacteriomancer', 1],
    ['https://pandatoons.com/read/u7L7Rhphu0Qi', '유일무이의 네크로맨서 - 제157화 | PandaToons', '유일무이의 네크로맨서', 157],
    ['https://raw1001.net/manga/zhou-shu-hui-zhan001/di272hua', '呪術廻戦 第272話 を早く読む - raw1001 - 漫画ロウ', '呪術廻戦', 272],
    ['https://rawfree.guru/x/', 'ロイヤルテーラー　―王宮の裁縫師― – Raw 【第26.2話】 – Manga Raw', 'ロイヤルテーラー ―王宮の裁縫師―', 26.2],
    ['https://nicomanga.com/manga244/a718c5fd/chapter-c470i326878.html', 'Read MAIRIMASHITA! IRUMA-KUN - RAW Chapter 470 - Raw & Translated | Nicomanga', 'MAIRIMASHITA! IRUMA-KUN', 470],
    ['https://mangataro.org/read/x/ch274', 'Chapter 274 - Ranker’s Return (Remake) | MangaTaro', 'Ranker’s Return (Remake)', 274],
    ['https://rawkuma.net/one-night-morning-chapter-128/', 'One Night – Morning Chapter 128 – Rawkuma', 'One Night – Morning', 128],
    ['https://www.mangaread.org/manga/sewayaki-kitsune-no-senko-san/chapter-93/', 'Read Manga Sewayaki Kitsune No Senko-San - Chapter 93', 'Sewayaki Kitsune No Senko-San', 93],
    ['https://mangapill.com/chapters/123-10009000/manga-de-wakaru-toukeigaku-chapter-9', 'Manga de Wakaru Toukeigaku Chapter 9 - Mangapill', 'Manga de Wakaru Toukeigaku', 9],
    ['https://mangamikan.com/read/51236', 'Read Glasses with a Chance of Delinquent Manga Chapter 50 at MangaMikan', 'Glasses with a Chance of Delinquent', 50],
    ['https://baozimh.org/manga/x/174', '第174话-被追放的转生重骑士用游戏知识开无双', '被追放的转生重骑士用游戏知识开无双', 174],
    ['https://manhuascans.org/manga/timid-palette/8336-9245945-79', 'Chapter 79-Timid Palette', 'Timid Palette', 79],
    ['https://www.goodtoon016.com/manga/gt-17364/475/', '호랑이 형님 - 3부139화 아린을 향해', '호랑이 형님', 139],
    ['https://www.mgeko.cc/reader/en/2lrb-the-wizard-s-notes-chapter-1-eng-li/', "Manga: The Wizard's Notes Chapter - 1-eng-li", "The Wizard's Notes", 1],
    ['https://www.webtoons.com/en/romance/have-an-affair-with-me/episode-5/viewer?title_no=1&episode_no=5', 'Episode 5', 'Have An Affair With Me', 5],
  ];
  it.each(real)('real site: %s', (url, title, series, chapter) => {
    const d = detect({ url, title });
    expect(d?.seriesTitle).toBe(series);
    expect(d?.chapter).toBe(chapter);
    expect(d!.score).toBeGreaterThanOrEqual(3);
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
