# 2026-12-24 B9.4 probe: page and OCR damage

## Done
- Script `~/temp/-home-mirec-Documents-Praca-python-marathype-web/b9.4-damage/scan.ts <repo>` scans the 8 prebuilt books (demo skipped) for: page-number paragraphs, `[Pg N]` markers, `word- word` hyphens, digits inside words, all-caps lines, and paragraphs that end without punctuation and are followed by a lowercase start.

## State
- No page numbers, page markers or digits inside words in any of the 8 books.
- Real damage: Karamazov has 17 `word- word` hyphens (`arm- chair`, `To- morrow`, `cross- roads`). The source EPUB already has them, so the cleaner did not cause them. Anna Karenina's single hit `hind- and fore-legs` is correct.
- False positives: all-caps hits are headings and in-text signs (1984 slogans, Verne poster). Split-paragraph hits are verse or lists (Alice mouse tail, 1984 memo lines, Anne quoted verse).
- Unchecked: Karamazov `comes back, ¦ suddenly echoed` split was not found in the source by a plain-text grep.

## Staging scan
- `scan.ts <repo> <epub dir>` cleans each EPUB (no overrides) and scans it. Run on 166 staging EPUBs; output `staging.txt` (before) and `staging-after.txt`.
- `word- word` hyphens in 22 books. Real damage in Karamazov (17), Hunger (28), Canterbury Tales (18), Devil's Dictionary, Wealth of Nations, Iliad, Leaves of Grass. All other hits are suspended compounds before `and`/`or` (`fore- and main-sails`).
- Page-number paragraphs: all false positives (Roman chapter numbers, colophon years, Leaves of Grass section numbers, Devil's Dictionary letter heads, War and Peace number puzzle), except a stray `v` from a figure div in Huckleberry Finn.
- Digits in words: Connecticut Yankee `f8r`, `compete9t` are Twain's deliberate newspaper typos, keep. Canterbury `wis1y` is a source typo.
- Pilgrim's Progress: 405 `{N}` transcriber section numbers (its transcriber note says they are arbitrary). Not fixed: overrides `replace` needs unique matches, and it is one book.

## Changes
- Cleaner rule in both cleaners (`src/book/cleaner.ts` text normalize, `python/cleaner.py` `add`): letter, `-`, whitespace, lowercase letter becomes `letter-letter`, except before `and|or|nor`; never inside `<pre>`. Tests: `joins line-break hyphens except before a suspended compound` (TS), `test_line_break_hyphens` (Python parity).
- Golden updated: `golden/iliad-pope.json` (`sea-nymphs`), `golden/wealth-of-nations.json` (`one-fourth`).
- Karamazov published book: same rule applied to `public/books/...karamazov.html` and its `fixtures/books/finished` copy, 17 joins, remap written to `public/books/fyodor-dostoyevsky-the-brothers-karamazov.remaps.json`. Script `b9.4-damage/fix_book.py <repo> <id>`.
- New overrides: `canterbury-tales.json` (`traditions—for`, the source used `- ` as a dash there; `So wisly`), `huckleberry-finn.json` (drop stray `<p>v</p>`), `leaves-of-grass.json` (`foot-steps`, inside `<pre>` so the rule skips it).
- Checks: TS cleaner tests 37 pass, Python cleaner tests 21 pass, golden 34 pass, `npx tsc --noEmit` clean, parity 166/166 same textHash.

## Remaining
- Pilgrim's Progress `{N}` markers: user chose agent review (2026-12-24). `scripts/review-prompt.md` now lists "section or line numbers a transcriber or editor added (for example `{12}` or `[Pg 12]`)" among removals. Refine and review app tests pass (17). Unchecked: no agent run on Pilgrim's Progress yet.
- The rule cannot tell a line-break hyphen from `- ` used as a dash (Canterbury case); such cases need overrides or agent review.
- Hyphen split across inline elements (`arm-</em> chair`) is not joined.
- `write_remap` writes the remap file with mode 0600 (tempfile default); check the deploy can read it.