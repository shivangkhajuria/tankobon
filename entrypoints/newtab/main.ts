import { browser } from 'wxt/browser';
import { getSettings, listSeries, type Series, type Settings, type Status } from '@/lib/library';
import { $, ago, formatChapter, h, hueOf, send, siteIcon, STATUS_LABEL } from '@/lib/ui';

const COLUMNS: Array<{ status: Status; color: string }> = [
  { status: 'reading', color: 'var(--accent)' },
  { status: 'plan', color: '#d99a22' },
  { status: 'completed', color: '#2f9e6a' },
  { status: 'dropped', color: '#8a8478' },
];
const SHELF_SIZE = 12;

let library: Series[] = [];
let query = '';
let settings: Settings = { covers: 'ask' };

// ---------- Hero ----------

function greeting(hour: number): string {
  if (hour < 5) return 'Late-night reading?';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function renderClock() {
  const now = new Date();
  $('#clock').textContent = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M$/i, '');
  $('#greeting').textContent = greeting(now.getHours());
}

function renderSummary() {
  const el = $('#summary');
  if (!library.length) return el.replaceChildren('Your reading, remembered across every site.');
  const weekAgo = Date.now() - 7 * 864e5;
  const chapters = library.reduce((n, s) => n + s.reads.filter((r) => r.at > weekAgo).length, 0);
  const reading = library.filter((s) => s.status === 'reading').length;
  const sites = new Set(library.flatMap((s) => Object.keys(s.sites))).size;
  el.replaceChildren(
    h('b', {}, String(chapters)), ` chapter${chapters === 1 ? '' : 's'} this week · `,
    h('b', {}, String(reading)), ` series in progress · `,
    h('b', {}, String(sites)), ` site${sites === 1 ? '' : 's'}`,
  );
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

// ---------- Continue reading ----------

/** Real cover art when the user turned covers on and AniList had a confident match. */
function coverArt(s: Series): HTMLElement | undefined {
  if (settings.covers !== 'on' || !s.cover || !/^https:\/\//.test(s.cover.url)) return undefined;
  const img = h('img', { class: 'cover-art', alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', src: s.cover.url }) as HTMLImageElement;
  // If the image can't load (offline, removed), fall back to the drawn cover.
  img.addEventListener('error', () => {
    img.closest('.cover')?.classList.remove('has-art');
    img.remove();
  });
  return img;
}

function volume(s: Series): HTMLElement {
  const domain = lastSite(s);
  const art = coverArt(s);
  return h(
    'a',
    { class: 'volume', href: s.lastUrl, title: `Continue ${s.title} · ${s.lastLabel} on ${domain}` },
    h(
      'div',
      { class: art ? 'cover has-art' : 'cover', style: `--h:${hueOf(s.title)}` },
      art ?? '',
      h('span', { class: 'cover-title' }, s.title),
      h('span', { class: 'cover-num' }, h('small', {}, 'CH.'), h('strong', {}, formatChapter(s.lastChapter))),
      h('span', { class: 'cover-go' }, 'Continue →'),
    ),
    h('div', { class: 'vol-meta' }, h('div', { class: 'name' }, s.title), h('div', { class: 'sub' }, siteIcon(domain), `${domain.replace(/\.[a-z]+$/, '')} · ${ago(s.lastReadAt)}`)),
  );
}

function renderShelf(items: Series[]) {
  const reading = items.filter((s) => s.status === 'reading');
  $('#continue').hidden = reading.length === 0;
  $('#continue-count').textContent = reading.length > SHELF_SIZE ? `${SHELF_SIZE} of ${reading.length}` : '';
  $('#shelf').replaceChildren(...reading.slice(0, SHELF_SIZE).map(volume));
}

// ---------- Board ----------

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
        `${s.lastLabel} · ${ago(s.lastReadAt)}`,
        ...sites.slice(0, 3).map(([domain, p]) =>
          h('a', { class: 'chip', href: p.lastUrl, title: `${p.lastLabel} on ${domain}` }, siteIcon(domain), domain.replace(/\.[a-z]+$/, '')),
        ),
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
  return el;
}

function column(status: Status, color: string, items: Series[]): HTMLElement {
  const list = items.filter((s) => s.status === status);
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

function renderBoard(items: Series[]) {
  $('#board-wrap').hidden = library.length === 0;
  $('#board').replaceChildren(...COLUMNS.map((c) => column(c.status, c.color, items)));
}

async function setStatus(id: string, status: Status) {
  const s = library.find((x) => x.id === id);
  if (!s || s.status === status) return;
  s.status = status; // optimistic; storage change re-renders with the saved value
  render();
  await send({ type: 'updateSeries', id, patch: { status } });
}

// ---------- Sites ----------

function renderSites(items: Series[]) {
  const byDomain = new Map<string, { series: number; last: number }>();
  for (const s of items) {
    for (const [domain, p] of Object.entries(s.sites)) {
      const d = byDomain.get(domain) ?? { series: 0, last: 0 };
      d.series++;
      d.last = Math.max(d.last, p.lastReadAt);
      byDomain.set(domain, d);
    }
  }
  const sorted = [...byDomain].sort((a, b) => b[1].last - a[1].last);
  $('#sites-wrap').hidden = sorted.length === 0;
  $('#sites').replaceChildren(
    ...sorted.map(([domain, d]) =>
      h(
        'a',
        { class: 'site', href: `https://${domain}/` },
        siteIcon(domain),
        h('div', {}, h('div', { class: 'domain' }, domain), h('div', { class: 'sub' }, `${d.series} series · ${ago(d.last)}`)),
      ),
    ),
  );
}

// ---------- Render ----------

function renderCoverControls() {
  $('#covers-offer').hidden = !(settings.covers === 'ask' && library.length > 0);
  const toggle = $('#covers-toggle');
  toggle.textContent = settings.covers === 'on' ? 'Turn off real covers' : 'Show real covers';
  toggle.hidden = settings.covers === 'ask';
}

async function setCovers(covers: Settings['covers']) {
  settings = { ...settings, covers };
  render();
  await send({ type: 'setSettings', patch: { covers } });
}

function render() {
  const items = library.filter(matches);
  renderSummary();
  renderCoverControls();
  $('#empty').hidden = library.length > 0;
  $('#no-results').hidden = !(library.length && query && items.length === 0);
  renderShelf(items);
  renderBoard(items);
  renderSites(items);
}

async function load() {
  [library, settings] = await Promise.all([listSeries(), getSettings()]);
  render();
}

// ---------- Wiring ----------

const q = $<HTMLInputElement>('#q');
q.addEventListener('input', () => {
  query = q.value.trim();
  render();
});
document.addEventListener('keydown', (e) => {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if (e.key === '/' && !typing) {
    e.preventDefault();
    q.focus();
  } else if (e.key === 'Escape' && document.activeElement === q) {
    q.value = '';
    query = '';
    render();
    q.blur();
  }
});

$('#manage').addEventListener('click', (e) => {
  e.preventDefault();
  void browser.tabs.create({ url: browser.runtime.getURL('/popup.html?full=1') });
});

$('#covers-yes').addEventListener('click', () => void setCovers('on'));
$('#covers-no').addEventListener('click', () => void setCovers('off'));
$('#covers-toggle').addEventListener('click', (e) => {
  e.preventDefault();
  void setCovers(settings.covers === 'on' ? 'off' : 'on');
});

browser.storage.onChanged.addListener((_, area) => {
  if (area === 'local') void load().then(() => {
  // Pick up series added while covers were off, or restored from a backup.
  if (settings.covers === 'on') void send({ type: 'fetchCovers' });
});
});

renderClock();
setInterval(renderClock, 15_000);
void load();
