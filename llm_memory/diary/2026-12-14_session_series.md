# 2026-12-14 Session time series (S3.14)

## Done
- `stats.ts`: `SERIES_BUCKET_MS = 5000`, `SessionSeries` (`chars`, `errors`, `activeMs` as dense number arrays, index i = bucket from `startedAt + i * 5 s`; missing trailing entries are 0).
- `CharStats.add` returns `countsByKeyTime`: matched chars and counted error positions by key time. Ops without a key time (omissions, keys of an earlier session) use the last op key time.
- `withSeriesCounts` copies chars/errors and adds batch counts; `activeMs` array stays shared because `SessionClock` adds to it in place between flushes.
- `addSeriesActiveTime` splits an active gap across the buckets it spans; bucket i holds gap time in (i, i+1] x 5 s.
- `SessionHeader.series`; `SessionClock.input` adds active time; `main.ts` flush adds counts after save (same pattern as other header fields); `rebuild.ts` replays both.
- Refactor: physical key error check now reuses `countedError` (same retype rule).

## State
- `npx tsc --noEmit` clean. Store tests pass: stats 18, rebuild.idb 2 (live vs rebuild equality now covers series), storage.idb 1, storage 8, recorder 3.

## Warnings
- Session records saved before this change have no `series`; `marathypeRebuildStats()` fills them. S9.1 reader should still tolerate a missing field or the rebuild must run.
- Size: dense arrays keep zeros over idle gaps (up to 30 min = 360 buckets per array). Not measured in a real browser.
- Counts land at key time; active time ends at input time. A key exactly on a bucket edge counts in the later bucket, its gap in the earlier one.
