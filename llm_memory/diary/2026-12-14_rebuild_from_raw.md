# 2026-12-14 Rebuild from raw (S3.10)

## Done
- `src/store/rebuild.ts` (pure): `replayChunks(sessions, chunks, bookOf, deviceId)`. Decodes each raw chunk back into an engine `Batch` and runs it through `CharStats`. Then it merges with the same functions and rules as `saveFlush`.
	- Key times = `session.startedAt` + cumulative dt; a dt of 0 becomes 0.001 ms, so CharStats keeps the key.
	- Expected char = `book.text[pos]`; an INS at a chapter end gets `''`, as the engine gives it.
	- Op `t` comes from `ksIdx` via the session key times. The physical code comes from `KEY_CODES`.
	- Each session gets a fresh `CharStats` and `IdleDetector`, as a page load does. Sessions replay in `startedAt` order, because decay depends on order.
	- Daily day = `localDay` of the chunk's last key; sessions count on the day of their first chunk.
	- A session whose book is missing, whose hash differs, or whose chunk is broken (key index gap, decode error) is skipped and reported.
- `storage.ts`: `rebuildAggregates(loadBook)`.
	- Lists sessions and loads their books before the transaction, because a fetch would let the transaction commit.
	- Then, in one readwrite transaction: rereads sessions, raw chunks and device id; clears `units`, `confusion`, `physKeys` and `daily`; writes the replay; sets `globalCharCounter`; updates the rebuilt session headers.
- `main.ts`: `await marathypeRebuildStats()` in the browser console. Writer tab only; it flushes the buffer first.
- Test `src/store/rebuild.idb.test.ts`: types two sessions (substitution, backspace fix, extra char, missed space, 3 flushes) through the live path into fake-indexeddb. It plants a bogus unit, rebuilds, and checks that every stats store is deep-equal to the live result. A second test covers a missing book: sessions are skipped and the stores are emptied.

## State
- New test 2/2 pass. `storage.idb`, `stats`, `recorder` and `storage` tests pass. `tsc --noEmit` is clean.

## Limits and warnings
- A session break on the same page (idle over 30 min): ops of the last word commit in the new session with `ksIdx` null. Live counts their latency and physical key; the replay cannot. The test uses a page load for this reason. A fix needs a cross-session key reference in the raw format.
- Physical codes outside `KEY_CODES` are stored as unknown, so the replay drops them from `physKeys`. Live keeps any code string. Real `event.code` values are in the table.
- No pause records yet (S1.4): a key after a hidden or blurred page may get a latency in the replay that live dropped.
- dt is capped at 10 min, and the live flush day is the save time. Only daily records near midnight can differ.
- The replay clears daily records of all devices and has no lifetime base for pruned raw. Revisit both with S5.4 and S6.5.
- The open session's header in memory keeps its old summary. Run the rebuild right after page load, before typing.
- Not tried in a real browser.
