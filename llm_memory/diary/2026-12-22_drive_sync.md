# Google account identity

Reproduced the generic Google Drive header and email-only dialog with simulated Google responses containing both fields. The header now shows the display name with an email fallback. The dialog shows the active identity and email. Saved sessions keep the name separately from the account used to guard book sync. Older sessions request the missing name when online.

The production build and Chrome Drive check passed, including refresh, account change and email fallback. Checked the header and dialog on mobile and desktop. Live Google profile data remains unverified. Added S6.9 for an optional authorization backend to renew access when short-lived tokens expire. No backend code added.

# Fast cross-browser handoff

Problem: typing in one browser, closing, and opening another showed no new progress. Causes: a 15 s upload delay plus a 5 s write-buffer idle, and the reader blocked all incoming merges while open.

Changes:
- `typing.ts`: with sync on, the write buffer flushes 500 ms after the last key and every 5 s. `canSync` allows merges in an open reader until the first key after a pause. `syncedHistory` reopens the chapter in place when the merged position is newer than the loaded one.
- `drive.ts`: a small per-installation position file (`zen-type-position-<id>`) uploads with `keepalive` on `pagehide`/hidden. Receivers merge it first. Uploads up to 5 MB use one multipart/media request instead of a resumable session. Listing is skipped while typing once the history file id is known.
- `GoogleSync.svelte`: upload 100 ms after a save, poll every 15 s, sync on focus/visible/online. Overlapping calls queue a resync. Force flags survive a busy sync. Background syncs keep the last status text, and the segmented control and Sync now no longer toggle disabled.
- `App.svelte` + Home/Library/Book pages: removed `{#key revision}` remount. Pages reload data and swap in after it resolves. No "Loading…" flash, and search, shelf and scroll survive.

Checks: `scripts/drive.check.ts` passes, including close 1.5 s after typing, immediate tab close (position 22 delivered, reopened profile continued to 29), and a new assertion that incoming merges never show the loading state on home or book page. The assertion fails when the remount is restored. Production build passed. 24 focused store/settings tests passed.

Warning: `src/store/storage.test.ts` fails `DB_VERSION` 5 vs 4. This predates the sync work: the version 5 units migration came from the weak-keys commit, and the fake upgrade transaction lacks `openCursor`. Fixed afterwards: the assertion now expects 5, and the fake store has a no-op `openCursor`. All 10 tests pass.
Unverified: real Google Drive latency and `keepalive` on real Google endpoints. Chrome only; Firefox/Safari not tested.
