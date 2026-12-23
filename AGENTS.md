# AGENTS.md

Typing trainer that types through whole books in the browser. Browser-only: data lives in IndexedDB, no server.

## Layout

- `index.html`: landing page (site root). `app/index.html`: typing app page. Prebuilt books are served from `books/` at the site root.
- `presentation/`: landing styles, widget sheet (`widgets.html`) and design rules (`STYLE.md`).
- `src/fonts/`: generated and gitignored; `scripts/fonts.ts` downloads the web fonts there before dev and build.
- `src/main.ts`: mounts the app shell and connects the typing route.
- `src/engine/`: typing engine, its key map and the test typist.
- `src/store/`: recorder, stats, raw log encoding, plus `storage.ts` for IndexedDB.
- `src/book/`: book cleaner, lint, covers and book loading.
- `src/settings/`: typed settings registry and the store that applies settings live as CSS variables and data attributes.
- `src/reader/`: framework-free input, rendering and layout.
- `src/ui/`: app shell, router, typing screen, session and storage wiring.
- `python/`: offline book pipeline (cleaner, refine, add book, review web app).
- `scripts/`: Node scripts (golden corpus, benchmark, cleaner CLI).

## Commands

- Test one file: `node --test src/<folder>/<name>.test.ts` (Node runs TypeScript directly).
- Type check: `npx tsc --noEmit`.
- Dev server: `npm run dev`.

## Code rules

- Names: whole words that say what the value is, for fields, variables, constants and test helpers. Example: `decayedAttempts`, not `dn`; `latencyHistogram`, not `hist`. Keep math symbols in specs only, with a mapping to the code names. Short names are fine only for loop indexes and tiny callbacks, and for existing engine event fields (`t`, `pos`).
- Modules in `src/engine/`, `src/store/` and `src/book/` other than `store/storage.ts` and `book/books.ts` stay pure: no DOM, no IndexedDB.
- Persisted formats (op codes, raw log kinds, key code table, store schemas) never renumber or reorder; only append. Schema changes go as a new step at the end of `migrations` in `storage.ts`.
- Every backup ever exported must stay importable: imports run the same `migrations`, so a step that changes record shapes converts existing records. After a schema bump, run `WRITE_BACKUP_FIXTURE=1 node --test src/store/backup.idb.test.ts` to add `src/store/backup-fixtures/v<N>.json`; never edit old fixtures.
- One flush is one IndexedDB transaction: progress, session, raw chunk and aggregates are saved all or nothing.
- A known shortcut gets a comment: `shortcut: <the limit>, <when to upgrade>`.
- Comments say why, not what.
- Indent with tabs (`.editorconfig`).
