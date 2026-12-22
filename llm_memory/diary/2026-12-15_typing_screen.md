# 2026-12-15 Typing screen (U6.4)

## Done
- `main.ts` markup is now Ink `.typing`: `.typing__bar` (Library link, book select, chapter select, menu with Open EPUB and Settings) and `main.typing__page` (status, notices, reader, hints). Element ids unchanged, so `reader.browser-check.ts` selectors still match.
- Book and chapter labels are `.visually-hidden`; the file input is visually hidden inside a ghost-button label, focus ring via `:has(:focus-visible)`.
- Bar hides while typing with CSS only: `.typing:has(#reader.focused) .typing__bar:not(:hover, :focus-within) { opacity: 0 }`. Sticky with blur, static under 650px.
- Page width uses `--line-width` (reader setting), not Ink `--measure`; old global `header`, `h1`, `.selectors`, `label`, `main` rules removed.
- Checked in Chromium: bar opacity 0 while focused, 1 after blur; typing "To J." gives a correct highlight and moves the caret. `tsc` clean.

## Problems
- `pkill -f "vite --port 5199"` also matches the shell running it (exit 144); kill by pid instead.
- The test keystrokes saved progress for Pride and Prejudice, chapter 1, in the chrome-devtools browser profile.

## Remains
- Selects and upload leave the bar when U6.1 library and U6.3 book page exist (shortcut comment in `main.ts`).
- Not done: Ink `.typing__hud` and `.session-line` (need U13 and session end), menu as a dropdown, `.typing--focus` setting (U10.8 focus mode).
