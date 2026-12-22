# 2026-12-15 Tab messages over BroadcastChannel (S2.8)

## Done
- `main.ts`: channel `marathype` (`tabs`), message type `TabMessage`:
  - `{ type: 'progress', bookId, chapter }` after each flush that saved. One flush saves progress and stats together, so no separate stats message for it.
  - `{ type: 'stats-updated' }` after `marathypeRebuildStats()`; the rebuilding tab also relabels its own chapter list.
- Receiver: ignores messages before a book is open and `progress` for another book. Relabels the chapter list. A read-only tab on the same chapter reopens it (shows the writer's progress); a writer never reopens, since that would drop its unsaved keys.

## State
- `npx tsc --noEmit` clean. No unit test: the wiring lives in `main.ts` (DOM).

## Remaining
- Takeover handoff (`writer-changed` in the spec) not done; the shortcut comment at the takeover handler still names S2.8.
- Unchecked in a real browser with two tabs.
