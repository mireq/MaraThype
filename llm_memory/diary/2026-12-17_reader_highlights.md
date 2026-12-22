# Reader highlights

U3.4 keeps one registered Highlight each for correct, errors and skipped. Pending text keeps the reader color. Each render clears and rebuilds ranges over the existing text runs. U3.5 and U3.6 cover incremental work.

The new identity check failed on the old renderer. Chrome reader tests, TypeScript and git diff --check passed after the change. Firefox and Safari unchecked.

## U3.5 and U3.6

The engine view now exposes its commit anchor. Paragraphs retain ranges across renders and window shifts. Equal colors share one range across inline markup. The reader compares the previous and current alignment from the earlier anchor and updates only changed ranges. Rewinds can shorten committed runs. Removing a paragraph unregisters its ranges.

Chrome reader tests passed with checks for range identity, word deletion, inline formatting and window eviction. A separate Chrome comparison matched all 47,600 character states across 350 edits, including resync and rewinds. All 34 engine tests, TypeScript and git diff --check passed. Firefox and Safari unchecked.
