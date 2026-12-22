# U5.5 Focus mode

## Done
- `src/settings/settings.ts`: new boolean setting `focusMode` (group `text`, default `false`, `dataAttribute: 'focusMode'`, so `data-focus-mode="true"`).
- `src/style.css`: in focus mode, while `#reader.focused`, the running head and progress foot fade to opacity 0. Opacity, not `display`, so the text does not reflow and the reading line stays put.
- The bar already hid while typing (U6.4). Escape already moved focus to the bar's first link (reader.ts), and `:focus-within` shows it again. No new Escape code was needed.
- Bug fix: the hint rule `#reader.focused ~ .hint` never matched, because `.hint` is not a sibling of `#reader`. The instructions stayed visible while typing in every mode. Changed it to `.typing:has(#reader.focused) .hint:not(#capslock)`.

## Checked
- Chrome via dev server, focus mode on and typing: hint, head, foot and bar all at opacity 0; caret at 1. After Escape: focus on "Library", and bar, head and foot all at opacity 1.
- Settings in localStorage reset to `{"version":1,"values":{}}` afterwards.
- `npx tsc --noEmit` passes.
- `settings.test.ts`: 9 of 10 pass. The palette test fails on `--shadow-color` (a `light-dark()` value in the first `:root` block that has no color setting). This failure is not caused by the focus mode change.

## Remaining
- The setting has no UI until the settings screen exists (U6.6).
- Unchecked: Firefox, Safari.
