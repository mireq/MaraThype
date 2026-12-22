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

# Chapter statistics (U12.7)

## Done
- Route `#/stats/<bookId>/<chapter 1-based>` parses to `{ screen: 'stats', scope: { bookId, chapter } }`. Router tests cover parse, malformed paths and the round trip.
- Typing bar: a chart icon `#chapter-stats-link` next to Chapters. `openChapter` updates its href.
- `App.svelte` wraps `StatsPage` in `{#key routeHash(route)}`, so switching between all and chapter stats reloads the page.
- `StatsPage` with `scope`: loads the book, the sessions in the range and `loadChapterStats`. It keeps sessions of the same book and `contentHash` whose `startOffset` lies in the chapter range. It shows chapter totals (wpm, accuracy, minutes, all time) plus §1 Progress and §2 One session. Keyboard and combinations are hidden with a note and a link to all statistics.

## Checks
- `npx tsc --noEmit` clean, router test passes (3), `vite build` OK.
- Chrome, isolated profile: empty state, then one typed line in chapter 1 shows totals and both charts. Console clean.

## Limits
- Shortcut: a session belongs to the chapter where it started. A session typed on into the next chapter counts whole in the first one. Fix: store the chapter in the session header, or start a new session on chapter change.
- Keys and combinations are not stored per chapter.
- Not checked: dark mode, narrow width, a real multi-session history.

# Session statistics (U12.8)

## Done
- Route `#/session` (newest saved session) and `#/session/<sessionId>`. Router tests cover parse, a malformed path and the round trip.
- `storage.ts` `loadSession(sessionId?)`: get by id, or the last key of `sessions` (ULID order).
- `SessionChart.svelte`: the session chart and its table, moved out of `StatsPage` §2. `axis` and `round` now live in the `Chart.svelte` module script and are shared.
- `SessionPage.svelte`: date, book and chapter title, "Back to typing" (falls back to the book page if the book is gone), totals (minutes, wpm, accuracy, slips from `progressPoints`), the session chart and a "Kinds of slips" table from `errorTypeBreakdown` (its parameter widened to `Pick<DailyRecord, 'errorsByType'>`).
- Typing bar: `#session-stats-link` after the chapter stats link. `touchSession` points it at the new session id when a session starts.
- `StatsPage` §2 has a "Session details" link to the selected session.
- Race fix: the stats page loads on mount, before `showRoute` blurs the input and saves. Both stats links now call `save()` on click, so the flush transaction opens first.
- `style.css`: `.stats__summary` and the `.stat` figure, ported from the presentation.

## Checks
- `npx tsc --noEmit` clean. Router test passes (3). `vite build` OK.
- Chrome, isolated profile: empty state, typed text, link opens the right session with data and no reload. Seeded 15 min series renders chart and slip table. `#/stats` still shows both charts. Console clean.

## Limits
- The page loads once. It does not update live while you type in another tab.
- "Slips" total counts `series.errors`. "Kinds of slips" counts `errorsByType`. They can differ a little.
- Not checked: dark mode, narrow width, a real typed session (automated typing gives near-zero active time).

# Session popup and chart style (U12.8 rework, U12.9)

## Done
- User wants session statistics as a popup, not a page. Route `#/session` removed from router and tests; `#/session` now parses as missing.
- `SessionPage.svelte` replaced by `SessionDialog.svelte`: a modal `<dialog>` opened on mount, close button like `GoogleSync`, `onclose` unmounts it. "Go to the chapter" shows only when the chapter is not already on screen.
- `App.svelte` mounts the popup after `.app-page`, because that div is hidden on the typing screen. It opens on the window event `SESSION_STATS_EVENT` (`zen-type:session-stats`, exported from `typing.ts`), `detail` = session id or undefined for the newest.
- Typing bar: `#session-stats` is now a button. Click saves, then fires the event with `sessions.current?.sessionId`. The `touchSession` href update is gone.
- `StatsPage` §2 "Session details" is a ghost button that fires the same event.
- `Chart.svelte`: `legend: { show: false }` for every chart; `fromZero(library)` scale helper (`rangeNum(0, max, 0.1, true)`, max 1 for an empty or all-zero series).
- Progress chart: wpm scale from 0, spline trend lines. Session chart: x from 0, wpm and slips from 0, spline speed, slips as dots (0 becomes null, so no dot), whole-number slip ticks.

## Checks
- `npx tsc --noEmit` clean, router test passes (3), `vite build` OK.
- Chrome, isolated profile with a seeded 10 min series: popup over typing and over `#/stats`, hash unchanged, close unmounts it, console clean.

## Limits
- The close button shows its focus ring on open, because `showModal` focuses it. Same as the login dialog.
- Without the legend, chart hover shows no values. The tables keep the numbers.

# Popup shadow
- `style.css`: token `--shadow-popup` = 1px hairline ring plus `--shadow-page` (the user's stacked shadow). Used on every `dialog` and on the `#fonts` and `#more-menu` popovers.
- Bug fix: `CustomEvent` turns an undefined `detail` into `null`, so the typing-bar button before any session called `store.get(null)` and the popup showed an IndexedDB error. `App.svelte` now maps `null` to undefined. Checked in Chrome: an empty profile shows "No session yet".

# Session popup design
- Updated SessionDialog and SessionChart from the supplied image. The popup uses a static legend, four metric cards, and an olive status panel for sessions without slips. The statistics page keeps its existing chart presentation.
- Chrome checks covered light and dark colors, widths from 320 to 1448 px, real typing with and without slips, the table disclosure, Escape and the close button. Desktop cards measured 215 × 80 px with 20 px gaps and 40 px side padding inside the dialog. Raised the two-column breakpoint after the minutes label wrapped at 995 px. All four labels then measured 21 px high at 320, 577, 995 and 1057 px.
- TypeScript passed. All 13 tests in src/store/views.test.ts passed.

# Keyboard timing outliers
- Keyboard speed colors already ranked per-key medians. The stats view now excludes buckets outside 1.5 interquartile ranges below Q1 or above Q3 on the log time scale per key across the selected days. The table and colors use that median. Stored counts and slip rates stay intact.
- The new regression test failed before the change. All 14 views tests and TypeScript passed afterward.

# Chart appearance
- Applied the proposed speed gradient and horizontal grid to session and progress charts. Session charts use elapsed minutes and seconds, accent dots and dashed guides. The popup legend sits beside the heading. A single sample spans one five-second bucket.
- TypeScript and git diff --check passed. Checked synthetic sessions in isolated Chrome at 1280px light and 390px dark, including one sample. Asserted five elapsed times in the popup table. Mobile session chart had 18px above and 19px below the visible content. No real typing session tested.

# Daily activity bar (U12.10)
- `activityDays` in `src/store/views.ts` fills every day of a range from `dayTotals` (the `daily` store, `attempts` as chars). It shades 4 levels relative to the busiest day, Monday-first weekday. Test added in `views.test.ts`.
- `StatsPage.svelte` loads the last 365 days with `loadDaily` on its own, independent of the picked range, and reloads on `revision`. Only the overall page shows it, not chapter scope (daily records are not per chapter).
- Typed days are buttons with an aria-label and aria-pressed. Empty days are aria-hidden spans. A click sets the range to that day; a second click restores `defaultRange`. Keys and sessions follow the range. Combinations stay all-time as before.
- CSS: `.activity` grid, 7 rows, column flow. Selectors are prefixed with `.activity` because the global `button:not(.button)` style won. Narrow screens scroll the bar, and an attachment scrolls it to the latest weeks.
- Checked in isolated Chrome with seeded `daily` records at 1048px and 400px, light theme. Click filtered to one day, and a second click restored the year. 15 views tests and TypeScript passed. svelte-check shows one older error in `App.svelte:74` (scope prop with exactOptionalPropertyTypes), not in this change. Dark mode, month labels and real sessions were not checked.
