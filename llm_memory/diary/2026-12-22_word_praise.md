# 2026-12-22 Word speed praise (U15)

## Done
- `src/reader/wordSpeed.ts` (pure): `WordSpeed` class. `key(text, cursor, correct, t)` returns praise when a correct whitespace key ends a word; `edit(t)` marks the word as edited; `restart()` on chapter open.
- Word time = active ms from the previous word's trailing space to this word's trailing space, summed from `IdleDetector` gaps (`store/storage.ts`). An idle gap inside the word makes it untimed (no speed). First word of a chapter has no speed.
- WPM = chars (word plus leading and trailing space) / 5 per minute.
- Threshold: 75th percentile of the last 50 word speeds (includes edited and wrong words). No praise before 10 recorded words. Stars: 1 "nice" above p75, 2 "great" above p90, 3 "wow" faster than every recent word.
- Clean = every key in the word returned MATCH or ALT, and no backspace or word delete.
- Setting `showWordPraise` (boolean, default off, `data-show-word-praise`), Show/Hide in Typing tab after Next word.
- `reader.ts`: `addPraise` creates `.praise` span in the overlay (text "293 nice" plus `.praise__stars`); `positionPraise` places labels above `characterRect(word start)` every overlay pass. A new label that overlaps a shown label, or has no rect, is removed. Labels cleared on `openChapter`. Labels made only while the setting is on.
- CSS: `.praise` primary color, .45em, `translateY(-90%)`; hidden unless `data-show-word-praise="true"`.

## Checked
- `wordSpeed.test.ts` pass 3. `settings.test.ts` + `imports.test.ts` pass 16. `tsc` clean.
- Browser (isolated context, Alice ch. 1, synthetic beforeinput at 40 ms per key on every 4th word, else 110 to 140 ms): 12 labels, about 293 WPM, on fast words; screenshot shows labels in the line gap above word starts, no overlap. Hide sets `display: none`.

## Warnings
- Overlap is checked only when a label is placed. After a relayout (font size, line width) old labels can overlap each other.
- Labels do not check overlap with mistyped popups.
- Words with 1:N alternatives may get no praise if a non-final key returns another op.
- Label bottom touches descenders of the line above at large line heights not checked; checked only default theme and font.

## Restyle after reference image (later same day)
- Label is a pill centered above the word: text "<wpm> ★…", no praise word (user: number is useful, "wow" is not). 1 star moss, 2 and 3 stars warm primary with accent stars.
- Praised word tinted moss via `::highlight(praised)` (priority 1, above `correct`), rebuilt each overlay pass from `textRange(pos, end)`. `WordPraise` got `end` (trailing space).
- `--praise-word-color` on `:root`: `--color-cta` lives only in `.app-page` scope and the typing screen does not get it. Fixed for every scheme (shortcut comment).
- Checked: `wordSpeed.test.ts` pass 3, `tsc` clean. Browser screenshot showed pills before the color fix; final look (fixed color, number text, label placement) not re-checked. First screenshot looked like some labels sat one line low; not diagnosed.
- `praise` word field and `PRAISE_WORDS` still in `wordSpeed.ts`, unused by the reader.

## Praise color per scheme
- New reader color `--theme-praise-color` (style.css default palette, `:root` light/dark mapping, scheme-mode block) plus settings `praiseColor` / `praiseColorDark` ("Word praise color", colors group). Replaces the fixed `--praise-word-color` shortcut. `.praise` local var renamed `--praise-label-color`.
- Values: default moss `#4a5a1c`/`#8c9d48` (sepia inherits), high-contrast `#006b1f`/`#5cff7a`, generated hue schemes fixed `oklch(.48 .13 140)`/`oklch(.8 .15 140)`, turbo-vision `#55ff55`, matrix `#e4ffe0` (text is green already), dracula `#50fa7b`, catppuccin `#40a02b`/`#a6e3a1`, solarized `#859900`, pink `#9dff8a`, crimson `#a8ff8a`, neon `#39ff88`, pastel `#2f7a4f`/`#c6f68d`.
- 2 and 3 star pills keep `--color-primary`.
- Checked: settings.test pass 14, imports.test pass 2, tsc clean. Computed `--praise-color` resolves per scheme. Screenshots default, dracula, matrix: pills and word tint follow the scheme. Earlier "one line low" was a misread: each label sits above its own word, close to the line above.
- Not checked visually: high-contrast, turbo-vision, pink, crimson, neon, pastel, generated schemes, light variants of catppuccin/solarized/pastel. Not checked: color setting UI row.
