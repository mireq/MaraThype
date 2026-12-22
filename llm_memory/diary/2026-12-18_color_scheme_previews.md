# 2026-12-18 Color scheme previews (U6.6)

## Done
- `settings.ts`: new `colorMode` choice (`scheme` default, `custom`), `data-color-mode` on root. Format version 4: saved settings before v4 with any color set load as `custom`, so existing overrides keep showing.
- `style.css`:
  - Scheme selectors `:root[data-color-scheme=…]` became `:is(:root, .scheme-preview)[data-color-scheme=…]` (same specificity 0,2,0, so `data-theme` still loses to single-variant schemes).
  - Base theme block now `:root, .scheme-preview`: a preview restarts from the default palette, never inherits the scheme in use.
  - `.settings-panel, .scheme-preview, :root[data-color-mode="scheme"]` reset `--color-*` to `--theme-*`; a second block resets reader colors (typed, caret, error, skipped, extra). So scheme mode ignores user color overrides without deleting them.
  - Preview styles: two stacked variants, light one `color-scheme: light`, dark one `color-scheme: dark` clipped to the lower-right triangle. Reuses `.meter`. Option frame keeps panel colors; `.scheme-list .scheme-option` needs two classes to beat `button:not(.button)`.
- `typing.ts`: colors group = theme segmented, palette segmented, scheme list (scheme mode) or pickers (custom mode). Pickers added: error text, error background, label (head/foot, WPM), button and link (meter fill), hairline (meter track).
- Single-variant detection: JS reads computed `color-scheme` of each preview on panel open; not `light dark` means single. Found: sepia, yellow, turbo-vision, matrix, dracula.

## State
- `npx tsc --noEmit` clean; `settings.test.ts` 14/14 pass (new v4 migration test).
- Chrome check: previews render, Dracula click applies, custom mode shows 10 pickers, override applies only in custom mode, preview of Default unaffected by root scheme.

## Remaining / warnings
- Custom mode hides the scheme list; the base scheme for custom colors is the one last picked in scheme mode.
- Picker labels come from the registry ("Label color", "Button and link color", "Hairline color") and do not name the WPM or progress bar.
- Unchecked: Firefox, narrow (bottom panel) layout.
