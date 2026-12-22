# 2026-12-11 One transaction per flush (S2.4)

## Done
- `src/lib/storage.ts`: `saveFlush(progress, session, chunk)` writes the chapter progress, the session header and the raw chunk in one readwrite transaction. `put()` now takes several `[store, value, key?]` writes in one transaction. `saveProgress` and `saveSession` are removed, because they have no callers left.
- `put()` aborts the transaction when a put throws synchronously (bad key, uncloneable value). Without the abort, the earlier puts in the transaction would auto-commit, so the flush would not be atomic.
- `src/main.ts`: `touchSession()` creates a `Recorder` with each new session. The session header is no longer saved on its own; it is written again with every flush, which is idempotent and small, and S3 will update the summary fields there.
- The write callback builds the chunk with `recorder.chunk(batch)` inside try/catch. A recorder bug (for example an off-sequence op) logs the error and saves progress without a chunk, so raw events are lost but progress never is.
- Browser (Chrome, dev server): a normal flush stored progress, the session and chunk 0. With `rawChunks` put forced to throw, all three stores stayed unchanged and the status showed the error. After restoring the put, the retry stored everything (progress 50 keys, chunk seq 2, firstKey 52).
- Tests: storage, recorder and rawlog 13/13 pass; `tsc` clean. No unit test for `saveFlush`: the project has no fake IndexedDB, so it was checked in the browser.

## State and warnings
- No aggregate deltas yet (S3); a shortcut comment in `saveFlush` marks where they go.
- A failed flush burns a chunk seq and key indexes on retry (seq 1 and keys 42-51 in the check). Decoding stays right because each chunk stores `firstKey`.
- A failed flush keeps retrying only on the next input or flush trigger; there is no quota handling yet (S5.3).
