# 2026-12-17 Text size and line width controls (U5.8)

## Done
- `settings.ts`: new `lineWidth` setting (number, 40–100, default 66, unit `ch`, writes `--line-width`). `fontSize` already existed.
- `style.css`: removed the `--line-width: 66ch` default from `:root`; the settings store writes it on load. Added `.typing__steps`.
- `typing.ts`: two button groups in the typing bar menu: A− / A+ (fontSize ±0.125 rem, exact in binary, so no float drift) and Narrower / Wider (lineWidth ±4 ch). `settings.set` clamps; a button at its limit is disabled.

## State
- `npx tsc --noEmit` clean.
- `settings.test.ts`: the palette test fails on `--shadow-color`. Pre-existing in HEAD (shadow-color is a `light-dark()` palette line without a color setting), not from this change.
- Browser check (Chromium, 1800 px viewport): Wider adds 80 px at default font; A− down to 0.8 rem disables the button; values persist in `zen-type:settings`. Bar screenshot looks fine.

## Notes
- At viewports under about 1100 px the page is capped by `100% - 2 * gutter`, so Wider shows no change there.
- Buttons hide with the bar while typing (focus mode rules apply).
