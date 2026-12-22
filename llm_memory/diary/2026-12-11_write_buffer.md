# 2026-12-11 Write buffer (S2.3)

## Done
- `src/lib/storage.ts`: `Batch` type and `WriteBuffer` class. `add(engine.drain())` collects op and key events. It flushes after 200 op commits (rewind does not count), or 5 s after the last input. `flush()` is public for hidden, pagehide, blur, chapter switch, lock loss and versionchange.
- Decision: any input restarts the idle timer, not only commits. Backspace-only input commits nothing but changes the snapshot.
- On a failed write, the events go back in front of newer ones; the next flush retries them. No timer is set for the retry.
- `src/main.ts`: replaced the 1 s debounced `save()`/`scheduleSave()` with the buffer. `save()` now calls `buffer.flush()`. The write callback saves the progress snapshot (`toRecord`) synchronously at flush time.
- Test in `src/lib/storage.test.ts` with mocked `setTimeout`: commit limit, idle restart, empty flush, retry order. 4/4 pass, `tsc` clean.
- Browser (Chrome, dev server): progress record unchanged at 2 s, written at 5.5 s, written again on `pagehide`.

## State and warnings
- Flush drops op and key events; they are written as a raw chunk in S2.4 (shortcut comment in `main.ts`).
- `src/reader.browser-check.ts` fails at "Typing did not highlight the heading": the check expects chapter 0 of Pride and Prejudice to start with "PREFACE.", the current book data starts with "To J. Comyns Carr". Not caused by this change; the check needs updating to the new book data.
- Progress loss on crash grew from about 1 s to up to 5 s of typing, as in the spec.
- Retried events from a failed flush may land with a later chapter's snapshot after a chapter switch. Matters only once S2.4 writes events with a book and chapter.
