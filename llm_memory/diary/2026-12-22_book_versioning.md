# 2026-12-22 Book versioning (S7)

## Done
- S7.1 was already true in code: session header and raw chunk carry `contentHash`, progress record carries `textHash`. Ticked.
- S7.3 context remap:
  - `storage.ts`: `skippedState(start, end, anchor)` split out of `stateFromMirror`; new `remapProgress(record, text, start, end)`.
  - `remapProgress`: finished chapter stays finished; else full saved context, then its first 32 chars, searched in the same chapter; the match nearest the old chapter-relative offset wins (`exact: true`). Not found: paragraph start at the same share of the chapter (`exact: false`). Null for records without position.
  - `typing.ts` `openChapter`: on hash mismatch, exact remap resumes silently at the match; estimate opens `#progress-remap` dialog ("Start chapter over" / "Resume near N%"). Escape keeps the estimate. Dialog runs before any book/engine state changes, so no flush writes a half-switched chapter. Old `positionFlags` not restored for another text.
- Test: `storage.test.ts` new case (insert before, nearest match, edit in second half of context, estimate, finished chapter, no position). 11/11 pass, `tsc` clean.

## Remaining
- S7.2 needs B6 remap files.
- S7.4: `rebuildAggregates` skips sessions whose old text is no longer stored, then clears and rewrites aggregates (non-sync mode), so a rebuild after a book update loses those sessions' aggregates.
- Nearest-match heuristic: an inserted paragraph before the cursor can make an earlier repeat of the context the nearer one. Real 64-char contexts rarely repeat.
- Progress mirror (`stateFromMirror`) is ignored on hash change; a lost last write before a book update falls back to the record.
- Chapter list (`chapters.ts`) shows no offset for chapters saved under the old hash until the next save.
- Not checked in a real browser.
