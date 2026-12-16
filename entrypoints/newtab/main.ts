import { browser } from 'wxt/browser';
import { DEFAULT_SETTINGS, getSettings, listSeries, NOTE_MAX, type HomeSection, type Series, type SeriesPatch, type Settings, type Status } from '@/lib/library';
import { nextChapterUrl } from '@/lib/nexturl';
import { sampleLibrary } from '@/lib/sample';
import {
  allReads, byWeekday, dayKey, finishedIn, genreBreakdown, goalProgress, heatmap, level, longestBinge, perDay, perSite, rhythm, rhythmToday, startOfDay, streaks, timeOfDay, topSeries, weekdayOf, WEEKDAYS,
  type Entry, type GoalPeriod, type TimeOfDay,
} from '@/lib/stats';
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
let genreFilter = '';
let historyShown = HISTORY_PAGE;
let detailId: string | undefined;
/** Showing the made-up sample library (first run only); nothing is saved while it's on. */
let preview = false;
let sample: Series[] = [];
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const art = () => settings.covers === 'on';
const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
const shortDomain = (d: string) => d.replace(/^www\./, '').replace(/\.[a-z]+$/, '');
const genresOf = (s: Series) => s.cover?.genres ?? [];
/** "A", "A and B", "A, B and C" */
function joinNodes(nodes: Node[]): Node[] {
  return nodes.flatMap((n, i) => (i === 0 ? [n] : [document.createTextNode(i === nodes.length - 1 ? ' and ' : ', '), n]));
}

/** Optimistic local update, then save. */
async function patchSeries(id: string, patch: SeriesPatch) {
  const s = library.find((x) => x.id === id);
  if (!s) return;
  Object.assign(s, patch);
  render();
  if (!preview) await send({ type: 'updateSeries', id, patch });
}

// ---------- Preview, toast, navigation ----------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 2600);
}

/** Open a reading page in this tab (blocked in the sample preview). */
function go(url: string) {
  if (preview) return toast('Links are turned off in the sample preview.');
  location.href = url;
}

function startPreview() {
  preview = true;
  sample = sampleLibrary();
  library = sample;
  setTab('home');
  $<HTMLButtonElement>('#preview-exit').focus();
}

function exitPreview() {
  preview = false;
  sample = [];
  detailId = undefined;
  for (const d of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) d.close();
  void load().then(() => setTab('home'));
}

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

let enterTimer: ReturnType<typeof setTimeout> | undefined;
function setTab(next: Tab, push = true) {
  tab = next;
  // Play the entrance animation once per tab switch, not on every re-render.
  document.body.classList.add('entering');
  clearTimeout(enterTimer);
  enterTimer = setTimeout(() => document.body.classList.remove('entering'), 900);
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

function volume(s: Series, i: number): HTMLElement {
  const domain = lastSite(s);
  const next = nextChapterUrl(s.lastUrl, s.lastChapter);
  return h(
    'div',
    { class: 'volume', style: `--i:${Math.min(i, 10)}` },
    h('a', { class: 'cover-link', href: s.lastUrl, title: `Continue ${s.title} · ${s.lastLabel} on ${domain}` }, cover(s, true), h('span', { class: 'cover-go' }, 'Continue'), i < 9 ? h('kbd', { class: 'vol-key', title: `Shortcut: ${i + 1}` }, String(i + 1)) : null),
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
    rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.lastReadAt - a.lastReadAt,
  };
  return [...items].sort(by[settings.librarySort] ?? by.recent);
}

function card(s: Series, i: number): HTMLElement {
  const next = nextChapterUrl(s.lastUrl, s.lastChapter);
  const domain = lastSite(s);
  return h(
    'article',
    { class: 'card', 'data-id': s.id, style: `--i:${Math.min(i, 14)}` },
    h('button', { class: 'card-cover', type: 'button', 'aria-label': `Details for ${s.title}`, onclick: () => openDetail(s.id) }, cover(s, false), h('span', { class: `pill st-${s.status}` }, STATUS_LABEL[s.status]), s.rating ? h('span', { class: 'card-stars', title: `Rated ${s.rating} of 5` }, `★ ${s.rating}`) : null),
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
  const genres = genreList();
  if (genreFilter && !genres.some(([g]) => g === genreFilter)) genreFilter = '';
  const gsel = $<HTMLSelectElement>('#genre-filter');
  gsel.hidden = genres.length === 0;
  if (gsel.dataset.genres !== genres.map(([g, n]) => g + n).join('|')) {
    gsel.dataset.genres = genres.map(([g, n]) => g + n).join('|');
    gsel.replaceChildren(h('option', { value: '' }, 'All genres'), ...genres.map(([g, n]) => h('option', { value: g }, `${g} (${n})`)));
  }
  gsel.value = genreFilter;
  const bySite = items.filter((s) => (!siteFilter || siteFilter in s.sites) && (!genreFilter || genresOf(s).includes(genreFilter)));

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

/** Genres in the library with series counts, most common first. */
function genreList(): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const s of library) for (const g of genresOf(s)) m.set(g, (m.get(g) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function showGenre(genre: string) {
  genreFilter = genre;
  statusFilter = 'all';
  if (settings.libraryView === 'board') settings = { ...settings, libraryView: 'grid' };
  $<HTMLDialogElement>('#detail').close();
  setTab('library');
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
  if (status === 'completed') s.completedAt = Date.now();
  render();
  if (!preview) await send({ type: 'updateSeries', id, patch: { status } });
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

function renderRhythm(items: Series[]) {
  const due = settings.sections.rhythm ? rhythmToday(items).slice(0, 3) : [];
  const el = $('#rhythm');
  el.hidden = due.length === 0;
  if (!due.length) return;
  const day = WEEKDAYS[weekdayOf(Date.now())]!;
  const links = due.map(({ series: s, weeks }) => {
    const next = nextChapterUrl(s.lastUrl, s.lastChapter);
    return h('a', { href: next ?? s.lastUrl, title: `${next ? `Chapter ${formatChapter(s.lastChapter + 1)}` : `Continue ${s.lastLabel}`} · read on ${day}s ${weeks} of the last 12 weeks` }, s.title);
  });
  el.replaceChildren(h('span', { class: 'rhythm-day' }, day.slice(0, 3)), h('p', {}, `It's ${day}. You usually read `, ...joinNodes(links), ` on ${day}s.`));
}

function renderHome(items: Series[], entries: Entry[]) {
  renderRhythm(items);
  renderShelf(items);
  const showRecent = settings.sections.recent && entries.length > 0;
  $('#recent-wrap').hidden = !showRecent;
  if (showRecent) renderHistoryInto($('#recent'), entries, RECENT_SESSIONS);
  renderSide(items);
  const sideEmpty = $('#dust-wrap').hidden && $('#new-wrap').hidden;
  $('#home-split').hidden = !showRecent && sideEmpty;
  $('#home-split').classList.toggle('single', !showRecent || sideEmpty);
}

// ---------- Reading goal ----------

const periodText = (p: GoalPeriod, now = Date.now()) => (p === 'week' ? 'this week' : p === 'month' ? `in ${new Date(now).toLocaleDateString([], { month: 'long' })}` : `in ${new Date(now).getFullYear()}`);

function ring(done: number, target: number, cls: string): HTMLElement {
  const pct = target ? Math.min(100, (done / target) * 100) : 0;
  return h('span', { class: `ring ${cls}${done >= target ? ' done' : ''}`, style: `--p:${pct.toFixed(1)}`, role: 'img', 'aria-label': `${Math.round(pct)}% of goal` }, cls === 'big' ? h('b', {}, `${Math.floor(pct)}%`) : null);
}

function goalControls(): HTMLElement {
  const g = settings.goal;
  const period = h('select', { 'aria-label': 'Goal period' }, ...(['week', 'month', 'year'] as GoalPeriod[]).map((v) => h('option', { value: v, selected: g.period === v }, `per ${v}`))) as HTMLSelectElement;
  const target = h('input', { type: 'number', min: '0', max: '100000', step: '1', inputmode: 'numeric', placeholder: 'e.g. 300', value: g.target ? String(g.target) : '', 'aria-label': 'Chapter target', class: 's-input goal-input' }) as HTMLInputElement;
  const save = () => updateSettings({ goal: { period: period.value as GoalPeriod, target: Math.max(0, Math.min(100_000, Math.round(Number(target.value) || 0))) } });
  period.addEventListener('change', save);
  target.addEventListener('change', save);
  return h('span', { class: 'goal-controls' }, target, period);
}

function renderGoalMini(entries: Entry[]) {
  const { period, target } = settings.goal;
  const el = $('#goal-mini');
  el.hidden = !(target > 0 && settings.sections.goal && entries.length > 0);
  if (el.hidden) return;
  const g = goalProgress(entries, period, target);
  el.title = `${g.done} of ${target} chapters ${periodText(period)}`;
  el.replaceChildren(ring(g.done, target, 'small'), h('span', {}, h('b', {}, g.done.toLocaleString()), ` / ${target.toLocaleString()} chapters ${periodText(period)}`));
}

function renderGoal(entries: Entry[]) {
  const { period, target } = settings.goal;
  const card = $('#goal-card');
  $('#goal-wrap').hidden = entries.length === 0;
  if (!target) {
    $('#goal-range').textContent = '';
    card.replaceChildren(h('div', { class: 'goal-text' }, h('b', {}, 'Set a reading goal'), h('p', { class: 'muted' }, 'Pick a chapter target for the week, month or year and track it here and in the header.')), goalControls());
    return;
  }
  const g = goalProgress(entries, period, target);
  const now = Date.now();
  const daysLeft = Math.max(1, Math.ceil((g.end - now) / 864e5));
  const left = target - g.done;
  const diff = g.done - g.pace;
  $('#goal-range').textContent = `${new Date(g.start).toLocaleDateString([], { day: 'numeric', month: 'short' })} – ${new Date(g.end - 1).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })}`;
  card.replaceChildren(
    ring(g.done, target, 'big'),
    h(
      'div',
      { class: 'goal-text' },
      h('b', { class: 'goal-num' }, `${g.done.toLocaleString()} of ${plural(target, 'chapter')} ${periodText(period)}`),
      h(
        'p',
        { class: 'muted' },
        left <= 0
          ? `Goal reached${left < 0 ? `, ${plural(-left, 'chapter')} over` : ''}.`
          : `${diff >= 0 ? `${plural(diff, 'chapter')} ahead of` : `${plural(-diff, 'chapter')} behind`} an even pace · about ${Math.ceil(left / daysLeft)} a day to finish on time`,
      ),
    ),
    goalControls(),
  );
}

// ---------- Patterns ----------

function bars(target: HTMLElement, rows: Array<{ label: Node | string; value: number; title?: string }>, empty: string) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  target.replaceChildren(
    ...(rows.length
      ? rows.map((r) => h('div', { class: 'bar-row', title: r.title ?? '' }, h('span', { class: 'bar-label' }, r.label), h('span', { class: 'bar-track' }, h('i', { style: `width:${((r.value / max) * 100).toFixed(1)}%` })), h('span', { class: 'bar-n' }, r.value.toLocaleString())))
      : [h('p', { class: 'muted chart-empty' }, empty)]),
  );
}

function renderPatterns(entries: Entry[]) {
  $('#patterns-wrap').hidden = entries.length === 0;
  if (!entries.length) return;
  const year = new Date().getFullYear();
  const binge = longestBinge(entries);
  const week = byWeekday(entries);
  const busiest = week.indexOf(Math.max(...week));
  const finished = finishedIn(library, year).sort((a, b) => (b.completedAt ?? b.lastReadAt) - (a.completedAt ?? a.lastReadAt));
  const rated = library.filter((s) => s.rating);
  const avg = rated.length ? rated.reduce((n, s) => n + s.rating!, 0) / rated.length : 0;
  $('#more-stats').replaceChildren(
    tile('Longest binge', binge ? plural(binge.chapters, 'chapter') : '—', binge ? `${binge.series.title} · ${fmtDay(binge.day)}` : undefined),
    tile('Busiest day', `${WEEKDAYS[busiest]}s`, `${Math.round((week[busiest]! / entries.length) * 100)}% of chapters`),
    tile(`Finished in ${year}`, `${finished.length} series`, finished[0] ? `Latest: ${finished[0].title}` : 'Mark a series Completed'),
    tile('Average rating', rated.length ? `${avg.toFixed(1)} ★` : '—', rated.length ? `${rated.length} rated series` : 'Rate series in their panel'),
  );

  const wmax = Math.max(1, ...week);
  $('#weekday-chart').replaceChildren(
    ...week.map((n, i) =>
      h('div', { class: `wd${i === busiest ? ' peak' : ''}`, title: `${WEEKDAYS[i]}: ${plural(n, 'chapter')}` }, h('span', { class: 'wd-bar' }, h('i', { style: `height:${((n / wmax) * 100).toFixed(1)}%` })), h('span', { class: 'wd-label muted' }, WEEKDAYS[i]!.slice(0, 1))),
    ),
  );

  const genres = genreBreakdown(entries).slice(0, 8);
  bars(
    $('#genre-chart'),
    genres.map((g) => ({ label: h('button', { type: 'button', class: 'link', onclick: () => showGenre(g.genre) }, g.genre), value: g.chapters, title: `${g.genre}: ${plural(g.chapters, 'chapter')} across ${g.series} series` })),
    settings.covers === 'on' ? 'Genres appear as covers are found.' : 'Genres come from AniList together with real covers. Turn covers on in Settings to see them.',
  );
  bars(
    $('#site-chart'),
    perSite(entries).slice(0, 8).map(([d, n]) => ({ label: h('span', { class: 'bar-site' }, siteIcon(d), shortDomain(d)), value: n, title: `${d}: ${plural(n, 'chapter')}` })),
    'No chapters yet.',
  );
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
  const usual = rhythm(s);

  const note = h('textarea', { class: 'd-note', rows: '2', maxlength: String(NOTE_MAX), placeholder: 'A private note: where the story is, what to remember…', 'aria-label': 'Note' }) as HTMLTextAreaElement;
  note.value = s.note ?? '';
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  const saveNote = () => {
    clearTimeout(noteTimer);
    if ((s.note ?? '') === note.value.trim()) return;
    if (preview) s.note = note.value.trim();
    else void send({ type: 'updateSeries', id: s.id, patch: { note: note.value } });
  };
  note.addEventListener('input', () => {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(saveNote, 700);
  });
  note.addEventListener('blur', saveNote);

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
          s.status === 'completed' && s.completedAt ? h('div', {}, h('dt', {}, 'Finished'), h('dd', { title: fmtFull(s.completedAt) }, new Date(s.completedAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }))) : null,
        ),
        stars(s),
        usual ? h('p', { class: 'd-rhythm' }, `You usually read this on ${WEEKDAYS[usual.weekday]}s`, h('span', { class: 'muted' }, ` · ${usual.weeks} of the last 12 weeks`)) : null,
        genresOf(s).length ? h('div', { class: 'd-genres' }, ...genresOf(s).map((g) => h('button', { type: 'button', class: 'chip-btn small', title: `Show all ${g} series`, onclick: () => showGenre(g) }, g))) : null,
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
    h('h3', {}, 'Note'),
    note,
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

/** 1–5 stars; choosing the current rating again clears it. */
function stars(s: Series): HTMLElement {
  return h(
    'div',
    { class: 'stars', role: 'radiogroup', 'aria-label': 'Your rating' },
    ...[1, 2, 3, 4, 5].map((n) =>
      h('button', { type: 'button', role: 'radio', class: (s.rating ?? 0) >= n ? 'on' : '', 'aria-checked': String(s.rating === n), 'aria-label': `${n} star${n > 1 ? 's' : ''}`, title: s.rating === n ? 'Clear rating' : `Rate ${n} of 5`, onclick: () => patchSeries(s.id, { rating: s.rating === n ? 0 : n }) }, '★'),
    ),
    h('span', { class: 'stars-label muted' }, s.rating ? `${s.rating} of 5` : 'Not rated'),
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
  goal: 'Reading goal in the header',
  rhythm: 'Usual-day reminders',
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

    h('h3', {}, 'Reading goal'),
    h('div', { class: 's-row' }, h('span', { class: 's-label' }, 'Chapters', h('small', {}, 'Leave empty for no goal')), goalControls()),

    h('h3', {}, 'Home'),
    ...(Object.keys(SECTION_LABEL) as HomeSection[]).map((key) => toggle(SECTION_LABEL[key], settings.sections[key], (on) => updateSettings({ sections: { ...settings.sections, [key]: on } }))),

    h('h3', {}, 'Covers'),
    toggle('Real cover art', settings.covers === 'on', (on) => { void setCovers(on ? 'on' : 'off'); renderSettings(); }, 'From AniList. Only series titles are sent.'),

    h('h3', {}, 'Support Tankobon'),
    h(
      'div',
      { class: 's-row' },
      h('span', { class: 's-label' }, 'Free, with no ads or tracking', h('small', {}, 'If it saves you time, you can chip in. Payments go through Razorpay.')),
      h('a', { class: 'btn primary', href: 'https://rzp.io/rzp/FkV5zOZf', target: '_blank', rel: 'noreferrer' }, 'Support ♥'),
    ),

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
  renderGoalMini(allReads(library));
  $('#covers-offer').hidden = !(settings.covers === 'ask' && library.length > 0 && tab === 'home' && !preview);
  $('#preview-bar').hidden = !preview;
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
    const everything = query ? allReads(library) : entries;
    renderActivity(everything);
    renderGoal(everything);
    renderPatterns(everything);
    renderSites(items);
  }
  $('#library-count').textContent = library.length ? String(library.length) : '';
  const typingNote = document.activeElement?.classList.contains('d-note');
  if (detailId && $<HTMLDialogElement>('#detail').open && !typingNote) renderDetail();
}

async function load() {
  const [real, saved] = await Promise.all([listSeries(), getSettings()]);
  if (preview && real.length) {
    // A real chapter was saved while previewing: switch to the real library.
    preview = false;
    sample = [];
    toast('Your first chapter was saved. This is your own library now.');
  }
  library = preview ? sample : real;
  settings = saved;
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
/** Series on the shelf, in shelf order (what keys 1–9 open). */
const shelfSeries = () => library.filter(matches).filter((x) => x.status === 'reading').sort((a, b) => b.lastReadAt - a.lastReadAt);
const GO_TABS: Record<string, Tab> = { h: 'home', l: 'library', r: 'history', s: 'stats' };
let gPressedAt = 0;

function openKeys() {
  const dlg = $<HTMLDialogElement>('#keys');
  if (!dlg.open) dlg.showModal();
}

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target as HTMLElement;
  const typing = t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement || t.isContentEditable;
  const dialogOpen = !!document.querySelector('dialog[open]');
  if (e.key === 'Escape' && document.activeElement === q) {
    q.value = '';
    query = '';
    render();
    q.blur();
    return;
  }
  if (typing || dialogOpen || library.length === 0) return;

  if (gPressedAt && Date.now() - gPressedAt < 1500) {
    gPressedAt = 0;
    const next = GO_TABS[e.key.toLowerCase()];
    if (next) {
      e.preventDefault();
      setTab(next);
    }
    return;
  }
  if (e.key === 'g') {
    gPressedAt = Date.now();
    return;
  }
  const digit = /^Digit([1-9])$/.exec(e.code);
  if (digit) {
    const s = shelfSeries()[Number(digit[1]) - 1];
    if (!s) return;
    e.preventDefault();
    const next = e.shiftKey ? nextChapterUrl(s.lastUrl, s.lastChapter) : undefined;
    if (e.shiftKey && !next) return toast(`Can't work out the next chapter of ${s.title} from its address.`);
    go(next ?? s.lastUrl);
  } else if (e.key === '/') {
    e.preventDefault();
    q.focus();
  } else if (e.key === '?') {
    e.preventDefault();
    openKeys();
  } else if (e.key === ',') {
    e.preventDefault();
    $<HTMLButtonElement>('#open-settings').click();
  }
});

// Preview links point at made-up .example sites: keep them from navigating.
document.addEventListener(
  'click',
  (e) => {
    if (!preview) return;
    const a = (e.target as Element).closest<HTMLAnchorElement>('a[href]');
    if (a && /^https?:/.test(a.href) && new URL(a.href).hostname.endsWith('.example')) {
      e.preventDefault();
      toast('Links are turned off in the sample preview.');
    }
  },
  true,
);
$('#preview-start').addEventListener('click', startPreview);
$('#preview-exit').addEventListener('click', exitPreview);
$('#open-keys').addEventListener('click', (e) => {
  e.preventDefault();
  openKeys();
});
$('#keys [data-close]').addEventListener('click', () => $<HTMLDialogElement>('#keys').close());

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
$<HTMLSelectElement>('#genre-filter').addEventListener('change', (e) => {
  genreFilter = (e.target as HTMLSelectElement).value;
  render();
});
$<HTMLSelectElement>('#site-filter').addEventListener('change', (e) => {
  siteFilter = (e.target as HTMLSelectElement).value;
  render();
});

// Shelf arrows
const shelf = $('#shelf');
shelf.addEventListener('scroll', updateShelfArrows, { passive: true });
window.addEventListener('resize', updateShelfArrows);
$('.shelf-arrow.prev').addEventListener('click', () => shelf.scrollBy({ left: -shelf.clientWidth * 0.8, behavior: reducedMotion() ? 'auto' : 'smooth' }));
$('.shelf-arrow.next').addEventListener('click', () => shelf.scrollBy({ left: shelf.clientWidth * 0.8, behavior: reducedMotion() ? 'auto' : 'smooth' }));

$('#manage').addEventListener('click', openManage);
$('#history-more').addEventListener('click', () => {
  historyShown += HISTORY_PAGE * 2;
  render();
});

// Dialogs: close on backdrop click
for (const id of ['#detail', '#settings', '#keys']) {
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
