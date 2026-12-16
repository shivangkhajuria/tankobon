import { browser } from 'wxt/browser';
import { listSeries, originsFor, type Series, type Status } from '@/lib/library';
import type { Message, TabView } from '@/lib/messages';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const full = new URLSearchParams(location.search).has('full');
if (full) document.body.classList.add('full');

const send = <T = unknown>(msg: Message) => browser.runtime.sendMessage(msg) as Promise<T>;

/** Tiny DOM builder. Text always goes through textContent: titles come from web pages. */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string | boolean | ((e: Event) => void)>> = {},
  ...children: Array<Node | string | null | undefined | false>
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

const STATUS_LABEL: Record<Status, string> = { reading: 'Reading', plan: 'Plan to read', completed: 'Completed', dropped: 'Dropped' };

function ago(ts: number): string {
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

const ext = (url: string) => h('a', { href: url, target: '_blank', rel: 'noreferrer' });

// ---------- This page ----------

let activeTabId: number | undefined;

async function renderPage() {
  const card = $('#page');
  if (full) return;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined || !/^https?:/.test(tab.url ?? '')) return;
  activeTabId = tab.id;
  const view = await send<TabView>({ type: 'getTab', tabId: tab.id });
  const { tab: state, domain, site } = view;
  card.replaceChildren();
  card.hidden = false;
  if (!domain) return void (card.hidden = true);

  const d = state?.detection;
  const actions = h('div', { class: 'actions' });

  if (site?.mode === 'off') {
    card.append(h('h2', {}, 'This page'), h('div', { class: 'muted' }, `Paused on ${domain}.`));
    actions.append(h('button', { onclick: () => setMode(domain, 'auto') }, 'Resume on this site'));
  } else if (state?.status === 'saved' && d) {
    card.append(
      h('h2', {}, 'This page'),
      h('div', { class: 'title' }, view.series?.title ?? d.seriesTitle),
      h('div', {}, h('span', { class: 'ok' }, '✓ Saved '), `${d.chapterLabel} on ${domain}`),
    );
    actions.append(h('button', { onclick: () => showFix(view) }, 'Fix'));
  } else if (state?.status === 'ask' && d) {
    card.append(
      h('h2', {}, 'This page'),
      h('div', {}, h('span', { class: 'warn' }, 'Looks like a chapter: '), h('b', {}, d.seriesTitle), ` · ${d.chapterLabel}`),
    );
    actions.append(
      h('button', { class: 'primary', onclick: async () => { await send({ type: 'confirm', tabId: tab.id! }); await refresh(); } }, 'Save it'),
      h('button', { onclick: () => showFix(view) }, 'Fix & save'),
    );
  } else if (state?.status === 'watching' && d) {
    card.append(
      h('h2', {}, 'This page'),
      h('div', { class: 'title' }, d.seriesTitle),
      h('div', { class: 'muted' }, `${d.chapterLabel} · saves once you've read it`),
    );
    actions.append(h('button', { onclick: () => showFix(view) }, 'Save now / fix'));
  } else {
    card.append(h('h2', {}, 'This page'), h('div', { class: 'muted' }, 'Not a chapter page, as far as Tankobon can tell.'));
    actions.append(h('button', { onclick: () => showFix(view) }, "It is. Save it"));
  }

  if (site?.mode === 'auto') {
    actions.append(h('button', { title: 'Reads the page itself for exact titles. Asks for access to this site only.', onclick: () => enableEnhanced(domain) }, 'Better detection here'));
  } else if (site?.mode === 'enhanced') {
    actions.append(h('button', { onclick: () => setMode(domain, 'auto') }, 'Basic detection here'));
  }
  if (site?.mode !== 'off') actions.append(h('button', { class: 'ghost', onclick: () => setMode(domain, 'off') }, 'Pause this site'));
  card.append(actions);
}

async function enableEnhanced(domain: string) {
  // Must run straight from the click so the browser shows its permission prompt.
  const granted = await browser.permissions.request({ origins: originsFor(domain) });
  if (granted) await setMode(domain, 'enhanced');
}

async function setMode(domain: string, mode: 'auto' | 'enhanced' | 'off') {
  if (mode !== 'enhanced') await browser.permissions.remove({ origins: originsFor(domain) }).catch(() => undefined);
  await send({ type: 'setMode', domain, mode, tabId: activeTabId });
  setTimeout(refresh, mode === 'enhanced' ? 300 : 1800);
}

function showFix(view: TabView) {
  const d = view.tab?.detection;
  const title = h('input', { name: 'title', list: 'titles', placeholder: 'Series title', required: 'true', value: view.series?.title ?? d?.seriesTitle ?? '' });
  const chapter = h('input', { name: 'chapter', type: 'number', step: '0.1', min: '0', placeholder: 'Ch.', required: 'true', value: d ? String(d.chapter) : '' });
  const form = h(
    'form',
    { class: 'fix' },
    title,
    chapter,
    h('div', { class: 'actions' }, h('button', { class: 'primary', type: 'submit' }, 'Save'), h('button', { type: 'button', class: 'ghost', onclick: () => refresh() }, 'Cancel')),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const existing = library.find((s) => s.title.toLowerCase() === title.value.trim().toLowerCase());
    await send({ type: 'fix', tabId: activeTabId!, seriesTitle: title.value, chapter: Number(chapter.value), seriesId: existing?.id });
    await refresh();
  });
  $('#page').querySelector('.actions')?.replaceWith(form);
  title.focus();
}

// ---------- Library ----------

let library: Series[] = [];
const open = new Set<string>();

function renderList() {
  const q = $<HTMLInputElement>('#search').value.trim().toLowerCase();
  const status = $<HTMLSelectElement>('#filter').value;
  const items = library.filter(
    (s) => (!status || s.status === status) && (!q || s.title.toLowerCase().includes(q) || s.keys.some((k) => k.includes(q)) || Object.keys(s.sites).some((d) => d.includes(q))),
  );

  $('#list').replaceChildren(...items.map(renderSeries));
  $('#empty').hidden = library.length > 0;
  $('#count').textContent = library.length ? `${library.length} series` : '';
  $('#titles').replaceChildren(...library.map((s) => h('option', { value: s.title })));
}

function renderSeries(s: Series) {
  const lastSite = Object.entries(s.sites).sort((a, b) => b[1].lastReadAt - a[1].lastReadAt)[0];
  const head = h(
    'div',
    { class: 'series-head', onclick: (e: Event) => { if ((e.target as Element).closest('a')) return; open.has(s.id) ? open.delete(s.id) : open.add(s.id); renderList(); } },
    h(
      'div',
      { style: 'min-width:0' },
      h('div', { class: 'name', title: s.title }, s.title),
      h('div', { class: 'meta' }, `${s.lastLabel} · ${lastSite?.[0] ?? ''} · ${ago(s.lastReadAt)}${s.status !== 'reading' ? ` · ${STATUS_LABEL[s.status]}` : ''}`),
    ),
    Object.assign(ext(s.lastUrl), { className: 'continue', textContent: 'Continue ↗' }),
  );

  const li = h('li', {}, head);
  if (!open.has(s.id)) return li;

  const sites = Object.entries(s.sites).sort((a, b) => b[1].lastChapter - a[1].lastChapter);
  const statusSel = h('select', { 'aria-label': 'Status' }, ...Object.entries(STATUS_LABEL).map(([v, l]) => h('option', { value: v, selected: v === s.status }, l)));
  statusSel.addEventListener('change', async () => {
    await send({ type: 'updateSeries', id: s.id, patch: { status: statusSel.value as Status } });
    await loadLibrary();
  });

  li.append(
    h(
      'div',
      { class: 'details' },
      h('div', { class: 'muted' }, 'Where you read it'),
      h(
        'table',
        {},
        ...sites.map(([domain, p]) =>
          h('tr', {}, h('td', {}, domain), h('td', {}, Object.assign(ext(p.lastUrl), { textContent: p.lastLabel })), h('td', { class: 'muted' }, ago(p.lastReadAt))),
        ),
      ),
      h('div', { class: 'muted' }, `${s.reads.length} chapter${s.reads.length === 1 ? '' : 's'} logged`),
      h(
        'div',
        { class: 'row' },
        statusSel,
        h('span', {},
          h('button', { class: 'ghost', onclick: () => rename(s) }, 'Rename'),
          h('button', { class: 'ghost', onclick: () => remove(s) }, 'Delete'),
        ),
      ),
    ),
  );
  return li;
}

async function rename(s: Series) {
  const title = prompt('Series title', s.title)?.trim();
  if (!title || title === s.title) return;
  await send({ type: 'updateSeries', id: s.id, patch: { title } });
  await loadLibrary();
}

async function remove(s: Series) {
  if (!confirm(`Delete "${s.title}" and its ${s.reads.length} logged chapters? This can't be undone.`)) return;
  await send({ type: 'deleteSeries', id: s.id });
  await loadLibrary();
}

async function loadLibrary() {
  library = await listSeries();
  renderList();
}

async function refresh() {
  await Promise.all([renderPage(), loadLibrary()]);
}

// ---------- Wiring ----------

$('#search').addEventListener('input', renderList);
$('#filter').addEventListener('change', renderList);
$('#open-full').hidden = full;
$('#open-full').addEventListener('click', () => browser.tabs.create({ url: browser.runtime.getURL('/popup.html?full=1') }));

$('#export').addEventListener('click', async () => {
  const data = await send({ type: 'export' });
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `tankobon-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
});

$<HTMLInputElement>('#import').addEventListener('change', async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  if (library.length && !confirm(`Replace your current library (${library.length} series) with this file?`)) return;
  try {
    const res = await send<number | { error: string }>({ type: 'import', data: JSON.parse(await file.text()) });
    if (typeof res === 'object') throw new Error(res.error);
    alert(`Imported ${res} series.`);
  } catch (err) {
    alert(`Import failed: ${(err as Error).message}`);
  }
  await refresh();
});

browser.storage.onChanged.addListener((_, area) => {
  if (area === 'local') void loadLibrary();
});

void refresh();
