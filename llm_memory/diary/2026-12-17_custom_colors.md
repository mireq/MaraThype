# Custom colors per color scheme

## Problem
A color setting was one hex for both schemes. Overriding one color of a contrasting pair (for example page text set to the dark-theme ink) gave light-on-light controls after switching from dark to light. The settings panel also took the overrides.

## Done
- `src/style.css`: theme colors are now `--theme-<variable>` on `:root` (sepia overrides those). A second `:root` block composes each palette variable as `light-dark(var(--<variable>-light, var(--theme-<variable>)), var(--<variable>-dark, …))`. Switching scheme needs no script.
- `.settings-panel` resets the 12 base `--color-*` variables to `--theme-*`, so color settings reach only the typing area.
- `src/settings/settings.ts`: every color key now writes `--<variable>-light`; 19 new `<key>Dark` keys write `--<variable>-dark`. `SETTINGS_FORMAT_VERSION` is 2; `parseSettings` copies a version 1 color into its Dark key too (it used to apply in both schemes).
- `src/ui/typing.ts`: pickers edit the key of the scheme in use (theme `dark`, or `system` with dark preference; sepia counts as light). The reset button is a circle-arrow icon, shown only when that scheme's color is set. Pickers read their default from `--theme-*`.
- `src/settings/settings.test.ts`: palette test checks a light and dark setting per `--theme-*` variable and the composed rule; new test for the version 1 migration.

## State
- `node --test src/settings/settings.test.ts`: 12 pass. `npx tsc --noEmit` clean.
- Browser: dark overrides stay out of light and the reverse; old saved colors migrated to both schemes; panel uses theme colors in light, dark and sepia.

## Warnings
- The Colors group settings for panel background, buttons and hairlines no longer change the settings panel; they change only controls in the typing area.
- The top bar sits in the typing area, so it takes custom colors.
