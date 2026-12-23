# 2026-12-24 Touch reader mode (U14.4)

## Done
- `src/ui/typing.ts`: pointer handlers on `.book-page__body`, after the page button handlers.
  - A touch swipe of 48px or more, at least twice as wide as tall, on a browsed page calls `nextPage.click()` or `previousPage.click()`. Disabled buttons keep the first and last page in place, and `updateNavigation` runs as with the buttons.
  - A touch tap in reader mode (`readChapter !== undefined`) focuses the input. The existing focus handlers close the preview and leave reader mode. A swipe sets `swiped` so its trailing click does not count as a tap.
  - Mouse clicks are unchanged: reader mode still ignores them (U11).
- `src/style.css`: `touch-action: pan-y pinch-zoom` on `.book-page__body:has(.preview)`, so the browser does not take horizontal swipes.
- Swipes also turn pages while browsing in writing mode, because the preview is the same.

## Checked
- `npx tsc --noEmit` clean.
- Chrome DevTools, 400x800 touch emulation, synthetic pointer events: a left swipe moves forward one page each time (scrollLeft 0, 720, 1440). A vertical drag does nothing. A right swipe goes back. A mouse click keeps reader mode. A touch tap leaves reader mode and returns to the typing chapter.

## Not checked
- A real phone: browser gestures, tap slop, the virtual keyboard opening on tap.
- Vertical scroll or mouse wheel paging: not added. Pages stay the reader-mode layout (U11.1 decision).
