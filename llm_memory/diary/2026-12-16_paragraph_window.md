# 2026-12-16 Paragraph window (U3.1)

- Checked U3.1 against the code: no change needed. `render()` in `src/main.ts` already renders paragraphs `current - 3` to `current + 6` (`slice(first, last)`, `last = current + 7`) from `parseChapter(chapter.html)` of the in-memory book. It exists since the PoC (2026-12-09).
- Deviation from the task text: a paragraph is not one text node. Since the simplified-HTML commit (B1.3), paragraphs hold inline markup (`<em>`, `<br>`), so `render()` walks every text node and keeps `{start, end, node}` per node. One text node per paragraph would drop italics.
- Limit that belongs to U3.2: on every window shift `render()` rebuilds the whole window (`text.replaceChildren()`) and fixes the jump with `window.scrollBy`, instead of adding and removing edge paragraphs.
- Not checked in a browser this session.

## U3.2 Window shift

- `src/main.ts`: `render()` no longer rebuilds the window on each shift. New `paragraphNodes()` builds one paragraph (blocks plus text runs). `rendered` keeps per-paragraph top-level nodes (a `<p>` and its merged `<hr>`). A shift removes edge paragraphs, prepends or appends the new ones, then rebuilds the flat `nodes` list. No overlap (chapter open, `windowStart = -1`, or a jump) still clears and rebuilds.
- Compensation: kept the caret-top delta before and after the DOM change plus `window.scrollBy`. That delta is the measured height change above the caret. There is no container transform yet; U3.9 will move this to `translateY`.
- `src/reader.browser-check.ts`: types up to the paragraph before the first scene break, then that paragraph. Asserts the last window child survives and the first is removed. It waits for the first save before the second send. Without that wait the reload raced the older flush and failed with "Reload did not resume the chapter".
- Checks: `npx tsc --noEmit` clean. `reader-test.html` passes in Chromium (chrome-devtools). The same test against HEAD `main.ts` fails with "Window shift rebuilt kept paragraphs", so the assert catches the old rebuild.
- Unchecked: Firefox and Safari. Removed paragraphs may be inside the viewport on tall screens, because the window is fixed at current - 3 to + 6, not tied to the viewport.
