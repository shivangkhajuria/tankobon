import { browser } from 'wxt/browser';
import type { Status } from './library';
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
  return new Date(ts).toLocaleDateString();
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
