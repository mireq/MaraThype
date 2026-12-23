# 2026-12-23 Chapter detection and re-split (B5.7)

## Problem
Anna Karenina (`fixtures/books/graf-leo-tolstoy-anna-karenina`) came out as 35 chapters `PART ONE (1/5)` and so on. Its NCX nests 239 chapters under 8 parts. The cleaner used top-level entries and tried nested entries only when top-level collection failed. Parts succeeded (~250K chars each), so the size splitter cut them blindly.

## Done
- `python/cleaner.py`, `src/book/cleaner.ts` (parity): when top-level TOC chapters exceed `MAX_CHAPTER` (or give nothing), try nested entries and keep them if they give more chapters. New option `chapters`: `toc`, `nested`, `headings`, `files` forces the mode; a forced mode with no chapters raises `No chapters found with chapter mode <mode>`. `CHAPTER_MODES` / `chapterModes` constants. Both CLIs validate it.
- Golden: `se-hamlet` 3 -> 20 chapters (scenes instead of `Act I (1/2)` for the whole play), `wealth-of-nations` 56 -> 68 (PART sections instead of size cuts). Text hash unchanged. Updated with `node scripts/corpus-golden.ts --update-golden`.
- `python/add_book.py`: `prepare(input, id, chapters=None)` writes a work-dir `override.json` when a mode is given; writes `outlines.json` (`mode` + titles and sizes for auto and every mode); `resplit(id, mode)` moves the old dir to `.<id>.resplit`, re-prepares, restores it on failure; `run_structure_agent` fills `scripts/structure-prompt.md` into `STRUCTURE.md` and runs codex, which writes `structure.json` (`{"chapters", "reason"}`); `structure_advice` validates it. CLI `--chapters`.
- Old work dirs get `outlines.json` lazily with `mode: null` (split by an older cleaner).
- `python/review_app.py`: `GET /api/books/<id>/chapters`, `POST .../structure` (agent task `structure`, progress shows `task`), `POST .../resplit`. `books()` skips dot dirs.
- `python/review_app.html`: step 1 "Chapters…" panel: mode select with counts and size cuts, preview list (size-cut titles red), agent suggestion, Ask agent, Re-split (confirm: drops review and decisions). Step 1 detail warns "N cut by size: check chapters". Upload message points to the panel.
- `CLEANING.md` documents the mode and the nested rule.

## State
- Tests: `cleaner_test.py`, `review_app_test.py`, `refine_test.py` 34 pass; `cleaner.test.ts` 35 pass; golden 34 pass; `npx tsc --noEmit` clean.
- Codex structure check on a scratch copy of Anna Karenina (`~/temp/<project>/chapter-detection/anna-structure`): picked `auto`, "239 numbered chapters into eight parts", 22K tokens.
- Browser: panel on a Hamlet work dir forced to `toc`; re-split to nested gave 20 chapters.

## Remaining
- The Anna Karenina work dir still holds the old 35-chunk split and its proposals; re-split it in the review app (Automatic) and rerun the review.
- Nested titles repeat (`Chapter 1` in each part, only the first gets `PART TWO, `). The review agent can set titles.
- Modes only; no custom heading selector for books whose chapters are styled paragraphs.
- Review app page with the 2MB Anna book did not give an a11y snapshot within 10 s (heavy page, not caused by this change).

## Update
- The user re-split Anna Karenina and uploaded it (2026-12-23). The remaining item is closed.
