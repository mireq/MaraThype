# 2026-12-18 Word spacing (U5.12)

## Done
- `wordSpacing` number setting in `src/settings/settings.ts`: default 0, min 0, max 1, step 0.125, unit `em`, CSS variable `--word-spacing`.
- `src/style.css`: `word-spacing: var(--word-spacing)` on `#reader, .reader-pages`, so the pagination measure uses the same spacing.
- `src/ui/typing.ts`: Tighter/Wider buttons with a value readout (`+0.5 em`) in the Text group, on the existing `data-step` button loop.
- Button step 0.125 is exact in binary, so repeated clicks give clean values without rounding.

## State
- `npx tsc --noEmit` clean; `settings.test.ts` 14 pass.
- Chromium (dev server, isolated context): 4 clicks give `+0.5 em`, computed `word-spacing: 16px` on text and page measure, value saved in localStorage, wide gaps visible, caret sits right after the typed space.

## Notes
- Re-layout comes from the existing `settings.subscribe(reader.refreshLayout)`, which clears the page cache.
- Not checked: pages and fragment writing modes, Firefox.
