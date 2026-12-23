# Offline app shell

U8.2 generates app/sw.js with the production Vite build. The worker runs under app/ and precaches app/index.html and the hashed assets, including fonts and lazy modules. This build contained 190 shell files totaling 5,275,109 bytes before compression. Online app navigations use the network first. Failed requests and server errors can use the installed HTML matched to that build. The worker leaves other routes, data requests and downloaded books alone.

The worker version covers the asset list, HTML and worker source. Activation removes only obsolete shell caches for this scope. New versions wait for old clients to close. U8.4 still needs the update notice. Serve app/sw.js over HTTPS with revalidation.

Chrome exposed two offline issues. Navigation URLs could include fragments, and the preview server varied responses by Origin. Route matching now ignores fragments and query strings. Only immutable assets ignore Vary.

TypeScript and node scripts/offline.check.ts passed. The check built a temporary production site, verified network-first HTML and old shell cleanup, cleared the HTTP cache and switched Chrome offline. Typing advanced in a downloaded book. The EPUB importer and lint modules loaded offline and the uploaded book reopened after reload. This verifies U8.3 and B4.2. Built-in cover images can fall back to text offline. Firefox, Safari and live deployment remain unchecked.

## Manifest, update notice, install prompt (U8.1, U8.4, U8.5)

- U8.1: `public/app/manifest.webmanifest` (scope and start `./`, standalone, paper color `#f7e9d8`). Icons in `public/app/` made with ImageMagick from `public/logo.png` on the paper background: 192, 512, maskable 512 (logo 320 px wide), apple-touch-icon 180. `app/index.html` links the manifest, apple-touch-icon and theme-color with `/app/...` paths; Vite rewrites them to `../app/...` like the favicon.
- U8.4: `sw.js` calls `skipWaiting()` only on a `skip-waiting` message. `main.ts` passes the registration promise to `App.svelte`. App watches `registration.waiting` (initial, `updatefound`, `statechange`) and shows an "Update available" notice with a Reload button in the main notice area, which never renders on the typing screen. Reload posts the message and reloads on `controllerchange`. Other open tabs are not reloaded.
- U8.5: App catches `beforeinstallprompt`, prevents the mini-infobar and shows an Install button in the header; `appinstalled` hides it. Library storage hint adds Safari (iOS, Mac) and Firefox for Android steps when the browser has no `onbeforeinstallprompt` and the app is not standalone.
- New CSS: `button.site-header__link, .link-button` reset.
- Checks: `node scripts/offline.check.ts` passed; it now fetches the manifest and icons, appends to the built `sw.js`, calls `update()`, waits for the notice, clicks Reload and checks no worker waits. svelte-check has one older error in App.svelte (StatsPage `scope` with exactOptionalPropertyTypes), not from this change.
- Pitfall: the update block must run before the `X-Online` header listener, or the new worker caches HTML with that header and the offline assert fails. A typing-route visit in the check consumes the one-time setup dialog that later steps expect.
- Unchecked: Install button (no real `beforeinstallprompt` in the check), Safari/Firefox install steps, the look of the notice and header button, other tabs after a skip-waiting while offline (their lazy modules left the deleted cache). Updates are found only on navigation or the browser's own 24 h check; a tab open for days does not poll.
- User installed the app and confirmed it works. The fullscreen toggle in `typing.ts` is now hidden in `display-mode: standalone`.
- User tried the install prompt in a real browser; it worked. U8.5 and U8 marked done. Safari and Firefox install steps remain untried.
- User confirmed the Firefox install steps work. Safari not tested (no device); assumed to work.
