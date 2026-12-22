# 2026-12-11 Book loader (B4.1)

## Done
- New `src/books.ts`: `loadBook(id, base?)` returns a `CleanBook`. Ids with `uploadPrefix` (`upload:`) read IndexedDB via `loadStoredBook`; others fetch `books/<id>.json` under `BASE_URL` (id URL-encoded). Missing upload throws "Book is not stored"; HTTP error throws `HTTP <status>`.
- `src/main.ts` uses it (imported as `fetchBook`, because main keeps its own UI `loadBook()`); `uploadPrefix` moved to `books.ts`.
- `src/books.test.ts`: URL under base, HTTP 404 rejects. 2/2 pass; `tsc` clean.

## Structure review for Svelte 5 (plain Svelte + Vite, not SvelteKit: offline app, no server; `public/` stays)
- Flat `src/` mixes browser modules, Node CLIs (`add-book`, `cleaner-cli`, `corpus-golden`, `refine`, `engine.bench`, `reader.browser-check`) and Python (`src/python`).
- Suggested layout: `src/lib/` for shared modules (engine, cleaner, lint, progress, cover, typist, books, typing-map), `scripts/` for Node CLIs, `python/` (or `scripts/python/`) for Python. `src/main.ts` + future `App.svelte` stay in `src/`.
- `progress.ts` also holds book and cover storage; a name like `db.ts`/`storage.ts` fits better.
- Moving touches imports, `package.json` scripts, CLEANING.md, `add-book` command in memory, MISTAKES guard path `src/python/*.py`.

## Restructure (user approved)
- `src/lib/`: books, cleaner, cover, engine, lint, storage (was `progress.ts`), typist, typing-map.json, their tests. `src/` keeps main.ts, style.css, reader.browser-check.ts (browser test page).
- `scripts/`: add-book, cleaner-cli, corpus-golden, engine.bench, refine (+ test; Node-only, uses fs), review-prompt.md.
- `python/` (was `src/python`): ROOT `parents[1]`; `lint.py` reads `src/lib/typing-map.json`; `add_book.py` reads `scripts/review-prompt.md`; `refine_test.py` fake root mirrors new layout.
- Updated: tsconfig include `["src", "scripts"]`, package.json bench/golden, CLEANING.md paths, usage strings, roadmap and MISTAKES paths. Moved with plain `mv` (git index untouched).
- Checks: `tsc` clean, `npm test` 87/87, Python unittest 16/16, `vite build` OK.

## Unchecked
- Browser run after the refactor; `npm run golden` (needs corpus); `reader-test.html`.
