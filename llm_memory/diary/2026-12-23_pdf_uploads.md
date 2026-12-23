# 2026-12-23 PDF uploads (B12.4–B12.8)

Decision (user): no OCR; scans are rejected (B12.7).

## Done
- Dependency: `pdfjs-dist` 6.5.438. The browser loads it and its worker (`pdf.worker.min.mjs?url`) only for PDF uploads.
- `src/book/pdf.ts` (new, pure, uses only the pdf.js document proxy):
	- `readPdf(document)`: text items become lines (same baseline, moving right); a gap over 0.2 font sizes adds a space. Glyph boxes split each item width evenly (shortcut comment). Ligatures expand to two glyphs, as the cleaner does. Outline: top level, or the children of a single top entry; target page and top from XYZ/FitH/FitBH. Title and author from document info. Fewer than 20 non-space chars per page → "This PDF has no text layer. Scanned books are not supported."
	- Header, footer, page number removal: up to 2 top and 2 bottom lines per page (by position). Dropped when only a number or roman numeral, or when the digit-normalized text repeats on 3+ pages at body size or smaller (chapter titles are larger, so "Chapter #" stays).
	- Paragraphs: break on a size change >10%, a line gap >1.4× median leading, an indent >0.8 em, or a short line (3 em short of the page) ending a sentence. Hyphen at line end + lowercase next line → joined.
	- Chapters: outline entries become `h2` at the first line at or below the target; lines that spell the title are consumed. Without an outline, lines ≥1.15× body size in paragraphs under 200 chars become `h1`…`h6` by size rank.
	- `pdfEpub` → `blocksEpub` (extracted from `textEpub` in `text.ts`, now also writes `dc:creator`). The EPUB cleaner runs unchanged.
	- `pdfPageMap(text, textHash, source)`: aligns the cleaned text with the non-space glyph stream (exact, extra glyph, substituted char, else resync on 12 chars within 50K glyphs). Format: `lineStarts` Uint32, `linePages` Uint16, `lineBoxes` Uint16 (top, bottom), `charBoxes` Uint16 (left, right per char; 0,0 = no glyph). Fractions of page size × 0xffff, top-left origin.
- `src/store/storage.ts`: schema v6 adds store `pdfs` (`StoredPdf` = page map + `file` Blob), in `BOOK_STORES` (remove, sync, backup). `loadStoredPdf`, `saveStoredPdf`, `validPdf` used by backup import and sync merge. Fixture `backup-fixtures/v6.json` written.
- `src/ui/upload.ts`: PDF by extension or MIME; "The PDF is password protected" / "The file is not a readable PDF". PDF record saved before the book, like the cover. Labels and `BOOK_TYPES` in `EpubImport.svelte`, `upload.ts`, `index.html` now name PDF.

## State
- `src/book/pdf.test.ts`: 3 tests (outline + headers + hyphen + page map boxes; size headings; scan rejection) on PDFs built in the test. Backup, storage, text tests pass: 36 total. `npx tsc --noEmit` clean.
- groff sample (6 pages, bookmarks, running header): 3 chapters, 33 blocks, header gone, 16982/16982 non-space chars mapped. Script: `~/temp/-home-mirec-Documents-Praca-python-marathype-web/pdf/run.ts <file.pdf>`.
- Browser (dev server, file picker): review dialog shows 3 chapters, book and `pdfs` record saved at DB version 6, no console errors.

## Warnings
- Not tried on real-world book PDFs (multi-column, rotated pages, justified text with odd item splits, Type3 fonts). Caret boxes inside items are an even split.
- No italic or bold marks from PDFs.
- No cover from the PDF; the generated cover applies.
- The page map is tied to `textHash`; after a text change with a remap, U18 must detect a stale map.
- pdf.js warns about missing standard font data in Node; text extraction is unaffected. Browser showed no warning.
- `presentation/widgets.html` still says EPUB only.
