# 2026-12-22 Statistics page (U6.5, U12)

## Done
- Dependency `uplot` ^1.6.32. The build splits it into its own chunk: `uPlot.esm-*.js` 50.9 KB (22.2 KB gzip) plus 1.6 KB CSS. It loads only on the stats page.
- `src/ui/lazy.ts`: `lazy(load)` returns one shared promise per library. A failed load is reset, so the next call retries (offline, or a newer deploy removed the chunk). `loadUplot` imports the module and `uPlot.min.css` together. Future libraries go into the same file. Test: `src/ui/lazy.test.ts`.
- Route `#/stats` (router plus test). "Stats" link in the app header, before Settings.
- `src/ui/Chart.svelte`: lazy uPlot wrapper.
    - Resolves CSS tokens (`light-dark()`, `var()`) through the host's computed `color`, because canvas cannot paint tokens.
    - The font comes from the host's computed style. A ResizeObserver resizes the chart. Error text appears if the load fails.
- `src/ui/StatsPage.svelte`: date range (From/To date inputs, default `defaultRange`; an empty or reversed date is ignored). Four sections:
    1. Progress: session WPM points, WPM trend, and accuracy trend on a right axis.
    2. One session: a select of sessions in the range (newest first), speed line, slips as bars on a right axis.
    3. Keyboard: Speed/Slips toggle, heat levels 1 to 4 from the quantile shades.
    4. Tricky combinations: S4 top grams with sample words from the last opened book (`zen-type:book`, else the default book).
    - Each chart has a "Show as a table" `<details>` with a table. The canvas host is `role="img"` with a label.
- `src/ui/keyboard.ts`: rows by `KeyboardEvent.code` with US labels, `heatLevel`, and `layoutLabels()` via `navigator.keyboard.getLayoutMap()` (Chromium).
- `style.css`: stats section; keymap and combo-list ported from the presentation. Key unit is 1/14 of the row, because the home row with stagger and the 2-unit Enter needs 13.75 units. New tokens `--color-on-heat` and `--color-on-heat-strong`.

## Checks
- `npx tsc --noEmit` clean. `lazy.test.ts` and `router.test.ts` pass (4). `vite build` OK.
- Chrome, isolated profile with seeded data: checked at 1366 and 500 px wide. No horizontal scroll, keyboard rows fit, console clean.
- Seed note: weak combinations appear only when unit records have enough recent `attemptCounters`, and bigrams need other bigrams to compare against.

## Limits
- Not checked: Firefox, Safari, dark mode, a real typed history, query time on a long history.
- Chart colors are read when the chart is created. A theme change while the stats page is open needs a reload.
- U12.5 drill on click not done: the typing screen types only book chapters.
- Svelte files are not type-checked (no svelte-check). `vite build` only compiles them.
- The combinations section loads the whole last book for its sample words.
