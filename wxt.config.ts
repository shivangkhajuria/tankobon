import { defineConfig } from 'wxt';

/**
 * GitHub download builds (`npm run release`) pin the extension ID with this public key, so
 * "Load unpacked" keeps the same ID (and the same library) whichever folder a new version is
 * unzipped into. ID: bgiikhepimgaobpmmjbjbbflnngiojfd. The Web Store build leaves it out:
 * the store assigns its own ID. No private key is needed or kept.
 */
const GITHUB_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA2o+5OPW7BHUYKvYmGoiSN+226oEYwwhDLJlMW54XgCJ8TKBy0wck1wQik5g0TCfNtRYNWAYE1VqkVXznoXOosdFCx0HGaJwk94oOH7yS/xF9ojZgUUglTXKUis8faAXbgjoTmTX9ulZ9C2a3gwtmpVZzOrG4zGyDtlOI3y+06X++dv9rGwJ/98kFvvrrULQOLPWWjgt4PpmF7dk5vOLnlfcHvceLofIFJxws69neK/ySDXHLy9MeLlNrc5yAmBmMzrF50sEFQEvUuSrfvqTgI1iAG5xKdXt9gHcsdQP0SN8arseJvd5MA2FSp5P1Zsj9H/g7juHp/14j/nro8iZSTQIDAQAB';
const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const githubBuild = env.TANKOBON_DIST === 'github';

export default defineConfig({
  manifest: ({ browser }) => ({
    name: 'Tankobon',
    description: 'Remembers which manga, manhwa and manhua chapter you read, on any site.',
    // tabs: read each tab's URL and title to spot chapter pages (processed locally).
    // scripting: inject the page tracker only on sites the user turns it on for.
    // favicon (Chrome only): site icons on the new tab page come from the browser's own cache.
    permissions: ['tabs', 'storage', 'unlimitedStorage', 'scripting', ...(browser === 'firefox' ? [] : ['favicon'])],
    // Requested one site at a time from the popup ("Better detection on this site").
    optional_host_permissions: ['*://*/*'],
    ...(githubBuild && browser !== 'firefox' && { key: GITHUB_KEY }),
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        // Placeholder add-on id: replace with your own before publishing to addons.mozilla.org.
        gecko: { id: 'tankobon@example.invalid', data_collection_permissions: { required: ['none'] } },
      },
    }),
  }),
});
