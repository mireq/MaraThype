# 2026-12-11 S2.9 versionchange handling

## Done
- `src/lib/storage.ts`: exported `databaseEvents` (EventTarget). `db()` sets `onblocked` (dispatches `blocked`) and `onversionchange` on the connection (dispatches `versionchange`, then `close()` in `setTimeout`).
  - Why the delayed close: `save()` goes through `put()`, which awaits `db()` before it opens a transaction. A synchronous close would make that transaction throw `InvalidStateError`. `close()` lets in-flight transactions finish.
- `src/main.ts`: an `outdated` flag; `#outdated` notice with a Reload button. On `versionchange`: set the flag, call `setWriter(false)` (saves pending progress), show the notice. `setWriter` keeps the tab read-only and hides the takeover notice while outdated. On `blocked`: status says "Close other Marathype tabs to finish the update."
- `src/style.css`: `#outdated` styled like `#readonly`.
- `src/reader.browser-check.ts`: after the takeover check, opens `DB_VERSION + 1` and aborts the upgrade (the real DB version stays). Asserts that both app tabs show the notice and are read-only.

## State
- `tsc` clean.
- `reader-test.html` still fails early with "Typing did not highlight the heading" (pre-existing, see [writer lock diary](2026-12-11_writer_lock.md)). The new check did not run there.
- Manual check in an isolated Chrome context: an app tab plus an aborted v5 open from another tab. The upgrade went through in 1 ms (`blocked` fired once before the delayed close). The app tab showed the notice, input went read-only, and the DB stayed at v4.

## Warnings
- The upgrading tab gets `blocked` once even when old tabs close promptly, so "Close other Marathype tabs…" can flash in status until the book loads.
- Deployed builds without this handler still block the first upgrade after it ships.
- An outdated tab keeps the writer lock until reload, so a new tab opens read-only and needs "Continue here".
- Once S2.3 adds a write buffer, its flush must start synchronously in the `versionchange` listener.
