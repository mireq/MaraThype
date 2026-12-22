# 2026-12-15 Chapter resume (B5.6)

## Done
- Found B5.6 already implemented since P5: `openChapter` in `src/main.ts` builds an engine limited to the chapter range, loads progress keyed `[bookId, chapter]`, flushes the previous chapter first (`save()` before switching), and stores the last chapter per book in localStorage (`marathype:chapter:<id>`).
- Added test `each chapter saves and resumes at its own offset (B5.6)` in `src/store/storage.idb.test.ts`: types into two chapters, saves both, reloads each and checks its own cursor; a record never resumes another chapter's range.

## State
- `node --test src/store/storage.idb.test.ts`: 2 pass. `npx tsc --noEmit`: clean.

## S2.5 progress record
- `src/store/storage.ts`: `ProgressRecord` extends `Partial<ProgressPosition>` = `offset` (engine cursor), `context` (book text from offset, `PROGRESS_CONTEXT_CHARS` = 64, per spec context64), `updatedAt`, `sessionId`. Optional because older records lack them. `toRecord` takes the position as a new last optional parameter.
- contentHash: kept the existing `textHash` field name (persisted format, no rename); comment maps it to the spec name.
- Last opened chapter: `meta` record `lastChapter:<bookId>`, via `loadLastChapter` / `saveLastChapter`. No schema change (meta store exists). Written only by the writer tab; write failure only logged.
- `src/main.ts`: flush passes the position; `loadBook` reads the meta record, falls back to the old localStorage key `marathype:chapter:<id>`; `openChapter` no longer writes localStorage.
- Test extended: offset and context saved per chapter; last chapter round-trip.
- `node --test` storage.idb (2), storage (9), rebuild.idb (2) pass; `npx tsc --noEmit` clean.

## Remaining
- Not run in a real browser. Firefox not checked.
- First `openChapter` at startup may run before the writer lock resolves; then that open is not stored (same chapter anyway).
- The 40-char anchor in B6.4 versus 64-char context in S7.3: the roadmap uses both numbers; code uses 64.
- Last book still in localStorage (`marathype:book`); spec allows localStorage only for settings and progress mirror.

## E2.8 Start anywhere (found done)
- `Engine` constructor in `src/engine/engine.ts` takes `chapter: [start, end]` anywhere in the book text and validates it; a saved `state` must match that range.
- Covered by tests at non-zero chapter starts: `engine.test.ts` (backspace wipe on `[6, 59]`), `engine.fuzz.test.ts` (`[5000, 25000]`), `rebuild.idb.test.ts` (`[6, 88]`).
- Leaving a chapter keeps its typed state: covered by the B5.6 test in `storage.idb.test.ts`.
- No code change. Roadmap E2.8 ticked.
- Reading taken: "offset" means the chapter start. Starting the engine mid-chapter (for example at a page) is not built.

## E6.4 Feed adapter (found done)
- Path: `main.ts` calls `buffer.add(engine.drain())` after each input batch. The flush calls `recordFlush` (`src/store/recorder.ts`). `Recorder` turns engine key and op events into raw records.
- ksIdx: `Recorder` maps each char key time to its session key index (`keyByTime`). An op looks up its `t`. Ops from keys before this session get null. This was decided in the 2026-12-11 recorder diary.
- `recorder.test.ts` drives a real `Engine` and checks that every op links the key with its time: 5 tests pass.
- No code change. Roadmap E6.4 ticked; the S1.2 "Unchecked: real ksIdx" note is replaced with that decision.
