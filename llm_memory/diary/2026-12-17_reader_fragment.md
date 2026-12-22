# Fragment mode

U16.5 measures wrapped text runs and clips the reader to three or five lines. Three is the default. Neighboring chapters provide context without changing typing progress. At a book boundary, the window shifts to keep the available rows filled.

Chrome checks passed for wrapping, both sizes, movement to the last line, short chapters, book boundaries and switching back to pages. The screenshot showed five rows with the caret on the third. Six focused tests, TypeScript and git diff --check passed.

When the fragment exceeds the writing area's height, the reader centers the caret and the viewport clips overflow. Firefox and Safari remain unchecked. U6.6 owns the settings controls.
