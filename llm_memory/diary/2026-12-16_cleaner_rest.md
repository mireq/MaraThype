# 2026-12-16 Cleaner core rest (B2.2–B2.8)

## Done
- Audit: B2.2 (fflate + DOMParser/linkedom), B2.3 (spine order, nav/NCX to spine file and anchor), B2.8 (body heading typed, nav-only title as section label) were already implemented and tested. Ticked.
- `src/book/cleaner.ts`:
  - `typed()` / `typedAncestor()`: `epub:type` or DPUB-ARIA role `doc-<type>`. Block skip now also honours roles (`doc-footnote`, `doc-endnotes`, `doc-toc`, `doc-colophon`, `doc-pagebreak`).
  - `pagebreak` added to skipped types; inside blocks, elements typed `pagebreak`, `noteref`, `footnote`, `endnote`, `rearnote` are removed.
  - Note ids now also come from EPUB 3 notes (`epub:type`/role footnote, endnote, rearnote), so a plain `<a href="#n1">` into a note is removed as a reference.
  - `figcaption` blocks skipped; `svg` and `figcaption` removed inside blocks.
  - Leaf `li`, `dd`, `dt`, `blockquote` read as paragraphs (were dropped before); `<br>` inside them splits lines. Wrappers holding block children are skipped as before (shortcut comment).
  - `cite`, `dfn`, `var` become italics.
- Tests: 2 new tests in `src/book/cleaner.test.ts` (page breaks, note links, figures; lists, definitions, quotations, cite).

## State
- `node --test src/book/cleaner.test.ts`: 35/35 pass. `npx tsc --noEmit`: clean.
- Golden corpus 34/34. All text hashes unchanged; only `golden/great-gatsby.json` italic marks 66 to 67 (a `cite`). Golden regenerated.

## Remaining
- B2.4 closed. Decision (user, 2026-12-16): unmarked licence text and title pages are out of scope for the browser cleaner; agent review handles them.
- B2.6 closed (user, 2026-12-16): CSS-only verse lines, text beside block children in a wrapper and table cells stay known limits, left to agent review. Prebuilt re-export done: `public/books/alice-in-wonderland.html` and `1984.html` carry `verse` classes; Pride and Prejudice has no verse.
- B2.7: italics set only by CSS classes are dropped.
