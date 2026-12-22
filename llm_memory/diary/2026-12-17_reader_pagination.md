# Reader pagination

U16.1 and U16.2. The reader measures the open chapter on demand in hidden CSS columns. It uses the writing area dimensions and reader typography. DOM ranges locate column breaks in global UTF-16 offsets. Layout refresh and chapter changes invalidate the cache. Continuous typing never requests a page measurement.

Chrome passed scripts/pagination.check.ts for wrapping across inline markup, page boundaries, width, height, font size, chapter changes, newline and chapter end. The cursor stayed at offset 102 and the caret remained visible. TypeScript, both reader import tests and git diff --check passed.

Page counts cover one chapter. Whole-book cost and other browsers remain unchecked. Writing modes and page turns belong to U16.3 and U16.4.
