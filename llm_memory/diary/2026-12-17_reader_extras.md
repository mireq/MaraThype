# Extra character marks

U3.7 measures the following character at a wrap and falls back to the collapsed gap at paragraph ends. The absolute overlay reuses its marks. ResizeObserver tracks the text box independently of window and font events. CSS anchors would need elements inside the paragraph.

Chrome and Firefox 162.0.1 both failed the new narrow reader test before the fix and passed afterward. Viewport checks at 390 and 960 px kept the mark within 1 px of the expected anchor. The Chrome screenshot at 390 px showed 4 px of blank space above and below the mark. TypeScript and git diff --check passed. Safari unchecked.
