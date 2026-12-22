# Python cleaner

- Added Python EPUB cleanup, lint reporting, CLI, and parity tests alongside the existing TypeScript cleaner.
- Installed lxml, cssselect, regex, and PyICU in the project virtualenv. Documented installation and usage in CLEANING.md.
- Five Python parity tests passed. The existing 33 cleaner and lint tests passed.
- Compared book JSON and lint reports against the TypeScript CLI for six corpus EPUBs, including poetry and Moby-Dick; they matched.
- EPUB parser behavior and ICU collation can vary by library version. Parity across every possible EPUB remains unverified.

## Python agent review workflow

- Moved the Python cleaner and lint scripts to `src/python/`. Added Python review export, proposal merge, validation, and the Codex-driven prebuilt-book command.
- The workflow requires exactly one accepted proposal per chapter before merging. It uses the existing review prompt and preserves source identity, annotation checks, lint gating, and output overwrite protection.
- Ten Python tests passed, including a simulated Codex run and duplicate proposal rejection. Nine TypeScript review tests passed. Python and TypeScript review exports matched for two corpus books.
- A live Codex review was not run; agent behavior and account configuration remain unverified.

## Direct Python calls

- Replaced Python subprocess calls in the book workflow with imports of the cleaner and review functions. Codex remains a subprocess.
- Preserved override validation, lint handling, output protection, and chapter coverage checks. Tests cover a mocked Codex review and lint failure.
