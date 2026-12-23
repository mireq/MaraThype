# Book cleaning

Run the shared cleaner locally with Node:

```sh
node scripts/cleaner-cli.ts path/to/book.epub [--override overrides/book.json] --out path/to/output
```

The Python version writes the same book and report:

```sh
./venv/bin/python -m pip install lxml cssselect regex PyICU pillow
./venv/bin/python python/cleaner_cli.py path/to/book.epub [--override overrides/book.json] --out path/to/output
./venv/bin/python -m unittest discover -s python -p '*_test.py'
```

An override file holds book-specific fixes as `{"skip": ["<CSS selector>", ...], "chapters": "<mode>", "replace": [{"find": "<book HTML>", "replace": "<book HTML>"}, ...]}`, all optional. Matching blocks and inline elements are dropped. `replace` corrects source errors that agent review must keep, such as mojibake or typos; each `find` must match the cleaned book HTML exactly once, and the command line cleaners apply it after cleaning. `chapters` forces how the book splits: `toc` (top-level contents entries), `nested` (contents entries at every depth), `headings` or `files`. The review app compares all modes for a book and can ask the agent which one fits. Keep one file per book in `overrides/` and never put book-specific rules into the shared cleaner.

The shared cleaner serves user uploads, so it keeps few rules and relies on explicit markup. Prebuilt books get the agent review below on top of it; fix their remaining source-specific problems there or with an override, not with new cleaner guesses.

Chapters come from the top-level entries of the table of contents: the EPUB 3 nav, or the EPUB 2 NCX. A chapter starts at the first text block that is, holds, or follows the entry's target. Its title is that block's text when the block is a heading, otherwise the entry label. Entries that yield no text (such as `Contents`) make no chapter. A chapter under 500 characters, such as a title page or a part title, merges into the next one and both titles are joined. Text before the first entry is dropped. A chapter over 60,000 characters becomes near-equal parts titled `Title (1/2)`, `Title (2/2)`: each cut goes to a scene break within a quarter part of the ideal point, else to the nearest paragraph end, and never inside a stanza. A scene break used as a cut is dropped.

Top-level entries can be parts or acts that hold the real chapters one level down. When they yield no text, or a chapter over 60,000 characters, the cleaner also tries the entries at every depth and keeps them if they give more chapters.

Without at least two usable table of contents entries, chapters start at body headings such as `Chapter I`, `Part One`, `Prologue`, `Preface`, `Appendix`, or a Roman or Arabic numeral alone or followed by `. Title`. A heading-only chapter, such as a part title, merges into the next chapter. Text before the first such heading is dropped, and so is text after a `Contents`, `List of Illustrations`, `Footnotes` or `Transcriber’s Notes` block until the next chapter heading. Without any such heading, each spine file becomes a chapter. The shared cleaner holds no book-specific rules. The cleaner rejects DRM-protected EPUBs.

Notes and publisher pages are never typed: EPUB footnotes and endnotes, Gutenberg `.footnote` blocks and links pointing into them, and sections with the `epub:type` titlepage, halftitlepage, imprint, colophon, copyright-page, toc, loi or landmarks. `<hr>` and rows of three or more `*` become `<hr>` elements. `<pre>` text keeps every source line break as a typed newline.

## Cleaned HTML

Both EPUB cleaners build chapters from semantic blocks. They normalize inline text, keep nested emphasis together and split long chapters between blocks. They collect the original markup for AI review in the same pass. The reader and lint tools derive text and offsets from the finished HTML.

The CLI writes a UTF-8 `.html` fragment. The browser stores the same fragment with a title for the library. Existing JSON books and uploads still load.

```html
<article lang="en" data-title="Example" data-author="Writer">
<section aria-label="Chapter I">
<h2>Chapter I</h2>
<p>He said <em>wait</em>.</p>
<hr>
<blockquote>Come home.</blockquote>
<p class="verse">First line</p>
<p class="verse stanza-end">Last line</p>
</section>
</article>
```

- Use exactly the wrapper tags, attributes and order shown. Use one section per chapter. The label is for navigation. Only text inside blocks is typed. Add `data-title-source="metadata"` after `aria-label` when the title comes only from navigation or labels a continuation. The reader displays the marked label above the body. An unmarked section adds no heading.
- Put one complete block per line, without indentation or blank lines. Blocks are `p`, `h1` through `h6`, and `blockquote` for one quoted paragraph. Verse uses the two paragraph classes shown. Mark the final line of every stanza, including a one-line stanza.
- Inline markup allows only balanced `em` and `strong`. Escape literal ampersands and angle brackets with `&amp;`, `&lt;`, `&gt;` and attribute quotes with `&quot;`. Attribute line breaks use `&#10;` or `&#13;`. The parser rejects unsupported markup before rendering.
- A single `<hr>` may follow a text block. It adds no typed characters. Join all text blocks, including across chapters, with exactly one LF between them. There is no trailing LF in the typing reference.
- Progress uses SHA-256 hex of the UTF-8 typing reference. Chapter ranges use global UTF-16 offsets with an exclusive end. The reader maps visible text nodes to these offsets. Changes to markup alone preserve the hash.

The adjacent `.report.json` is the lint report from `src/book/lint.ts`: `errors`, `warnings` (each a rule, a count and up to 3 contexts), a character `histogram` and chapter sizes. Errors: broken model invariants (`textHash` is not the SHA-256 of the text; chapters do not cover the text in order, one "\n" apart, each starting after a newline), astral characters, empty paragraphs, double spaces, spaces next to a newline or at the text edges, leftover `Gutenberg`, `*** START`, `*** END`, `eBook` or `http`, and unmapped non-letter characters. Warnings: markup-like characters, number-only paragraphs, all-caps runs of 4+ words, a hyphen before a space, straight quotes in a book with curly ones, paragraphs over 5,000 or under 3 characters, chapters under 500 or over 60,000 characters, and unmapped letters. The CLI writes the book and report and exits with code 2 when there are errors. Preserve accented letters; typing settings will control accent matching. Review unmapped non-text characters before publishing; do not silently remove them.

## Golden tests

```sh
npm run golden                      # compare
npm run golden -- --update-golden   # accept the current output
```

`scripts/corpus-golden.ts` cleans every EPUB in `$EPUB_CORPUS` or `fixtures/corpus/` (applying `overrides/<book>.json` when present) and compares a snapshot with `golden/<book>.json`: metadata, `textHash`, length, chapter ranges, counts of scene breaks, emphasis elements and stanzas, lint error and warning counts, and the first and last 300 characters. Any text change shows up as a different `textHash`; the samples and counts show where. Without a corpus the tests skip. After an intended cleaner change, review the diff, then update the golden files. The test is not part of `npm test` because it cleans the whole corpus.

## One-command prebuilt book

```sh
node scripts/add-book.ts path/to/book.epub [--id book-id]
```

The command runs the shared cleaner (with `overrides/<id>.json` when present) and exports the review. It then runs one `codex exec` process with `scripts/review-prompt.md`. Codex spawns one subagent per group of chapters (about 100K characters each); subagents write proposals, and the main codex agent checks them against the source and writes the accepted ones to `accepted/`. Each edit must match exactly once in its chapter HTML. The command merges accepted proposals with `refine.ts merge`, validates them with `refine.ts apply`, and collects open issues. Everything goes to `fixtures/books/<id>/`, which must not exist yet. Read `issues.json`, fix what needs a per-book override, and rerun with a new directory. Copy `<id>.html` to `public/books/` and add it to `src/book/catalog.json` only after that review. The command also writes the EPUB cover as `<id>.jpg`, resized to fit 400x600 and never enlarged; copy it to `public/books/` with the book. Without a readable cover in the EPUB, no image is written.

The Python version runs the same workflow using the Python cleaner and review tools. It requires the `codex` command and a configured Codex session:

```sh
./venv/bin/python python/add_book.py path/to/book.epub --id book-id
```

For manual review, Python also provides `python/refine.py` with the same `export`, `merge`, and `apply` arguments as `scripts/refine.ts`.

The review web app runs the same steps with a human decision on every change. It listens on localhost only:

```sh
./venv/bin/python python/review_app.py --port 8765
```

Open `http://127.0.0.1:8765/` and follow the five numbered steps at the top: clean the EPUB, run the agent review, review the changes, approve and save, publish. "New book…" suggests the book id from the EPUB author and title. The app lists every agent edit, every difference between the cleaner output and the chapter source (including dropped text), agent issues and per-line lint findings. A source block of only decoration (`* * *`, `⁂`) counts as a scene break, the same as `<hr>`. Accept, reject or revise each change, or use "Accept all" or "Reject all" for one type; double-click any other paragraph to edit it. Issue type checkboxes only hide changes and limit Previous and Next; they never approve anything. "Skip reviewed changes" and "Next unreviewed" (key `u`) jump only to changes without a decision. Decisions are saved in `fixtures/books/<id>/editor.json`. "Approve and save book" stays disabled until every change has a decision; it validates and lints the whole book, and only then writes `<id>.html`. "Publish to project" then copies `<id>.html` and its cover to `public/books/` under a book id you choose, and adds or replaces the entry in `src/book/catalog.json`, the library's list of built-in books. Run `npm run build` to ship it. Replacing an existing id changes its text hash: saved reading positions fall back to the context search (B6.4) until offset remaps exist.

## Agent review loop

1. Run the shared cleaner and inspect the report and chapter list. Export chapter review chunks:

   ```sh
   node scripts/refine.ts export path/to/book.html path/to/book.epub path/to/review.json
   ```

   Assign chapter ranges from `review.json` to reviewers. The `source` field identifies the original EPUB; verify that it is the edition used to create the book. Use neighboring chapters when a boundary is ambiguous. Export rejects non-BMP characters because the typing engine currently accepts one UTF-16 code unit per key.
2. Compare each assigned chapter against the source. Preserve actual prose, heading capitalization, paragraph order, and intended formatting. Check for dropped or repeated text, captions, page numbers, footers, OCR damage, and broken sentences across page boundaries or illustrations.
3. Use exactly one newline between paragraphs, no repeated spaces, and no invisible characters. Represent decorative scene breaks as `<hr>`, not typed text. Preserve accented letters and mapped characters.
4. Report each unmapped non-text character with its context and propose whether to add a typing-map alternative, convert it, or remove it. Do not invent text or make uncertain OCR corrections; flag them for review.
5. Generalize recurring corrections in the shared cleaner and add focused tests. Rerun conversion and compare its output with reviewed chapters. When conversion changes the book, export a fresh review and transfer approved edits, recalculating offsets. Keep any necessary book-specific corrections explicit and reviewable.
6. Edit each chapter’s `html` and navigation `title`. Preserve `index`, `originalHash`, `bookHash` and chapter order. The original hashes cover the source book HTML and each chapter body. Keep formatting with the words it describes.
7. Reassemble and validate against the exact input book:

   ```sh
   node scripts/refine.ts apply path/to/book.html path/to/review.json path/to/refined.html
   ```

   Both commands refuse to overwrite output files. Apply checks chapter identity, HTML structure and typing text, then lints the result: it prints each lint error and exits with an error, leaving the written file for inspection. It cannot verify whether an agent's prose or formatting changes match the EPUB; review those changes against the source. Repeat until outstanding issues are resolved or recorded.

The browser and local converter use the same cleaner. The agent loop is additional review; it does not run for user uploads.

## Parallel agent review

Use this procedure when the user authorizes subagents. The parent agent coordinates the review; the cleaner and review commands do not launch agents or merge their work.

1. Run the cleaner in a new output directory. It overwrites files with the same book name in that directory. Save the input EPUB and the generated book HTML unchanged throughout the review. Run `refine.ts export` as shown above; the review JSON contains every chapter in one file.
2. Read the report and list chapter indexes, titles, and lengths. Divide all chapter indexes into non-overlapping assignments sized to fit each agent's context. Give each agent the EPUB path, original book JSON path, review JSON path, assigned indexes, and the instructions below. Assign every chapter, including the first and last. Keep an assignment list so missing results are visible. If subagents are unavailable, review the same assignments sequentially.
3. Each agent reads only its assigned chapters and the corresponding EPUB content. Locate source content using the EPUB package's spine order and chapter headings; inspect adjacent source content where boundaries are unclear. Compare the entire assigned text, not samples. Report missing, repeated, or altered text, incorrect boundaries, formatting, scene breaks, and unmapped symbols with source context. Flag uncertain changes instead of guessing. If a chapter is too long, divide it at paragraph boundaries into non-overlapping review ranges with neighboring context. One agent owns the final chapter record and resolves the ranges; other agents return proposed changes rather than editing that record.
4. Each agent returns its assigned indexes, coverage, proposed corrections, unresolved issues, and source evidence. Agents must not edit the shared review file concurrently. They may return corrected chapter records in separate files or provide exact edits to the parent. Preserve `index` and `originalHash`. The parent checks coverage and source evidence, resolves boundary conflicts, and copies accepted changes into the matching chapter records in one review file. Keep all chapters in their original order and keep `bookHash` unchanged. Apply only changes supported by the source.
5. Validate each edited chapter against the HTML rules above. Verify emphasis, headings, verse lines and scene breaks against the source.
6. Apply the completed review using `refine.ts apply` as shown above. Resolve validation errors, rerun with a new output path, and inspect its unmapped-symbol report. Compare corrected passages and chapter boundaries against the EPUB again. Report reviewed coverage, accepted corrections, unresolved issues, and the refined HTML path. Validation checks consistency, not fidelity to the source.

The cleaner marks verse only from explicit markup: `poem`, `poetry`, `stanza`, `lg` and `l` classes, and `z3998:poem` and related types. Unmarked `<br>` blocks and `<pre>` blocks keep their line breaks but get no verse mark; a centered `<pre>` should be verse, but the cleaner does not read CSS yet. Agents add missing verse marks for prebuilt books. A blank line (`<br><br>`) inside a verse block starts a new stanza. When reviewing, check that poems, songs and inscriptions carry verse classes and that prose, letters and addresses do not.
