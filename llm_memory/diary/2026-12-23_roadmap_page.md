# 2026-12-23 Roadmap and diary page

## Done
- `scripts/roadmap.ts`: renders `llm_memory/` (same directory as the auto memory dir, same inode) into one standalone page `public/roadmap.html`. Order: index (workstreams with progress meters, in `ROADMAP.md` link order), each workstream, then the diary (date-grouped contents, then all entries in filename order).
- Own small markdown renderer (no dependency): headings, nested lists, task boxes, tables, fenced code, code spans, links, bold, italic, strikethrough. Note links become in-page anchors; links to missing notes render as dotted plain text.
- Task boxes: green filled with tick (done), red filled with x (open). Epic headings show `done/total`. `Decision:`, `Unchecked:`, `Blocker:`, `Deploy:` render as small labels.
- Latin Literata and Inter faces inlined as base64 from `src/fonts/fonts.css`; page about 870 KB. `noindex` meta; not linked from the site.
- `package.json` prebuild runs it after `fonts.ts`; `/public/roadmap.html` is gitignored.
- Test `scripts/roadmap.test.ts`: 2/2. `tsc --noEmit` clean. Checked visually in Chrome (index, workstream, diary).

## Warnings
- Everything in `llm_memory/` diary ends up public in the build (local paths, user decisions).
- Markdown subset only: emphasis that spans a code span, blockquotes and hr are not handled (not used in the notes now).
