# Mistakes (this project)

Lessons, not incidents. How to write them: see "Learning from mistakes" in `~/.claude/CLAUDE.md`.

## Asking and scope

### Keep single-book and single-publisher fixes out of shared code and plans (3, 2026-12-10)
- When: a finding or fix concerns one book or one publisher's markers (for example one source's start/end lines), and you are about to put it into the shared cleaner, its docs, the roadmap or new pipeline code.
- Do: count how many corpus books the change affects. One book: use an override or agent review, and record it only in the diary.
- Do: in new code, never hook into publisher-specific markers. Use a generic rule, and leave publisher notes to the LLM prompt.
- Guard: suggested PreToolUse hook on Edit that warns when new_string adds a publisher name (Gutenberg) to `python/*.py`.
- Do: write roadmap items and cleaner rules in general terms, without book names.
