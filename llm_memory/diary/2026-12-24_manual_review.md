# 2026-12-24 B3.5 manual review pack

## Done
- Script `~/temp/-home-mirec-Documents-Praca-python-marathype-web/b3.5-review/samples.ts <repo> <outDir>`: parses each `public/books/*.html` with `parseBook` (demo skipped), writes `<outDir>/<id>.md` with chapter list (title, chars, metadata-title flag) and 3 samples of 2000 chars.
- Samples: one per third of the book, start snapped to a paragraph start, seeded by book id (rerun gives the same samples).
- Output in `b3.5-review/out/`, 8 books.

## State
- Karamazov 1923306 chars / 96 chapters; 1984 584447 / 24; Anna Karenina 1955872 / 239; Andersen 292365 / 20; Pride and Prejudice 707406 / 62; Around the World 363672 / 37; Anne of Green Gables 555648 / 38; Alice 141495 / 12.
- Spots flagged for the user: Anna Karenina chapter 44 only 1361 chars; P&P chapter 1 is a 25062-char editor preface, and title casing differs (`Chapter I.` vs `CHAPTER II.`); split chapters `(2/2)` in 1984 (ch 18) and Andersen (ch 5, 8) carry metadata titles; Karamazov chapter 1 title joins part, book and chapter.

## Result
- User reviewed the pack: passed (2026-12-24). The flagged spots need no change. B3.5 ticked.
