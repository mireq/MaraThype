# Chapter titles and splits

The reader inserts a muted heading after collecting the typed text nodes for the first paragraph. Existing body titles and section dividers keep their original typing behavior. The format has no title origin flag. The reader checks complete lines and the cleaner's joined and numbered chapter labels. A coincidental full-line match can suppress a metadata heading.

Checked the 98 prebuilt chapters for title matches. Three chapter labels combine part and chapter names. Two use split numbering. Chrome showed the second fragment's label at 800 × 640 and 390 × 844. Typing began with the first prose word.

The browser check initially sampled the resumed position before font layout settled. A repeat run also reopened the previously selected chapter. The check now waits for fonts and a frame and opens the merged heading fixture by URL. Two consecutive runs passed, along with TypeScript and git diff --check. Firefox and Safari were not checked.

## Explicit title source and larger chapters

The user rejected title matching. Both cleaners now mark navigation-only titles and continuation fragments with data-title-source="metadata". A merged label qualifies only if every component comes from metadata. Both review tools preserve the marker. The reader no longer infers title origin. Unmarked legacy sections get no separate heading.

Raised the split target and lint threshold from 60,000 to 600,000 characters. Updated seven affected golden files without text hash changes. Kept all 24 chapters of the existing ignored public/books/1984.html and marked its second fragment to preserve progress. Cleaning again produces different chapter boundaries.

56 Node tests, four Python parity checks, seven targeted golden checks, TypeScript, git diff --check and the Chrome reader check passed. The browser check uses an explicit label that also appears in the body.

The user set the final chapter split and lint threshold to 500,000 characters. Both cleaners, lint rules, documentation and tests now use that value. All 41 cleaner and lint tests, seven affected corpus checks, Python long chapter parity, TypeScript and git diff --check passed. No further golden changes were needed.

The user restored the 60,000-character threshold. All seven golden files match the original snapshots. The same 49 tests, TypeScript and git diff --check passed. Explicit title markers remain.
