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

# Library language filter (U6.15)

## Done
- `src/book/html.ts`: `headerLanguage(source)` reads `lang` from the stored book's first line by regex, so listing does not parse each whole book.
- `src/store/storage.ts`: `listStoredBooks` returns `language` (HTML records via `headerLanguage`, old CleanBook records via `language`; that field exists since the first commit).
- `src/ui/library.ts`: `BookEntry.language`; uploads normalized to the primary subtag. `filterBooks(..., language = '')` adds the filter; `bookLanguages(entries)` lists sorted, non-empty codes. Home calls are unchanged.
- `src/ui/LibraryPage.svelte`: `select.library__language` after the search field, shown only when the library has more than one language. Names come from `Intl.DisplayNames(['en'])`; codes Intl rejects show as written. Shelf counts follow the language. A language whose last book is gone stops filtering. Empty state says "No books match / Try another language."
- `src/style.css`: `.library__language` matches the search field (42px, `--text-sm`).

## State
- `node --test src/ui/library.test.ts src/book/books.test.ts`: 9 pass. `tsc` and `svelte-check` clean.
- Browser (isolated context, fake `sk-SK` upload in IndexedDB): select lists English and Slovak. Slovak shows only the upload; counts are 1/0/1/0. Search and select both measure 42px; the row fits at 390px width.

## Notes
- The select hides while every book shares one language, so today's built-in catalog alone shows no filter.
- The chosen language is not persisted and resets on page reload.
- Unchecked: Firefox, keyboard use of the select, Playwright axe scan of the library with the select visible.
