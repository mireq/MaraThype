# 2026-12-14 Error-type distribution (S3.5)

## Done
- `src/lib/stats.ts`: `StatsDelta.errorsByType` = sum of `errorsByType` over single-char units of the batch (each reference position once). New exported `addErrorCounts(total, more)`; `mergeUnit` uses it.
- `src/lib/storage.ts`: `SessionHeader.errorsByType` (new sessions start with `{}`); no schema change, `sessions` store holds plain objects.
- `src/main.ts`: flush writes a copy of the session header with the batch counts added; the in-memory header takes them only after the transaction succeeds, because `WriteBuffer` retries a failed batch.
- Lifetime distribution needs no store: sum `errorsByType` of order-1 `units`. Daily distribution belongs to S3.8.
- Tests: one assert added to the mistake-types test. stats 10/10, storage 8/8, recorder 2/2; `tsc --noEmit` clean.

## Remains / warnings
- Pre-existing: a new session does not flush the buffer first, so a batch that spans a session start goes whole to the new session (raw chunk too). Error counts follow the same rule.
- `main.ts` flush wiring not tested (DOM module); not run in a real browser.
- Session records saved before this change have no `errorsByType`; readers (S8) must treat it as missing.
