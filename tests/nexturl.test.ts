import { describe, expect, it } from 'vitest';
import { nextChapterUrl } from '@/lib/nexturl';

describe('nextChapterUrl', () => {
  it('bumps the chapter number in common URL shapes', () => {
    expect(nextChapterUrl('https://a.test/manga/eleceed/chapter-431/', 431)).toBe('https://a.test/manga/eleceed/chapter-432/');
    expect(nextChapterUrl('https://a.test/series/tower-of-god/633', 633)).toBe('https://a.test/series/tower-of-god/634');
    expect(nextChapterUrl('https://a.test/read/kingdom/ch_897.html', 897)).toBe('https://a.test/read/kingdom/ch_898.html');
    expect(nextChapterUrl('https://a.test/c99', 99)).toBe('https://a.test/c100');
  });

  it('bumps a chapter number in the query', () => {
    expect(nextChapterUrl('https://www.webtoons.test/en/viewer?title_no=95&episode_no=633', 633)).toBe('https://www.webtoons.test/en/viewer?title_no=95&episode_no=634');
  });

  it('keeps zero padding', () => {
    expect(nextChapterUrl('https://a.test/x/ch-009', 9)).toBe('https://a.test/x/ch-010');
    expect(nextChapterUrl('https://a.test/x/ch-099', 99)).toBe('https://a.test/x/ch-100');
  });

  it('drops the #fragment', () => {
    expect(nextChapterUrl('https://a.test/x/chapter-5#page-3', 5)).toBe('https://a.test/x/chapter-6');
  });

  it('gives up when the number is ambiguous or missing', () => {
    expect(nextChapterUrl('https://a.test/solo-leveling-2/chapter-2', 2)).toBeUndefined(); // appears twice
    expect(nextChapterUrl('https://a.test/read/8f3a1c', 12)).toBeUndefined(); // not in the URL
    expect(nextChapterUrl('https://a.test/x/chapter-1234', 123)).toBeUndefined(); // part of a bigger number
    expect(nextChapterUrl('https://a.test/x/chapter-12.5', 12)).toBeUndefined(); // decimal chapter
    expect(nextChapterUrl('https://a.test/x/chapter-12.5', 12.5)).toBeUndefined(); // not a whole number
    expect(nextChapterUrl('not a url', 1)).toBeUndefined();
    expect(nextChapterUrl('javascript:alert(1)//5', 5)).toBeUndefined();
  });

  it('ignores the host and numbers elsewhere when the chapter is unique', () => {
    expect(nextChapterUrl('https://manga4.test/title/1984/chapter-7', 7)).toBe('https://manga4.test/title/1984/chapter-8');
    expect(nextChapterUrl('https://a.test/x/chapter-7.html', 7)).toBe('https://a.test/x/chapter-8.html');
  });
});
