# 2026-12-14 Confusion matrix (S3.4)

## Done
- `src/lib/stats.ts`: `StatsDelta.confusions: Map<expected + typed, ConfusionDelta>`; `ConfusionDelta` = expected, typed, count, decayedCount (decayed to batch end, same weight as units). New `ConfusionRecord` (+ `charCounterAtUpdate`) and `mergeConfusion` (same decay as `mergeUnit`).
- Counted: committed `OP.SUB` ops with a typed char, skipping retype of an erased position (same rule as the error count, S1.8).
- `src/lib/storage.ts`: `saveFlush` transaction now also covers `confusion` store (key [expected, typed], existing since schema v4, no migration); merges each pair after the global char counter is read.
- Test: one new test in `stats.test.ts` (pair from 'xas', merge with one half-life). stats 10/10, storage 8/8, recorder 2/2 pass; `tsc --noEmit` clean.

## Remains / warnings
- Substitutions fixed by backspace are not in the matrix: the final op is a match with `erased`, the wrong char lives only in the erased key. Shortcut comment in code. Most real typos are corrected, so the matrix sees only uncorrected ones. Upgrade: take the wrong char from keys with a SUB verdict that are later erased (verdict is provisional, engine may realign).
- Transposition and extra chars are not confusion pairs (spec: substitution only).
- IDB merge path not run in a real browser.
