# B9.8 Character review, 2026-12-23

## Scope

Ran the Python EPUB cleaner, parser and linter with existing overrides. The 33 corpus and 163 staging EPUBs share 17 byte-identical files. All 179 distinct files converted. Counts below cover 103,006,570 cleaned characters. The two sets overlap, so their totals must not be added. Two distinct files produced the same six-character output.

| Set | EPUBs | Symbol and mark errors | Letter warnings | Additional numeric hits |
|---|---:|---:|---:|---:|
| Original corpus | 33 | 0 | 11,071 | 6 |
| Staging | 163 | 113 | 295,674 | 15 |
| Combined, deduplicated | 179 | 113 | 295,920 | 15 |

The linter checks letters, symbols, punctuation, controls and marks. A second pass checked numbers and separators. It found seven distinct unmapped numbers. Ten EPUBs also triggered the separate leftover boilerplate rule.

## Proposed decisions

Keep the printed characters. The keys below are optional typing alternatives for review. Several symbols occur in just one book. Review those in context before adding a shared alternative. No changes were applied.

- Repair `EncyclopÃ¦dia` as `Encyclopædia` in Winnie-the-Pooh. The existing map accepts `ae` for `æ`. Avoid global substitutions for `Ã` and `¦`.
- Exclude the language links from the Švejk conversion. The ten Cyrillic occurrences form the single link label `беларуская` alongside other language links. Preserve the 39 redaction blocks.
- Check the attribution in `Let us dissemble.∺Adam` against the source edition. Do not silently substitute punctuation.
- Keep the crossed letters in `symph̸athy` and `new̸phew` in Ulysses. Check the mark after `Popovic` separately. The dotted circle in the table only makes the combining marks visible.
- Keep accents, including pronunciation marks in `Ĕ-rĕ-whŏn` and `Tzŭ`. Check the spelling of `bęte` in Krakatit before any local correction.
- Keep numeric typography. Check the two superscript footnote references in Franklin separately from the mixed numbers in Wealth of Nations.

## Coverage check

A second inspection counted whitespace-normalized HTML body text across source documents, excluding navigation elements, styles and scripts. These are diagnostic counts. They include front matter and do not measure exact text loss. Ten staging files retained less than half that length. Check these conversions before treating the inventory as final.

| Staged EPUB | Source body characters | Cleaned characters |
|---|---:|---:|
| bleak-house | 1,949,991 | 30 |
| hamlet | 181,507 | 6 |
| king-lear | 156,334 | 6 |
| meditations | 435,487 | 65 |
| two-years-before-the-mast | 929,569 | 459 |
| vanity-fair | 1,721,845 | 3,615 |
| napoleon-of-notting-hill | 326,779 | 1,758 |
| machine-stops | 225,918 | 1,251 |
| worst-journey-in-the-world | 1,361,637 | 8,477 |
| how-to-live-on-24-hours | 89,822 | 8,511 |

Hamlet and King Lear yielded only `FINIS.` and Bleak House only its title and author. Source-only symbols include `º` in coordinates in Two Years Before the Mast and standalone Greek marks in Meditations. Recheck after recovering the book text.

## Inventory

The last column shows one context from the most affected book. Book counts refer to distinct EPUBs. Each total counts occurrences, including repeats.

### Symbols, punctuation and combining marks

| Character | Proposed input or action | Total | EPUBs | Example |
|---|---|---:|---:|---|
| █ U+2588 | `#` | 39 | 1 | svejk · `i má skvrnitý █████ a také js` |
| ‡ U+2021 | `++` | 23 | 1 | works-of-poe · `the goat: “53‡‡†305))6*;4826` |
| † U+2020 | `+` | 18 | 4 | works-of-poe · `he goat: “53‡‡†305))6*;4826)4` |
| ´ U+00B4 | `'` | 13 | 4 | krakatit · `thos te fyén t´anchista eiskó` |
| · U+00B7 | `.` | 9 | 4 | interpretation-of-dreams · `e, and only 28·6 per cent. as` |
| ¶ U+00B6 | `P` | 3 | 1 | works-of-poe · `)4‡);806*;48†8¶60))85;1‡(;:‡*` |
| ◌̸ U+0338 | `/` | 2 | 1 | ulysses · `eavement symph̸athy I always` |
| ¦ U+00A6 | Repair encoding | 1 | 1 | winnie-the-pooh · `like EncyclopÃ¦dia and Rhodod` |
| © U+00A9 | `(c)` | 1 | 1 | reminiscences-of-a-stock-operator · `ork Copyright © 1923 by Georg` |
| ◌̓ U+0313 | `'` | 1 | 1 | interpretation-of-dreams · `me was Popovic̓, a suspicious` |
| • U+2022 | `*` | 1 | 1 | ulysses · `ayler. Where? • [ 18 ] Yes be` |
| ∺ U+223A | Review attribution | 1 | 1 | devils-dictionary · `us dissemble.∺Adam DISTANCE,` |
| ✠ U+2720 | `+` | 1 | 1 | ulysses · `race. William ✠. Ascot meetin` |

### Additional numeric findings

| Character | Proposed input or action | Total | EPUBs | Example |
|---|---|---:|---:|---|
| ¹ U+00B9 | `1` | 5 | 2 | wealth-of-nations · `Average 1 1 3¹/³ 1453 0 5 4` |
| ³ U+00B3 | `3` | 3 | 1 | wealth-of-nations · `verage 1 1 3¹/³ 1453 0 5 4 0` |
| ⅛ U+215B | `1/8` | 3 | 1 | reminiscences-of-a-stock-operator · `en Steel at 90⅛.” If you put` |
| ⅓ U+2153 | `1/3` | 1 | 1 | reminiscences-of-a-stock-operator · `hey give me 33⅓ per cent.” “I` |
| ⅜ U+215C | `3/8` | 1 | 1 | reminiscences-of-a-stock-operator · `wo hundred at ⅜ and two hundr` |
| ⅝ U+215D | `5/8` | 1 | 1 | reminiscences-of-a-stock-operator · `ey sold at 299⅝. Then a hundr` |
| ⅞ U+215E | `7/8` | 1 | 1 | reminiscences-of-a-stock-operator · `1903 and at 8⅞ in 1904. We c` |

### Letters for individual review

| Character | Proposed input or action | Total | EPUBs | Example |
|---|---|---:|---:|---|
| ſ U+017F | `s` | 11 | 1 | ulysses · `red into Engliſh by John Harr` |
| а U+0430 | Exclude link | 2 | 1 | svejk · `since 2026 беларускаяEnglishf` |
| Ã U+00C3 | Repair encoding | 1 | 1 | winnie-the-pooh · `like EncyclopÃ¦dia and Rhodo` |
| б U+0431 | Exclude link | 1 | 1 | svejk · `prosince 2026 беларускаяEngli` |
| е U+0435 | Exclude link | 1 | 1 | svejk · `rosince 2026 беларускаяEnglis` |
| к U+043A | Exclude link | 1 | 1 | svejk · `e 2026 беларускаяEnglishfranç` |
| л U+043B | Exclude link | 1 | 1 | svejk · `osince 2026 беларускаяEnglish` |
| р U+0440 | Exclude link | 1 | 1 | svejk · `ince 2026 беларускаяEnglishfr` |
| с U+0441 | Exclude link | 1 | 1 | svejk · `ce 2026 беларускаяEnglishfran` |
| у U+0443 | Exclude link | 1 | 1 | svejk · `nce 2026 беларускаяEnglishfra` |
| я U+044F | Exclude link | 1 | 1 | svejk · `2026 беларускаяEnglishfrançai` |

### Accented letters

| Character | Proposed input or action | Total | EPUBs | Example |
|---|---|---:|---:|---|
| í U+00ED | Preserve | 51,387 | 9 | svejk · `kniha V zázemí II. kniha Na` |
| á U+00E1 | Preserve | 49,714 | 14 | svejk · `dy dobrého vojáka Švejka za s` |
| ě U+011B | Preserve | 37,268 | 5 | svejk · `a Švejka za světové války Jar` |
| ž U+017E | Preserve | 26,434 | 5 | svejk · `u Veliká doba žádá velké lidi` |
| ř U+0159 | Preserve | 24,565 | 5 | svejk · `urnalisty, kteří by ho prosil` |
| é U+00E9 | Preserve | 22,010 | 87 | svejk · `Osudy dobrého vojáka Švej` |
| š U+0161 | Preserve | 20,841 | 5 | svejk · `ky Jaroslav Hašek Exportováno` |
| č U+010D | Preserve | 19,628 | 5 | svejk · `V. kniha Pokračování slavného` |
| ý U+00FD | Preserve | 15,890 | 6 | svejk · `I. kniha Slavný výprask IV. k` |
| ů U+016F | Preserve | 7,325 | 5 | svejk · `no z Wikizdrojů 23. prosince` |
| ó U+00F3 | Preserve | 3,656 | 9 | war-and-peace · `cess Mary Bolkónskaya.” Princ` |
| ú U+00FA | Preserve | 2,571 | 7 | war-and-peace · `de-camp of Kutúzov’s and will` |
| Š U+0160 | Preserve | 2,343 | 6 | svejk · `obrého vojáka Švejka za světo` |
| è U+00E8 | Preserve | 2,120 | 47 | count-of-monte-cristo · `andre Dumas [père] VOLUME ONE` |
| ť U+0165 | Preserve | 1,380 | 5 | svejk · `bilem může nešťastně skončit.` |
| ď U+010F | Preserve | 1,334 | 5 | svejk · `ej. Já tedy teď jdu do hospod` |
| ň U+0148 | Preserve | 1,049 | 5 | svejk · `dělá kazatele ňáký církve. Dn` |
| É U+00C9 | Preserve | 804 | 13 | germinal · `GERMINAL BY ÉMILE ZOLA Tran` |
| ñ U+00F1 | Preserve | 765 | 8 | don-quixote · `igo married Doña Leonor de Co` |
| ï U+00EF | Preserve | 499 | 26 | crime-and-punishment · `n the Svidrigaïlovs’ house, w` |
| Č U+010C | Preserve | 455 | 5 | svejk · `všech občanů Českého královs` |
| ü U+00FC | Preserve | 446 | 24 | svejk · `inanda, paní Müllerová?“ otáz` |
| ê U+00EA | Preserve | 389 | 44 | demons · `nd emotional tête-à-tête with` |
| â U+00E2 | Preserve | 379 | 35 | count-of-monte-cristo · `ounding the Château d’If, got` |
| Á U+00C1 | Preserve | 337 | 7 | my-antonia · `MY ÁNTONIA By Will` |
| ë U+00EB | Preserve | 295 | 19 | war-and-peace · `mpress Márya Fëdorovna. With` |
| à U+00E0 | Preserve | 294 | 43 | les-miserables · `action of voilà Jean, “here’s` |
| Ž U+017D | Preserve | 268 | 5 | svejk · `se domluvíme? Že je to pravda` |
| ŭ U+016D | Preserve | 231 | 1 | art-of-war · `Sun Tzŭ on The Art of` |
| ö U+00F6 | Preserve | 219 | 29 | svejk · `Švejk „ein blöder Kerl“, kde` |
| ç U+00E7 | Preserve | 189 | 31 | call-of-the-wild · `nt called François. Perrault` |
| ô U+00F4 | Preserve | 173 | 38 | count-of-monte-cristo · `the Place Vendôme. The only d` |
| ä U+00E4 | Preserve | 164 | 20 | svejk · `rál Windischgrätz a vojenští` |
| Ř U+0158 | Preserve | 149 | 5 | svejk · `Bulharskem a Řeckem. Chtěli,` |
| î U+00EE | Preserve | 81 | 16 | les-miserables · `mp, order of Cîteaux, diocese` |
| Ú U+00DA | Preserve | 63 | 6 | svejk · `ně zdravým?“ „Úplně zdravým,` |
| Ó U+00D3 | Preserve | 31 | 5 | krakatit · `i povážlivě. „Ó bože, ó bože,` |
| ù U+00F9 | Preserve | 27 | 6 | les-miserables · `verse— Mais où sont les neig` |
| ā U+0101 | Preserve | 21 | 1 | ulysses · `the path of prālāyā or return` |
| À U+00C0 | Preserve | 17 | 7 | les-miserables · `de la brique. À tout venant l` |
| û U+00FB | Preserve | 16 | 6 | les-miserables · `rds Charles Brûlart de Genlis` |
| Ç U+00C7 | Preserve | 8 | 5 | anna-karenina · `ple nowadays. Ça se fait. So` |
| Í U+00CD | Preserve | 8 | 2 | tovarna-na-absolutno · `špinavý.“ SVĚTÍCÍ BISKUP Asi` |
| Ö U+00D6 | Preserve | 7 | 2 | svejk · `byl tam verš: Österreich, du` |
| Ď U+010E | Preserve | 7 | 4 | povidky-malostranske · `a hvízdnul: „Ďjó, moře! — Pr` |
| È U+00C8 | Preserve | 6 | 2 | les-miserables · `TER IV—THOLOMYÈS IS SO MERRY` |
| Ü U+00DC | Preserve | 6 | 3 | interpretation-of-dreams · `PSYCHIATRY, ZÜRICH “Flectere` |
| ū U+016B | Preserve | 6 | 1 | kim · `l of heathen būts. Thou also` |
| Ñ U+00D1 | Preserve | 4 | 1 | don-quixote · `VAL OF CLAVILEÑO AND THE END` |
| Ý U+00DD | Preserve | 4 | 1 | tovarna-na-absolutno · `pravdu.“ BOŽSKÝ SKLEP Prezide` |
| ò U+00F2 | Preserve | 4 | 2 | middlemarch · `i fa gentil ciò ch’ella mira:` |
| Ě U+011A | Preserve | 4 | 1 | tovarna-na-absolutno · `ě špinavý.“ SVĚTÍCÍ BISKUP As` |
| Â U+00C2 | Preserve | 1 | 1 | interpretation-of-dreams · `Facultés de l’Âme, 1865), rep` |
| õ U+00F5 | Preserve | 1 | 1 | works-of-poe · `’huy dans la cõnoissance des` |
| Ĕ U+0114 | Preserve | 1 | 1 | erewhon · `l short—thus, Ĕ-rĕ-whŏn. PREF` |
| ĕ U+0115 | Preserve | 1 | 1 | erewhon · `hort—thus, Ĕ-rĕ-whŏn. PREFACE` |
| ę U+0119 | Preserve | 1 | 1 | krakatit · `i? Ah, c’est bęte! Když jsi v` |
| ń U+0144 | Preserve | 1 | 1 | tovarna-na-absolutno · `erozhodná. Usiński uvádí podo` |
| ŏ U+014F | Preserve | 1 | 1 | erewhon · `—thus, Ĕ-rĕ-whŏn. PREFACE TO` |

Approval, corrections and a fresh validation run remain open.

## Rescan after contents recovery

The Python and TypeScript cleaners now reject a contents pass that skips more readable text than it keeps. They retry nested navigation links before falling back to headings and spine files. Eight books needed nested links. Both plays linked only to FINIS and the license.

All 179 unique EPUBs converted again. Cleaned text grew from 103,006,570 to 110,047,617 characters. Only these ten text hashes changed.

| Staged EPUB | Before | After (Python) |
|---|---:|---:|
| bleak-house | 30 | 1,929,400 |
| hamlet | 6 | 162,590 |
| king-lear | 6 | 137,405 |
| meditations | 65 | 364,394 |
| two-years-before-the-mast | 459 | 901,526 |
| vanity-fair | 3,615 | 1,700,385 |
| napoleon-of-notting-hill | 1,758 | 304,960 |
| machine-stops | 1,251 | 206,535 |
| worst-journey-in-the-world | 8,477 | 1,287,587 |
| how-to-live-on-24-hours | 8,511 | 70,443 |

Checked 30 paragraph prefixes per EPUB against source HTML near 10%, 50% and 90% of the long paragraphs. 294 of 300 matched. The remaining six involved notes or a note reference. This was a spot check. The machine-stops file contains the collection The Eternal Moment and Other Stories.

Nine of ten TypeScript text hashes matched Python. The Worst Journey in the World has 525 extra lines in TypeScript. All match source list items. Python does not collect leaf li elements. The Python scan excludes those lines. The plays retain editorial notes. Leftover boilerplate now affects 13 EPUBs. No book overrides or typing alternatives changed.

15 Python tests and 35 TypeScript tests passed. Type checking passed. Regression cases cover nested contents and end-only navigation in both cleaners.

### Revised character counts

These figures supersede the first scan. 93 distinct characters remain. The Python linter found 214 symbol and mark occurrences across 15 characters and 296,412 letter occurrences across 71 characters. The separate number pass still found 15 occurrences across seven characters.

| Character | Proposed input | Count | Example |
|---|---|---:|---|
| ᾽ U+1FBD | `'` | 2 | Meditations · `τῆς ᾽ Ασίας` |
| ᾿ U+1FBF | `'` | 1 | Meditations · `Μάρκου ᾿Αντωνίνου` |
| º U+00BA | `o` | 6 | Two Years Before the Mast · `25º W.` |

Use the same input as the degree sign for the ordinal indicator in coordinates. Keep the acute accent alternative as an apostrophe, matching the prime in coordinates such as `87° 32´`.

Updated totals for previously listed characters follow. Other counts and proposals remain unchanged.

| Character | Occurrences | EPUBs |
|---|---:|---:|
| ù | 45 | 7 |
| é | 22,085 | 94 |
| ç | 191 | 33 |
| á | 49,724 | 15 |
| à | 296 | 45 |
| â | 382 | 38 |
| ë | 296 | 20 |
| ï | 504 | 27 |
| ô | 498 | 41 |
| ê | 390 | 45 |
| ü | 456 | 28 |
| í | 51,389 | 10 |
| ó | 3,660 | 10 |
| ´ | 111 | 4 |
| ñ | 793 | 10 |

## Approved alternatives and validation

The user approved 22 optional keyboard alternatives. Added them to the shared typing map. The original book characters remain intact. Both linters and the review app now report unmapped Unicode numbers as symbol errors.

- Use an apostrophe for ´, ᾽, ᾿ and U+0313. Use a slash for U+0338.
- Accept a period for ·, + for † and ✠, ++ for ‡, P for ¶, # for █, * for • and (c) for ©.
- Accept s for ſ, o for º, 1 for ¹, 3 for ³ and ASCII fractions for ⅛, ⅜, ⅝, ⅞ and ⅓.

All 179 EPUBs converted again with identical text hashes. Unmapped symbol and mark occurrences fell from 214 to two. All 15 numeric occurrences have mappings. There are 296,395 letter warnings across 69 characters. Keep ordinary accents. Boilerplate remains in 13 books.

The two remaining symbol errors need local review. Winnie-the-Pooh has ¦ in EncyclopÃ¦dia. The Devil's Dictionary has ∺ before Adam. Language links in Švejk also remain. No local corrections applied.

44 TypeScript engine and lint tests and 16 Python cleaner tests passed. Type checking passed. A review app check reported only ⅔ in a sample containing ASCII digits, approved numbers, a dagger and ⅔.

## Local correction review

None of the cases appear in the five published books. All of them are in staging EPUBs under `fixtures/staging/epub/`. Scratch output is in `~/temp/<project>/b98-review/`.

- Švejk: added `overrides/svejk.json` with skip `.interwiki-extra` and `h6`. The source hides the language links with `display:none`. The only `h6` is the Wikisource export date. Output dropped 75 characters, with 0 errors and 39 chapters as before.
- Winnie-the-Pooh: the source has the mojibake `EncyclopÃ¦dia`. It needs a text edit to `Encyclopædia` in agent review. Overrides only skip markup.
- The Devil's Dictionary: the source has `Let us dissemble.∺Adam` inside `<pre>`. The character is likely a broken attribution dash. Not checked against a printed edition. It needs a text edit in agent review.
- Ulysses: the boilerplate hit `Murtagh Gutenberg` is a character name in the book. It is a false positive, so keep it.
- Franklin: the boilerplate hits are in the PG editor's Introduction and Production Notes front matter. Keeping or dropping that front matter is a user decision.
- Krakatit `bęte`: still in the output. It is likely a typo for `bête`. Not checked against a printed edition.

## Corrections applied

- Overrides now accept `replace: [{find, replace}]`. Both command line cleaners apply it to the cleaned book HTML, and each `find` must match exactly once. The review prompt tells agents to keep source spelling, so they cannot make these fixes. Files changed: `python/cleaner_cli.py` (`replace_once`), `scripts/cleaner-cli.ts` and `CLEANING.md`. `corpus-golden.ts` does not apply `replace`, but no corpus book uses it.
- New overrides: `winnie-the-pooh.json` (`Encyclopædia`), `devils-dictionary.json` (`Let us dissemble.` with `Adam` as its own attribution paragraph, matching the book's other attributions) and `krakatit.json` (`c’est bête`).
- The boilerplate lint rule now matches `Project Gutenberg|Gutenberg(?:-tm|™| Literary| EBook)` instead of bare `Gutenberg`, in both `python/lint.py` and `src/book/lint.ts`. This clears the Ulysses false positive (`Murtagh Gutenberg`). Two tests in `refine_test.py` now use `Project Gutenberg` as their trigger.
- Results with the Python cleaner: Winnie-the-Pooh, The Devil's Dictionary, Švejk, Ulysses and Krakatit have 0 errors. Franklin still has 2 errors, from its PG editor Introduction and Production Notes. The review prompt already removes distributor and transcriber notes.
- The TypeScript cleaner keeps the Wikisource credits page in Švejk and Krakatit, which adds `↑` and boilerplate errors. The Python cleaner drops it. This divergence existed before the change and is not fixed.
- Checks: Python cleaner, refine and review app tests pass (36). TypeScript lint and cleaner tests pass (42). Golden tests pass (34). `npx tsc --noEmit` is clean.

## Wikisource about page

- Both cleaners kept the Wikisource export page `about.xhtml` (`<title>MediaWiki:Wsexport_about</title>`), which holds the license, the contributor list and `↑` back-links. Python showed no errors only because it skips leaf `li` elements, so the contributor list never reached its output.
- Fix: both cleaners now drop spine files with that title (`src/book/cleaner.ts`, `python/cleaner.py`). A new TypeScript test covers it.
- All 5 Wikisource staging books (babicka, krakatit, povidky-malostranske, svejk, tovarna-na-absolutno) now have 0 lint errors in both cleaners.
- Checks: TypeScript cleaner tests pass (36). Python cleaner tests pass (19). Golden tests pass (34). `npx tsc --noEmit` is clean.
- Remaining divergence: TypeScript output is 70 to 1,286 characters longer on these books. It types in-text contents lists (`li` chapter names, for example Švejk part openers), and Python drops them. This is the same leaf `li` difference noted for The Worst Journey in the World, where the list items are real content. Not fixed: a rule must tell contents lists from content lists.

## List parity

- The Python cleaner now reads leaf `li`, `dd`, `dt` and `blockquote` blocks, the same set as TypeScript. Its wrapper check also counts `dl` and `li`, matching TypeScript.
- Both cleaners skip a list item whose whole text is one link inside the book: a relative `href` with no URL scheme. These are in-text contents entries, such as the Wikisource part openers in Švejk. Items with other text around the link, and external links, stay. The functions are `contents_entry` in `python/cleaner.py` and `isContentsEntry` in `src/book/cleaner.ts`.
- Results: all 162 staging EPUBs now have the same text length in both cleaners (script: `~/temp/<project>/b98-review/parity.sh`). Before, the 5 Wikisource books differed by 70 to 1,286 characters, and Worst Journey differed by 525 list lines. Python output for Worst Journey grew from 1,287,587 to 1,301,561 characters because it now keeps the real list items.
- Five books still differ in HTML, by emphasis markup only, with identical text: elements-of-style, great-gatsby, interpretation-of-dreams, murder-of-roger-ackroyd and propaganda. Example: TypeScript keeps `<em>` around a blockquote's text or book titles, and Python drops it. Not fixed.
- Checks: Python cleaner tests (20) pass, including a new parity case for lists. TypeScript cleaner tests pass (36). Refine and review app tests pass (17). Golden tests pass (34). `npx tsc --noEmit` is clean.
