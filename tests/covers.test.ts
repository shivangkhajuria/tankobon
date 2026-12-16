import { describe, expect, it, vi } from 'vitest';
import { lookupCover, pickCover, RateLimited, type AniListMedia } from '@/lib/covers';

const media = (id: number, english: string | null, romaji: string, format = 'MANGA', synonyms: string[] = []): AniListMedia => ({
  id,
  format,
  title: { english, romaji, native: null },
  synonyms,
  coverImage: { large: `https://img.example/${id}-m.png`, extraLarge: `https://img.example/${id}-l.png`, color: '#123456' },
  siteUrl: `https://anilist.co/manga/${id}`,
});

describe('pickCover', () => {
  it('matches on the English title', () => {
    const c = pickCover('The Greatest Estate Developer', [media(1, 'The Greatest Estate Developer', 'Yeokdaegeum Yeongji Seolgyesa')]);
    expect(c).toMatchObject({ url: 'https://img.example/1-l.png', sourceId: 1, color: '#123456' });
  });

  it('keeps AniList genres with the cover', () => {
    const c = pickCover('Eleceed', [{ ...media(2, 'Eleceed', 'Eleceed'), genres: ['Action', 'Comedy', 'Supernatural'] }]);
    expect(c?.genres).toEqual(['Action', 'Comedy', 'Supernatural']);
    expect(pickCover('Eleceed', [media(2, 'Eleceed', 'Eleceed')])?.genres).toEqual([]);
  });

  it('matches on a synonym and ignores punctuation', () => {
    const c = pickCover("Omniscient Readers Viewpoint", [media(2, null, 'Jeonjijeok Dokja Sijeom', 'MANGA', ["Omniscient Reader's Viewpoint"])]);
    expect(c?.sourceId).toBe(2);
  });

  it('picks the closest of several results, not the first', () => {
    const c = pickCover('Solo Leveling', [media(3, 'Solo Leveling: Ragnarok', 'Na Honjaman Level Up: Ragnarok'), media(4, 'Solo Leveling', 'Na Honjaman Level Up')]);
    expect(c?.sourceId).toBe(4);
  });

  it('returns nothing for a loose match rather than a wrong cover', () => {
    expect(pickCover('Tower of Gods Wife', [media(5, 'Tower of God', 'Kami no Tou')])).toBeUndefined();
    expect(pickCover('Anything', [])).toBeUndefined();
  });

  it('keeps novels and comics apart', () => {
    const results = [media(6, 'Solo Leveling', 'Na Honjaman Level Up', 'NOVEL'), media(7, 'Solo Leveling', 'Na Honjaman Level Up')];
    expect(pickCover('Solo Leveling', results)?.sourceId).toBe(7);
    expect(pickCover('Solo Leveling (Novel)', results)?.sourceId).toBe(6);
  });

  it('skips entries without an image', () => {
    const m = { ...media(8, 'Blue Lock', 'Blue Lock'), coverImage: null };
    expect(pickCover('Blue Lock', [m])).toBeUndefined();
  });
});

describe('lookupCover', () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

  it('sends only the title, without cookies or referrer', async () => {
    const f = vi.fn(async () => ok({ data: { Page: { media: [media(9, 'Kingdom', 'Kingdom')] } } }));
    const c = await lookupCover('Kingdom', f as unknown as typeof fetch);
    expect(c?.sourceId).toBe(9);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://graphql.anilist.co');
    expect(init.credentials).toBe('omit');
    expect(init.referrerPolicy).toBe('no-referrer');
    expect(JSON.parse(String(init.body)).variables).toEqual({ search: 'Kingdom' });
  });

  it('strips the (Novel) suffix from the search', async () => {
    const f = vi.fn(async () => ok({ data: { Page: { media: [] } } }));
    await lookupCover('Solo Leveling (Novel)', f as unknown as typeof fetch);
    expect(JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)).variables.search).toBe('Solo Leveling');
  });

  it('sends plain apostrophes, which AniList search needs', async () => {
    const f = vi.fn(async () => ok({ data: { Page: { media: [media(10, 'Omniscient Reader', 'Jeonjijeok Dokja Sijeom', 'MANGA', ["Omniscient Reader's Viewpoint"])] } } }));
    const c = await lookupCover('Omniscient Reader’s Viewpoint', f as unknown as typeof fetch);
    expect(JSON.parse(String((f.mock.calls[0] as unknown as [string, RequestInit])[1].body)).variables.search).toBe("Omniscient Reader's Viewpoint");
    expect(c?.sourceId).toBe(10);
  });

  it('reports rate limits with the wait time', async () => {
    const f = async () => new Response('', { status: 429, headers: { 'Retry-After': '30' } });
    await expect(lookupCover('Berserk', f as typeof fetch)).rejects.toEqual(new RateLimited(30_000));
  });

  it('treats 404 as no match and other errors as failures', async () => {
    expect(await lookupCover('x', (async () => new Response('', { status: 404 })) as typeof fetch)).toBeUndefined();
    await expect(lookupCover('x', (async () => new Response('', { status: 500 })) as typeof fetch)).rejects.toThrow('AniList 500');
  });
});
