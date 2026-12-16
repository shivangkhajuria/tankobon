/**
 * Guess the next chapter's address from the last one: ".../chapter-431" -> ".../chapter-432".
 *
 * Only when it's unambiguous: the chapter number must be a whole number and appear exactly once
 * in the path and query as a separate number (not part of a bigger number or a decimal).
 * Zero padding is kept ("ch-009" -> "ch-010"). Anything else returns undefined, so the UI
 * never offers a link that is likely wrong.
 */
export function nextChapterUrl(url: string, chapter: number): string | undefined {
  if (!Number.isInteger(chapter) || chapter < 0) return undefined;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return undefined;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;

  // The number, optionally zero-padded, not touching other digits or a decimal point.
  const token = new RegExp(`(^|[^0-9.])(0*${chapter})(?=$|[^0-9.]|\\.(?![0-9]))`, 'g');
  const inPath = [...u.pathname.matchAll(token)];
  const inQuery = [...u.search.matchAll(token)];
  if (inPath.length + inQuery.length !== 1) return undefined;

  const bump = (_: string, before: string, num: string) => before + String(chapter + 1).padStart(num.length, '0');
  if (inPath.length) u.pathname = u.pathname.replace(token, bump);
  else u.search = u.search.replace(token, bump);
  u.hash = '';
  return u.href;
}
