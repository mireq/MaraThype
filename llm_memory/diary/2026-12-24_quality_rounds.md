# 2026-12-24 B9.5–B9.7 quality rounds

## Round 1: cleaner output vs published books

### Method
- Cleaned the 8 source EPUBs in `fixtures/staging/epub/finished/` with `scripts/cleaner-cli.ts` and their overrides into `~/temp/-home-mirec-Documents-Praca-python-marathype-web/b9.5-rounds/cleaned-1/`.
- `b9.5-rounds/round.py <repo> <cleaned dir> <out dir>` diffs paragraphs against `public/books/<id>.html` and names each changed region: deleted, inserted, joined, split, punctuation or spacing, case, text edit. Output `round-1/summary.json` plus examples per book.
- "Regions per 100K" counts diff regions, not reviewer issues; it is a gap measure, not the B9.7 metric.

### Numbers
| Book | Cleaner chars | Published chars | Regions | Per 100K |
|---|---:|---:|---:|---:|
| Alice | 142125 | 141495 | 3 | 2.1 |
| Andersen | 297145 | 292365 | 20 | 6.8 |
| Anna Karenina | 1955933 | 1955872 | 1 | 0.1 |
| Anne of Green Gables | 555714 | 555648 | 1 | 0.2 |
| Around the World | 363857 | 363672 | 2 | 0.5 |
| Karamazov | 1923409 | 1923289 | 1 | 0.1 |
| Pride and Prejudice | 707593 | 707406 | 1 | 0.1 |
| 1984 | 584873 | 584447 | 48 | 8.2 |

Chapter counts match in all 8 books. Totals: punctuation or spacing 46, text edit 19, deleted 10, split 2.

### Kinds
- Title page at book start (title, `by <author>`, translator) deleted in 7 of 8 books (all but 1984). In the 166 staging outputs, 16+ books start with `by …` or `Translated …` lines. Cleaner keeps them by decision B2.4 (unmarked title pages left to agent review, user 2026-12-16).
- 1984: 46 `----` became `—`. The cleaner turns only `--` into `—`. In staging, `----` appears in 3 books and `---` in 3; `---` is also used for redacted names (`at the --- to follow`). Ambiguous, so agent review.
- 1984: two bracketed author notes (`[Newspeak was …]`) removed; `THE END` removed. Karamazov keeps its `THE END`; 26 staging books end with `THE END` or `FINIS`.
- Andersen: 17 inline plain-text footnotes (`*`, `[*]` and note text inside paragraphs) removed; 2 verse couplets split into lines (CSS-only verse, known B2.6 limit).
- Alice: 2 `[later editions continued as follows …]` editorial blocks removed.
- Around the World: dot leaders `.................` shortened to `..` in a timetable.

### Decisions (user, 2026-12-24)
- Title pages stay with agent review; no cleaner rule. Rely on the agent over static cleaner heuristics.
- Keep `THE END` / `FINIS`. Correction: 1984 kept its own `<h3>THE END</h3>` after the novel; the agent dropped only a second `<h2>THE END</h2>` after the appendix that closes the ebook. `scripts/review-prompt.md` now says to keep the book's own closing line and remove only a repeated one that closes the ebook file.

### Result
- No recurring kind justifies a new cleaner rule in round 1. The gap stays with agent review.
