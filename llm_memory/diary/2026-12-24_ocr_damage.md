# 2026-12-24 B9.4 probe: page and OCR damage

## Done
- Script `~/temp/-home-mirec-Documents-Praca-python-marathype-web/b9.4-damage/scan.ts <repo>` scans the 8 prebuilt books (demo skipped) for: page-number paragraphs, `[Pg N]` markers, `word- word` hyphens, digits inside words, all-caps lines, and paragraphs that end without punctuation and are followed by a lowercase start.

## State
- No page numbers, page markers or digits inside words in any of the 8 books.
- Real damage: Karamazov has 17 `word- word` hyphens (`arm- chair`, `To- morrow`, `cross- roads`). The source EPUB already has them, so the cleaner did not cause them. Anna Karenina's single hit `hind- and fore-legs` is correct.
- False positives: all-caps hits are headings and in-text signs (1984 slogans, Verne poster). Split-paragraph hits are verse or lists (Alice mouse tail, 1984 memo lines, Anne quoted verse).
- Unchecked: Karamazov `comes back, ¦ suddenly echoed` split was not found in the source by a plain-text grep.

## Remaining
- User decision: fix source hyphen damage (override `replace` or agent review rule) or keep source as is.
- Not run: staging EPUBs and PDF uploads, where page damage is more likely.
