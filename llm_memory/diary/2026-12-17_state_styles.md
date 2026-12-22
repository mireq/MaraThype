# U5.3 State styles

## Done
- Pending (`--color-pending`) and typed (`--typed-text-color` = ink) were already in place from U5.9.
- `src/style.css` `::highlight(errors)`: wavy underline now 1.5px thick with `text-underline-offset: .2em`, copied from `.proof-mark--swap`. Before: auto thickness, underline touched descenders.
- `presentation/styles.css` `.glyph--error`: same change, so the landing preview keeps matching the typing page (see 2026-12-16_preview_errors).
- Kept the vermilion accent and the pale tint background. STYLE.md makes vermilion the proofreader's pencil; the tint is not a red fill and shows slips on spaces.

## Checked
- Chrome via dev server: computed `::highlight(errors)` gives `underline 1.5px wavy rgb(180, 54, 30)`, offset 6.4px. Screenshot: thin squiggle under the slip, clear of glyphs; space slip shows tint plus short squiggle.

## Warnings
- Test typing ("Tx J.xComyns") was recorded in the browser profile's IndexedDB for Pride and Prejudice chapter 1.
- Unchecked: Firefox, Safari support of `text-underline-offset` inside `::highlight()`; dark and sepia themes.
