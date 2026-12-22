# 2026-12-14 Bigram and trigram stats (S3.3)

## Done
- `src/lib/stats.ts`: `CharStats.add` also emits bigram and trigram `UnitDelta`s in the same `StatsDelta.units` map (keyed by gram). Shared per-position counting moved to `addPosition(delta, retype, type, erased, latency, weight)`; char behavior unchanged.
- Rules: a gram counts at its last reference position and takes that position's attempt, error type, erased/corrected and decay weight. Transposition ab to ba: grams ending at b get `transposition`, grams ending at a get none (spec: error on bigram ab and char a). Gram latency = char latency sample of the last position, only if every earlier position of the gram was clean (correct op, no error).
- Window `recent`: last 2 consecutive committed positions. A pos gap (SKIP, rewind) clears it; a rewind keeps entries before the rewind position.
- Filter: gram must match `/^[\p{L}\p{P} ]+$/u` (no digits, newlines, symbols). Single chars are not filtered.
- `order` = gram length (every reference position is one UTF-16 unit). `CHAR_ORDER` removed; `storage.ts` reads `units` by `[gram.length, gram]`, `mergeUnit` sets `order: gram.length`.
- Tests: helpers in `stats.test.ts` now sum single chars only (`unitsOfOrder`). 4 new tests: counts per run, gram error types, trigram latency exclusion, digit filter. stats + storage + recorder 19/19 pass; `tsc --noEmit` clean.

## Remains / warnings
- After a long wipe (rewind beyond the 2 kept positions) the first retyped grams get no retype error. Shortcut comment in code.
- Retype double count shortcut from S3.2 applies to grams too (S1.8).
- Trigram store size not measured (S3.11). Each flush now reads/writes up to 3x more `units` records.
- IDB merge path still not run in a real browser.

## S3.11 Trigram store size measured
- Script: `~/temp/-home-mirec-Documents-Praca-python-marathype-web/trigram-size/measure.ts`. Counts distinct reference trigrams that pass `GRAM_CHARS` (keys use expected chars, so typos add no keys). Record size via `node:v8` `serialize` (Chrome's structured clone format), before LevelDB/snappy compression.
- One `UnitRecord`: 295 B (1 attempt, sparse histogram) to 413 B (heavy use, all buckets filled). JSON 299 to 509 B.
- Alice: 142k chars, 5585 trigrams, about 1.6 to 2.3 MB. Top 5000 cover 99.6% of occurrences; 1523 seen once.
- Pride and Prejudice: 707k chars, 7238 trigrams, about 2.1 to 3.0 MB. Top 5000 cover 99.6%; 1542 seen once.
- 1984: 585k chars, 9215 trigrams, about 2.7 to 3.8 MB. Top 5000 cover 98.7%; 2212 seen once.
- All 3 books: 11690 trigrams, about 3.4 to 4.8 MB. Growth across books is sublinear.
- Result: the 2 MB threshold is exceeded by a single book. Cap at 5000 drops only about 0.4 to 1.3% of occurrences, mostly seen-once grams.
- Not measured: real on-disk size after browser compression; raw chunk size of a whole book for comparison; flush time with up to 3x more `units` reads.
- Decision (user): keep all trigrams, no cap. A cap would need a prune pass, and a pruned trigram comes back on its next occurrence.
