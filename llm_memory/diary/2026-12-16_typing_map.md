# 2026-12-16 Typing map (B1.2)

## Done
- `src/engine/typing-map.json` already existed and was shared by `src/book/lint.ts`, `src/main.ts` (engine + lint review) and `scripts/engine.bench.ts`. Completed it against the character policy table in `roadmap/book-pipeline.md`.
- Added: `″` → `"`; `‛ ′` → `'`; `—` now `-` or `--`; `― ‐ ‑ ‒ −` → `-`; `ß` → `ss`; `½ ¼ ¾` → `1/2 1/4 3/4`; `€` → `E` or `EUR`; `°` → `o`; `×` → `x`. Map now 322 entries.
- `python/lint.py` read the map from the old path `src/lib/typing-map.json` (moved in the project restructure); now `src/engine/typing-map.json`.
- Test `types character policy alternatives, including ones sharing a prefix` in `src/engine/engine.test.ts`: `--` and `-` for `—`, `E` and `EUR` for `€`, fractions, `°`, `×`, `ß`.

## State
- `node --test src/engine/engine.test.ts`: 34 pass. `src/book/lint.test.ts`: 6 pass. `npx tsc --noEmit` clean.

## Warnings
- Python lint not run: `icu` module missing in this shell.
- Golden snapshots (B3.3) may change: chars now mapped drop out of unmapped warnings. Not regenerated (corpus is local).

## B1.7 check (later on 2026-12-16)
- Scratch script `~/temp/-home-mirec-Documents-Praca-python-marathype-web/typing-map-b17/unmapped.ts <corpus>`: cleans every corpus EPUB (with `overrides/`) plus `public/books/*.html`, runs `findUnmappedSymbols`. `letters.ts` does the same with `findUnmappedLetters`.
- Result: 36 books, 0 unmapped non-letter chars. Unmapped letters: 22, all accented Latin (á ó í é ú è ë ï ü ê ö à ý â ç ä ô Á À î ù É); kept exact per E4.6. No ordinal indicators (ª º) or other letter-class symbols.
- No map change needed. B1.7 ticked; B1 complete. Unmapped symbols stay lint errors, so new books cannot slip through.

## Warnings
- Covers only the local corpus and 3 prebuilt books; user uploads may bring new symbols (lint shows them, does not block, B10.2).
