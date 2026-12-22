# 2026-12-14 Per-physical-key stats (S3.9)

## Done
- `src/store/stats.ts`: `PhysicalKeyCounts` {code, attempts, errors, latencyHistogram} is both batch delta and `physKeys` record. `StatsDelta.physicalKeys: Map<code, PhysicalKeyCounts>`. `mergePhysicalKey` adds counts and histograms.
- `CharStats` keeps `keyByTime` (latency + `physical.code`) instead of `latencyByKeyTime`; each committed op takes the code of the key that produced it.
- Rules: same attempt, error, retype (S1.8) and latency-sample rules as per-char units. No decay fields (spec lists only attempts, errors, histogram).
- Decision: a substitution is an error of the key pressed, not the intended key; the intended key needs a layout map.
- `src/store/storage.ts`: `saveFlush` also merges `physKeys` (store exists since schema v4, keyPath `code`, no migration) in the same transaction.
- Tests: new test in `stats.test.ts`; `storage.idb.test.ts` passes physical codes and checks `physKeys` KeyX. stats 14/14, storage.idb 1/1, storage 8/8, recorder 3/3; `tsc --noEmit` clean.

## Remains / warnings
- Omissions and keys without a code ('' from test typist or unknown) are not counted.
- Backspace and word-delete presses are not counted, so the heatmap has no data for Backspace.
- Lifetime only; date ranges for the keyboard view need S3.13 per-day keys.
- Not run in a real browser.
- Ops commit with a lag behind keys (engine alignment window), so short typed samples give few ops; tests type long text.
