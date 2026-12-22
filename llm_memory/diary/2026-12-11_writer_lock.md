# 2026-12-11 Writer lock (S2.7)

## Done
- `src/main.ts`: `claimWriter(steal)` requests Web Lock `marathype-writer` (`ifAvailable` at startup, `steal` on takeover) and holds it with a never-resolving promise. Stolen lock rejects the held request (AbortError), the old tab runs `setWriter(false)`: saves pending progress, sets `#input.readOnly`, shows `#readonly` notice with "Continue here" button.
- Takeover: steal, `setWriter(true)`, reopen the current chapter to load the saved progress.
- `window` `blur` now also calls `save()`, so switching windows flushes before a takeover.
- No `navigator.locks` (insecure context, e.g. LAN IP dev): every tab is a writer, as before.
- `style.css`: button style shared with dialog buttons; notice styled like `#status`.
- `src/reader.browser-check.ts`: added a second-iframe takeover check plus cleanup in `finally`.

## State
- `tsc` clean.
- Manual check in Chrome (two tabs, isolated context): second tab read-only; takeover flips both; progress typed in the old tab without blur ("ns Carr", unsaved 1 s debounce) appeared in the new tab after steal.
- `reader-test.html` fails before reaching the new part: "Typing did not highlight the heading". Cause: `public/books/pride-and-prejudice.json` now starts with a dedication ("To J. Comyns Carr…"), not `PREFACE.`. Pre-existing, not from this change. New takeover check never ran.

## Warnings
- Race: the new tab may reload before the old tab's flush lands; did not happen in the test. Shortcut comment points to S2.8 (BroadcastChannel `writer-changed`).
- Chrome may block bfcache for a page holding a Web Lock. Not checked.
- Uploading a book and switching chapters stay allowed in read-only tabs (no conflicting writes; keyed by hash / no progress write without typing).
