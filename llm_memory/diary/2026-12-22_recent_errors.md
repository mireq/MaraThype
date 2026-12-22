# 2026-12-22 Recent error display (U13.8)

## Done
- `errorDisplay` choices appended `'recent'` (`shown`, `hidden`, `recent`). Typing tab Errors control gets a middle "Recent" button (`visibilityControl` in `typing.ts`).
- `reader.ts` `updateRecentErrors(cursor)`: computes `recentErrorsStart` = start of the word before the one at the cursor (walks back over `engine.text`: current word, whitespace, previous word; stops at `chapter.start`). Fills CSS highlight `recent-errors` (priority 1) with error runs in `[recentErrorsStart, cursor)`. Called each render after `updateNextWord`.
- Whitespace marks with errors before `recentErrorsStart` get class `old`; extra-character marks get `old` by `pos`.
- CSS: in `recent` mode `::highlight(errors)`, `.whitespace.errors.old` look like hidden mode; `.extra.old` hidden; `::highlight(recent-errors)` uses the normal error style.

## Checked
- `tsc` clean. `settings.test.ts` pass 14.
- Browser (Alice ch. 1): typed "CHAPTXR I." -> error E highlighted in both; after moving to "Do" in the next paragraph, `errors` = [E, space], `recent-errors` = [space]; screenshot shows E as plain typed text. Recent button sets `data-error-display="recent"` and aria-pressed.

## Warnings
- Not checked in browser: extras and whitespace marks with `old`, pages/fragment writing modes.
- Browsed preview pages (other chapters) show errors as plain text in recent mode, same as hidden.
- `recent-errors` is rebuilt every render by a scan over the rendered nodes' recent window; cost is small (two words).

# Mistyped character popup (U13.6)

## Done
- Engine `View.substitutions: { pos, text }[]`: the wrong key at each SUB position, from committed keys (`keys.pos` = referenceEnd - 1) and the open alignment (`typed[typedEnd - 1]`). Not persisted.
- Reader: `positionExtras` generalized to `positionMarks(items, elements, className, bounds)`; mistyped marks (`.mistyped`) centered over the character, typed space shows `·`, typed Enter shows `↵`. They get `old` like extras.
- CSS `.mistyped`: small chip in extra colors, `translate(-50%, -70%)`. Hidden in `hidden` mode and when `old` in `recent` mode.

## Checked
- `engine.test.ts` pass 36 (new test: open and committed substitutions, view clipping). `tsc` clean.
- Browser (Alice ch. 1, error display shown): popups X over E, ↵ over the heading gap, x over "the"; centered over the char; popup bottom 2px into the line box, above cap height. Recent mode hides the two old ones; hidden mode hides all.

## Warnings
- Transpositions and missing characters get no popup (no single wrong key).
- Not checked: pages and fragment writing modes, dark schemes, popups at the top line of a column under the app bar.
