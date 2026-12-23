# Word praise colors

Word praise already defaulted to off. Preserved saved choices. Exposed the existing word color in Appearance and added light and dark overrides for badges and stars shared by two- and three-star praise. Their defaults still follow primary and accent.

All 14 settings tests passed. TypeScript and git diff checks passed. Chrome confirmed the fresh default, custom swatches, scheme fallback, variant switching, persistence after reopening settings and reset. Checked computed colors on sample badges for all three levels.

Changed all stars to yellow emoji and removed the separate star color setting. Chrome rendered outlines with the generic emoji family. Prioritizing color emoji fonts produced filled yellow stars. Verified by typing in Chrome and inspecting the badge screenshot. All 17 settings and word speed tests passed.

Restored text stars and their color picker after the yellow emoji proved hard to read. Replaced the border and tinted fill with a page-colored background that fades inside the label. Checked light and dark Chrome screenshots after typing. The sampled three-star label measured 60 by 12 visible pixels and its fade measured 55 by 10. Descenders can still approach the stars at the existing label position. All 17 focused tests, TypeScript and git diff checks passed.

Changed praise to 0.5em bold sans-serif, centered it in the gap and replaced the mask with a paper-colored box shadow. Checked the Alice passage in Chrome at 1x dark and 2x light. The sampled digits and stars at 2x differed by at most one pixel in vertical center.

Moving the reader before measuring its overlays left the old bounds in use. Reproduced a 307 CSS pixel return offset on resume. Measuring before the move reduced the offset to zero. Added an opening return alignment check to scripts/pagination.check.ts. The isolated extra return in the supplied screenshot did not recur in the same viewport. Pagination, 17 focused tests and TypeScript passed. reader-test.html stops in the unsupported-browser case because replacing the typing page removes the menu before its ontoggle assignment.

Reproduced the separate stray return in the same Alice passage at 500 by 300 CSS pixels. Chrome reserved four lines for the skipped paragraph beginning “Either the well” but measured its last line inside the active paragraph at y=185. The continuous reader now hides whitespace marks beyond their paragraph box. Verified the stray mark disappeared and the genuine return aligned at y=219.75 after enlarging the reader. The regression check failed before the fix. Pagination, TypeScript and git diff checks passed afterward.

Moved the page background and shadow directly onto .praise. Removed the pseudo-element and reduced the star offset from .15em to .1em. Chrome samples at default size showed matching vertical centers at CSS resolution for all three levels and at most one physical pixel difference at 2x. Checked the Alice passage in light and dark modes. Git diff checks passed.

Removed the manual star offset after feedback. The adjustment depended on the local glyph metrics. With flex centering alone, Chrome rendered the stars about one CSS pixel above the digit center on this machine.
