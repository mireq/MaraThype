# 2026-12-24 PDF page view (U18)

User reported an empty space instead of a split screen: U18 was not built yet (B12 only imported PDFs). User asked for the whole U18.

## Done
- `src/ui/pdf-view.ts` (new): `pdfjs()` loads pdf.js and its worker (also used by `upload.ts` now). `openPdfView(pane, pdf, text)` renders one page to a canvas at pane width × devicePixelRatio. The old canvas stays until the new page is drawn. A ResizeObserver re-renders on width change.
	- `follow(offset)` only stores the offset and requests one animation frame (U18.5). The frame finds the caret's line by binary search on `lineStarts`, renders that page if it changed (U18.3), draws one highlight box per printed line of the caret's paragraph on that page, and places the caret at the left of the char's glyph (a char without a glyph uses the previous glyph's right edge). The pane scrolls so the paragraph stays in view.
- `src/ui/typing.ts`: `<section id="pdf-view" aria-hidden="true" hidden>` above the article. `showPdfView()` runs after `reader.openChapter`. It opens the view only for `upload:` books with a `pdfs` record whose `textHash` matches the book. Otherwise, or on any error, the pane stays hidden and typing works as before. `recordInput` calls `pdfView.follow(engine.cursor())`.
- `src/style.css`: pane 45dvh, scrolls vertically, rule below. Paragraph highlight uses primary at 18% with multiply. Caret uses `--caret-color`, 2px. Hidden below 500px viewport height.
- `src/book/pdf.ts` glyph boxes: the even split per text item put the caret 2 letters early on justified text (one item per line). Now Helvetica ASCII widths weight the glyphs. Each font gets a width scale from its narrowest item with 20+ code points (unjustified lines). The rest of an item's width goes to its spaces as justification. Test asserts a Helvetica mid-word x.

## State
- `npx tsc --noEmit` clean. `pdf.test.ts` 3/3. `library.test.ts` and `backup.idb.test.ts` pass (17 total).
- Browser (groff sample, letter page): the pane renders page 1, and the chapter heading is highlighted with the caret before it. After typing 120 chars, the highlight is on the first paragraph and the caret sits right after "remarkable", within about 1 pt of the glyph (Node check). Opening chapter 2 shows page 3 with its heading highlighted. A built-in book hides the pane. No console errors.

## Warnings
- Not checked: the page turn while typing across a page boundary. The same code path runs on chapter open, which works.
- Books imported before this change keep page maps with even splits. Re-import improves their caret.
- Reading mode and chapter preview (browsing pages without typing) do not move the PDF pane. It stays at the caret.
- Fonts not embedded in the PDF render with pdf.js fallbacks (no `standardFontDataUrl`).
- The typing area gets only about 3 lines next to a 45dvh pane on a 860px tall window. No setting for pane size yet (the roadmap suggestion stays open).

## Later: resize handle, page turn, rotated text (user request)
- Handle: `#pdf-handle` (`role="separator"`, focusable) below the pane. Drag sets the pane height as a share of the viewport. Below 8% it collapses to 0, so only the handle shows. Max is 80%. Keys: ArrowUp and ArrowDown step 5%, Home collapses, End sets the max. The size persists in `localStorage` `zen-type:pdf-pane`. `pointerdown` calls preventDefault, so the typing input keeps focus and the session is not paused. The pane re-scrolls to the paragraph after a resize.
- Rotated text (sample `DSV-DQV_Quaderno_1.pdf`, a rotated "DRAFT ver. 2017.a Copyright …" note on every page): `readPdf` now follows the item direction. Vertical items group along y (`PdfLine.vertical`). Rotated lines repeating on 3+ pages are dropped as margin notes. Kept rotated lines get no boxes (shortcut comment), so the pane shows no wrong highlight or caret.
- Alignment bug found on that PDF: 2457/56566 chars mapped. Cause: the outline title consumed the printed "1.1 Introduzione" glyphs, so the typed "1.1 Introduzione" had no nearby match. The 12-char resync needle then matched a later repeat on page 23, which lost everything in between. Fix: `resyncChars` 32. Now 56261/56566. A regression test fails at 12 and passes at 32.
- Tests: `pdf.test.ts` 5 (new: rotated note dropped plus a rotated caption without boxes; resync never jumps to a repeat). 19 pass with text and backup tests. `tsc` clean.
- Browser (complex PDF):
	- Typing the cover lines turned the pane to the copyright page, with the caret at "Dich|iarazione".
	- Home, ArrowDown, End and ArrowUp give 0, 13%, 80% and 75%.
	- A drag to the top collapses the pane, and a drag down sets 73% while focus stays on the input.
	- Console shows only the `standardFontDataUrl` warning.

### Warnings
- At large pane sizes the page gets a scrollbar, because the typing area keeps its 2-line minimum.
- In the complex PDF, list bullets come out as "ı" (the font maps the bullet glyph to a dotless i). This is unrelated to rotation and not fixed.

## Later: vertical caret on rotated text (user report)
- User saw the caret move horizontally on the rotated DRAFT note. Current code drops that note, so the report is most likely from a book imported before the fix: the new text gets a new id, and the old book stays.
- Kept rotated text now gets real boxes. `PdfLine.vertical` is 0, -1 (runs up) or 1 (runs down). The page map appends `lineVertical: Uint8Array` (1 = along y). For those lines, `lineBoxes` hold left and right x, and `charBoxes` hold the glyph start and end along y in reading order. Old maps have no `lineVertical`; `validPdf` accepts it missing or with one entry per line.
- The page view draws vertical highlight boxes and a horizontal caret bar (`.pdf-view__caret--across`). It also scrolls the pane when the caret leaves it.
- Checks: the rotated caption test asserts the x box 372–382 and the "S" glyph from y 400 to 393.33. 16 tests pass, `tsc` clean. Browser: a generated PDF with a caption running up; after typing "Sideways capt", the highlight covers the caption and the caret bar sits between "capt" and "ion". No console errors.
