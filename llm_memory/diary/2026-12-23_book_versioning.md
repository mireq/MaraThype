# Preserve aggregates across book versions

S7.4. Reproduced the manual rebuild clearing totals when the loaded book had a different hash. The regression tests failed for both a missing version and a mix of old and current sessions.

Manual rebuild now leaves stored data intact if any session cannot replay. It reports zero applied sessions and lists the skipped sessions. The writer sends no update to other tabs in that case. Sync retains its existing exception for books with no local chapter counts and keeps the pending rebuild marker on incomplete replay. Missing raw chunks and chunks whose hash differs from the session are reported.

16 focused IndexedDB tests passed, including intact raw history and aggregates across versions. TypeScript, diff checks and the simulated Drive browser check passed. A complete rebuild still needs every historical text. Backup file merge remains separate.

# Versioning and offset remap (B6.1–B6.3, B6.5, S7.2)

## Done
- `python/remap.py`: `blocks(old, new)` diffs paragraphs (lines with their `\n`) with `SequenceMatcher(autojunk=False)`, then chars inside `replace` regions; merged unchanged runs `[oldStart, newStart, length]`. Rejects astral chars (Python index ≠ UTF-16). `write_remap(path, old, new)` keeps one entry per `from` hash, atomic write.
- `review_app.publish`: when `public/books/<id>.html` exists with another textHash, appends to `public/books/<id>.remaps.json` (list of `{from,to,blocks}`) before copying the new HTML. Gitignored like the books; `npm run build` ships it.
- `src/book/remap.ts`: `remapOffset(remaps, fromHash, toHash, offset)` follows the chain, loop-safe; offset in changed text lands at the start of its replacement; no chain gives `undefined`.
- `books.ts` `loadRemaps(id)`: `[]` for uploads, 404, offline or non-JSON fallback page.
- `typing.ts` `openChapter`: on hash mismatch, loads the chain and passes the chained offset to `remapProgress(..., chained)`. Chained offset inside the chapter wins (exact); else old context search and estimate dialog.
- `views.ts` `sessionInChapter(..., remaps)` and `chapterRecordsSinceReset(..., remaps)`: older-hash sessions count in the chapter their start offset maps to. Stored sessions and raw chunks keep old offsets (replay needs the original text, S7.4). Callers `StatsPage.svelte`, `BookPage.svelte` load the chain.

## State
- Python: `remap_test` 6 + `review_app_test` 9 pass. Node: remap, storage, views, books tests pass (29 + 5). `tsc` clean. `svelte-check` then fixed to 0 errors, 0 warnings: `StatsPage` `scope` prop accepts `undefined`; `App.svelte` reads `worker` with `untrack`. Full `npm test` 240/240, Python `unittest discover` 40/40.
- Bench: Anna Karenina (1.96M chars, 7682 paragraphs), one deleted, one added, one typo: 4 blocks, 0.14 s. Script `~/temp/-home-mirec-Documents-Praca-python-marathype-web/remap/bench.py`.

## Remaining and warnings
- Progress keyed by chapter index: a chained offset in another chapter is ignored (shortcut comment in `remapProgress`). Republishing with added or removed chapters still falls back to context search.
- Per-chapter aggregates (`chapterStats`) stay keyed by chapter index; not remapped.
- Remaps not cached with downloaded books; offline uses the context search.
- Chapter list offsets (`loadChapterOffsets`) still ignore records of the old hash until next save.
- Remap file lives only where `public/books/` lives; losing it falls back to context search.
- Not checked in a real browser.
