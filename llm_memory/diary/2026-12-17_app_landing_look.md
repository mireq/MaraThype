# App pages take the landing look (2026-12-17)

## Done
- `src/ui/App.svelte`: non-typing pages wrapped in `.app-page`; header switched from `.app-bar` to landing `.site-header` (wrap, strong rule, sans lowercase "zen-type", 44px logo); new `.site-footer` with landing copy.
- `src/style.css`: `.app-page` re-declares the landing light palette (plus `--color-leaf`, `--color-cta` moss), so `data-theme`, sepia and user color overrides on `:root` reach only the typing screen. Ported `.site-header*`, `.running-head*`, `.site-footer*`. Footer uses `presentation/assets/wash-top.svg` as the wave separator. `.page-head__title` weight 500 plus leaf italic `em`. Primary button in `.page-head__actions` is moss. Removed unused `.app-bar`, `.app-bar__nav`, `.home__title`; `.app-bar__link` kept for the typing bar.
- `src/ui/HomePage.svelte`: shelf titles are `§ n` running heads; title emphasis "Choose a *book*", "Welcome *back*".
- `presentation/STYLE.md` page recipe updated.

## State
- Checked by screenshot: home, book page at 1366px; library at 500px in system dark mode (app stays light); typing screen still dark.

## Dark mode (later the same day)
- `.app-page` palette now uses `light-dark()` with landing `:root` and `.theme-dark` values; `color-scheme` inherits from `:root` (system or theme setting; sepia counts as light). Sepia and custom colors still reach only the typing screen.
- Dark moss CTA `#8c9d48` (hover `#a3b85a`) with dark on-primary text: 6.06:1. `#a3b85a` looked too loud.
- Footer wave: inline SVG in `App.svelte` (paths from `wash-top.svg`), fills via classes and `--wave-sand-*`, `--wave-crest`; the paper rect dropped, footer background is a gradient that starts the wash under the wave. `wash-top.svg` no longer used by the app.
- Checked by screenshot: home and book page dark at 1366px, library light at 500px (no horizontal scroll).
- Unchecked: `data-theme="dark"` with system light (relies on `color-scheme` inheritance).

## Search icon
- `.search::before` was a bare ring (read as "o"). Added `::after` handle, lens .7rem; same change in `src/style.css` and `presentation/styles.css`. Checked at 3x zoom.
- Seen, not fixed: at 500px the shelf filter wraps "Recently opened" to a second row; search is 40px tall next to the 44px Import button.

## Book grid alignment
- Progress line shifted when titles wrapped to different line counts. Fix in `style.css`: `.book-card` `flex: 1`, `.book-card__meta` `margin-top: auto`; dropped `.book-grid__item > .button { margin-top: auto }`. Measured at 500px: 1-line and 2-line cards share progress top and button top.
