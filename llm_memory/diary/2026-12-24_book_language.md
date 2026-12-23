# Book language in catalog and publish step

## Done
- `src/book/catalog.json`: every entry has `language` (all 7 existing books backfilled as `en`, matching their `<article lang="en">`).
- `src/book/books.ts`: `builtInBooks` type gains `language: string`.
- `python/review_app.py`: `build_model` exposes `language` = primary subtag of the cleaned book's `<article lang>` (from EPUB `dc:language`). `publish(directory, state, target, language)` validates `[a-z]{2,3}` and writes it to the catalog entry. HTTP handler passes `request.language`.
- `python/review_app.html`: `prompt()` replaced by a `#publish-form` panel (same pattern as the upload panel): book id input plus language select pre-filled from the model; a language missing from the fixed list gets its own option; empty EPUB language leaves "Choose…" and the form blocks submit. Panel hides on book switch.

## State
- `python/review_app_test.py`: 9 passed; new assert rejects empty language. `npx tsc --noEmit` clean.
- Panel screenshot checked with the panel forced visible (work dir had no books); real publish click not run end to end.

## Notes
- The published `<article lang>` keeps the EPUB value; choosing another language in the panel changes only the catalog entry.
- Lesson logged: line-numbered sed on test call sites (global MISTAKES, edit-tool rule, count 36).
- Next use: U6.15 library language filter can read `builtInBooks[].language`; uploaded books would need their `<article lang>`.
