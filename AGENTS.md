# AGENTS.md

Typing trainer that types through whole books in the browser. Browser-only: data lives in IndexedDB, no server.

## Layout

- `src/main.ts`: page wiring (DOM, input events, flush triggers).
- `src/lib/`: pure modules (engine, recorder, stats, raw log encoding, cleaner) plus `storage.ts` for IndexedDB.
- `python/`: offline book pipeline (cleaner, refine, add book).
- `scripts/`: Node scripts (golden corpus, benchmark, cleaner CLI).
- `roadmap/`: snapshot of the roadmap and specs.
- `decisions/`: architecture decision records; see `decisions/README.md`.

## Commands

- Test one file: `node --test src/lib/<name>.test.ts` (Node runs TypeScript directly).
- Type check: `npx tsc --noEmit`.
- Dev server: `npm run dev`.

## Code rules

- Names: whole words that say what the value is, for fields, variables, constants and test helpers. Example: `decayedAttempts`, not `dn`; `latencyHistogram`, not `hist`. Keep math symbols in specs only, with a mapping to the code names. Short names are fine only for loop indexes and tiny callbacks, and for existing engine event fields (`t`, `pos`).
- Modules in `src/lib/` other than `storage.ts` stay pure: no DOM, no IndexedDB.
- Persisted formats (op codes, raw log kinds, key code table, store schemas) never renumber or reorder; only append. Schema changes go as a new step at the end of `migrations` in `storage.ts`.
- One flush is one IndexedDB transaction: progress, session, raw chunk and aggregates are saved all or nothing.
- A known shortcut gets a comment: `shortcut: <the limit>, <when to upgrade>`.
- Comments say why, not what.
- Indent with tabs (`.editorconfig`).
