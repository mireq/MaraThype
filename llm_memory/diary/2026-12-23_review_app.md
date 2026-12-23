# 2026-12-23 B9.9 review web app

## Done
- User decision: the review app uses Python.
- `python/add_book.py`: split `main` into `book_directory`, `prepare` (cleaner, review.json, chapter sources, PROMPT.md, cover) and `run_agent` (codex). CLI behavior unchanged; `refine_test` passes (8 tests).
- `python/review_app.py`: stdlib `ThreadingHTTPServer` on 127.0.0.1. Root venv has no Flask, so there is no new dependency. It checks Host on every request and Origin on POST (DNS rebinding, CSRF from other sites).
  - Model per chapter: base = cleaned chapter HTML lines. Hunks are line ranges built from:
    - agent edits: all accepted edits applied, then a line diff against the base;
    - cleaner vs source: a line diff of `chapters/chapter-N.html` leaf blocks, read with `cleaner.read_blocks`, against the cleaned lines. Gives cleaner removal, change and addition;
    - agent issues located by text;
    - per-line lint (lint.py ERRORS/WARNINGS regexes, typing-map unmapped chars, straight quotes in curly books) on the agent-proposed lines;
    - chapter notes (no agent review, edit not applied);
    - the agent title.
  - Overlapping pieces merge into one hunk.
  - Decisions: pending = cleaner output; accepted = proposal; rejected = original (base, or restored source lines for cleaner-only hunks); revised = reviewer lines. Manual edits cover lines outside hunks, or the title.
  - Every decision validates the chapter (`parse_chapter` + `validate_text`). State goes to `editor.json` (atomic replace). A decision is dropped when its hunk fingerprint changes, for example after an agent rerun.
  - Approve needs every change-type hunk decided. It runs `apply_html_review` to a temp file, then lint, then replaces `<id>.html`. Withdraw deletes `<id>.html`.
- `python/review_app.html`: one page, Literata for book text, Inter for the UI (from `src/fonts/fonts.css`). It has type checkboxes with counts, Check all and Uncheck all, Previous and Next (also the `n` and `p` keys), double-click to edit any line, and a whitelist renderer for book HTML.
- `python/review_app_test.py`: 4 tests pass (flow with approve, stale decisions, restore a cleaner removal, Origin check).
- CLEANING.md and AGENTS.md mention the app.

## State
- Noise on real books: 1984 had 1 cleaner removal; Alice 5; Pride and Prejudice 41 changes and 29 removals (captions in headings, illustration lists); Dracula 2 (PG footer, TOC).
- Browser-checked on a Pride and Prejudice scratch copy with a fake proposal: accept, filter and navigate, manual edit, and the invalid-edit error all work. Scratch: `~/temp/-home-mirec-Documents-Praca-python-marathype-web/review-app/`.

## Real run (Alice, id `alice-review`)
- Added `GET /api/books/<id>/agent` with proposal and accepted counts and the last log line. The page polls it every 5 s while the agent runs, then reloads the book.
- The codex run went through the app: 12 of 12 proposals, 12 accepted, about 39K tokens. Codex: 4 HTML edits and 1 title change, 0 rejected, 0 issues.
- Review: 11 changes were checked in the app and all accepted. They were: title-page removal, the Mouse's tail poem as verse, editorial "[later editions…]" notes removed, and cleaner removals of `* * *` lines and the contents list.
- Approve wrote `fixtures/books/alice-review/alice-review.html` (181 verse lines, no edition line).
- Fix: the sidebar chapter list now shows the decided titles.
- Codex tried to write a diary into the Claude memory directory, and its sandbox declined the write. Codex's own global instructions likely ask for a diary.

## Unmapped letters highlighted
- The model sends the typing map keys as `mapped`. The page wraps each non-ASCII letter without an entry in a red, bold `.unmapped` span, with a U+ code tooltip. This uses the same test as the lint rule. Checked on Dracula: 32 letters (è á ë â ö é ô ï à) are visible.

## Lint location, monospace source
- Lint items carry `line` and `match`. The note quotes the line around the match, with the match marked; spaces show as ␣. Rendered lines with the same text get a red outline in the compare columns.
- Quoted source (agent `source`, cleaner-dropped text, issue text) is shown in monospace.
- Compare columns now have the `line` class, so verse is centered and tight there too. Before, verse showed as spaced paragraphs.
- Checked on alice-review: the "to" line of the Mouse's tail is outlined. Hunk fingerprints exclude items, so earlier decisions stay valid.

## Scene breaks, publish
- `* * *` lines were reported as "cleaner removal". The cleaner already turns them into `<hr>`; the review diff had skipped `<hr>`. The diff now compares scene breaks as one token on both sides. On the source side, `<hr>` and runs of star lines collapse into one, using `cleaner.SCENE_STARS`, which moved out of `clean_epub` into a constant.
- Effect on removal counts: Alice 5 to 2, 1984 1 to 0. Dracula 2 to 3, because a real source `<hr>` before any prose is dropped by the cleaner.
- When a stale decision is dropped, the approval is cleared too. alice-review now needs one change re-decided, because its source text changed.
- Built-in books moved from a list in `books.ts` into the tracked `src/book/catalog.json`, imported with `with { type: 'json' }`.
- "Publish to project" (POST /api/books/<id>/publish {target}) needs an approved and saved book. It copies html and jpg to `public/books/<target>`, removes a stale jpg when there is no cover, and adds or replaces the catalog entry (tab-indented JSON).
- Tests: review_app 6 OK, cleaner 13 OK, books and library 8 OK, tsc clean. Publishing was not clicked in the real project, so `public/books` and the catalog are untouched.

## Prompt scene breaks, id, steps, bulk, skip reviewed
- `scripts/review-prompt.md` (shared by the Python and Node add-book) has a scene break section: decoration-only blocks, ornaments, empty blocks or extra space between prose. The agent turns them into one `<hr>`; never at a chapter edge or doubled; an unclear gap becomes an issue.
- In the review diff, a short source block without letters or digits (`DECORATION`, at most 40 chars) is the scene token. The cleaner `SCENE_STARS` extraction was reverted, so cleaner.py is unchanged. Corpus counts are unchanged.
- `POST /api/suggest-id` (EPUB body) reads the OPF dc:creator and dc:title, slugs them to ASCII and adds a number if the id is taken. Examples: bram-stoker-dracula, george-orwell-nineteen-eighty-four, jane-austen-pride-and-prejudice. Not-a-zip gives 400.
- Header: a book row, then 5 step cards (done green, current blue with a primary button, the rest muted). New book opens an upload panel with a styled file picker; the id is filled when a file is chosen.
- `POST /decide-type {type, decision}`: per chapter, every undecided hunk with that type, validated per chapter; an invalid chapter stays undecided and is reported. The sidebar shows "open / all" per type, with "Accept all N" or "Mark all N checked" and "Reject all N".
- Navigation: "Skip reviewed changes" checkbox (on by default), the step 3 "Next unreviewed" button and key `u`. Moving continues from the selected hunk even after it is decided.
- `publish` stores `published` in editor.json; step 5 shows it.
- Fix: `act()` cleared messages after success, so the approve, publish and upload messages were invisible. It now takes a function and clears before running it.
- Fix: a 5000-char lint match showed as one unbreakable ␣ word, which gave a 44K px scroll width. Long matches are shortened.
- Browser: the chrome-devtools a11y snapshot freezes the tab on this large page; use evaluate and screenshots instead.
- Tests: review_app 7 OK, refine 8 OK.

## Remains / warnings
- The agent runs in a server thread; after a server restart, a running agent shows only as partial.
- Plain lines are editable only by double-click (not keyboard reachable).
- Revising raw HTML lines in a textarea; no rich editor.
- Every chapter without agent review gets an "agent problem" note (noisy before the agent runs).

## Coupled changes fix
- Bug (jane-austen-pride-and-prejudice, chapter 1): agent edit `0:0:10` removes the title page `<h1>`, agent title `0:title` renames to `PREFACE.`. Each alone fails "Heading and title differ", so neither could be decided in the GUI (HTTP 400).
- Fix: `validate_decision` in `review_app.py`, used by `decide` and `decide_type`. On a failed check it retries with the chapter's undecided changes accepted; the original error is raised if that also fails. Invalid revisions still fail at once. `approve` still validates the whole book.
- Test `test_changes_that_only_validate_together_can_be_decided`; review_app 8 OK. Checked read-only on the real Pride chapter 1: accepting `0:0:10` with the title pending validates.
- User flow: Undo the revised title, accept `0:0:10`, then accept or revise the title. Server restart needed.
