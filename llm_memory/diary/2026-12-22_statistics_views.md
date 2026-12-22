# 2026-12-22 Statistics views data side (S9.1–S9.4)

## Done
- New pure module `src/store/views.ts`:
    - `sessionChart(startedAt, series)`: per 5 s bucket `{t0, wpm, errors}`; WPM over a trailing 30 s window of active time, `null` when the window has no active time.
    - `progressPoints(sessions)`: per session with active time, oldest first: `{sessionId, startedAt, day, wpm, accuracy, activeMs, trendWpm, trendAccuracy}`; trend is a bias-corrected EWMA with a half-life of 10 sessions.
    - `defaultRange(now)`: last 365 local days.
    - `keyboardMap(physicalKeyDays)`: per `event.code`: `n`, `medianMs`, `errorRate`, `speedShade`, `errorShade`; shades are quantiles within the range; keys under 20 samples get no shade.
    - `sampleWords(text, gram, limit = 3)` and `combinations(training, text)`: weak bigrams and trigrams of S4 with `n`, `errorRate`, `medianMs`, `score`, `examples`.
- `weakKeys.ts`: `WeakUnit` gained `medianMs` (lifetime histogram median).
- `storage.ts`: `loadSessions(from, to)` (sessions `day` index) and `loadDayUnits(from, to, order)` (cursor over `dayUnits` keys; jumps past other orders of each day with `continue([day, order])` / `continue([day, Infinity])`).
- Tests: `src/store/views.test.ts` (6), new range-loader test in `src/store/storage.idb.test.ts`. 16 pass with `weakKeys.test.ts`; `npx tsc --noEmit` clean.

## Decisions and limits
- No schema change. Session accuracy = matched / (matched + error positions), since the session header has no attempts. Retyped positions that gain an error count as extra attempts (shortcut comment).
- Trend is EWMA only; LOESS over 30+ points from the spec skipped.
- Combinations reuse S4 top 5 per order (spec contract said top 10) and lifetime S4 scores, not the date range.
- Key labels left to the UI (U12.4), since they depend on the layout setting.

## S9.5 extras (same day)
- `views.ts`: `dayTotals(daily)` (calendar, time and pages per day, devices summed, `PAGE_CHARS = 1800`), `errorTypeBreakdown(daily)`, `warmUpCurve(sessions)` (first 15 minutes, pooled per minute from series buckets), `rhythm` field on progress points.
- `storage.ts`: `loadDaily(from, to)` via the `daily` `day` index. No test of its own; same pattern as `loadSessions`.
- `views.test.ts`: 9 pass; tsc clean.
- Not done, need data the aggregates lack: problem words and hesitation points (per-word store), metronome accuracy (beat not recorded). Raw scans would break S8.2.

## Per-word stats and metronome (same day)
- Words: `CharStats` tracks the word being committed (letters and digits, inner apostrophes, trailing apostrophes trimmed, lowercase). A word counts when the next non-word char commits; a skip, rewind or gap drops it; a word with a retyped char is not counted. Error = any char error; latency = first-char latency sample (hesitation). `StatsDelta.words`, `WordCounts`.
- Stored in `dayUnits` with `WORD_ORDER = -1` via `dayUnitDeltas`, so `saveFlush`, rebuild, backup and sync need no change and there is no schema bump or fixture. Chose this over a new store (user approved a new store; same data, smaller change).
- Views: `problemWords(wordDays)`, `hesitationPoints(wordDays)` (median first-char latency above the pooled median, with `ratio`), min 5 attempts, top 10. Read with `loadDayUnits(from, to, WORD_ORDER)`.
- Metronome: `KeySound.beatPhase(t)` maps the key time to audio time with `getOutputTimestamp()`, phase to the nearest heard beat; pure `beatPhase(seconds, tempo)`. `touchSession` in `ui/typing.ts` calls `sessions.beat(phase)`; `SessionClock.beat` fills optional `SessionHeader.beatPhaseHistogram` (20 buckets, -0.5 to 0.5 beat) in place like `activeMs`. View `metronomeAccuracy(sessions)`: inputs, on-beat share (|phase| < 0.1), mean absolute phase.
- Tests: stats 21, views 12, sound 3, storage.idb 6, rebuild.idb 2, recorder 5, backup.idb 3, imports 2 pass; tsc clean.

## Remaining
- Real browser: metronome phase accuracy (audio latency), word counts on a long session.
- Days typed before this change have no word records until `zenTypeRebuildStats()`.
- Words per day are not capped (shortcut comment in `dayUnitDeltas`).
- No UI caller yet (U12). Unchecked: real browser, query time on a long history (S8.2).
