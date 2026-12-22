# 2026-12-15 Progress mirror in localStorage (S2.6)

## Done
- `storage.ts`: `PROGRESS_MIRROR_KEY` (`marathype:progress`), `mirrorJson(record)` (bookId, chapter, textHash, start, end, anchor, updatedAt; about 150 B), `stateFromMirror(json, record, bookId, chapter, textHash, start, end)`.
- `stateFromMirror` gives a state only when the mirror matches book, chapter, text and range, and its `updatedAt` is strictly newer than the record's. State: anchor = emittedEnd = mirror anchor, ops before it `OP.SKIP`, no keys. Broken JSON gives null.
- `main.ts`: the flush writes the mirror synchronously before `saveFlush`, so a page close that cuts the IndexedDB write keeps the position. `openChapter` tries the mirror first, then `fromRecord`. localStorage errors are logged, never fatal.

## Decisions
- Mirror holds the committed anchor, not the cursor: the uncommitted tail is retyped, as with the IDB record.
- Normal case: the record has the same `updatedAt` as the mirror, so the record wins with its full state.
- Lost-write case: the display before the anchor shows skipped (result unknown); stats of those positions are lost with the write.

## State
- `npx tsc --noEmit` clean. storage.test 10 pass, storage.idb 2 pass.

## Warnings
- Unchecked in a real browser.
- Load failing in IndexedDB still stops the open (old behavior); the mirror does not cover that.
