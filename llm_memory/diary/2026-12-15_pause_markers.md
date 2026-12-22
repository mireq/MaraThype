# 2026-12-15 Pause markers (S1.4)

## Done
- `rawlog.ts`: `MARKER` key values (`PAUSE_HIDDEN`, `PAUSE_BLUR`, `RESUME`) for pause and resume markers inside `Batch.keys`, plus maps to and from `PAUSE_REASON`. Lives in rawlog, not storage: storage -> rebuild -> recorder -> storage is an import cycle, and a top-level map of a storage const would hit the TDZ.
- Markers ride in `Batch.keys` like the `BACKSPACE` sentinel, so the write buffer retry, the recorder, CharStats and the replay all see them in time order with the keys.
- `recorder.ts`: markers become `KIND.PAUSE` (reason in the mods bits) and `KIND.RESUME` records. They take a key index, so op `ksIdx` skips them.
- `stats.ts`: CharStats handles a pause marker in-stream (`idle.pause()`); `CharStats.pause()` removed. Resume is ignored.
- `rebuild.ts`: PAUSE and RESUME records turn back into markers; PAUSE also pauses the replay IdleDetector, as the live SessionClock does. Shortcut comment about missing pause records removed.
- `main.ts`: `pause(reason)` adds a marker only when keys came since the last pause (blur + hidden together give one). Input `focus` after a written pause stores the time; `touchSession` adds the RESUME marker before the next keys, except when that input starts a new session. Opening a chapter resets the state, so a marker never lands in the old book's session.

## Decisions
- No IDLE records: an idle gap is in the key dt, and replay finds it with the same IdleDetector. `PAUSE_REASON.IDLE` stays unused; replay throws on it.

## State
- `npx tsc --noEmit` clean. Tests pass: recorder 5, stats 19, rebuild.idb 2, rawlog 5, storage 9, storage.idb 2.
- rebuild.idb test now has a short blur (gap below the idle threshold) and a resume, so the replay must honor the markers to match live aggregates.

## Warnings
- Unchecked in a real browser: order of `blur` and `visibilitychange`, focus restore after a tab switch.
- A pause-only chunk is written on each pause after typing (one extra IDB write).
