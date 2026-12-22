# 2026-12-14 Per-char stats (S3.2)

## Done
- New `src/lib/stats.ts`: `CharStats.add(batch)` turns drained engine events into a `StatsDelta` (attempts in batch + per-char `UnitDelta`). `mergeUnit` adds a delta to a stored `UnitRecord` (key `[1, char]` in `units`).
- Per char: `attempts`, `errors` (positions), `corrected`, `errorsByType` (substitution, omission, insertion, transposition, missedSpace, extraSpace), 40-bucket `latencyHistogram`, `decayedAttempts`, `decayedErrors`, `decayedLogLatencySum`, `decayedLatencySamples`, `charCounterAtUpdate`.
- Rules: SKIP is no attempt. INS marks the next reference position as error (extraSpace when typed space); engine puts a doubled space before the reference space. TRANS: error only on the first of the pair. Erased flag on a correct op: error plus `corrected`, no type.
- Latency: key gap from an own `IdleDetector` (0 when idle or after pause); excluded after backspace, after an error/non-match op, for error ops and retypes.
- Retype (rewind): no attempt or latency; error only if `!erased`. Retyped correct + erased: `corrected++`.
- Decay exact per event: weights relative to batch end; merge multiplies stored by 2^(-(charCounter - charCounterAtUpdate)/H). Global counter in `meta` record `globalCharCounter`.
- `saveFlush` gets `stats`; reads counter and units and puts merged records in the same flush transaction. `put(writes, updateStores, update)`: with `update` the transaction autocommits (no explicit `commit()`).
- `main.ts`: page-wide `CharStats`, own try/catch like the recorder; `charStats.pause()` after `save()` on hidden and blur.
- Tests: `stats.test.ts` 5 tests (all-match, mistake types, backspace correction, idle and pause, decay merge). stats + storage + recorder 15/15 pass; `tsc --noEmit` clean.

## Remains / warnings
- IDB merge path not run: no fake-indexeddb in tests, no real browser check.
- Retype shortcut: a wiped omission missed again counts twice, and repeated wipe cycles can count `corrected` twice; S1.8 bitsets fix it.
- A write failure re-runs the batch: counts are right (transaction aborted), but latencies of that batch are lost.
- Case slip type not detected (no engine op for it).

## Rename (user correction)
- User rejected formula-symbol names (`n`, `e`, `dn`, `dS`, `Nu`, `hist`, `chars`). Renamed to descriptive names above; `StatsDelta.attempts`, `LATENCY_BUCKETS`, `CHAR_COUNTER_NAME`. Spec in memory roadmap maps formula symbols to code names. Added `AGENTS.md` with the naming rule. Tests 15/15, tsc clean.
