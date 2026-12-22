# Caret after reopening a chapter

Reproduced on Alice chapter 1 after typing to the paragraph beginning “Either the well”. In Chromium the caret stayed 14 CSS pixels below the first untyped glyph after the italic face loaded and reflowed the paragraphs above. The screenshot showed a larger displacement. The saved position was correct.

The reader refreshes layout after font loading completes, skips measurements while hidden and measures again on returning to the same chapter. Added a browser check that changes font and size after a reload and compares the caret against a collapsed range. It failed before the fix and passed afterward.

Measured zero horizontal and vertical displacement after uncached reloads at 32 and 33.6 CSS pixels and after returning from Settings at 390px viewport width. TypeScript and diff checks passed.
