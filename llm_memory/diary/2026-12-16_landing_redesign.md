# 2026-12-16 Landing redesign from olive design proposal

## Done
- Logo `logo/zt.svg` moved to `presentation/assets/logo.svg`. Fills use `var(--logo-ink)` / `var(--logo-leaf)` with fallbacks, so inline copies follow the theme.
- Landing (`index.html`), `widgets.html`, STYLE.md example: `brand__mark` "m" replaced by `<img class="brand__logo">`. Favicon on landing and `app/index.html`.
- App bar (`src/ui/App.svelte`): logo inlined via `?raw` + `{@html}`; `src/style.css` `.brand__logo` sets `--logo-ink`, `--logo-leaf` (light-dark).
- `presentation/styles.css`: olive primary `#4a5a1c`, new `--color-leaf` (title em, §, ribbons, current item), accent red only for slips. New `.theme-forest` + `.section--themed` (How it works band), `.contents--columns` (3 columns with vertical rules, stacked under 900px). Titles weight 500, hero 600. Demo typed glyphs get wash background; `--text-reading` slightly larger.
- `<em>` added to "at a time." and "not a wall." (text unchanged).
- STYLE.md token table and rules updated.

## State
- Screenshots checked at 1280 and 500 px; no horizontal overflow. `tsc` and `svelte-check` 0 errors.

## Remains / warnings

## Rename to Zen-type
- User-visible "Marathype" became "Zen-type" (lowercase "zen-type" in brand names): landing, widgets, STYLE.md, styles.css header, demo SVGs, app title, app bar, two main.ts messages, package.json and package-lock name.
- Then, on user request, storage ids renamed too, without migration: IndexedDB `zen-type`, `zen-type:*` localStorage keys, BroadcastChannel `zen-type`, lock `zen-type-writer`, console helper `zenTypeRebuildStats`. Old browser data under `marathype` no longer loads.
- Not renamed: folder `marathype/` (holds the repo and the memory path); absolute paths in `fixtures/books/*/*.json` follow it.
- `tsc` passes; `storage.idb.test.ts` 2/2, `rebuild.idb.test.ts` 2/2. `settings.test.ts` 9/10: palette test fails on `--shadow-color`, pre-existing since commit 93a6bfe.
- App palette (`src/style.css`) still ink-blue; only the logo changed there.
- Contrast of new pairs computed by hand, not with check_contrast.py.
