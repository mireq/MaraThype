# Mobile layout (U14)

## Done
- U14.1 Responsive layout already in `src/style.css`: header wraps and chapter list drops columns at ≤600px; settings panel is a bottom sheet at ≤40rem; top bar collapses at ≤500px height; stats sections are one column.
- U14.2 Virtual keyboard: commit `1da315d` set `interactive-widget=resizes-content` in `app/index.html` viewport meta. Together with `100dvh` and the `resize` listener in `src/reader/reader.ts`, this keeps the caret above the keyboard. No `visualViewport` code.
- U14.3 Bluetooth keyboard: same input path as desktop; user tested on phone, works.

## Decisions
- iOS Safari is out of scope; it ignores `interactive-widget`, and the user does not want workarounds.

## Remaining
- U14.4 Touch reader mode: no touch, swipe or tap-to-start handlers yet.
