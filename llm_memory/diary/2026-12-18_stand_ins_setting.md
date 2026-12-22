# 2026-12-18 Stand-ins setting (U10.8)

## Done
- Focus mode was already done under U5.5 (`focusMode` setting), so only the stand-ins toggle remained.
- `allowStandIns` boolean setting (group `input`, default `true`) in `src/settings/settings.ts`.
- `Engine.setAlternatives(alternatives)` in `src/engine/engine.ts`: recompiles the typing map. Keys already typed keep their verdicts; open alignment rows are not rebuilt.
- `src/ui/typing.ts`: On/Off control in the Text group of the settings panel; a subscriber swaps the map live (only on a real change, so color drags do not recompile); new engines get the current map.
- Test in `engine.test.ts`: with an empty map `"` for `„` is not a match; after swapping back it is.

## State
- `node --test src/engine/engine.test.ts`: 35 pass. `settings.test.ts`: 14 pass. `npx tsc --noEmit` clean.

## Notes
- 1:1 stand-ins verdict as `OP.MATCH`; only 1:N alternatives give `OP.ALT`.
- Not checked in the browser.
- Upload report (`src/ui/upload.ts`) still lists "Typed with alternatives" regardless of the setting.
