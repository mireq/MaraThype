# 2026-12-11 Engine events (E2.5)

## Done
- Found E2.5 already implemented in `src/lib/engine.ts`: `emit()` at commit, `outKeys` key log in `key()`/`backspace()`, `rewind` in `uncommit()` (merged while no op event follows), `retype = pos < emittedEnd`, `drain()`.
- Added test in `src/lib/engine.test.ts`: key log entries (verdict at typing time, BS entries, cursor after), op fields (`erased` on a position fixed by backspace, `typed`, `t` of the retyped key), sequential positions, partial rewind behind the emitted point flags `retype` only below the old `emittedEnd`.
- `node --test src/lib/engine.test.ts`: 31 pass. `tsc --noEmit` clean.

## Open
- S1.2 wants `ksIdx` (keystroke that produced the op). Engine gives only `t`; equal timestamps make a link by `t` ambiguous. Adding an index needs a per-key sequence in `ChapterState.open` and in `storage.ts`. Decide during E6.4 / S1.6.
- The last K=8 keys of a chapter stay open and are never emitted, because commit needs K trailing matches after them. A chapter-end flush is not in the spec.
- `main.ts` calls `drain()` and discards the result until the recorder (S1.6) exists.
