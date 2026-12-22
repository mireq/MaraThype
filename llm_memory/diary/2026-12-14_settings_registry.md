# 2026-12-14 Settings registry (U10.1)

## Done
- New `src/settings/settings.ts` (no DOM import) and `settings.test.ts` (5 tests pass).
  - `SETTINGS` registry `as const satisfies Record<string, SettingDefinition>`; types number, boolean, choice, color (`#rrggbb` only, for `<input type="color">`). `Settings` value types are derived from it (choice gives a literal union).
  - `coerceSetting` validates one value (numbers clamp to min/max), `normalizeSettings` merges defaults and drops unknown keys: ready for U10.4 localStorage load.
  - `applySetting(target, key, value)` writes `cssVariable` (number gets `unit`) and/or `dataAttribute` (dataset key). Same function serves `:root` and a preview element: CSS variables inherit, so a preview box only needs the edited key.
  - `SettingsStore`: immutable snapshot per change (`values`), `set` applies live and notifies, returns false on invalid; `reset(key)`; `subscribe` follows the Svelte store contract (immediate call, returns unsubscribe), so `$settings` / `fromStore` work without a wrapper.
- First four settings: `fontSize` (`--reader-font-size`), `caretColor` (`--caret-color`), `caretMovement` smooth/jump (`data-caret-movement`, jump turns off the caret transition), `allowRepeat` (behavior, wired to `inputAdapter.allowRepeat` in `main.ts`).
- `style.css` reads the variables; the mobile media query now scales `--reader-font-size` by .8 (1.35rem gives 1.08rem, was fixed 1.1rem).
- AGENTS.md layout lists `src/settings/`.

## Checked
- `npx tsc --noEmit` clean.
- Chromium: root gets both variables and `data-caret-movement="smooth"`; `#reader` 21.6px; changing variable to 2rem gives 32px; jump gives transition 0s.

## Persistence (U10.4)
- `loadSettings(storage)` / `saveSettings(storage, values)` in `settings.ts`; key `marathype.settings`, format `{version: 1, values: {...}}`. Saves only values that differ from defaults, so default changes reach users who never touched them. Version bump only for renames or changed meaning; additions need none.
- Broken JSON, wrong shape, throwing `getItem`/`setItem` give defaults or skip the save, with `console.error`.
- `main.ts`: reading the `localStorage` global can throw when site storage is blocked; then a no-op storage keeps settings for the page load only. Save runs from `subscribe`, so it also runs once at start (rewrites the normalized form).
- Checked: 7 tests pass, `tsc` clean. Chromium: stored `{fontSize: 2, caretMovement: 'jump', bogus: 1}` and reloaded; page applied 2rem (32px) and `data-caret-movement="jump"`, and the rewrite dropped `bogus`.

## Sync between tabs
- `SettingsStore.replaceAll(values)`: applies only changed keys, notifies once or not at all. Also meant for "Cancel all" (U6.6) and import (U10.7).
- `main.ts` listens to `storage` for `SETTINGS_STORAGE_KEY` or null key (`clear()`) and reloads. No loop: the receiving tab re-saves identical JSON, which fires no event, and `replaceAll` skips unchanged values.
- Checked: 8 tests pass, `tsc` clean. Chromium, two tabs: a write in tab A gave tab B 2.5rem (40px) and jump; `clear()` in tab A reset tab B to defaults, which then re-saved `{version: 1, values: {}}`.

## Settings for existing features (U10.2, U10.3, U10.6, U10.7, U10.8, U5.4)
- Storage key renamed `marathype.settings` to `marathype:settings`: the app and `reader.browser-check.ts` use the `marathype:` prefix (the check backs up and clears that prefix). No migration; the old key existed only on dev browsers today.
- New registry entries: `fontFace` (serif, sans, mono through `data-reader-font`), `backgroundColor`, `textColor`, `typedTextColor`, `errorDisplay` (hidden: errors look typed, extras hidden; the engine still counts them), `caretShape` (beam, block, underline), `caretBlink` (steady default), `allowWordDelete` (default on; off maps `deleteWordBackward` to `backspace` in `InputAdapter`), `motion` (system, reduce, allow).
- `style.css`: reader tokens on `:root` (`--reader-font-family`, `--reader-line-height`, error, skipped, extra colors, caret width and transition). Setting-backed variables have no CSS default: the registry is the only source and writes them at start.
- `main.ts`: `charWidth(pos)` sets `--caret-char-width` on the caret for block and underline (falls back to .5em at line ends); blink restarts on each move through `getAnimations()` (CSSAnimation only, the move transition stays); `scrollIntoView` is instant under reduced motion; settings changes call `render()` so the caret follows font changes.
- `serializeSettings` / `parseSettings` split out of save/load: export and import use the storage format. `parseSettings` rejects JSON without `values`.
- Reduced-motion rules use `:root[data-motion=...]` to beat the blink rule's specificity.
- Checked: 16 tests pass (settings, input), `tsc` clean. Chromium, real path through a second tab's `storage` event: block caret 11px on `y`; sans and 2rem gave caret left = last typed char right (321.5px); underline painted under the next char; hidden errors showed `J` as typed; blink CSSAnimation present.
- Seen: `system-ui` renders monospace on this machine; book `sans` uses plain `sans-serif` instead.

## Remains
- Concurrent edits in two tabs: last write wins.
- Page chrome keeps fixed dark colors: a light background setting leaves the title near invisible (U10.2 rest, U5.2).
- Choices have no display labels yet (`beam`, `serif`); the U6.6 screen needs them.
- Not checked: block caret contrast on light themes, blink pause behavior by eye, reduced motion with the OS setting on.
- Every slider move writes localStorage; small JSON, no debounce.
- No undo/cancel helper for a settings screen; cancel = `set(key, previous)`. Add a snapshot restore if U6.6 needs "Cancel all".
- Colors without alpha; themes (U10.5) may need it.
