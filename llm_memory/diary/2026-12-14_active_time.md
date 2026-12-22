# 2026-12-14 Active time (S3.1)

## Done
- `src/lib/storage.ts`: `IdleDetector` (gap > max(`IDLE_MIN_MS` 2000, 6 x median of last 50 active gaps), or gap across `pause()`), returns active ms per input, 0 for idle.
- `SessionClock` owns one detector; `SessionHeader.activeMs` starts at 0 at the session's first input and grows by each active gap. Saved with the header on every flush (existing `saveFlush`).
- `SessionClock.pause()` called from `main.ts` on `visibilitychange` hidden and window `blur`.
- Idle gaps add nothing to active time (spec: idle time excluded). Only active gaps feed the median, so idle gaps do not inflate the threshold.
- The detector survives session changes, so the user's rhythm carries over.
- Tests: two new tests in `storage.test.ts`; 8/8 pass; `tsc --noEmit` clean.

## Remains
- S3.2 latency exclusion can reuse the 0 return of `IdleDetector.input` (next keystroke latency excluded).
- No visible session timer in the UI.
- S1.4 pause markers in the raw log are separate work.
- Not checked in a real browser.
