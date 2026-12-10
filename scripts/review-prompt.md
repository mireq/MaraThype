# Task: review a cleaned book against its EPUB source

Files in the working directory:
- `book.epub`: the source EPUB (a zip). Unpack it into `src/` with `unzip -q book.epub -d src` and read the XHTML files in spine order (`content.opf`).
- `book.report.json`: the lint report of the cleaned book. Fix its `errors` where the source supports a fix (for example leftover boilerplate); look at its `warnings`.
- `chapters/chapter-<index>.html`: the source markup of chapter `index`, cut from the EPUB DOM. It starts at the source block where the chapter text starts and ends before the block where the next chapter starts, so it also shows what the cleaner dropped. A chapter can span several spine files: each file starts with a `<!-- path -->` comment, and elements still open at a file end are closed there. The source CSS is already resolved into utility classes: each `class` lists every declaration that applies to the element, one class per declaration, and the leading `<style>` defines each class once (for example `.italic { font-style: italic }`, `.center { text-align: center }`, `.first-letter-font-size-200::first-letter { font-size: 200% }`). Styles still inherit from parent elements, and tag defaults still apply (italic `<i>`, bold `<h2>`). The page looks the same as the source. Start every comparison here; use `src/` for text that may belong to a neighbouring chapter.
- `review.json`: the cleaned book split by chapter. `chapters[i].text` is the cleaned text of chapter `i`. `splits` are scene-break offsets and `marks` are italic, bold or verse ranges, both relative to the chapter text.

Do not edit `review.json`, `book.json` or the EPUB.

## How to work

1. Spawn one subagent per group of chapter indexes: {{groups}}. Each subagent compares the whole text of its chapters with the source, not samples, and writes `proposals/chapter-<index>.json` for each of its chapters. A script may find text differences, but the subagent must also read the source markup for formatting: italics, bold, verse, scene breaks.
2. When all subagents finish, check that {{count}} proposal files exist and are valid JSON.
3. You, the main agent, check every proposed edit, mark and split against the source yourself. Write `accepted/chapter-<index>.json` for every chapter, in the same format, with only the items the source supports. Copy all issues, and add an issue for every item you rejected, with the reason.
4. Reply with a short summary: chapters covered, accepted and rejected counts, open issues.

## What the cleaned text must be

- Exactly the book's prose from the source, in source order. No added, missing or repeated text.
- Exactly one "\n" between paragraphs and between verse lines. No empty lines, no repeated spaces, no spaces at line starts or ends.
- No page numbers, running headers or footers, illustration captions, footnote markers or footnote bodies, publisher or distributor notes, licenses and boilerplate (for example Project Gutenberg headers and footers), transcriber notes, title pages or tables of contents.
- Remove title-page credits from chapter text and chapter titles. Preserve dedications and prefaces. Set `title` to the remaining chapter heading when a title-page heading is removed; the heading may follow a dedication.
- Keep spelling, punctuation, quotes, dashes and accented letters as in the source, except preserve the cleaner's conversion of two hyphens to an em dash. Interpret longer hyphen runs from context; distinguish interruptions from censored text. Keep heading capitalization.
- Scene breaks are `splits` offsets, never typed decoration such as `* * *`.
- Italic and bold in the source should have matching `marks`. Poems, songs and inscriptions should have one `verse` mark per stanza; prose, letters and addresses should not.

Only propose a change the source supports. If something looks wrong but the source does not settle it (possible OCR error, odd spelling), report it as an issue, not an edit. Removing or merging whole chapters is not possible here; report it as an issue.

## Proposal file format

```json
{
  "index": 0,
  "coverage": "whole chapter compared with <source file names>",
  "title": "optional replacement chapter title",
  "edits": [
    {"find": "exact substring that occurs once in the chapter text", "replace": "corrected substring", "reason": "short reason", "source": "exact source snippet that supports the edit"}
  ],
  "marks": [
    {"text": "exact text that should be italic, bold or one verse stanza", "context": "optional: a longer substring that occurs once in the chapter and holds `text` once; needed when `text` repeats", "type": "italic", "source": "source snippet"}
  ],
  "splits": [
    {"before": "exact start of the paragraph that follows the scene break", "source": "source snippet"}
  ],
  "issues": [
    {"text": "context in the cleaned text", "note": "what may be wrong and why it is uncertain"}
  ]
}
```

Omit `title` when the chapter title needs no change. Edits apply in order, each to the text after the previous edit. An edit must not cut through an existing mark or split; widen `find` to cover the whole mark instead. `marks` and `splits` list only missing ones: compare with the chapter's existing `marks`, `markTexts` and `splits` first. Use empty arrays when there is nothing to report.
