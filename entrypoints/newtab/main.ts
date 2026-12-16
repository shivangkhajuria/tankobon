import { browser } from 'wxt/browser';
import { getSettings, listSeries, type Series, type Settings, type Status } from '@/lib/library';
import { $, ago, coverThumb, formatChapter, fmtDay, fmtFull, fmtTime, h, hueOf, send, siteIcon, STATUS_LABEL } from '@/lib/ui';
import { allReads, dayKey, heatmap, level, perDay, startOfDay, streaks, timeOfDay, topSeries, type Entry, type TimeOfDay } from '@/lib/stats';

const COLUMNS: Array<{ status: Status; color: string }> = [
  { status: 'reading', color: 'var(--accent)' },
  { status: 'plan', color: '#d99a22' },
  { status: 'completed', color: '#2f9e6a' },
  { status: 'dropped', color: '#8a8478' },
];
const SHELF_SIZE = 12;
const HEAT_WEEKS = 52;
const HISTORY_PAGE = 25;
const DUST_DAYS = 14;
const DAY = 864e5;

let library: Series[] = [];
let query = '';
let settings: Settings = { covers: 'ask' };
let historyShown = HISTORY_PAGE;
let detailId: string | undefined;
const art = () => settings.covers === 'on';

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
        h('span', { title: `Last read ${fmtFull(s.lastReadAt)}` }, `${s.lastLabel} · ${ago(s.lastReadAt)}`),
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
  el.addEventListener('click', (e) => {
    if ((e.target as Element).closest('a, select')) return;
    openDetail(s.id);
  });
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

// ---------- Activity ----------

const PERSONA_HINT: Record<TimeOfDay, string> = {
  'Early bird': 'most chapters before 10 am',
  'Daytime reader': 'most chapters 10 am – 6 pm',
  'Evening reader': 'most chapters 6 – 11 pm',
  'Night owl': 'most chapters after 11 pm',
};

function tile(label: string, value: string, sub?: Node | string): HTMLElement {
  return h('div', { class: 'stat' }, h('div', { class: 'stat-label' }, label), h('div', { class: 'stat-value' }, value), sub ? h('div', { class: 'stat-sub' }, sub) : null);
}

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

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
        ...domains.map((d) => h('span', { class: 'chip static' }, siteIcon(d), d.replace(/\.[a-z]+$/, ''))),
      ),
    ),
  );
}

function renderHistory(entries: Entry[]) {
  const all = sessions(entries);
  $('#history-count').textContent = entries.length ? `${plural(entries.length, 'chapter')} logged` : '';
  const shown = all.slice(0, historyShown);
  const groups: HTMLElement[] = [];
  let day = '';
  let list: HTMLElement | undefined;
  for (const sess of shown) {
    const key = dayKey(sess.reads[0]!.at);
    if (key !== day) {
      day = key;
      const count = entries.filter((e) => dayKey(e.at) === key).length;
      list = h('div', { class: 'h-list' });
      groups.push(h('div', { class: 'h-day' }, h('div', { class: 'h-day-head' }, h('b', {}, fmtDay(sess.reads[0]!.at)), h('span', { class: 'muted' }, plural(count, 'chapter'))), list));
    }
    list!.append(historyItem(sess));
  }
  $('#history').replaceChildren(...(groups.length ? groups : [h('p', { class: 'muted' }, 'No chapters match.')]));
  $('#history-more').hidden = all.length <= historyShown;
}

// ---------- Side lists ----------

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
  const dust = items
    .filter((s) => s.status === 'reading' && now - s.lastReadAt > DUST_DAYS * DAY)
    .sort((a, b) => a.lastReadAt - b.lastReadAt)
    .slice(0, 6);
  $('#dust-wrap').hidden = dust.length === 0;
  $('#dust').replaceChildren(...dust.map((s) => miniItem(s, `${s.lastLabel} · ${ago(s.lastReadAt)}`, `Last read ${fmtFull(s.lastReadAt)}`)));

  const added = [...items].sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);
  $('#new-wrap').hidden = added.length === 0;
  $('#new').replaceChildren(...added.map((s) => miniItem(s, `Added ${fmtDay(s.createdAt).replace(/^(Today|Yesterday)$/, (m) => m.toLowerCase())}`, `First read ${fmtFull(s.createdAt)}`)));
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
          h('a', { class: 'btn primary', href: s.lastUrl }, `Continue ${s.lastLabel} →`),
          select,
          s.cover?.sourceUrl ? h('a', { class: 'btn', href: s.cover.sourceUrl, target: '_blank', rel: 'noreferrer' }, 'AniList ↗') : null,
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
    h('h3', {}, `Chapter history`),
    h(
      'ol',
      { class: 'd-reads' },
      ...reads.map((r) =>
        h('li', {}, h('a', { href: r.url }, r.label), h('span', { class: 'muted' }, r.domain), h('time', { class: 'muted', datetime: new Date(r.at).toISOString(), title: fmtFull(r.at) }, `${fmtDay(r.at)}, ${fmtTime(r.at)}`)),
      ),
    ),
  );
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
  const entries = allReads(items);
  renderActivity(query ? allReads(library) : entries);
  $('#split').hidden = library.length === 0;
  renderHistory(entries);
  renderSide(items);
  renderBoard(items);
  renderSites(items);
  if (detailId && $<HTMLDialogElement>('#detail').open) renderDetail();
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

$('#history-more').addEventListener('click', () => {
  historyShown += HISTORY_PAGE * 2;
  render();
});
$<HTMLDialogElement>('#detail').addEventListener('click', (e) => {
  const dlg = e.currentTarget as HTMLDialogElement;
  if (e.target === dlg) dlg.close(); // click on the backdrop
});
$<HTMLDialogElement>('#detail').addEventListener('close', () => (detailId = undefined));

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
