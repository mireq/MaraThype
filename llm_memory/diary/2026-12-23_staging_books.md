# Published books moved to staging

User plans to review every book manually. Only the demo stays published.

## Done
- Moved `public/books/{alice-in-wonderland,pride-and-prejudice,1984}.{html,jpg,json}` to `~/temp/-home-mirec-Documents-Praca-python-marathype-web/removed-books-2026-12-23/` (not deleted; `public/books` is gitignored). `public/books/` now holds only `pride-and-prejudice-demo.html`.
- `src/book/catalog.json`: only the demo entry left.
- `defaultBookId` in `src/book/books.ts` is now `pride-and-prejudice-demo` (settings link and stats page fall back to it).
- `scripts/a11y.check.ts` and `scripts/pagination.check.ts` use the demo. `public/llms.txt` links the demo chapter 1. `BOOK_CANDIDATES.md` lost the three "in app" marks.
- Staging (`fixtures/staging/`, gitignored): added alice, pride and 1984 to `wanted.tsv`; copied their source EPUBs from `fixtures/books/<id>/book.epub` to `epub/<id>.epub`; appended sha256 and the original fetch date 2026-12-10 to `fetched.tsv`.
- `build.py` got a `local` table for books without a download source (1984: source site `local`, url and epub null, so `fetch.sh` skips it). Rebuilt `books.json` from `candidates/pg_catalog.csv` and `candidates/books.json`: 166 books, diff shows only the three new entries. Backup of the old file: `removed-books-2026-12-23/staging-books.before.json`.
- Checks: `books.test.ts` 5 pass, `tsc --noEmit` clean.

## Warnings
- `src/reader.browser-check.ts` (alice: 12 chapters, `<hr>`, `<em>`) and `scripts/reader.bench.ts` (needs a long pride chapter from `public/books`) still need the removed books. Not changed; they fail until a real book is published again.
- 1984 is US public domain only from 2045; it must stay hidden in the US (B7.5, not built yet).

## Cleaner GUI list
- No remove button: the review app lists `fixtures/books/<id>` folders with `book.html` and `chapters/`. Moved `fixtures/books/alice-in-wonderland` and the work folder of the published `lewis-carroll-alices-adventures-in-wonderland` to `removed-books-2026-12-23/` on user request. The published book stays in `public/books/` and `catalog.json`.

## 1984 cover
- User published 1984 as `george-orwell-nineteen-eighty-four`; its cover was the calibre placeholder from the EPUB.
- Replaced with the 1949 first-edition jacket by Michael Kennard from Wikimedia Commons (`File:1984_first_edition_cover.jpg`, `PD-textlogo` plus `Trademarked`), 220x327, 27 KB, not enlarged. Copied to `public/books/george-orwell-nineteen-eighty-four.jpg` and the work folder `fixtures/books/george-orwell-nineteen-eighty-four/`, so a re-publish keeps it.
- Downloads and the old placeholder: `~/temp/-home-mirec-Documents-Praca-python-marathype-web/cover-1984/`.
- Rejected: Penguin-style cover by Sally Wilson (CC BY-SA 2.0, needs attribution and share-alike), Soviet 1984 edition.
- Unchecked: PD-textlogo is a US threshold-of-originality call; the EU threshold can be lower. No credits page exists yet (B7.3).

## 1984 source
- gutenberg.org lacks 1984 (US copyright). Project Gutenberg Australia has ebook 0100021 with an EPUB (linked from `plusfifty-n-z.html`, not from the book page).
- Downloaded EPUB is byte-identical to the staging copy (sha256 `c150c5b1…`), so the old file came from PGA. `fetched.tsv` date set to 2026-12-23.
- `build.py`: the `local` table became `gutenberg_au` (ebook number, EPUB file name); source site `gutenberg-au` with page and EPUB URLs, so `fetch.sh` can refetch it. Rebuild diff: only the 1984 source changed; `freeFrom` EU 2021, US 2045.
- `fixtures/books/animal-farm` (also reviewed, not published, not in staging) left as is.
- `dist/books` still holds the old build.
