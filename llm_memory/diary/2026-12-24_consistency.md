# Typing consistency (U12.11), metronome closed (U13.4)

## Decisions (user)
- Metronome is only an audible signal. Beat phases stay recorded (S9.5); no accuracy display. U13.4 closed.
- Statistics show consistency like Monkeytype, computed from keystroke rhythm (option 1), not speed over time.

## Code
- `store/stats.ts` `rhythm()`: samples now spread evenly inside their latency bucket. Median is interpolated; MAD found by bisection. Before, the result moved in whole buckets (ln 1.125 = 0.118), so real sessions had only 3-4 distinct values.
- New `consistency(latencyHistogram)`: 0 to 1, `1 - tanh(c + c³/3 + c⁵/5)` with `c = 1.4826 × rhythm` (MAD to standard deviation). Rhythm 0.24 gives about 64%, 0.47 about 31%.
- `ProgressPoint.rhythm` replaced by `consistency`. Only caller is progress points.
- UI: "Consistency" stat in `SessionDialog.svelte` summary (session and chapter popup); column in the progress table on `StatsPage.svelte`. Not on the progress chart (no legend, U12.9).
- Translations: cs Konzistence, sk Konzistencia, de Gleichmäßigkeit, fr Régularité, es Constancia.

## State
- `stats.test.ts` + `views.test.ts`: 37 pass. `tsc --noEmit` clean.

## Remaining
- Not checked in a real browser.
- Per-keystroke spread is larger than Monkeytype's per-second WPM spread, so values read lower than Monkeytype's.

## Follow-up (same day)
- Deleted `metronomeAccuracy` and `ON_BEAT_PHASE` from `views.ts` and their test (user). Beat recording stays; its check moved to `storage.test.ts` ("beat phases fill the session histogram from edge to edge").
- Steady typing now reaches 100%: `rhythm()` removes the even in-bucket spread (a quarter bucket) in quadrature, `sqrt(max(0, mad² - 0.25²))`. Wide spreads barely change (1.5 buckets gives 1.479).
- Tests: stats, views, storage 49 pass; tsc clean.
