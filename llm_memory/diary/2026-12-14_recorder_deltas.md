# 2026-12-14 S1.6 Recorder aggregate deltas

## Done
- `src/store/recorder.ts`:
  - `withFlushCounts(session, stats)`: copy of the session header with the flush counts (errors by type, matched chars, latency histogram, series). `series.activeMs` stays shared, as in `withSeriesCounts`.
  - `recordFlush(batch, recorder, charStats, session)`: returns `{ chunk, stats, session }`. Moved from the `WriteBuffer` callback in `main.ts`, with its two try/catch blocks: a recorder or stats bug never blocks the progress save.
- `src/main.ts`: the flush callback calls `recordFlush`; after a successful save it copies only the four count fields onto the live header, because `SessionClock` adds active time to it meanwhile.
- `src/store/rebuild.ts`: replay uses `withFlushCounts` instead of its own copy of the header merge, so live and rebuild cannot drift.
- `CharStats` stays one instance per page (it spans sessions), so `recordFlush` takes it as a parameter instead of the `Recorder` owning it.

## State
- New test in `src/store/recorder.test.ts`: chunk, stats and header copy; input header unchanged; empty batch gives no chunk.
- Store tests pass: recorder 4, stats 19, storage 8, rebuild.idb 2, storage.idb 1. `npx tsc --noEmit` clean.

## Warnings
- Not checked in a real browser.
