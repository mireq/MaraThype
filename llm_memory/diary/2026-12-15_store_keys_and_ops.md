# S1.7 Store keystrokes and commit ops

## Done
- Checked code: raw chunks already hold key records and op records (`src/store/rawlog.ts`, recorder S1.6).
- `src/store/rebuild.ts` imports only constants from the engine, no `Engine`; it replays stored ops, never re-aligns keys.
- Session header stores `ENGINE_VERSION`.
- Wrote ADR `decisions/store-keystrokes-and-commit-ops.md`, added to `decisions/README.md` index.
- Roadmap S1.7 ticked.

## State
- No code change; no tests needed.
