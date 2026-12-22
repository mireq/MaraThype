# 2026-12-16 Landing page as site root (prep for U1.4)

## Done
- `git mv index.html app/index.html` (typing app), `git mv presentation/index.html index.html` (landing).
- Landing: stylesheet now `./presentation/styles.css` (Vite bundles it as `assets/landing-*.css`). Three "Start typing" links go to `app/`.
- `presentation/widgets.html`: brand and About links go to `../index.html`.
- `vite.config.ts`: multi-page build, inputs `landing: index.html`, `app: app/index.html`.
- `src/book/books.ts`: `loadBook` default base changed from `import.meta.env.BASE_URL` to `'../'`. Reason: with `base: './'` Vite sets BASE_URL to `./`, so the app page under `app/` fetched `app/books/…` (404). `'../'` is relative to the app page, works in dev, in build, and under any server subpath.
- `presentation/STYLE.md`: `index.html` references now `../index.html`. AGENTS.md layout lists the two pages and `presentation/`.

## State
- Build output: `index.html`, `app/index.html`, `assets/`, `books/`.
- Checked on the built site (python http.server): `/`, `/app/`, `/books/alice-in-wonderland.json` 200; `/app/#/book/alice-in-wonderland/1` loads the book from `/books/`. Landing "Start typing" link resolves to `/app/`.
- Checked on Vite dev: `/`, `/app/`, `/books/…`, `/presentation/widgets.html` 200.
- `npx tsc --noEmit` clean.

## Warnings
- Old bookmarks to the app at site root (`/#/book/…`) now open the landing page. No redirect added.
- `/favicon.ico` 404 on both pages (there was no favicon before either).
- App "About" screen is still the in-app placeholder; it does not link to the landing page.
- `reader-test.html` stays at the root and fetches `./books/…` itself, not changed.

## U1.4 closed
- User confirmed the server already has the cache rules configured. Not checked from here.

## Resume redirect (U6.13)
- `src/main.ts` `openChapter`: while the typing page shows, saves the typing hash to localStorage `marathype:resume`.
- `index.html` head script: redirects with `location.replace('app/' + resume)` unless `?home` is in the URL; blocked storage keeps the landing page.
- `src/ui/App.svelte`: "Intro" link `../?home` in the app bar.
- Checked in Chrome (dev server): chapter 3 opened, `/` redirected to `app/#/book/pride-and-prejudice/3`, `/?home` stays. `npx tsc --noEmit` clean.
- Warnings: no time limit on "recent"; a deleted book's resume opens the first book; landing links to `../` without `?home` would redirect.

## Landing menu at 616px
- Section links wrapped to 2–3 lines between 600 and about 790px. `presentation/styles.css`: nav `white-space: nowrap`; section links now hide at the 900px breakpoint instead of 600px. Checked at 616 and 916px.

## Roadmap planning (U6.9, U6.12)
- User asked for home: recently opened books, divider, classics; book opens chapter list; chapter opens typing. Added to U6.9 and U6.3. New U6.12 chapter end screen (WPM, error rate, any key or click for next chapter). Suggested order in reader-ui now has status ticks and counts.
- Finding: built-in book list is hardcoded in the typing bar select in `main.ts`; home and library need one shared list. Only `marathype:book` (single last book) and per-book last chapter in `meta` exist; no recently opened list yet.
