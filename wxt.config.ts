import { defineConfig } from 'wxt';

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
    ...(browser === 'firefox' && {
      browser_specific_settings: {
        // Placeholder add-on id: replace with your own before publishing to addons.mozilla.org.
        gecko: { id: 'tankobon@example.invalid', data_collection_permissions: { required: ['none'] } },
      },
    }),
  }),
});
