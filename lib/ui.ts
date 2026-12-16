import { browser } from 'wxt/browser';
import type { Series, Status } from './library';
import type { Message } from './messages';

export const $ = <T extends HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;

export const send = <T = unknown>(msg: Message) => browser.runtime.sendMessage(msg) as Promise<T>;

type Child = Node | string | null | undefined | false;

/** Tiny DOM builder. Text always goes through textContent: titles come from web pages. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string | boolean | ((e: any) => void)>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else if (k === 'class') el.className = String(v);
    else if (k === 'href') {
      if (/^https?:\/\//i.test(String(v))) el.setAttribute('href', String(v)); // never javascript: etc.
    } else if (typeof v === 'boolean') (el as any)[k] = v;
    else if (v !== undefined) el.setAttribute(k, v);
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

export const STATUS_LABEL: Record<Status, string> = { reading: 'Reading', plan: 'Plan to read', completed: 'Completed', dropped: 'Dropped' };

export function ago(ts: number): string {
  const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const hr = Math.round(m / 60);
  if (hr < 24) return `${hr}h ago`;
  const d = Math.round(hr / 24);
  if (d < 30) return `${d}d ago`;
  // Short enough for one line on a card: "6 Nov", or "Nov 2025" after a year.
  return d < 365 ? new Date(ts).toLocaleDateString([], { day: 'numeric', month: 'short' }) : new Date(ts).toLocaleDateString([], { month: 'short', year: 'numeric' });
}

/** Link to a page from the library, opened in a new tab. */
export const ext = (url: string) => h('a', { href: url, target: '_blank', rel: 'noreferrer' });

export function formatChapter(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

/** Stable hue (0-359) for a title, so each series keeps its cover colour. */
export function hueOf(s: string): number {
  let x = 0;
  for (const c of s) x = (x * 31 + c.codePointAt(0)!) >>> 0;
  return x % 360;
}

/**
 * Site icon from the browser's own favicon cache (Chrome's `favicon` permission): no network
 * request, so reading sites are never revealed to a third-party icon service. Undefined elsewhere.
 */
export function faviconUrl(domain: string): string | undefined {
  if (import.meta.env.BROWSER !== 'chrome' && import.meta.env.BROWSER !== 'edge') return undefined;
  const u = new URL(browser.runtime.getURL('/_favicon/' as any));
  u.searchParams.set('pageUrl', `https://${domain}/`);
  u.searchParams.set('size', '32');
  return u.href;
}

/** Site icon element, falling back to a lettered square. */
export function siteIcon(domain: string): HTMLElement {
  const src = faviconUrl(domain);
  const letter = h('span', { class: 'site-letter', style: `--h:${hueOf(domain)}`, 'aria-hidden': 'true' }, domain[0]?.toUpperCase() ?? '?');
  if (!src) return letter;
  const img = h('img', { class: 'site-icon', src, alt: '', width: '16', height: '16', loading: 'lazy' });
  return img;
}

// ---------- Time ----------

/** "21:42" or "9:42 pm", following the browser's locale. */
export const fmtTime = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** "Today", "Yesterday", "Mon 14 Dec" (adds the year when it isn't this year). */
export function fmtDay(ts: number, now = Date.now()): string {
  const d = new Date(ts);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== today.getFullYear() && { year: 'numeric' }) });
}

/** Full date and time, for tooltips. */
export const fmtFull = (ts: number) => new Date(ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });

// ---------- Covers ----------

/** Small cover: real art when covers are on and one was found, else a drawn cover with the initial. */
export function coverThumb(s: Series, showArt: boolean, cls = 'thumb'): HTMLElement {
  const el = h('span', { class: cls, style: `--h:${hueOf(s.title)}`, 'aria-hidden': 'true' });
  const letter = () => el.replaceChildren(h('b', {}, [...s.title.trim()][0]?.toUpperCase() ?? '?'));
  if (showArt && s.cover && /^https:\/\//.test(s.cover.url)) {
    const img = h('img', { alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', src: s.cover.url });
    img.addEventListener('error', () => {
      el.classList.remove('has-art');
      letter();
    });
    el.classList.add('has-art');
    el.append(img);
  } else letter();
  return el;
}
