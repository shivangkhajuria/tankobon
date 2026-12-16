# Tankobon

Browser extension that remembers which manga / manhwa / manhua / webtoon chapter you read, on any site, and which sites you read it on. Nothing is scraped: it only looks at pages you open yourself, and everything stays in your browser (local storage).

## How it works
- **Basic detection (every site):** reads each tab's URL and title, e.g. `…/solo-leveling/chapter-120` + "Solo Leveling Chapter 120 - Asura Scans". Sure → saved (badge ✓). Unsure → badge **?**, and you confirm in the popup. Blogs, Reddit, wikis, docs, etc. are ignored.
- **Better detection (per site, optional):** grants access to one site and injects `tracker.content.ts`, which reads breadcrumbs / JSON-LD / Madara and MangaStream theme markup, and only saves after you've actually read (20 s on the page, or scrolled halfway).
- **Matching:** same site + same URL slug → same series; then exact normalized title; then fuzzy title (trigram ≥ 0.88, so "Solo Leveling" and "Solo Leveling: Ragnarok" stay separate). **Fix** in the popup corrects a detection and teaches that site's slug.
- **Library:** last chapter, every site you read it on (with continue links), status, rename/delete, JSON export/import.
- **New tab dashboard** (like Toby / Momentum): clock and greeting, "Continue reading" shelf of volume covers, a drag-and-drop board (Reading / Plan to read / Completed / Dropped), your reading sites, and `/` to search. Site icons come from Chrome's local favicon cache, so nothing is fetched from the network.
- **Dashboard extras:** reading streak, chapters this week / month / all time, your usual reading time, a year-long heatmap, a history timeline with timestamps (back-to-back chapters grouped), "Gathering dust" (series untouched for 2+ weeks), recently added, and a panel per series with its full chapter history. Click any series to open it.
- **Real covers (opt-in):** if you choose "Show covers" on the new tab page, Tankobon looks up each series title on [AniList](https://anilist.co) (one request every 2.5 s) and shows its cover art. Only titles are sent; covers load from AniList's servers. Series without a confident match keep the drawn cover. Turn it off from the new tab footer.

## Develop
```bash
npm install
npm run dev            # Chrome with the extension loaded, hot reload
npm run dev:firefox
npm test               # unit tests (detector + library)
npm run build && npm run e2e   # loads the built extension in Chromium against local fake reading sites
```

Load manually: `npm run build`, then `chrome://extensions` → Developer mode → **Load unpacked** → `.output/chrome-mv3`.
Firefox (desktop and Android): `npm run build:firefox` → `.output/firefox-mv3`.

## Layout
- `lib/detect.ts`: chapter/series detection and scoring
- `lib/normalize.ts`: title normalization and similarity
- `lib/library.ts`: storage, matching, per-site history, export/import
- `entrypoints/background.ts`: tab watching, badge, site modes, message API
- `entrypoints/tracker.content.ts`: per-site page tracker (better detection)
- `entrypoints/popup/`: popup and full-page library (`popup.html?full=1`)
- `entrypoints/newtab/`: new tab dashboard
- `lib/ui.ts`: shared DOM helpers for the popup and new tab
- `lib/covers.ts`: AniList cover lookup and title matching
- `lib/stats.ts`: streaks, heatmap and other reading stats

## Publishing

Everything for the Chrome Web Store is in `store/`:

- `store/LISTING.md`: listing text, permission reasons and privacy answers, ready to paste.
- `store/site/`: the public site on Cloudflare Pages, the privacy policy (https://tankobon.pages.dev/privacy/) and support page (https://tankobon.pages.dev/support/). Deploy with `npm run deploy:site`.
- `store/images/`: 1280×800 screenshots and promo tiles. Regenerate with `npm run store:assets`.
- `store/icon.svg`: icon source. Regenerate `public/icon/*.png` with `npm run icons`.

Upload the zip from `npm run zip`.
