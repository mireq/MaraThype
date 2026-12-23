# 2026-12-23 TXT and Markdown uploads (B12.1–B12.3)

## Done
- `src/book/text.ts` (new): `textEpub(source, title, markdown)` wraps TXT or Markdown as a one-file EPUB (container, OPF, nav, `text.xhtml`; zip level 0). `cleanEpub` then runs unchanged, so normalization, Gutenberg start and end markers, scene breaks, chapter merging (<500 chars) and B5.4 size splits all apply.
	- The nav lists every chapter heading. If text precedes the first heading, the nav gets an extra entry titled with the file name, because contents mode otherwise skips that text as front matter.
	- TXT: blank lines end paragraphs, single line breaks join. A one-line paragraph that matches `chapterHeading` (now exported from `cleaner.ts`) becomes `<h2>`. Without headings, the cleaner falls back to files mode, then size chunks.
	- Markdown: ATX headings, `**`/`__` bold, `*`/`_` italic (no intraword `_`), links become their text, images are dropped, `---`/`***`/`* * *` become splits, `>` quotes become blockquotes, each list item becomes a paragraph (bullets dropped, numbers kept), fenced code becomes `<pre>`, backslash escapes are kept. Chapters start at the top heading level used more than once.
- `src/ui/upload.ts`: `addEpub` renamed to `addBook`. The file type comes from the extension, else the MIME type. The text must be strict UTF-8, otherwise the error is "The file is not UTF-8 text". Title = file name without the extension. No author or language.
- UI: the file picker accepts `.txt` and `.md`/`.markdown`. Labels: "Import book" and "Drop an EPUB, TXT or Markdown file here". The library tag reads "Imported", not "EPUB". The remove dialog says "original file".
- Roadmap: B12.1–B12.3 done. B12.5 now stores glyph boxes. U18.2 decision: highlight the current paragraph plus the caret position (user).

## State
- `src/book/text.test.ts`: 3 tests pass. `cleaner.test.ts` still passes (38 total). `npx tsc --noEmit` is clean.
- Browser check: the native DOMParser on the dev server gives the same chapters for TXT and Markdown as linkedom.

## Warnings
- Not tried through the real file picker or drop zone in a browser.
- The cleaner collapses spaces inside `<pre>`, so indentation in Markdown code is lost (same as EPUB).
- Overlapping emphasis (`*a **b* c**`) makes invalid XML. The cleaner then falls back to the HTML parser, which repairs it.
- `presentation/widgets.html` still mentions only EPUB. The landing page (`index.html`) now names TXT and Markdown in its structured-data description and lead, and the privacy note reads "Your books stay yours".
