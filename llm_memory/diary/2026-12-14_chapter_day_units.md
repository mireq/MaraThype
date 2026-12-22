# 2026-12-14 Per-chapter aggregates (S3.12) and per-day units (S3.13)

## Done
- `src/store/stats.ts`: `ChapterCounts`, `ChapterRecord`, `mergeChapter` (sums, `lastTypedDay` = max day string). `DayUnitRecord` {day, order, gram, attempts, errors, latencyHistogram}, `PHYSICAL_KEY_ORDER = 0`, `DAY_TRIGRAM_CAP = 2000`, `dayUnitDeltas(stats, day)` (units by gram length plus physical keys), `mergeDayUnit`, `trigramsOverCap` (sort attempts desc, then gram asc, drop beyond cap).
- `src/store/storage.ts` `saveFlush`: writes `chapters` [progress.bookId, progress.chapter] with the same counts as the daily record (activeMs = session delta) and `lastTypedDay = day`; writes `dayUnits` inside the "flush has units" branch. Meta `lastUnitDay`: when a flush goes to another day, the old day's trigrams are capped (index `day` getAll, delete over cap). New `loadChapterStats(bookId)` via the `bookId` index. No schema change: both stores exist since DB v4.
- `src/store/rebuild.ts`: replay finds the chapter of each chunk from `chunk.firstOffset` (throws if outside every chapter), builds `chapters`, `dayUnits`, `lastUnitDay`, caps every day except `lastUnitDay`. `rebuildAggregates` clears and writes both stores and sets or deletes meta `lastUnitDay`.
- `src/main.ts`: `labelChapters()` sets option text `Title · N WPM · A% · YYYY-MM-DD` for chapters with attempts; runs after book load and after each saved flush; skips when the book changed meanwhile.

## State
- Tests: `stats.test.ts` 20 pass (3 new), `storage.idb.test.ts` pass (chapter record, day units, cap on day change), `rebuild.idb.test.ts` 2 pass (chapters and dayUnits in live = rebuilt). `npx tsc --noEmit` clean.
- Not checked in a real browser; the chapter list labels are not seen yet.

## Warnings
- Size: a day holds about 80 chars, 700 bigrams, 2000 trigrams, 60 keys, each with a 40-number histogram: roughly 1 MB per heavy day, kept forever. Consider sparse or typed-array histograms before S6 export if it grows.
- Rebuild cap of past days is covered only by the pure `trigramsOverCap` test; the rebuild test types a single day.
- Chapter records key on the chapter index; a re-cleaned book with other chapters mislabels them until S7.
- `es2023` lib has no `Map.groupBy`; grouped by hand.
