# Tankobon

**Never lose your place in a manga, manhwa, manhua or webtoon again.**

Tankobon is a browser extension that remembers which chapter you read, on any site, and which sites you read it on. Your new tab becomes a dashboard: a shelf of what you're reading, your library, history and stats.

It only looks at pages you open yourself, and everything stays in your browser. No account, no server, no analytics, no ads.

![Tankobon new tab dashboard](store/images/screenshot-1-dashboard.png)

[**⬇ Download**](https://github.com/shivangkhajuria/tankobon/releases/latest) · [Help](https://tankobon.pages.dev/support/) · [Privacy](https://tankobon.pages.dev/privacy/) · [**Support Tankobon ♥**](https://rzp.io/rzp/FkV5zOZf)

## Install

A Chrome Web Store listing is in review. Until then, or if you'd rather install it yourself:

1. Download `tankobon-<version>-chrome-github.zip` from the [latest release](https://github.com/shivangkhajuria/tankobon/releases/latest) and unzip it. Keep the folder somewhere it won't be deleted, because the browser loads the extension from it.
2. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Brave: `brave://extensions`
   - Edge: `edge://extensions`
   - Opera: `opera://extensions`
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the unzipped folder (the one containing `manifest.json`).
5. Pin Tankobon to the toolbar so you can see its ✓ when a chapter is saved.

**Updating:** download the new release, unzip it (replacing the old folder or into a new one), and click **Load unpacked** again, or the reload button on the extensions page. Your library is kept: GitHub builds always have the same extension ID (`bgiikhepimgaobpmmjbjbbflnngiojfd`). It's still worth an occasional **Backup & restore** export from the new tab footer.

Extensions loaded this way don't update automatically, so check the [releases](https://github.com/shivangkhajuria/tankobon/releases) now and then.

Phones: Chrome, Brave and Safari on Android and iPhone don't support extensions of this kind, so Tankobon is desktop-only for now.

## What it does

- **Automatic tracking:** open a chapter as usual. Tankobon recognises the series and chapter from the page address and title and saves it (✓ on its icon). If it isn't sure, it asks (**?**) instead of guessing. The same series on two sites is kept as one entry, with your progress on each.
- **Better detection (optional, per site):** gives Tankobon access to one site so it can read the page's breadcrumbs and structured data, and only save after you've actually read.
- **New tab dashboard:**
  - Continue reading shelf, with a **Next chapter** link when the next chapter's address can be worked out.
  - Library as a cover grid (sort, filter by status, site or genre) or a drag-and-drop board.
  - Ratings and private notes per series.
  - History of every chapter with the date and time.
  - Stats: streaks, a year-long heatmap, a weekly, monthly or yearly chapter goal, busiest days, and genre and site breakdowns.
  - "You usually read X on Wednesdays" reminders, from your own history.
  - Themes (auto, light, dark, ink), accent colours, 12/24-hour clock, your name in the greeting, and sections you can hide.
  - Keyboard shortcuts: `1`–`9` open your shelf, `/` searches, `?` lists the rest.
- **Real covers and genres (opt-in):** looked up on [AniList](https://anilist.co) by series title only.
- **Backup & restore:** export your library to a file and import it anywhere.

## Screenshots

| | |
|---|---|
| ![Library grid](store/images/screenshot-2-library.png) | ![Series panel with rating, note and next chapter](store/images/screenshot-3-series.png) |
| ![Stats, reading goal and patterns](store/images/screenshot-4-stats.png) | ![Toolbar popup](store/images/screenshot-5-popup.png) |
| ![Dark theme](store/images/github/dark.png) | ![Settings](store/images/github/settings.png) |
| ![First-run guide with sample library](store/images/github/welcome.png) | |

All screenshots use made-up series titles and drawn covers.

## Privacy

Your reading history never leaves your browser. The only network request Tankobon makes is the optional AniList cover lookup, which sends a series title and nothing else. Full details: [privacy policy](https://tankobon.pages.dev/privacy/).

## Support

Tankobon is free. If it saves you time, you can [support it through Razorpay](https://rzp.io/rzp/FkV5zOZf). Bugs and sites that aren't detected: see the [support page](https://tankobon.pages.dev/support/).

## Develop

```bash
npm install
npm run dev            # Chrome with the extension loaded, hot reload
npm run dev:firefox
npm test               # unit tests
npm run build && npm run e2e   # loads the built extension in Chromium against local test pages
```

- `npm run zip`: Chrome Web Store upload.
- `npm run release`: GitHub download build (`.output/tankobon-<version>-chrome-github.zip`, with a fixed extension ID).
- `npm run build:firefox`: Firefox build in `.output/firefox-mv3`.

### Layout

- `lib/detect.ts`: chapter and series detection and scoring
- `lib/normalize.ts`: title normalisation and similarity
- `lib/library.ts`: storage, matching, per-site history, ratings, settings, export/import
- `lib/stats.ts`: streaks, heatmap, goal, rhythm and other reading stats
- `lib/covers.ts`: AniList cover and genre lookup
- `lib/nexturl.ts`: next-chapter address from the last chapter's address
- `lib/sample.ts`: the made-up library behind the first-run preview
- `entrypoints/background.ts`: tab watching, badge, site modes, cover queue, message API
- `entrypoints/tracker.content.ts`: per-site page tracker (better detection)
- `entrypoints/popup/`: popup and full-page library (`popup.html?full=1`)
- `entrypoints/newtab/`: new tab dashboard

### Store and site

- `store/LISTING.md`: Chrome Web Store listing text, permission reasons and privacy answers.
- `store/site/`: privacy and support pages on Cloudflare Pages. Deploy with `npm run deploy:site`.
- `store/images/`: store screenshots and promo tiles, plus extra README views in `store/images/github/`. Regenerate with `npm run store:assets`.
- `store/icon.svg`: icon source. Regenerate `public/icon/*.png` with `npm run icons`.

## Licence

[MIT](LICENSE) © 2026 Shivang Khajuria
