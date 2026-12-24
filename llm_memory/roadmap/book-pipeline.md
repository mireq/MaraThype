# Book pipeline

## Objective
One shared cleaner turns EPUB, TXT, Markdown and PDF into a simpler cleaned book ready for typing: chapters, one Enter per paragraph, semantic breaks and typable characters.
The cleaner runs in the browser for user uploads and in an agent-assisted workflow for prebuilt books. The latter refines chunks against the source while reusing the shared cleaner and checks. Minimize differences between the two paths; some agent-only corrections may remain.

## Suggested order
Done for now: B1–B4, B6, B11, B12, B5 except B5.3, B9.4, B9.8–B9.9, B10 except B10.3. — [diary](../diary/2026-12-23_roadmap.md)
1. B9.5–B9.7 quality rounds — the gate before more books ship (B7.6 decision).
2. B7.3 and B7.5 legal — needed before any book beyond the demo is published.
3. B10.3 upload quick fixes — B6 remap is ready, direct user value.
4. B5.3 size fallback — only books without a usable TOC or headings need it.
5. B7.1, B7.6, B7.7 scale and curation — explicitly late.
6. B8 Non-English books — per-language typable-char tables.

## B1. Format spec and typing map
- [x] B1.1 Offset unit: index into the book text (chapter texts joined by "\n"), UTF-16 code units, no astral chars. Decision. — [diary](../diary/2026-12-09_cleaner.md). Unchecked: uploads can still store astral chars, because lint errors do not block adding (B10.2).
- [x] B1.2 `typing-map.json`: per char, every accepted alternative, 1:1 (`"` for „) or 1:N (`ae` for æ, `...` for …, `L` or `GBP` for £); shared by the cleaner lint and the engine (E4.1). — [diary](../diary/2026-12-16_typing_map.md). Unchecked: Python lint not run (no `icu` module here).
- [x] B1.3 Specify semantic HTML books and the derived typing model in CLEANING.md — [diary](../diary/2026-12-16_book_html.md)
- [x] B1.4 Decision: book text is the engine reference, 1:1; originals stay visible and are never rewritten for typability (user, 2026-12-09). — [diary](../diary/2026-12-16_typing_map.md)
- [x] B1.5 Agree with S on progress: per chapter `{bookId, textHash, chapter, offset, anchor}` (needs S2.5). — [diary](../diary/2026-12-15_chapter_resume.md). Decision: the text anchor is the `context` field (64 chars from `offset`); the code's `anchor` field is the engine's alignment anchor.
- [x] B1.6 Decision: exactly one "\n" after each paragraph, never two (user, 2026-12-09). — [diary](../diary/2026-12-09_cleaner.md)
- [x] B1.7 Hard-to-type non-letter characters get alternatives in the map. Preserve accented letters; typing handles accents according to E4.6. — [diary](../diary/2026-12-16_typing_map.md). New books stay covered: unmapped symbols are lint errors (B3.1).

## B2. Cleaner core (TypeScript)
- [x] B2.1 Decision: TypeScript library, not Python, because user uploads must be cleaned in the browser (user, 2026-12-09). — [diary](../diary/2026-12-09_poc.md)
- [x] B2.2 EPUB input: zip via `fflate` (small, browser and Node); OPF, nav/NCX and XHTML parsed with `DOMParser` in the browser and `linkedom` in the Node CLI. — [diary](../diary/2026-12-16_cleaner_rest.md)
- [x] B2.3 Read the spine in order; map nav/NCX entries to spine files and anchors (input for B5). — [diary](../diary/2026-12-16_cleaner_rest.md)
- [x] B2.4 Strip boilerplate: PG header/footer sections, START/END marker variants, licence text, transcriber notes, TOC pages, title and copyright pages. — [diary](../diary/2026-12-16_cleaner_rest.md). Decision: the browser cleaner strips only marked boilerplate; unmarked licence text and title pages are left to agent review (user, 2026-12-16).
- [x] B2.5 Remove page numbers, images, captions, footnote anchors and footnote bodies. Decision: footnotes are not shown (user, 2026-12-08). — [diary](../diary/2026-12-16_cleaner_rest.md)
- [x] B2.6 Blocks: `<p>`, leaf `<div>`, `<li>`, `<dd>`, `<dt>` and `<blockquote>` become paragraphs; verse lines each end with "\n"; `<hr>`, `* * *` and scene breaks become split marks. — [diary](../diary/2026-12-16_cleaner_rest.md). Unchecked: verse lines styled only by CSS (no `<br>`) join into one line; text beside block children in a wrapper is lost; table cells are not read. Decision: these cases are left to agent review (user, 2026-12-16).
    - [x] Verse: `verse` mark per stanza, centered lines in the reader — [diary](../diary/2026-12-09_verse.md)
    - [x] Re-export prebuilt books so they carry `verse` marks (refined books predate it). Alice and 1984 carry them; Pride and Prejudice has no verse.
- [x] B2.7 Inline: keep italics and bold as marks only (display), drop all other styling, classes and CSS. — [diary](../diary/2026-12-16_cleaner_rest.md). Unchecked: italics set only by CSS classes are dropped.
- [x] B2.8 Chapter titles: a heading present in the body text is typed as the first paragraph. The cleaner marks metadata-only titles for display without typing. — [diary](../diary/2026-12-16_cleaner_rest.md), [title source](../diary/2026-12-17_reader_titles.md)
- [x] B2.9 Normalize: NFC, whitespace collapse, NBSP to space, remove soft hyphens and zero-width chars, split ligatures, `--` to em dash. No typability rewrites (B1.4). — [diary](../diary/2026-12-09_poc.md). Decision: drop-cap capitals ("IT is") stay as in source (user, 2026-12-09).
- [x] B2.10 Write the cleaned book deterministically: the same input gives byte-identical output — [diary](../diary/2026-12-09_cleaner.md)
- [x] B2.11 Node CLI `clean-epub <in.epub> --override overrides/<id>.json --out <dir>` with a JSON lint report next to the output. — [diary](../diary/2026-12-09_poc.md)

## B3. Lint and golden tests
- [x] B3.1 Lint report: errors, warnings, char histogram, per-chapter sizes, first 3 contexts per issue type (rules in spec). The build fails on errors — [diary](../diary/2026-12-09_cleaner.md). Decision: unmapped letters are warnings (accents kept). "Build fails" = CLI exit 2 and `refine.ts apply` error.
- [x] B3.6 Local converter reports non-text characters missing from `src/engine/typing-map.json`, including emoji, with occurrences and context. A person or agent decides whether to map, convert, remove or otherwise handle each case; do not silently discard them. This review is for local conversion, not the user upload flow. — [diary](../diary/2026-12-23_roadmap.md)
- [x] B3.2 Unit tests per cleaning rule on small XHTML fixtures. — [diary](../diary/2026-12-23_roadmap.md)
- [x] B3.3 Golden tests: snapshot model metadata, lint report and head/tail samples per corpus book. `--update-golden` regenerates them — [diary](../diary/2026-12-09_cleaner.md). Unchecked: snapshots depend on local, gitignored overrides and corpus.
- [x] B3.4 Invariants: textHash matches, chapter starts fall on paragraph starts, chapters cover `[0, length)`, no "\n\n" anywhere — [diary](../diary/2026-12-09_cleaner.md)
- [x] B3.5 Manual review: 3 random 2K-char samples per book plus the chapter list. — [diary](../diary/2026-12-24_manual_review.md)

## B4. Client book loader
- [x] B4.1 `loadBook(id)`: fetch or read the cleaned book and keep the text as one string — [diary](../diary/2026-12-11_book_loader.md). Decision: no runtime chunks (user, 2026-12-08).
- [x] B4.2 Open stored uploads and downloaded books fully offline. — [diary](../diary/2026-12-23_offline_shell.md)
    - [x] Load uploaded books from IndexedDB. — [diary](../diary/2026-12-23_roadmap.md)
    - [x] Downloaded library books load from the Cache API — [diary](../diary/2026-12-21_catalog.md)
- [x] B4.3 Library shows stored books and their size; "remove book" deletes the book and its model, not the statistics. — [diary](../diary/2026-12-23_library_removal.md)
    - [x] List built-in and uploaded books in the library. — [diary](../diary/2026-12-23_roadmap.md)
- [x] B4.4 Reader mode uses the same model to read without typing (U11). — [diary](../diary/2026-12-23_roadmap.md)

## B5. Chapters and splits
- [x] B5.1 Natural chapters from nav/NCX mapped to spine files and anchors (user, 2026-12-09) — [diary](../diary/2026-12-09_cleaner.md). Decision: top-level entries; headings only as fallback (user, 2026-12-09). Nested entries replace top-level ones that give chapters over 60K chars (B5.7).
- [x] B5.2 Fallback when the TOC is missing or useless: detect headings (`h1`–`h3`, `CHAPTER|BOOK|PART [IVXLC0-9]+`). — [diary](../diary/2026-12-09_poc.md). Heading detection is the fallback after TOC chapters (B5.1), then one chapter per spine file.
- [ ] B5.3 Last fallback: size-based chunks of the average chapter size (target 20K chars, 12–30K), cut at a split mark or paragraph end.
- [x] B5.4 Merge chapters under 500 chars (a "Part I" title page) into the next chapter and split chapters over 60K chars at split marks — [diary](../diary/2026-12-09_cleaner.md), [new limit](../diary/2026-12-17_reader_titles.md). Unchecked: merge only in TOC mode; nested-TOC chapters without scene breaks are cut mid-scene and titled with their first heading.
- [x] B5.5 Display scene breaks without typed characters — [diary](../diary/2026-12-16_book_html.md)
- [x] B5.6 Each chapter is opened, typed and resumed independently — [diary](../diary/2026-12-15_chapter_resume.md). Unchecked: Firefox.
- [x] B5.7 Chapter split check before review: nested-contents detection, `chapters` override mode, outlines per mode, codex structure check and re-split in the review app — [diary](../diary/2026-12-23_chapter_detection.md). Unchecked: repeated titles (`Chapter 1` in every part) are left to the review agent.

## B6. Versioning and offset remap
- [x] B6.1 A rebuild that changes the text writes a remap file from the previous textHash. — [diary](../diary/2026-12-23_book_versioning.md). Deploy: `public/books/<id>.remaps.json` is gitignored like the books; keep it with them.
- [x] B6.2 Diff paragraphs first, then chars inside changed paragraphs. — [diary](../diary/2026-12-23_book_versioning.md)
- [x] B6.3 Client applies the remap chain to per-chapter progress and session chapter views. — [diary](../diary/2026-12-23_book_versioning.md). Decision: stored sessions and raw chunks keep old offsets for replay (S7.4). Unchecked: real browser; a chained offset in another chapter is ignored; chapter list offsets and offline remaps.
- [x] B6.4 Without a chain, search the saved context near the old offset. Decision: S7.3 offers an estimated paragraph or chapter restart if the search fails. — [diary](../diary/2026-12-23_roadmap.md)
- [x] B6.5 Test synthetic edits (typo fix, deleted paragraph, added paragraph). — [diary](../diary/2026-12-23_book_versioning.md)

## B7. Scale, catalog, legal
- [ ] B7.1 Sources: Standard Ebooks (CC0, already clean EPUB) first, Project Gutenberg EPUB second. Bulk fetch only through official mirrors or feeds, never by crawling.
    - [x] Staging EPUBs from Gutenberg and Wikisource, one at a time with a delay (`fixtures/staging/fetch.sh`). — [diary](../diary/2026-12-23_staging_books.md)
    - [ ] Standard Ebooks as first source.
- [x] B7.2 Catalog JSON from source metadata; record the source file sha256 and fetch date. — [diary](../diary/2026-12-23_staging_books.md). Unchecked: app `catalog.json` is still written by hand, not from staging `books.json`.
- [ ] B7.3 Strip "Project Gutenberg" mentions from shipped text; credit sources on the about page. Unchecked: legal reading.
- [ ] B7.5 Restrict each catalog book to countries where it is in the public domain, including restrictions on US access. Decision: no illegal content, no data collection. Decision: 1984 (Project Gutenberg Australia) ships hidden in the US until 2045 (user, 2026-12-23); staging `freeFrom.US` holds the year.
- [ ] B7.6 Content selection and curation (explicitly late). Decision: every book gets a manual review before publishing; only the demo stays published until then (user, 2026-12-23).
- [ ] B7.7 Offer short typing practice texts alongside full books.

## B8. Non-English books
- [ ] B8.1 Per-language typable-char table and stand-ins (« » to `"`).
- [ ] B8.2 Typable set per keyboard layout. U10 settings are ready.

## B9. Agent-assisted cleaning and cleaner development
- [x] B9.1 Corpus: about 30 diverse EPUBs (novels, verse, plays, footnote-heavy, old PG files, Standard Ebooks) under `~/temp/<project>/epub-corpus/` — [diary](../diary/2026-12-09_cleaner.md).
- [x] B9.2 Agent workflow: run the shared cleaner, divide the book into source-linked chunks, and have subagents refine and review them against the source; join and validate the result — [diary](../diary/2026-12-09_cleaner.md).
- [x] B9.3 Give subagents consistent instructions: preserve book content and heading capitalization; enforce one newline between paragraphs, no repeated spaces, and no invisible or untypable non-letter characters without an accepted keyboard alternative. Preserve accented letters. Represent scene breaks as semantic breaks, not typed decoration — [diary](../diary/2026-12-09_cleaner.md).
- [x] B9.8 Review the B3.6 report, record decisions and rerun validation after corrections.
    - [x] Inventory unmapped characters in the original and staged EPUBs. — [diary](../diary/2026-12-23_unmapped_characters.md)
    - [x] Recover skipped text from incomplete contents lists and rescan the corpus. — [diary](../diary/2026-12-23_unmapped_characters.md)
    - [x] Apply approved keyboard alternatives, flag unmapped numbers and rerun validation. — [diary](../diary/2026-12-23_unmapped_characters.md)
    - [x] Review remaining local corrections and validate corrected books. Decision: override `replace` holds source errors agent review must keep. Unchecked: Franklin editor front matter is left to agent review. — [diary](../diary/2026-12-23_unmapped_characters.md)
    - [x] Corpus round 13 reviewed: `§` accepts `S`; Greek letters stay typed and accept Latin transliteration (all Greek and Greek Extended letters mapped) (user, 2026-12-09) — [diary](../diary/2026-12-09_cleaner.md)
- [x] B9.4 Detect OCR and pagination damage, including page numbers or footers interrupting continuous text. Compare with the source, repair only supported corrections, and report uncertain cases for review. — [diary](../diary/2026-12-24_ocr_damage.md)
    - [x] Scan prebuilt and staging books; line-break hyphens joined by both cleaners; single-book damage fixed in overrides. — [diary](../diary/2026-12-24_ocr_damage.md)
    - [x] Transcriber section markers `{N}`: agent review removes them; review prompt names them. Decision: agent review, no cleaner rule (user, 2026-12-24). — [diary](../diary/2026-12-24_ocr_damage.md). Unchecked: no agent run yet on the affected book.- [ ] B9.5 Feed recurring fixes back into shared cleaner rules and tests; keep documented per-book corrections for cases that cannot be generalized. Compare automatic and agent-refined output to reduce the gap.
    - [x] Round 1: gap between cleaner and the 8 published books, by kind. — [diary](../diary/2026-12-24_quality_rounds.md). Decision: title pages and other ambiguous cases stay with agent review, not cleaner heuristics; books keep their own `THE END` (user, 2026-12-24).
    - [x] Bare Roman-numeral chapter headings; per-file fallback when headings skip text — [diary](../diary/2026-12-09_cleaner.md)
    - [x] Verse in `<pre>` blocks — [diary](../diary/2026-12-09_cleaner.md). Decision: every `<pre>` newline stays typed; no wrap guessing; `<pre>` is verse only when centered; avoid complicated heuristics (user, 2026-12-09).
    - [x] Drop publisher pages and note sections marked by `epub:type` (Standard Ebooks) — [diary](../diary/2026-12-09_cleaner.md)
    - [x] Gutenberg HTML footnotes, "Footnotes" and "Transcriber’s Notes" sections — [diary](../diary/2026-12-09_cleaner.md)
- [ ] B9.6 Track progress per round in the diary: issues found, fixed and remaining.
- [ ] B9.7 Repeat corpus lint and source review until 0 lint errors and under 1 reviewer issue per 100K chars; golden tests freeze the result.
    - [x] Codex swarm trial on two clean books: setup works, results verified — [diary](../diary/2026-12-09_cleaner.md). Decision: trials use one codex process with its own subagents (user, 2026-12-09).
    - [x] One command for a prebuilt book: `node scripts/add-book.ts <book.epub>` (cleaner, codex review, merge, validate) — [diary](../diary/2026-12-09_cleaner.md)
    - [x] Swarm review of a messy book: proposal merging works, including deletions — [diary](../diary/2026-12-09_cleaner.md). Decision: no book-specific entries in the shared cleaner; such fixes stay in agent review or `overrides/` (user, 2026-12-09).

- [x] B9.9 Add prebuilt books through a web editor that runs the existing cleaner and AI agent review. Decision: Python, stdlib server in `python/review_app.py`, separate from the public Flask backend (user, 2026-12-23). — [diary](../diary/2026-12-23_review_app.md)
    - [x] Mark every change against the source, including deletions, and flag potential issues even when the agent proposes no edit.
    - [x] Show the original and proposed content for each change. Let the reviewer accept, reject, or revise it and undo approval.
    - [x] Let the reviewer add, edit, or delete content anywhere in the book, including unmarked passages.
    - [x] Give each issue type a checkbox with Check all and Uncheck all controls. Filters affect visibility only, never approval.
    - [x] Jump to the next or previous issue across the book, skipping unchecked types.
    - [x] Require explicit approval of the whole book before final conversion and saving. Validate the edited text before saving.
    - [x] Use a fixed design with Literata for book text and a sans-serif font for the interface.

## B10. User uploads
- [x] B10.1 Upload an EPUB in the browser; run the shared cleaner without agents; store the cleaned book in IndexedDB — [diary](../diary/2026-12-10_browser_upload.md). Unchecked: main-thread cleaning time on large books.
- [x] B10.2 Show the lint report: chapters found, replaced chars, suspicious paragraphs; the user accepts or cancels — [diary](../diary/2026-12-10_browser_upload.md). Decision: "replaced chars" = chars typed through map alternatives; errors do not block adding (user, 2026-12-10). Unchecked: cleaner normalizations are not listed.
- [ ] B10.3 Optional quick fixes: skip a paragraph, merge or split chapters. Each fix creates a new textHash with a remap (needs B6).
- [x] B10.4 Process imported books locally and keep them on the device unless the user enables book sync (S6.8). Decision: no data collection. — [diary](../diary/2026-12-21_drive_sync.md)
- [x] B10.5 DRM-protected EPUBs are rejected with a clear message — [diary](../diary/2026-12-11_drm_message.md). Unchecked: not tried in a browser with a real DRM EPUB.

## B11. Book covers
Decision: covers are shown in the library GUI, built later; no hand-made covers (user, 2026-12-10).
- [x] B11.1 Prebuilt books: one cover picture per book in `public/books` — [diary](../diary/2026-12-11_book_covers.md). Decision: covers are JPEG within 400x600 in both pipelines.
- [x] B11.2 Uploads: take the cover image from the EPUB and store it with the book in IndexedDB — [diary](../diary/2026-12-11_book_covers.md). Unchecked: upgrade from DB version 2 with another tab open.
- [x] B11.3 Fallback: generated typographic SVG cover with title and author on a random-looking color — [diary](../diary/2026-12-11_book_covers.md). Decision: the color derives from the book id, so it stays the same across reloads.
- [x] B11.4 Library shows each book’s cover. — [diary](../diary/2026-12-23_roadmap.md)

## B12. TXT, Markdown and PDF uploads
Added 2026-12-16 (user). All formats produce the same cleaned book model, lint and typing as EPUB uploads.
- [x] B12.1 One upload entry point picks the parser by file type; the B10.2 lint review and B11.3 fallback cover apply to every format (needs B10.1). — [diary](../diary/2026-12-23_text_uploads.md). Decision: TXT and Markdown become a one-file EPUB and go through the EPUB cleaner unchanged.
- [x] B12.2 TXT: decode UTF-8, blank lines end paragraphs, the B2.9 normalization applies; chapters from heading lines (B5.2 patterns), else size chunks (B5.3). — [diary](../diary/2026-12-23_text_uploads.md). Decision: a single line break joins into the paragraph (hard-wrapped text), as B12.2 states. Unchecked: a heading line followed by a subtitle line without a blank line stays a paragraph.
- [x] B12.3 Markdown: headings become chapters, emphasis becomes italic and bold marks, `---` becomes a split; images dropped, link text kept. — [diary](../diary/2026-12-23_text_uploads.md). Decision: chapters start at the top heading level used more than once; deeper headings stay inside chapters. Unchecked: raw HTML, tables and setext headings stay literal text.
- [x] B12.4 PDF text: extract the text layer, join lines into paragraphs, rejoin words hyphenated at line ends, drop running headers, footers and page numbers; chapters from the PDF outline, else heading detection. — [diary](../diary/2026-12-23_pdf_uploads.md). Unchecked: real-world book PDFs (multi-column, rotated pages).
- [x] B12.5 PDF page map: for each text range, its page and the boxes of its glyphs on that page, stored with the book. U18.2 needs the box of any char (caret) and of any paragraph. Persisted format: append-only. — [diary](../diary/2026-12-23_pdf_uploads.md). Decision: glyph boxes split each text item evenly (shortcut).
- [x] B12.6 Store the original PDF in IndexedDB with the book; "remove book" deletes it too (B4.3). — [diary](../diary/2026-12-23_pdf_uploads.md)
- [x] B12.7 PDFs without a text layer (scans) are rejected with a clear message. — [diary](../diary/2026-12-23_pdf_uploads.md). Decision: no OCR (user, 2026-12-23).
- [x] B12.8 Tests on small fixtures per format, including the PDF page map.
    - [x] TXT and Markdown — [diary](../diary/2026-12-23_text_uploads.md)
    - [x] PDF text and page map — [diary](../diary/2026-12-23_pdf_uploads.md)

## Technical spec

### Cleaned book format
- Use the restricted semantic HTML in CLEANING.md for title, author, language and chapter content.
- Unchecked: source, source SHA-256 and cleaner version in catalog metadata.

### Derived model (built on load)
- Derive the typing text, its UTF-8 SHA-256 hex digest and chapter ranges from HTML. Join text blocks across chapters with one LF. Offsets are global UTF-16 code units with exclusive ends.
- Render formatting from each chapter's HTML. Scene breaks add no typed characters.

### Character policy
The book always shows the original char. Typing accepts the original or a listed alternative; accent behavior follows E4.6 (user, 2026-12-09).

| Char | Accepted alternatives | Kind |
|---|---|---|
| ’ ‘ ‛ ′ | `'` | 1:1 |
| “ ” „ ″ « » | `"` | 1:1 |
| — ― – ‐ ‑ ‒ − | `-`, also `--` for — | 1:1, 1:N |
| … | `...` | 1:N |
| ½ ¼ ¾ | `1/2` `1/4` `3/4` | 1:N |
| æ Æ œ Œ ß | `ae` `AE` `oe` `OE` `ss` | 1:N |
| £ € § ° × | `L` or `GBP`, `E` or `EUR`, `S`, `o`, `x` | 1:1, 1:N |
| letters of the book language (é in French) | none, exact | — |
| anything else non-ASCII | lint error until a map entry exists; letters are a warning (accents kept, user 2026-12-09) | — |

### Lint checks
- Errors: a char outside the policy; astral or control chars; "\n\n"; double space; space next to "\n"; empty paragraph.
- Errors: leftovers matching `Gutenberg`, `*** START`, `*** END`, `eBook`, `http`.
- Warnings: `[ ] { } < > _ * # | ~`; a paragraph that is only a number or roman numeral; an ALL CAPS run of 4+ words; `\w- \w`; mixed straight and curly quotes; a paragraph over 5000 chars or under 3 chars; a chapter under 500 or over 60K chars.

### Versioning rule
- Any text change gives a new textHash and a remap file `{"from","to","blocks":[[oldStart,newStart,len],...]}` from the previous textHash.
- The client chains remaps, then falls back to the `context` search (B6.4). It never silently resets progress.

### Test plan
- Unit tests per cleaning rule; golden snapshots for the corpus; invariants (B3.4); determinism (two runs byte-identical); browser and Node give the same textHash.
- Hand-off: E benchmarks on the longest corpus book at offsets 0, middle and end.

