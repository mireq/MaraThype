# 2026-12-16 Content visibility (U3.3)

## Done
- `src/main.ts` `render()`: after the window shift, the blocks of the typed paragraph (`current`) get class `active`; all other window blocks lose it. Runs on every render, because `current` can change without a window shift (chapter start).
- `src/style.css`: `#text > :is(p, blockquote, h1–h6):not(.active)` gets `content-visibility: auto; contain-intrinsic-block-size: auto 4lh`. `auto` keeps the last rendered height; 4lh is the guess before the first render. Only block size is set; width comes from the container. `<hr>` is not affected.

## State
- `npx tsc --noEmit` clean.
- `reader-test.html` passes in Chromium (chrome-devtools), including the window shift asserts.
- App, Alice chapter 1: the active `h1` is `visible`; the 6 other paragraphs are `auto` with real heights 102–614 px.

## Remaining
- Firefox and Safari not checked. No performance measurement: the window holds only 10 paragraphs, so the gain is small.
- Paragraphs added above the viewport use the 4lh guess until rendered; scroll anchoring must absorb the change when the user scrolls up. Not checked by hand.
