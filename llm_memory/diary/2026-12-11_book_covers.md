# Book covers (B11.1)

## Done
- `epubCover(bytes, parser)` in `src/cleaner.ts`: finds the cover from the EPUB 3 `cover-image` manifest property, else the EPUB 2 `<meta name="cover">`. Unzips only container, OPF and the image. Returns `{ type, bytes }` or `undefined`. Shared, so B11.2 (uploads) can reuse it in the browser.
- `src/add-book.ts` writes the cover as `fixtures/books/<id>/<id>.<ext>` and prints its path. Publishing to `public/books/` stays manual, like the book JSON.
- Extracted covers for the three published books: `public/books/alice-in-wonderland.jpg` (53 KB, 800x1104), `pride-and-prejudice.jpg` (273 KB, 1482x2304), `1984.jpg` (66 KB, 1200x1600, a calibre-generated typographic cover from the EPUB).
- Test in `src/cleaner.test.ts` (EPUB 3 property, EPUB 2 meta, no cover). 31/31 pass, tsc clean.

## Resize and Python pipeline (same day)
- Both `add-book` scripts now write `<id>.jpg` always: fit inside 400x600, never enlarged, JPEG quality 85, transparency flattened to white. A missing or unreadable cover writes no file and prints "none in the EPUB".
- TypeScript: `sharp` 0.35.6 added as devDependency (used only in `src/add-book.ts`). Python: `epub_cover(path)` in `src/python/cleaner.py`, `write_cover` in `src/python/add_book.py` with Pillow (installed in `venv`; added to the pip line in `CLEANING.md`).
- Pitfall: lxml elements without children are falsy; `next(...) or next(...)` skipped a found `<item>`. Use `is None`.
- Both pipelines give the same sizes on the three books: alice 400x552 (54 KB), pride 386x600 (134 KB, very detailed image), 1984 400x533 (9 KB). Published covers in `public/books/` replaced with the resized ones (folder is gitignored).
- Tests: Python `cleaner_test` 10/10, TS `cleaner.test.ts` 31/31, tsc clean. Resize and white flattening checked by hand in both languages, no automated test.

## Upload covers (B11.2, same day)
- IndexedDB `marathype` version 3 adds the `covers` store: key = upload book id, value = JPEG Blob. Kept apart from `books` so listing books never reads images. `saveStoredCover` in `src/progress.ts`; `reader.browser-check.ts` opens version 3 too.
- `resizeCover` in `src/main.ts`: `createImageBitmap` plus `OffscreenCanvas`, white background, same bounds and quality as the scripts. `coverSize` and `coverQuality` now live in `src/cleaner.ts`; `add-book.ts` imports them, the Python script mirrors them.
- Upload saves the cover before the book. An undecodable cover (SVG in Chrome, broken file) saves nothing.
- Checked in Chrome (isolated context): Alice upload stored a 400x552 `image/jpeg` Blob of 54 KB, same size as the Node output. tsc clean.
- `reader-test.html` fails at "Typing did not highlight the heading": the published Pride and Prejudice now starts with a dedication before "PREFACE.". Not caused by covers; the check expectation needs an update.

## Fallback cover (B11.3, same day)
- New `src/cover.ts`: `fallbackCover(id, title, author)` returns SVG markup, 400x600. Hue = FNV-1a hash of the book id mod 360; `hsl(hue 45% 28%)`, white serif text. Worst-case contrast 5.9:1 (hue 60), computed for all 360 hues.
- Title: greedy wrap at 14 chars, max 6 lines with an ellipsis, font size shrinks so the longest line fits (estimated 0.55 em per char, not measured). Author: one line, capped at 40 chars.
- `coverSize` and `coverQuality` moved from `cleaner.ts` to `cover.ts`, so the main bundle can use covers without loading the cleaner and fflate. `main.ts` and `add-book.ts` import them from there.
- `src/cover.test.ts`: stable color per id, XML escaping, wrap and ellipsis. 2/2 pass, cleaner tests 31/31, tsc clean.
- Rendered samples: `~/temp/-home-mirec-Documents-Praca-python-marathype-web/covers/fallback.png`. Long words shrink correctly. Not used in the app yet; B11.4 shows it.

## Warnings
- sharp can render SVG covers; Pillow cannot, so the Python pipeline writes no cover for an SVG one.
