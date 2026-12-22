# 2026-12-14 Project skeleton (U1.1)

## Done
- No code change needed. U1.1 was already in place since commit 8b37a19 (PoC UI): Vite 8, TypeScript 7 with `strict` plus extra strict flags, `vite.config.ts` has `base: './'`.

## Checked
- `npx tsc --noEmit`: clean.
- `vite build` to a temp dir: `index.html` references `./assets/...` only.
- No absolute `/` paths in `fetch`/`import()` in `src`; `loadBook` in `src/lib/books.ts` uses `import.meta.env.BASE_URL`.

## Remaining
- Not served from a real subpath in a browser; relative URLs make it low risk.

# U1.2 Folder layout

## Done
- `git mv` of `src/lib/` into `src/engine/` (engine, typist, typing-map.json), `src/store/` (storage, recorder, rawlog, stats), `src/book/` (books, cleaner, lint, cover); tests moved with their modules. `src/lib/` removed.
- `book/` is extra to the roadmap's four folders: book pipeline modules fit none of them.
- Import paths fixed in moved modules, `src/main.ts`, `src/reader.browser-check.ts`, `scripts/*.ts`; path mentions in `CLEANING.md`, `python/add_book.py`, repo `roadmap/book-pipeline.md`.
- `AGENTS.md`: layout, test command and purity rule updated. Purity exceptions: `store/storage.ts`, `book/books.ts` (fetch + storage, impure before too).

## Checked
- `npx tsc --noEmit` clean; 115 tests pass (all moved tests plus `scripts/refine.test.ts`); `vite build` succeeds.

## Remaining
- `reader/` and `ui/` not created: all wiring is still in `main.ts`. Split when U2/U3 add input and surface code.
- Repo snapshot `roadmap/reader-ui.md` still lists U1.2 unchanged.
