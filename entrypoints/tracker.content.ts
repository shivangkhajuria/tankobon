import { browser } from 'wxt/browser';
import type { DomHints } from '@/lib/detect';

/**
 * Page tracker, injected only on sites the user turned "Better detection" on for.
 * Reads series/chapter hints from the DOM and reports a read once the user has actually
 * spent time on the chapter or scrolled through it.
 */
export default defineContentScript({
  registration: 'runtime',
  main(ctx) {
    const w = window as unknown as { __tankobon?: boolean };
    if (w.__tankobon) return;
    w.__tankobon = true;

    let current = '';
    let visibleMs = 0;
    let sent = false;

    const send = (type: 'pageSeen' | 'pageRead') =>
      browser.runtime.sendMessage({ type, page: { url: location.href, title: document.title }, hints: readHints() }).catch(() => undefined);

    ctx.setInterval(() => {
      if (location.href !== current) {
        // New chapter (full load or single-page navigation)
        current = location.href;
        visibleMs = 0;
        sent = false;
        void send('pageSeen');
        return;
      }
      if (sent || document.hidden) return;
      visibleMs += 1000;
      if (visibleMs >= 20_000 || (visibleMs >= 5_000 && scrolledRatio() >= 0.5)) {
        sent = true;
        void send('pageRead');
      }
    }, 1000);
  },
});

function scrolledRatio(): number {
  const h = document.documentElement.scrollHeight;
  return h ? (window.scrollY + window.innerHeight) / h : 0;
}

const GENERIC = /^(home|manga|manhwa|manhua|comics?|series|latest|novels?|all|webtoons?|browse|read|projects?|library|list)$/i;
const CHAPTERISH = /\b(chapter|chap|ch|episode|ep)\b\.?\s*\d/i;
const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

function fromJsonLd(): Partial<DomHints> {
  for (const el of document.querySelectorAll('script[type="application/ld+json"]')) {
    let data: unknown;
    try {
      data = JSON.parse(el.textContent ?? '');
    } catch {
      continue;
    }
    const nodes: any[] = [];
    const walk = (v: any) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        nodes.push(v);
        Object.values(v).forEach(walk);
      }
    };
    walk(data);
    const part = nodes.find((n) => n.isPartOf?.name && /chapter|episode|comic/i.test(String(n['@type'])));
    if (part) return { seriesTitle: part.isPartOf.name, seriesUrl: part.isPartOf.url };
    const crumbs = nodes.find((n) => n['@type'] === 'BreadcrumbList')?.itemListElement;
    if (Array.isArray(crumbs)) {
      const names = crumbs
        .map((c: any) => ({ name: c.name ?? c.item?.name, url: c.item?.['@id'] ?? c.item?.url ?? c.item }))
        .filter((c: any) => typeof c.name === 'string' && !GENERIC.test(c.name) && !CHAPTERISH.test(c.name));
      const last = names.at(-1);
      if (last && names.length) return { seriesTitle: last.name, seriesUrl: typeof last.url === 'string' ? last.url : undefined };
    }
  }
  return {};
}

function fromBreadcrumbs(): Partial<DomHints> {
  const links = [
    ...document.querySelectorAll<HTMLAnchorElement>(
      '.breadcrumb a, .breadcrumbs a, ol.breadcrumb a, nav[aria-label*="readcrumb" i] a, [itemtype*="BreadcrumbList"] a, .ts-breadcrumb a',
    ),
  ].filter((a) => {
    const t = text(a);
    return t && a.href !== location.href && a.origin === location.origin && !GENERIC.test(t) && !CHAPTERISH.test(t) && new URL(a.href).pathname !== '/';
  });
  const last = links.at(-1);
  return last ? { seriesTitle: text(last), seriesUrl: last.href } : {};
}

function readHints(): DomHints {
  // MangaStream-style themes: "All chapters are in <a>Series</a>"
  const allc = document.querySelector<HTMLAnchorElement>('.allc a');
  const series: Partial<DomHints> = allc ? { seriesTitle: text(allc), seriesUrl: allc.href } : { ...fromBreadcrumbs(), ...fromJsonLd() };

  const heading = ['#chapter-heading', 'h1.entry-title', '.chapter-title', 'h1']
    .map((s) => text(document.querySelector(s)))
    .find((t) => CHAPTERISH.test(t));

  const bigImages = [...document.images].filter((img) => img.naturalHeight > 600 || img.height > 600).length;
  const readerLike = bigImages >= 3 || !!document.querySelector('.reading-content, #readerarea, .reader-area, .chapter-content, .chapter-images');

  return { ...series, chapterText: heading, readerLike };
}
