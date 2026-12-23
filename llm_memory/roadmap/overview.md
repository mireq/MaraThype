# Zen-type — overview

## Objective
Calm, non-competitive typing trainer in the browser. User opens page, picks a cleaned public-domain book or uploads their own EPUB, TXT, Markdown or PDF, and types it chapter by chapter over many sessions. The app runs on static hosting. An optional backend renews Google Drive authorization (S6.9). All state stays in browser storage by default. Works fully offline as a PWA. No account required.

## What makes it different
- Character-level forgiving alignment: one extra or missing letter marks only that letter, never the whole word.
- Missing or extra space does not block the cursor on the current word.
- No countdowns, leaderboards or red flashing. Statistics exist, but shown quietly and only on request.
- Long-form: progress is a position in each chapter, resumable across days.
- Many settings, like monkeytype: almost every visual and behavior is configurable.
- Reader mode: a book can be read without typing.

## Architecture (static app with optional Drive authorization backend)
- Stack: TypeScript strict + Vite. Typing surface is plain TS. Screens use Svelte 5. Charts use uPlot (suggestion).
- Served from the user's own server as static files. Public hosting is out of scope for now.
- Browser uploads use the TypeScript cleaner. The local Python pipeline prepares prebuilt books for review and refinement.
- Layers, each testable without the DOM:
  1. **Book cleaner and model** — EPUB in, a simpler cleaned book format out; model: one text string, chapters, splits, marks.
  2. **Alignment engine** — pure TS module. Input: book text + chapter range + keystroke stream. Output: cursor, per-char state, committed events.
  3. **Session recorder** — turns engine events into keystroke log + aggregated statistics.
  4. **Persistence** — IndexedDB for books, logs and aggregates; localStorage for settings and a progress mirror. Manual backups and optional Google Drive sync (S6).
  5. **Reader UI** — renders paragraphs around the cursor, input capture, settings, charts.
- Engine runs on main thread. Prototype measured p99 4.6 µs per key (Node, server CPU), so no Web Worker or Wasm.

## Decisions (user)
2026-12-08:
- Paragraph end is Enter. Space there is a mistake, but the cursor moves on (E4.2).
- Typographic chars accept an ASCII stand-in, like typelit.io: `"` for „“”, `'` for ’, `-` for — (E4.1, B1.2).
- All error types are recorded separately but count the same and show as one number for now. A case slip is a normal error (E4.4, S3).
- Mistakes fixed by backspace still count. One reference position counts at most one mistake (E2.4, S3).
- Errors show while typing by default; a setting can hide them (U10.6).
- No data collection, no telemetry. Only public-domain content (B7.5).
- Load the whole book at once, keep it in memory, work fully offline (B4, U8).
- Raw keystroke log is kept for 365 days; aggregates forever (S5.4).
- Training suggestions include bigrams and trigrams (S4.4).
- Backup merge: per-book progress comes from the newest save (S6.5).
- Footnotes are not shown (B2.5).

2026-12-09:
- Books split into natural chapters; fallback is chunks of average chapter size (B5).
- Each chapter has its own progress, WPM and accuracy; any chapter can be opened and resumes at its offset (S2.5, S3.12, U6.3).
- Input is EPUB; cleaned storage uses a simpler format supporting headings, semantic breaks and text. Decision: restricted semantic HTML, one block per line; typing text, chapter offsets and textHash derive from it (B1.3, spec in CLEANING.md).
- The browser runs the shared cleaner on uploads. An agent-assisted workflow reuses the cleaner and refines chunks; minimize differences between both outputs (B2, B9, B10).
- Exactly one Enter after each paragraph. Splits inside chapters are shown, not typed (B1.6, B5.5).
- Chapter titles are typed when they are body text; metadata-only titles are not (B2.8).
- Preserve accents in book text. The typing setting will offer three modes: ignore all accents, ignore accents outside the user's country language, or require accents (E4.6).
- Backspace reaches the chapter start; holding it wipes everything (E2.3, E2.5). Updated 2026-12-09.
- Hard-to-type chars (æ, œ, £, …) stay visible; any listed alternative is accepted, 1:1 or 1:N (E4.1, B1.2).
- Cursor settings: smooth or jumping, blinking or steady, I-beam, block or underline (U10.6).
- Timer starts at the first keystroke and pauses automatically (S3.1, U13.1).
- Reader mode without typing (U11).
- Phones are a secondary target: mobile layout, Bluetooth keyboards, PWA (U14, U8).
- Statistics: session chart, global progress chart, keyboard speed and error map, bad combinations, date ranges with a default of the last year (S9, U12).
- Users can export and import statistics or sync directly with their own Google Drive. Book sync requires a separate opt-in (S6.8).
- Planning phase: no implementation until the user says so.
- The shared cleaner keeps few heuristics and relies on explicit markup; it serves user uploads alone. Prebuilt books add agent review (codex with subagents) on top. No book-specific rules in the cleaner; those go to `overrides/` or agent review (B9).
- Chapters come from top-level table of contents entries; chapters under 500 chars merge into the next, chapters over 60K split (B5.1, B5.4).
- `<pre>` keeps every line break as a typed Enter; verse marks only from explicit markup (B2.6).

## Cross-workstream contracts
- Offsets: one book string (chapters joined by "\n"); the same index for display, engine and storage. UTF-16 units, no astral chars (B1.1).
- Book text is the engine reference 1:1 and is never rewritten for typability. `typing-map.json` holds all alternatives, shared by the cleaner lint and the engine (B1.2).
- Commit every ~8 matching chars fixes the DP anchor and emits events to S. Backspace reaches the chapter start; behind an emitted point the engine sends `rewind(pos)` and later `retype` ops, never retractions (E2).
- The op stream (E2.5) is the only input of the recorder (S1). Ops: match, substitution, omission, transposition, extra, skipped, alternative match. Skipped text comes from resync and is not an error.
- Typing map: each char has 0..n alternatives, 1:1 or 1:N; the book always shows the original (E4.1, B1.2).
- Progress key is `[bookId, chapter]` (S2.5).
- Text colors use the CSS Custom Highlight API; extra typed chars are an overlay, no reflow (U3).
- Per-char typing state never enters Svelte reactive state.
- Prototype: `~/temp/-home-mirec-Documents-Praca-python-marathype-web/alignment/` (`node bench.mjs`). It still has the old rules (space == Enter, short backspace, no 1:N alternatives).

## Workstreams
- [Typing engine](typing-engine.md) — alignment algorithm, whole book in memory, correctness tests, benchmarks.
- [Statistics and storage](statistics-storage.md) — what to record, aggregates, views data, weak keys, IndexedDB, backup.
- [Book pipeline](book-pipeline.md) — EPUB cleaner, agent-driven hardening, chapters, user uploads.
- [Reader UI and input](reader-ui.md) — rendering, input, settings, reader mode, charts, live aids, mobile, offline.

## Suggested order
1. ~~P Working PoC~~ — done.
2. ~~Cleaner hardening (B9)~~ — done for now: 33-book corpus, TOC chapters, lint with invariants, golden tests, one-command agent review (`add-book`). Agent review rounds continue per book as books are added.
3. ~~User upload and covers (B10.1, B10.2, B11.1–B11.3)~~ — done 2026-12-11.
4. ~~IndexedDB schema, migration runner and tab safety (S2.1, S2.2, S2.7, S2.9)~~ — done.
5. ~~Statistics recorder + per-chapter progress on the new schema (S1, S2.3–S2.6, S3.12)~~ — done 2026-12-15. Open: takeover handoff message (S2.8). Unchecked: real browser for most S1–S3 items.
6. ~~Settings, design and core screens~~ — U10, U5, home, library, book page, chapter end, reader mode, praise and statistics views are complete. Practice drills remain separate. — [diary](../diary/2026-12-23_roadmap.md)
7. Backup validation, restore preview, aggregate preservation and file merge are complete (S6.3, U6.7, S7.4, S6.5). Merges that require replay need the original book versions. — [diary](../diary/2026-12-23_backup.md)
8. Settings search, previews and first-start setup are complete (U6.6, U6.14). — [diary](../diary/2026-12-23_first_start.md)
9. Library size and removal controls are complete (B4.3). — [diary](../diary/2026-12-23_library_removal.md) Stored books open offline (U8.2, U8.3, B4.2). — [diary](../diary/2026-12-23_offline_shell.md) Storage persistence, quota warnings and the clearing notice are complete (S5.1, S5.2, U6.8). — [diary](../diary/2026-12-23_storage_persistence.md) Protect progress on failed writes before pruning history (S5.3, S5.4).
10. Review unmapped characters (B9.8). Before replacing published book text, produce remap files (B6.2, B6.1), then consume them (S7.2, B6.3).
11. Add TXT and Markdown before PDF (B12). The PDF view (U18) needs both the page map and the stored file.
12. Catalog and content selection (B7) — late.

Independent work: accessibility (U7), touch reading (U14.4), metronome accuracy (U13.4), query checks (S8) and engine recovery tests (E3.5). Tune S4.5 after four weeks of real data. Live Drive verification and publication (S6.8, S6.10) remain separate.

## P. Working PoC
Exit: type one chapter of a cleaned Pride and Prejudice for 30 minutes in Chromium and Firefox, switch to another chapter, reload, and both chapters resume at their place; input-to-paint p95 under 16 ms.
- [x] P0 TS dev and build environment, MIT license — [diary](../diary/2026-12-09_poc.md)
- [x] P1 Engine as a TS module from the prototype, with the current rules (E1, E2, E4.1, E4.2, E4.4, E2.8) — [diary](../diary/2026-12-09_poc.md). Unchecked: Chromium p95 against the 16 ms budget.
- [x] P2 Engine tests: behavioral table, fuzz, benchmark, wipe to chapter start, 1:N alternatives (E5.1, E5.2, E5.4, E2.3, E4.5) — [diary](../diary/2026-12-09_poc.md)
- [x] P3 Cleaner core on Project Gutenberg Pride and Prejudice, producing the cleaned book and model (B1, B2, B5.1) — [diary](../diary/2026-12-09_poc.md). Chapters now come from the table of contents, headings as fallback (B5.1 done 2026-12-10).
- [x] P4 Vite + TS page: hidden textarea input, Highlight API rendering, caret, paragraph window, chapter picker (U1, U2 core, U3 core). No Svelte yet. [diary](../diary/2026-12-09_poc.md)
- [x] P5 Per-chapter progress and engine snapshot in localStorage, resume on reload (S2.5, S2.6, E6.2) — [diary](../diary/2026-12-09_poc.md). Progress lives in IndexedDB (store `progress`, key `[bookId, chapter]`), last chapter in the `meta` store, last book in localStorage. Unchecked: Firefox.
- [x] P6 Measure input-to-paint in Chromium and Firefox (U4) — [diary](../diary/2026-12-09_input_paint.md)

