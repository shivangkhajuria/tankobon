import { browser } from 'wxt/browser';
import { DEFAULT_SETTINGS, getSettings, listSeries, type HomeSection, type Series, type Settings, type Status } from '@/lib/library';
import { nextChapterUrl } from '@/lib/nexturl';
import { allReads, dayKey, heatmap, level, perDay, startOfDay, streaks, timeOfDay, topSeries, type Entry, type TimeOfDay } from '@/lib/stats';
import { $, ago, coverThumb, formatChapter, fmtDay, fmtFull, fmtTime, h, hueOf, send, siteIcon, STATUS_LABEL } from '@/lib/ui';

const COLUMNS: Array<{ status: Status; color: string }> = [
  { status: 'reading', color: 'var(--accent)' },
  { status: 'plan', color: '#d99a22' },
  { status: 'completed', color: '#2f9e6a' },
  { status: 'dropped', color: '#8a8478' },
];
/** Accent colours: [light theme, dark theme]. */
const ACCENTS: Record<Settings['accent'], { name: string; light: string; dark: string }> = {
  hanko: { name: 'Hanko red', light: '#d93b22', dark: '#ff6a4d' },
  indigo: { name: 'Indigo', light: '#4a52d6', dark: '#8f96ff' },
  teal: { name: 'Teal', light: '#0d8781', dark: '#3fd0c6' },
  forest: { name: 'Forest', light: '#2d8546', dark: '#5fd07f' },
  amber: { name: 'Amber', light: '#b8720a', dark: '#f5b341' },
  sakura: { name: 'Sakura', light: '#c9407a', dark: '#ff86b3' },
};
const TABS = ['home', 'library', 'history', 'stats'] as const;
type Tab = (typeof TABS)[number];

const SHELF_SIZE = 12;
const RECENT_SESSIONS = 6;
const QUICK_LINKS = 6;
const HEAT_WEEKS = 52;
const HISTORY_PAGE = 25;
const DUST_DAYS = 14;
const DAY = 864e5;

let library: Series[] = [];
let query = '';
let settings: Settings = DEFAULT_SETTINGS;
let tab: Tab = 'home';
let statusFilter: Status | 'all' = 'all';
let siteFilter = '';
let historyShown = HISTORY_PAGE;
let detailId: string | undefined;
const art = () => settings.covers === 'on';
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const shortDomain = (d: string) => d.replace(/^www\./, '').replace(/\.[a-z]+$/, '');

// ---------- Appearance ----------

function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  root.dataset.density = settings.density;
  const a = ACCENTS[settings.accent] ?? ACCENTS.hanko;
  root.style.setProperty('--accent-light', a.light);
  root.style.setProperty('--accent-dark', a.dark);
}

// ---------- Header ----------

function greeting(hour: number, name: string): string {
  const who = name ? `, ${name}` : '';
  if (hour < 5) return `Late-night reading${who}?`;
  if (hour < 12) return `Good morning${who}`;
  if (hour < 17) return `Good afternoon${who}`;
  return `Good evening${who}`;
}

function renderClock() {
  const now = new Date();
  const clock = $('#clock');
  clock.hidden = settings.clock === 'off';
  if (!clock.hidden) {
    const opts: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
    if (settings.clock === '12') opts.hour12 = true;
    if (settings.clock === '24') opts.hourCycle = 'h23';
    const parts = new Intl.DateTimeFormat([], opts).formatToParts(now);
    const time = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
    const period = parts.find((p) => p.type === 'dayPeriod')?.value;
    clock.replaceChildren(time, period ? h('small', {}, period) : '');
  }
  $('#greeting').textContent = greeting(now.getHours(), settings.name.trim());
}

function renderSummary() {
  const el = $('#summary');
  if (!library.length) return el.replaceChildren('Your reading, remembered across every site.');
  const weekAgo = Date.now() - 7 * DAY;
  const chapters = library.reduce((n, s) => n + s.reads.filter((r) => r.at > weekAgo).length, 0);
  const reading = library.filter((s) => s.status === 'reading').length;
  const sites = new Set(library.flatMap((s) => Object.keys(s.sites))).size;
  el.replaceChildren(
    h('b', {}, String(chapters)), ` chapter${chapters === 1 ? '' : 's'} this week · `,
    h('b', {}, String(reading)), ` in progress · `,
    h('b', {}, String(sites)), ` site${sites === 1 ? '' : 's'}`,
  );
}

/** Sites by most recent read: [domain, lastReadAt, series count]. */
function siteList(items: Series[]): Array<[string, { series: number; last: number }]> {
  const byDomain = new Map<string, { series: number; last: number }>();
  for (const s of items) {
    for (const [domain, p] of Object.entries(s.sites)) {
      const d = byDomain.get(domain) ?? { series: 0, last: 0 };
      d.series++;
      d.last = Math.max(d.last, p.lastReadAt);
      byDomain.set(domain, d);
    }
  }
  return [...byDomain].sort((a, b) => b[1].last - a[1].last);
}

function renderQuickLinks() {
  const sites = settings.sections.quickLinks ? siteList(library).slice(0, QUICK_LINKS) : [];
  const quick = $('#quick');
  quick.hidden = sites.length === 0;
  quick.replaceChildren(...sites.map(([domain]) => h('a', { class: 'quick-link', href: `https://${domain}/`, title: domain }, siteIcon(domain), h('span', {}, shortDomain(domain)))));
}

/** A soft, blurred copy of the last-read series' cover behind the header. */
function renderBackdrop() {
  const bg = $('#hero-bg');
  const s = settings.backdrop && art() ? [...library].sort((a, b) => b.lastReadAt - a.lastReadAt).find((x) => x.cover && /^https:\/\//.test(x.cover.url)) : undefined;
  const current = bg.querySelector('img')?.getAttribute('src');
  if (!s) {
    bg.replaceChildren();
    $('#hero').classList.remove('has-backdrop');
    return;
  }
  if (current === s.cover!.url) return;
  const img = h('img', { alt: '', referrerpolicy: 'no-referrer', decoding: 'async', src: s.cover!.url });
  img.addEventListener('load', () => $('#hero').classList.add('has-backdrop'));
  img.addEventListener('error', () => {
    img.remove();
    $('#hero').classList.remove('has-backdrop');
  });
  bg.replaceChildren(img);
}

// ---------- Tabs ----------

function setTab(next: Tab, push = true) {
  tab = next;
  for (const b of document.querySelectorAll<HTMLButtonElement>('#tabs [data-tab]')) {
    const on = b.dataset.tab === tab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  for (const p of document.querySelectorAll<HTMLElement>('.panel')) p.hidden = p.dataset.panel !== tab;
  if (push) history.replaceState(null, '', tab === 'home' ? location.pathname : `#${tab}`);
  render();
}

// ---------- Filtering ----------

function matches(s: Series): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return s.title.toLowerCase().includes(q) || s.keys.some((k) => k.includes(q)) || Object.keys(s.sites).some((d) => d.includes(q));
}

function lastSite(s: Series): string {
  return Object.entries(s.sites).sort((a, b) => b[1].lastReadAt - a[1].lastReadAt)[0]?.[0] ?? '';
}

// ---------- Covers ----------

/** Drawn cover (title on a coloured volume), or real art when covers are on. */
function cover(s: Series, withNumber: boolean): HTMLElement {
  const el = h('div', { class: 'cover', style: `--h:${hueOf(s.title)}` }, h('span', { class: 'cover-title' }, s.title));
  if (withNumber) el.append(h('span', { class: 'cover-num' }, h('small', {}, 'CH.'), h('strong', {}, formatChapter(s.lastChapter))));
  if (art() && s.cover && /^https:\/\//.test(s.cover.url)) {
    const img = h('img', { class: 'cover-art', alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', src: s.cover.url });
    img.addEventListener('error', () => {
      el.classList.remove('has-art');
      img.remove();
    });
    el.classList.add('has-art');
    el.prepend(img);
  }
  return el;
}

// ---------- Home: continue reading ----------

function volume(s: Series): HTMLElement {
  const domain = lastSite(s);
  const next = nextChapterUrl(s.lastUrl, s.lastChapter);
  return h(
    'div',
    { class: 'volume' },
    h('a', { class: 'cover-link', href: s.lastUrl, title: `Continue ${s.title} · ${s.lastLabel} on ${domain}` }, cover(s, true), h('span', { class: 'cover-go' }, 'Continue')),
    next ? h('a', { class: 'next-pill', href: next, title: `Open chapter ${formatChapter(s.lastChapter + 1)} (worked out from the last chapter's address)` }, `Ch. ${formatChapter(s.lastChapter + 1)} ›`) : null,
    h(
      'div',
      { class: 'vol-meta' },
      h('button', { class: 'name link', type: 'button', title: `Details for ${s.title}`, onclick: () => openDetail(s.id) }, s.title),
      h('div', { class: 'sub', title: `Last read ${fmtFull(s.lastReadAt)}` }, siteIcon(domain), `${shortDomain(domain)} · ${ago(s.lastReadAt)}`),
    ),
  );
}

function renderShelf(items: Series[]) {
  const reading = items.filter((s) => s.status === 'reading').sort((a, b) => b.lastReadAt - a.lastReadAt);
  $('#continue').hidden = !settings.sections.shelf || reading.length === 0;
  $('#continue-count').textContent = reading.length > SHELF_SIZE ? `${SHELF_SIZE} of ${reading.length}` : '';
  $('#shelf').replaceChildren(...reading.slice(0, SHELF_SIZE).map(volume));
  updateShelfArrows();
}

function updateShelfArrows() {
  const shelf = $('#shelf');
  const overflow = shelf.scrollWidth > shelf.clientWidth + 4;
  // Scroll snapping can leave a few pixels of offset at either end.
  $('.shelf-arrow.prev').hidden = !overflow || shelf.scrollLeft <= 12;
  $('.shelf-arrow.next').hidden = !overflow || shelf.scrollLeft + shelf.clientWidth >= shelf.scrollWidth - 12;
}

// ---------- Library: grid ----------

function sorted(items: Series[]): Series[] {
  const by: Record<Settings['librarySort'], (a: Series, b: Series) => number> = {
    recent: (a, b) => b.lastReadAt - a.lastReadAt,
    title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }),
    chapters: (a, b) => b.reads.length - a.reads.length || b.lastReadAt - a.lastReadAt,
    added: (a, b) => b.createdAt - a.createdAt,
  };
  return [...items].sort(by[settings.librarySort] ?? by.recent);
}

function card(s: Series): HTMLElement {
  const next = nextChapterUrl(s.lastUrl, s.lastChapter);
  const domain = lastSite(s);
  return h(
    'article',
    { class: 'card', 'data-id': s.id },
    h('button', { class: 'card-cover', type: 'button', 'aria-label': `Details for ${s.title}`, onclick: () => openDetail(s.id) }, cover(s, false), h('span', { class: `pill st-${s.status}` }, STATUS_LABEL[s.status])),
    h('button', { class: 'card-title link', type: 'button', title: s.title, onclick: () => openDetail(s.id) }, s.title),
    h('div', { class: 'card-sub', title: `Last read ${fmtFull(s.lastReadAt)} on ${domain}` }, siteIcon(domain), `${s.lastLabel} · ${ago(s.lastReadAt)}`),
    h(
      'div',
      { class: 'card-actions' },
      h('a', { class: 'mini-btn', href: s.lastUrl }, 'Continue'),
      next ? h('a', { class: 'mini-btn', href: next, title: `Chapter ${formatChapter(s.lastChapter + 1)}` }, 'Next ›') : null,
    ),
  );
}

function renderLibrary(items: Series[]) {
  $('#library-count').textContent = library.length ? String(library.length) : '';
  const bySite = siteFilter ? items.filter((s) => siteFilter in s.sites) : items;

  // Status chips with counts
  const count = (st: Status | 'all') => (st === 'all' ? bySite.length : bySite.filter((s) => s.status === st).length);
  const board = settings.libraryView === 'board';
  $('#status-filter').hidden = board;
  $('#status-filter').replaceChildren(
    ...(['all', ...COLUMNS.map((c) => c.status)] as Array<Status | 'all'>).map((st) =>
      h('button', { type: 'button', class: 'chip-btn', 'aria-pressed': String(statusFilter === st), onclick: () => { statusFilter = st; render(); } }, st === 'all' ? 'All' : STATUS_LABEL[st], h('span', { class: 'n' }, String(count(st)))),
    ),
  );

  // Site filter (rebuilt only when the list of sites changes)
  const sites = siteList(library).map(([d]) => d);
  const sel = $<HTMLSelectElement>('#site-filter');
  if (sel.dataset.sites !== sites.join('|')) {
    sel.dataset.sites = sites.join('|');
    sel.replaceChildren(h('option', { value: '' }, 'All sites'), ...sites.map((d) => h('option', { value: d }, d)));
  }
  if (siteFilter && !sites.includes(siteFilter)) siteFilter = '';
  sel.value = siteFilter;
  $<HTMLSelectElement>('#sort').value = settings.librarySort;
  $<HTMLSelectElement>('#sort').disabled = board;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-view]')) b.setAttribute('aria-pressed', String(b.dataset.view === settings.libraryView));

  $('#grid').hidden = board;
  $('#board').hidden = !board;
  $('#board-hint').hidden = !board;
  if (board) {
    $('#board').replaceChildren(...COLUMNS.map((c) => column(c.status, c.color, bySite)));
  } else {
    const list = sorted(statusFilter === 'all' ? bySite : bySite.filter((s) => s.status === statusFilter));
    $('#grid').replaceChildren(...(list.length ? list.map(card) : [h('p', { class: 'muted grid-empty' }, library.length ? 'No series match these filters.' : 'Nothing here yet.')]));
  }
}

// ---------- Library: board ----------

function row(s: Series): HTMLElement {
  const sites = Object.entries(s.sites).sort((a, b) => b[1].lastReadAt - a[1].lastReadAt);
  const select = h(
    'select',
    { 'aria-label': `Status of ${s.title}`, title: 'Move to…' },
    ...COLUMNS.map((c) => h('option', { value: c.status, selected: c.status === s.status }, STATUS_LABEL[c.status])),
  );
  select.addEventListener('change', () => setStatus(s.id, select.value as Status));

  const el = h(
    'div',
    { class: 'row', draggable: 'true', 'data-id': s.id, style: `--h:${hueOf(s.title)}` },
    h('span', { class: 'bar' }),
    h(
      'div',
      { style: 'min-width:0' },
      h('a', { class: 'name', href: s.lastUrl, title: `Continue at ${s.lastLabel}` }, s.title),
      h(
        'div',
        { class: 'sub' },
        h('span', { title: `Last read ${fmtFull(s.lastReadAt)}` }, `${s.lastLabel} · ${ago(s.lastReadAt)}`),
        ...sites.slice(0, 3).map(([domain, p]) => h('a', { class: 'chip', href: p.lastUrl, title: `${p.lastLabel} on ${domain}` }, siteIcon(domain), shortDomain(domain))),
      ),
    ),
    select,
  );
  el.addEventListener('dragstart', (e: DragEvent) => {
    e.dataTransfer?.setData('text/x-tankobon', s.id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));
  el.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a, select')) return;
    openDetail(s.id);
  });
  return el;
}

function column(status: Status, color: string, items: Series[]): HTMLElement {
  const list = sorted(items.filter((s) => s.status === status));
  const col = h(
    'section',
    { class: 'col', 'data-status': status, 'aria-label': STATUS_LABEL[status] },
    h('div', { class: 'col-head' }, h('span', {}, h('span', { class: 'dot', style: `--c:${color}` }), STATUS_LABEL[status]), h('span', { class: 'count' }, String(list.length))),
    list.length ? h('div', { class: 'rows' }, ...list.map(row)) : h('div', { class: 'col-empty' }, 'Drop a series here'),
  );
  col.addEventListener('dragover', (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('text/x-tankobon')) return;
    e.preventDefault();
    col.classList.add('drop');
  });
  col.addEventListener('dragleave', (e: DragEvent) => {
    if (!col.contains(e.relatedTarget as Node)) col.classList.remove('drop');
  });
  col.addEventListener('drop', (e: DragEvent) => {
    e.preventDefault();
    col.classList.remove('drop');
    const id = e.dataTransfer?.getData('text/x-tankobon');
    if (id) void setStatus(id, status);
  });
  return col;
}

async function setStatus(id: string, status: Status) {
  const s = library.find((x) => x.id === id);
  if (!s || s.status === status) return;
  s.status = status; // optimistic; the storage change re-renders with the saved value
  render();
  await send({ type: 'updateSeries', id, patch: { status } });
}

// ---------- Stats ----------

const PERSONA_HINT: Record<TimeOfDay, string> = {
  'Early bird': 'most chapters before 10 am',
  'Daytime reader': 'most chapters 10 am – 6 pm',
  'Evening reader': 'most chapters 6 – 11 pm',
  'Night owl': 'most chapters after 11 pm',
};

function tile(label: string, value: string, sub?: Node | string): HTMLElement {
  return h('div', { class: 'stat' }, h('div', { class: 'stat-label' }, label), h('div', { class: 'stat-value' }, value), sub ? h('div', { class: 'stat-sub' }, sub) : null);
}

function renderActivity(entries: Entry[]) {
  $('#activity-wrap').hidden = entries.length === 0;
  if (!entries.length) return;
  const now = Date.now();
  const days = perDay(entries);
  const { current, best } = streaks(days, now);
  const today = startOfDay(now);
  const weekStart = today - ((new Date(today).getDay() + 6) % 7) * DAY;
  const monthStart = new Date(new Date(today).getFullYear(), new Date(today).getMonth(), 1).getTime();
  const thisWeek = entries.filter((e) => e.at >= weekStart).length;
  const lastWeek = entries.filter((e) => e.at >= weekStart - 7 * DAY && e.at < weekStart).length;
  const thisMonth = entries.filter((e) => e.at >= monthStart).length;
  const top = topSeries(entries, monthStart);
  const persona = timeOfDay(entries);
  const sites = new Set(entries.map((e) => e.domain)).size;
  const series = new Set(entries.map((e) => e.series.id)).size;

  // A span, not a button: it has to stay inline so a long title truncates with an ellipsis.
  const topLink =
    top &&
    h('span', { class: 'link', role: 'button', tabindex: '0', title: `${top.series.title}: ${plural(top.chapters, 'chapter')} this month`, onclick: () => openDetail(top.series.id), onkeydown: (e: KeyboardEvent) => e.key === 'Enter' && openDetail(top.series.id) }, top.series.title);
  $('#stats').replaceChildren(
    tile('Streak', plural(current, 'day'), best > current ? `Best: ${plural(best, 'day')}` : current ? 'Your best yet' : 'Read a chapter to start one'),
    tile('This week', plural(thisWeek, 'chapter'), lastWeek ? `${plural(lastWeek, 'chapter')} last week` : 'Since Monday'),
    tile('This month', plural(thisMonth, 'chapter'), topLink ? h('span', {}, 'Most read: ', topLink) : new Date(now).toLocaleDateString([], { month: 'long' })),
    tile('All time', plural(entries.length, 'chapter'), `${series.toLocaleString()} series · ${plural(sites, 'site')}`),
    persona ? tile('You are', persona, PERSONA_HINT[persona]) : tile('Tracking since', fmtDay(entries[entries.length - 1]!.at), ago(entries[entries.length - 1]!.at)),
  );

  const grid = heatmap(days, HEAT_WEEKS, now);
  const cells = grid.flat().filter(Boolean) as Array<{ day: number; count: number }>;
  const max = Math.max(0, ...cells.map((c) => c.count));
  const active = cells.filter((c) => c.count > 0).length;
  $('#heat-range').textContent = `${plural(active, 'reading day')} in the last year`;
  const heat = $('#heat');
  heat.setAttribute('aria-label', `Chapters per day for the last ${HEAT_WEEKS} weeks`);
  let lastMonth = -1;
  heat.replaceChildren(
    h('div', { class: 'heat-days muted' }, h('span', {}, 'Mon'), h('span', {}), h('span', {}, 'Wed'), h('span', {}), h('span', {}, 'Fri'), h('span', {}), h('span', {})),
    ...grid.map((week) => {
      const first = week.find(Boolean);
      const m = first ? new Date(first.day).getMonth() : -1;
      const label = m !== lastMonth && first && new Date(first.day).getDate() <= 7 ? new Date(first.day).toLocaleDateString([], { month: 'short' }) : '';
      if (label) lastMonth = m;
      return h(
        'div',
        { class: 'heat-week' },
        h('span', { class: 'heat-month muted' }, label),
        ...week.map((c) =>
          c
            ? h('i', { class: `l${level(c.count, max)}${dayKey(c.day) === dayKey(now) ? ' today' : ''}`, title: `${c.count ? plural(c.count, 'chapter') : 'No chapters'} · ${new Date(c.day).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}` })
            : h('i', { class: 'future' }),
        ),
      );
    }),
  );
  heat.scrollLeft = heat.scrollWidth; // narrow screens: show the most recent weeks
}

function renderSites(items: Series[]) {
  const sites = siteList(items);
  $('#sites-wrap').hidden = sites.length === 0;
  $('#sites').replaceChildren(
    ...sites.map(([domain, d]) =>
      h('a', { class: 'site', href: `https://${domain}/` }, siteIcon(domain), h('div', {}, h('div', { class: 'domain' }, domain), h('div', { class: 'sub' }, `${d.series} series · ${ago(d.last)}`))),
    ),
  );
}

// ---------- History ----------

interface Session {
  series: Series;
  reads: Entry[]; // newest first
}

/** Back-to-back chapters of the same series on the same day become one entry ("Chapter 420 → 431"). */
function sessions(entries: Entry[]): Session[] {
  const out: Session[] = [];
  for (const e of entries) {
    const last = out[out.length - 1];
    if (last && last.series === e.series && dayKey(last.reads[0]!.at) === dayKey(e.at)) last.reads.push(e);
    else out.push({ series: e.series, reads: [e] });
  }
  return out;
}

function historyItem(sess: Session): HTMLElement {
  const newest = sess.reads[0]!;
  const oldest = sess.reads[sess.reads.length - 1]!;
  const n = sess.reads.length;
  const chapters = sess.reads.map((r) => r.chapter);
  const label = n === 1 ? newest.label : `Chapters ${formatChapter(Math.min(...chapters))} → ${formatChapter(Math.max(...chapters))}`;
  const domains = [...new Set(sess.reads.map((r) => r.domain))];
  return h(
    'div',
    { class: 'h-item' },
    h('time', { class: 'h-time', datetime: new Date(newest.at).toISOString(), title: n > 1 ? `${fmtFull(oldest.at)} – ${fmtTime(newest.at)}` : fmtFull(newest.at) }, fmtTime(newest.at)),
    coverThumb(sess.series, art()),
    h(
      'div',
      { class: 'h-body' },
      h('button', { class: 'h-title link', type: 'button', onclick: () => openDetail(sess.series.id) }, sess.series.title),
      h(
        'div',
        { class: 'h-sub' },
        h('a', { href: newest.url, title: `Open ${newest.label} on ${newest.domain}` }, label),
        n > 1 ? h('span', { class: 'muted' }, ` · ${n} chapters`) : null,
        ...domains.map((d) => h('span', { class: 'chip static' }, siteIcon(d), shortDomain(d))),
      ),
    ),
  );
}

/** History grouped by day into `target`, limited to `limit` entries (back-to-back chapters count as one). */
function renderHistoryInto(target: HTMLElement, entries: Entry[], limit: number): boolean {
  const all = sessions(entries);
  const groups: HTMLElement[] = [];
  let day = '';
  let list: HTMLElement | undefined;
  for (const sess of all.slice(0, limit)) {
    const key = dayKey(sess.reads[0]!.at);
    if (key !== day) {
      day = key;
      const count = entries.filter((e) => dayKey(e.at) === key).length;
      list = h('div', { class: 'h-list' });
      groups.push(h('div', { class: 'h-day' }, h('div', { class: 'h-day-head' }, h('b', {}, fmtDay(sess.reads[0]!.at)), h('span', { class: 'muted' }, plural(count, 'chapter'))), list));
    }
    list!.append(historyItem(sess));
  }
  target.replaceChildren(...(groups.length ? groups : [h('p', { class: 'muted' }, query ? 'No chapters match.' : 'Nothing read yet.')]));
  return all.length > limit;
}

// ---------- Home: side lists ----------

function miniItem(s: Series, sub: string, subTitle: string): HTMLElement {
  return h(
    'button',
    { class: 'mini', type: 'button', onclick: () => openDetail(s.id) },
    coverThumb(s, art()),
    h('span', { class: 'mini-body' }, h('span', { class: 'mini-title' }, s.title), h('span', { class: 'mini-sub muted', title: subTitle }, sub)),
  );
}

function renderSide(items: Series[]) {
  const now = Date.now();
  const dust = settings.sections.dust
    ? items.filter((s) => s.status === 'reading' && now - s.lastReadAt > DUST_DAYS * DAY).sort((a, b) => a.lastReadAt - b.lastReadAt).slice(0, 5)
    : [];
  $('#dust-wrap').hidden = dust.length === 0;
  $('#dust').replaceChildren(...dust.map((s) => miniItem(s, `${s.lastLabel} · ${ago(s.lastReadAt)}`, `Last read ${fmtFull(s.lastReadAt)}`)));

  const added = settings.sections.added ? [...items].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5) : [];
  $('#new-wrap').hidden = added.length === 0;
  $('#new').replaceChildren(...added.map((s) => miniItem(s, `Added ${fmtDay(s.createdAt).replace(/^(Today|Yesterday)$/, (m) => m.toLowerCase())}`, `First read ${fmtFull(s.createdAt)}`)));
}

function renderHome(items: Series[], entries: Entry[]) {
  renderShelf(items);
  const showRecent = settings.sections.recent && entries.length > 0;
  $('#recent-wrap').hidden = !showRecent;
  if (showRecent) renderHistoryInto($('#recent'), entries, RECENT_SESSIONS);
  renderSide(items);
  const sideEmpty = $('#dust-wrap').hidden && $('#new-wrap').hidden;
  $('#home-split').hidden = !showRecent && sideEmpty;
  $('#home-split').classList.toggle('single', !showRecent || sideEmpty);
}

// ---------- Series detail ----------

function openDetail(id: string) {
  detailId = id;
  renderDetail();
  const dlg = $<HTMLDialogElement>('#detail');
  if (!dlg.open) dlg.showModal();
}

function renderDetail() {
  const dlg = $<HTMLDialogElement>('#detail');
  const s = library.find((x) => x.id === detailId);
  if (!s) {
    if (dlg.open) dlg.close();
    return;
  }
  const reads = [...s.reads].sort((a, b) => b.at - a.at);
  const sites = Object.entries(s.sites).sort((a, b) => b[1].lastReadAt - a[1].lastReadAt);
  const next = nextChapterUrl(s.lastUrl, s.lastChapter);
  const select = h('select', { 'aria-label': 'Status' }, ...COLUMNS.map((c) => h('option', { value: c.status, selected: c.status === s.status }, STATUS_LABEL[c.status])));
  select.addEventListener('change', () => setStatus(s.id, select.value as Status));

  dlg.replaceChildren(
    h('button', { class: 'd-close', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, '×'),
    h(
      'header',
      { class: 'd-head' },
      coverThumb(s, art(), 'd-cover'),
      h(
        'div',
        { class: 'd-info' },
        h('h2', { id: 'detail-title' }, s.title),
        h('p', { class: 'muted' }, `${s.lastLabel} · last read ${fmtDay(s.lastReadAt).replace(/^(Today|Yesterday)$/, (m) => m.toLowerCase())}, ${fmtTime(s.lastReadAt)}`),
        h(
          'dl',
          { class: 'd-facts' },
          h('div', {}, h('dt', {}, 'Chapters logged'), h('dd', {}, s.reads.length.toLocaleString())),
          h('div', {}, h('dt', {}, 'Sites'), h('dd', {}, String(sites.length))),
          h('div', {}, h('dt', {}, 'Tracking since'), h('dd', { title: fmtFull(s.createdAt) }, new Date(s.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }))),
        ),
        h(
          'div',
          { class: 'd-actions' },
          h('a', { class: 'btn primary', href: s.lastUrl }, `Continue ${s.lastLabel}`),
          next ? h('a', { class: 'btn', href: next, title: "Worked out from the last chapter's address" }, `Next: Chapter ${formatChapter(s.lastChapter + 1)} ›`) : null,
          select,
          s.cover?.sourceUrl ? h('a', { class: 'btn ghost', href: s.cover.sourceUrl, target: '_blank', rel: 'noreferrer' }, 'AniList ↗') : null,
        ),
      ),
    ),
    h('h3', {}, 'Where you read it'),
    h(
      'table',
      { class: 'd-sites' },
      ...sites.map(([domain, p]) =>
        h('tr', {}, h('td', {}, h('span', { class: 'chip static' }, siteIcon(domain), domain)), h('td', {}, h('a', { href: p.lastUrl }, p.lastLabel)), h('td', { class: 'muted', title: fmtFull(p.lastReadAt) }, `${fmtDay(p.lastReadAt)}, ${fmtTime(p.lastReadAt)}`)),
      ),
    ),
    h('h3', {}, 'Chapter history'),
    h(
      'ol',
      { class: 'd-reads' },
      ...reads.map((r) =>
        h('li', {}, h('a', { href: r.url }, r.label), h('span', { class: 'muted' }, r.domain), h('time', { class: 'muted', datetime: new Date(r.at).toISOString(), title: fmtFull(r.at) }, `${fmtDay(r.at)}, ${fmtTime(r.at)}`)),
      ),
    ),
  );
}

// ---------- Settings ----------

let saveTimer: ReturnType<typeof setTimeout> | undefined;
let pending: Partial<Settings> = {};
/** Apply a change now; save it shortly after (changes made in quick succession are saved together). */
function updateSettings(patch: Partial<Settings>, { rerender = true, delay = 0 } = {}) {
  settings = { ...settings, ...patch };
  pending = { ...pending, ...patch };
  applyAppearance();
  renderClock();
  if (rerender) render();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const p = pending;
    pending = {};
    void send({ type: 'setSettings', patch: p });
  }, delay);
}

function segmented<T extends string>(label: string, name: string, options: Array<[T, string]>, value: T, onChange: (v: T) => void): HTMLElement {
  return h(
    'div',
    { class: 's-row' },
    h('span', { class: 's-label', id: `lbl-${name}` }, label),
    h(
      'div',
      { class: 'seg text', role: 'radiogroup', 'aria-labelledby': `lbl-${name}` },
      ...options.map(([v, text]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === value), onclick: () => onChange(v) }, text)),
    ),
  );
}

function toggle(label: string, checked: boolean, onChange: (on: boolean) => void, hint?: string): HTMLElement {
  const input = h('input', { type: 'checkbox', checked, class: 'switch' }) as HTMLInputElement;
  input.addEventListener('change', () => onChange(input.checked));
  return h('label', { class: 's-row toggle' }, h('span', { class: 's-label' }, label, hint ? h('small', {}, hint) : null), input);
}

const SECTION_LABEL: Record<HomeSection, string> = {
  quickLinks: 'Quick links to your sites',
  shelf: 'Continue reading',
  recent: 'Recently read',
  dust: 'Gathering dust',
  added: 'Recently added',
};

function renderSettings() {
  const dlg = $<HTMLDialogElement>('#settings');
  const name = h('input', { type: 'text', value: settings.name, placeholder: 'Your name', maxlength: '30', 'aria-label': 'Your name', class: 's-input' }) as HTMLInputElement;
  name.addEventListener('input', () => updateSettings({ name: name.value }, { rerender: false, delay: 400 }));

  dlg.replaceChildren(
    h('button', { class: 'd-close', type: 'button', 'aria-label': 'Close', onclick: () => dlg.close() }, '×'),
    h('h2', { id: 'settings-title' }, 'Settings'),

    h('h3', {}, 'Appearance'),
    segmented('Theme', 'theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark'], ['ink', 'Ink']], settings.theme, (theme) => { updateSettings({ theme }); renderSettings(); }),
    h(
      'div',
      { class: 's-row' },
      h('span', { class: 's-label', id: 'lbl-accent' }, 'Accent'),
      h(
        'div',
        { class: 'swatches', role: 'radiogroup', 'aria-labelledby': 'lbl-accent' },
        ...(Object.entries(ACCENTS) as Array<[Settings['accent'], (typeof ACCENTS)[Settings['accent']]]>).map(([key, a]) =>
          h('button', { type: 'button', role: 'radio', class: 'swatch', title: a.name, 'aria-label': a.name, 'aria-checked': String(settings.accent === key), style: `--sw:${a.light};--sw-d:${a.dark}`, onclick: () => { updateSettings({ accent: key }); renderSettings(); } }),
        ),
      ),
    ),
    segmented('Density', 'density', [['comfortable', 'Comfortable'], ['compact', 'Compact']], settings.density, (density) => { updateSettings({ density }); renderSettings(); }),

    h('h3', {}, 'Header'),
    h('div', { class: 's-row' }, h('span', { class: 's-label' }, 'Greeting name'), name),
    segmented('Clock', 'clock', [['auto', 'Auto'], ['12', '12-hour'], ['24', '24-hour'], ['off', 'Off']], settings.clock, (clock) => { updateSettings({ clock }); renderSettings(); }),
    toggle('Cover backdrop', settings.backdrop, (backdrop) => updateSettings({ backdrop }), settings.covers === 'on' ? 'Blurred cover of your latest series' : 'Needs real covers turned on'),

    h('h3', {}, 'Home'),
    ...(Object.keys(SECTION_LABEL) as HomeSection[]).map((key) => toggle(SECTION_LABEL[key], settings.sections[key], (on) => updateSettings({ sections: { ...settings.sections, [key]: on } }))),

    h('h3', {}, 'Covers'),
    toggle('Real cover art', settings.covers === 'on', (on) => { void setCovers(on ? 'on' : 'off'); renderSettings(); }, 'From AniList. Only series titles are sent.'),

    h('h3', {}, 'Your data'),
    h(
      'div',
      { class: 's-actions' },
      h('button', { type: 'button', class: 'btn', onclick: openManage }, 'Backup & restore'),
      h('a', { class: 'btn ghost', href: 'https://tankobon.pages.dev/support/', target: '_blank', rel: 'noreferrer' }, 'Help'),
      h('a', { class: 'btn ghost', href: 'https://tankobon.pages.dev/privacy/', target: '_blank', rel: 'noreferrer' }, 'Privacy'),
    ),
  );
}

// ---------- Render ----------

async function setCovers(covers: Settings['covers']) {
  settings = { ...settings, covers };
  render();
  await send({ type: 'setSettings', patch: { covers } });
}

function render() {
  const items = library.filter(matches);
  const entries = allReads(items);
  renderSummary();
  renderQuickLinks();
  renderBackdrop();
  $('#covers-offer').hidden = !(settings.covers === 'ask' && library.length > 0 && tab === 'home');
  $('#empty').hidden = library.length > 0;
  $('#tabs').hidden = library.length === 0;
  $('#no-results').hidden = !(library.length && query && items.length === 0);

  if (tab === 'home') renderHome(items, entries);
  if (tab === 'library') renderLibrary(items);
  if (tab === 'history') {
    $('#history-count').textContent = entries.length ? `${plural(entries.length, 'chapter')} logged` : '';
    $('#history-more').hidden = !renderHistoryInto($('#history'), entries, historyShown);
  }
  if (tab === 'stats') {
    renderActivity(query ? allReads(library) : entries);
    renderSites(items);
  }
  $('#library-count').textContent = library.length ? String(library.length) : '';
  if (detailId && $<HTMLDialogElement>('#detail').open) renderDetail();
}

async function load() {
  [library, settings] = await Promise.all([listSeries(), getSettings()]);
  settings = { ...settings, ...pending }; // keep changes not yet saved
  applyAppearance();
  renderClock();
  render();
}

function openManage(e?: Event) {
  e?.preventDefault();
  void browser.tabs.create({ url: browser.runtime.getURL('/popup.html?full=1') });
}

// ---------- Wiring ----------

const q = $<HTMLInputElement>('#q');
q.addEventListener('input', () => {
  query = q.value.trim();
  if (query && tab === 'home') setTab('library');
  else render();
});
document.addEventListener('keydown', (e) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
  if (e.key === '/' && !typing && !document.querySelector('dialog[open]')) {
    e.preventDefault();
    q.focus();
  } else if (e.key === 'Escape' && document.activeElement === q) {
    q.value = '';
    query = '';
    render();
    q.blur();
  }
});

// Tabs: click, arrow keys, and #hash links
$('#tabs').addEventListener('click', (e) => {
  const b = (e.target as Element).closest<HTMLButtonElement>('[data-tab]');
  if (b) setTab(b.dataset.tab as Tab);
});
$('#tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  const i = TABS.indexOf(tab);
  const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length]!;
  setTab(next);
  $<HTMLButtonElement>(`#tabs [data-tab="${next}"]`).focus();
});
const tabFromHash = (): Tab => (TABS as readonly string[]).includes(location.hash.slice(1)) ? (location.hash.slice(1) as Tab) : 'home';
window.addEventListener('hashchange', () => setTab(tabFromHash(), false));

// Library toolbar
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-view]')) {
  b.addEventListener('click', () => updateSettings({ libraryView: b.dataset.view as Settings['libraryView'] }));
}
$<HTMLSelectElement>('#sort').addEventListener('change', (e) => updateSettings({ librarySort: (e.target as HTMLSelectElement).value as Settings['librarySort'] }));
$<HTMLSelectElement>('#site-filter').addEventListener('change', (e) => {
  siteFilter = (e.target as HTMLSelectElement).value;
  render();
});

// Shelf arrows
const shelf = $('#shelf');
shelf.addEventListener('scroll', updateShelfArrows, { passive: true });
window.addEventListener('resize', updateShelfArrows);
$('.shelf-arrow.prev').addEventListener('click', () => shelf.scrollBy({ left: -shelf.clientWidth * 0.8, behavior: 'smooth' }));
$('.shelf-arrow.next').addEventListener('click', () => shelf.scrollBy({ left: shelf.clientWidth * 0.8, behavior: 'smooth' }));

$('#manage').addEventListener('click', openManage);
$('#history-more').addEventListener('click', () => {
  historyShown += HISTORY_PAGE * 2;
  render();
});

// Dialogs: close on backdrop click
for (const id of ['#detail', '#settings']) {
  $<HTMLDialogElement>(id).addEventListener('click', (e) => {
    if (e.target === e.currentTarget) (e.currentTarget as HTMLDialogElement).close();
  });
}
$<HTMLDialogElement>('#detail').addEventListener('close', () => (detailId = undefined));
$('#open-settings').addEventListener('click', () => {
  renderSettings();
  $<HTMLDialogElement>('#settings').showModal();
});

$('#covers-yes').addEventListener('click', () => void setCovers('on'));
$('#covers-no').addEventListener('click', () => void setCovers('off'));

browser.storage.onChanged.addListener((_, area) => {
  if (area === 'local') void load();
});

setInterval(renderClock, 15_000);
tab = tabFromHash();
void load().then(() => {
  setTab(tab, false);
  // Pick up series added while covers were off, or restored from a backup.
  if (settings.covers === 'on') void send({ type: 'fetchCovers' });
});
