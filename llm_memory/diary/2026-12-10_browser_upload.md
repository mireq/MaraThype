# 2026-12-10 Browser EPUB upload (B10.1)

## Done
- `src/main.ts`: "Open EPUB" file input in the header. `uploadBook()` lazy-imports `cleaner.ts` (own 23 kB chunk), runs `cleanEpub(bytes, new DOMParser())`, stores the book, adds it to the Book select and opens it.
- Book id `upload:<textHash>`; same text re-uploaded reuses the id and its saved progress. `loadBook()` reads `upload:` ids from IndexedDB, others still fetch `books/<id>.json`.
- `src/progress.ts`: DB `marathype` version 2, new out-of-line-key store `books`. `loadStoredBook`, `saveStoredBook`, `listStoredBooks`; `saveProgress` shares a `put()` helper. Upgrade creates stores by `oldVersion`, so existing progress survives.
- `src/reader.browser-check.ts`: its own DB open mirrors version 2 (v1 open would throw VersionError).
- `src/style.css`: file selector button styled like the selects.

## Checked
- tsc and vite build pass; `src/progress.test.ts` passes.
- Chrome (isolated context): Dracula upload gives 28 chapters, title "Dracula"; reload restores it from IndexedDB.
- Browser textHash equals Node CLI textHash for the same EPUB (`66922458…`).
- Invalid file shows "Could not open bad.epub: Error: invalid zip data".

## Limits
- No lint report or accept/cancel step yet (B10.2); upload stores immediately.
- `listStoredBooks` reads all stored texts to list titles (shortcut comment in code).
- No way to delete an uploaded book yet (B4.3).
- Cleaning runs on the main thread; large books block the UI briefly. Not measured.
- `reader.browser-check.ts` not run after the DB version change.

# Upload lint review (B10.2)

## Done
- `src/main.ts`: `uploadBook()` lazy-imports `lint.ts` next to the cleaner (own 3.4 kB chunk), runs `lintBook`, then `review()` shows a modal `<dialog>`. Only "Add book" saves; Cancel and Escape save nothing and set status "Did not add <file>.".
- Dialog content: chapter and character counts, errors, warnings (rule, count, up to 3 contexts with "¶" for newlines), "Typed with alternatives" (histogram chars present in `typing-map.json` with their alternatives), chapter list with sizes.
- Book text is untrusted: the report is built with `textContent` only.
- `src/style.css`: dialog styles; the report body scrolls, title and buttons stay visible.
- Interpretation: roadmap "replaced chars" shown as chars typed through map alternatives. The cleaner does not report its own normalizations (NBSP, ligatures, `--`).

## Checked
- tsc and vite build pass.
- Chrome, Dracula: dialog shows 28 chapters, 12 warnings, no errors. Cancel and Escape leave 0 books in IndexedDB. Accept opens the book with 28 chapters and focuses the typing input.

## Limits
- Errors do not block "Add book"; the user decides.
- Not checked on mobile width.
