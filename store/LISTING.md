# Chrome Web Store listing: Tankobon

Copy each block into the matching field of the [Developer Dashboard](https://chrome.google.com/webstore/devconsole).
Images are in `store/images/`; regenerate them with `node scripts/store-assets.mjs`.

Before submitting:
- [x] Privacy policy is live at https://tankobon.pages.dev/privacy/ (source: `store/site/privacy/index.html`, deploy with `npm run deploy:site`).
- [ ] Run `npm run zip` and upload `.output/tankobon-<version>-chrome.zip`.
- [ ] Keep the listing neutral: no names or screenshots of unofficial/scanlation sites (see "Review notes").

---

## Package

Upload `.output/tankobon-0.1.0-chrome.zip`. Bump `version` in `package.json` for every update.

## Store listing tab

**Name** (from the manifest)
```
Tankobon
```

**Summary** (from the manifest, max 132 characters)
```
Remembers which manga, manhwa and manhua chapter you read, on any site.
```

**Description**
```
Never lose your place in a manga, manhwa, manhua or webtoon again.

You read on more than one site. Some only have part of a series, some go offline, and a month later nobody remembers whether it was chapter 112 or 121. Tankobon keeps track for you, automatically, on whatever site you read.

HOW IT WORKS
• Open a chapter as usual. Tankobon recognises the series and chapter from the page and saves it. A ✓ on its icon means it's saved.
• The same series read on two different sites is kept as one entry, with your progress on each site.
• If Tankobon isn't sure a page is a chapter, it asks instead of guessing. One click fixes a wrong title or chapter.
• Not working well on a site? Turn on "Better detection" for just that site.

A NEW TAB THAT KNOWS WHERE YOU LEFT OFF
• Continue reading: your series as a shelf of volumes, with the chapter you're on. One click opens it, and "Next" jumps to the following chapter when its address can be worked out.
• Library: a cover grid you can sort and filter by status, site or genre, or a board where you drag series between Reading, Plan to read, Completed and Dropped.
• Ratings and private notes for every series.
• History: every chapter with the date and time, grouped by day.
• Stats: reading streak, a year-long heatmap, a weekly, monthly or yearly chapter goal, your busiest days, and genre and site breakdowns.
• Reminders for series you usually read on a certain weekday, worked out from your own history.
• Make it yours: light, dark and ink themes, accent colours, 12/24-hour clock, your name in the greeting, and sections you can turn off.
• Keyboard shortcuts: 1–9 open your shelf, / searches, ? lists the rest.
• Optional real cover art and genres, from AniList.

PRIVATE BY DESIGN
• Your library stays in your browser. No account, no server, no analytics, no ads.
• Nothing is sent anywhere unless you turn on cover art, and then only series titles go to AniList.
• Export your library to a file at any time, and import it on another computer.

Tankobon doesn't host, link to or recommend any content. It only remembers what you've read.
```

**Category:** `Entertainment` (under Lifestyle). Alternative: `Tools` or `Workflow & Planning` (under Productivity). "Productivity" itself is a group, not a category you can pick.

**Language:** `English`

**Graphic assets** (from `store/images/`)
| Field | File | Size |
|---|---|---|
| Store icon | `public/icon/128.png` | 128×128 |
| Screenshots (up to 5) | `screenshot-1-dashboard.png` … `screenshot-5-popup.png` | 1280×800 |
| Small promo tile | `promo-small.png` | 440×280 |
| Marquee promo tile (optional) | `promo-marquee.png` | 1400×560 |

**Official URL:** leave empty. **Homepage URL:** `https://tankobon.pages.dev/` (or leave empty). **Support URL:** `https://tankobon.pages.dev/support/` (the field only accepts web addresses, not `mailto:`).

**Mature content:** No.

## Privacy practices tab

**Single purpose description**
```
Tankobon keeps a reading log of the manga, manhwa, manhua and webtoon chapters the user reads on any website, so they can see and continue where they left off. The new tab page is the view of that reading log (continue reading, history, library and stats).
```

**Permission justifications**

`tabs`
```
Reads the URL and title of the tab the user is viewing to detect whether it is a comic chapter and which series and chapter it is. This is the core feature. Nothing is collected from pages that are not chapters, and the data never leaves the device.
```

`storage`
```
Stores the user's reading library (series, chapters, sites, timestamps), status and per-site settings locally in the browser.
```

`unlimitedStorage`
```
A reading history across hundreds of series and thousands of chapters, plus cover-art addresses, can exceed the default 10 MB local storage quota. All data stays on the device.
```

`scripting`
```
Used only when the user turns on "Better detection" for a specific site: Tankobon registers its own bundled content script on that site, which reads the page's breadcrumbs, headings and structured data to identify the series and chapter more reliably. No remote code is used.
```

`favicon`
```
Shows the icon of each reading site on the new tab dashboard, taken from Chrome's local favicon cache so that no third-party icon service is contacted.
```

Host permissions (optional `*://*/*`)
```
Optional and never granted at install. Requested at runtime for a single site only when the user clicks "Better detection" for that site in the popup, so the bundled content script can run there. Users read comics on thousands of different websites, so the list of sites can't be known in advance. The user can revoke it at any time.
```

New tab override (if asked)
```
The new tab page is Tankobon's dashboard: the user's continue-reading shelf, library, history and stats. This is stated in the store description.
```

**Remote code:** `No, I am not using remote code.`

**Data usage: what the extension collects** (tick these)
- [x] **Web history**: URLs and titles of comic chapter pages the user visits.
- [x] **User activity**: only with Better detection on a site, how long a chapter page is visible and how far it is scrolled, to confirm it was read.
- [x] **Website content**: only with Better detection on a site, the page's breadcrumbs, headings and structured data.
- [ ] Personally identifiable information, health, financial and payment, authentication, personal communications, location: **not collected**.

**Certify all three:**
- [x] I do not sell or transfer user data to third parties, outside of the approved use cases.
- [x] I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- [x] I do not use or transfer user data to determine creditworthiness or for lending purposes.

**Privacy policy URL:** `https://tankobon.pages.dev/privacy/`

## Distribution tab
- **Visibility:** start with **Unlisted** to install and test the store build through its link, then switch to **Public**.
- **Regions:** all regions.
- **Payment:** free.

## Review notes (optional field for reviewers)
```
Tankobon is a personal reading log. It detects the series and chapter from the URL and title of the active tab and stores them locally, so the user can continue where they left off across different websites. It does not host, link to, recommend or download any comic content. The new tab page shows the user's own library. To test: open any chapter page on mangadex.org or webtoons.com, wait two seconds for the ✓ badge, then open a new tab.
```

## Things that commonly cause rejection
- **Content policy:** don't name or show unofficial/scanlation sites in the description, screenshots or promo images. The provided images use invented series titles and official sites only.
- **Third-party artwork:** the screenshots use drawn covers, not publishers' cover art.
- **Keyword spam:** don't add long lists of site or series names to the description.
- **Mismatch:** the privacy answers must match the privacy policy. If you add features that send data, update both.
