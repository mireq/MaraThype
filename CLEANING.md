# Book cleaning

Run the shared cleaner locally with Node:

```sh
node src/cleaner-cli.ts path/to/book.epub [--override overrides/book.json] --out path/to/output
```

An override file holds book-specific fixes as `{"skip": ["<CSS selector>", ...]}`; matching blocks and inline elements are dropped. Keep one file per book in `overrides/` and never put book-specific rules into the shared cleaner.

Chapters start at body headings such as `Chapter I`, `Part One`, `Prologue` or `Preface`. A heading-only chapter, such as a part title, merges into the next chapter. Text before the first such heading and after a `Contents` or `List of Illustrations` heading is dropped. Without any such heading, each spine file becomes a chapter. The cleaner rejects DRM-protected EPUBs.

The output JSON stores metadata, one UTF-16 text string, its SHA-256 `textHash`, chapter ranges, semantic split offsets, and italic or bold ranges. Chapter and mark ranges are half-open. Splits are display-only and do not add characters to the text. The adjacent report lists unmapped non-ASCII characters, with letters reported separately. Preserve accented letters; typing settings will control accent matching. Review unmapped non-text characters before publishing; do not silently remove them.

## Agent review loop

1. Run the shared cleaner and inspect the report and chapter list. Export chapter review chunks:

   ```sh
   node src/refine.ts export path/to/book.json path/to/book.epub path/to/review.json
   ```

   Assign chapter ranges from `review.json` to reviewers. The `source` field identifies the original EPUB; verify that it is the edition used to create the book. Use neighboring chapters when a boundary is ambiguous. Export rejects non-BMP characters because the typing engine currently accepts one UTF-16 code unit per key.
2. Compare each assigned chapter against the source. Preserve actual prose, heading capitalization, paragraph order, and intended formatting. Check for dropped or repeated text, captions, page numbers, footers, OCR damage, and broken sentences across page boundaries or illustrations.
3. Use exactly one newline between paragraphs, no repeated spaces, and no invisible characters. Represent decorative scene breaks as semantic split offsets, not typed text. Preserve accented letters and mapped characters.
4. Report each unmapped non-text character with its context and propose whether to add a typing-map alternative, convert it, or remove it. Do not invent text or make uncertain OCR corrections; flag them for review.
5. Generalize recurring corrections in the shared cleaner and add focused tests. Rerun conversion and compare its output with reviewed chapters. When conversion changes the book, export a fresh review and transfer approved edits, recalculating offsets. Keep any necessary book-specific corrections explicit and reviewable.
6. Put approved changes into each chapter's `text`, `title`, `splits`, and `marks` fields. Splits and half-open marks use UTF-16 offsets relative to that chapter. Recalculate affected offsets after every edit. `markTexts` holds the marked substrings; `markContexts` and `splitContexts` include up to 12 UTF-16 units on each side of each mark or split. Update these anchors when their intended text or context changes. Keep `index`, `originalHash`, and `bookHash` unchanged. The review file must retain all chapters in order.
7. Reassemble and validate against the exact input book:

   ```sh
   node src/refine.ts apply path/to/book.json path/to/review.json path/to/refined.json
   ```

   Both commands refuse to overwrite output files. Apply checks chapter identity, text and offset invariants, and reports unmapped non-text characters. It cannot verify whether an agent's prose or formatting changes match the EPUB; review those changes against the source. Repeat until outstanding issues are resolved or recorded.

The browser and local converter use the same cleaner. The agent loop is additional review; it does not run for user uploads.
