# Color schemes and settings previews

Added U5.11 and the corresponding U6.6 preview controls. U7.4 now covers every variant. U9.5 already calls for screenshots of each theme. The existing Sepia preset stays available. This was a planning task only.

## Palette sources

- [Dracula specification](https://draculatheme.com/spec) and [repository](https://github.com/dracula/dracula-theme). Use the official dark palette with background `#282A36`, foreground `#F8F8F2` and selection `#44475A`.
- [GitHub for VS Code](https://github.com/primer/github-vscode-theme). Use Light Default and Dark Default for a neutral, crisp pair with blue accents.
- [Solarized for Vim](https://github.com/altercation/vim-colors-solarized/blob/master/colors/solarized.vim). The light cream and deep teal backgrounds use the same accent palette. See the [original project](https://github.com/altercation/solarized).
- [Catppuccin for Neovim](https://github.com/catppuccin/nvim). Use [Latte and Mocha](https://catppuccin.com/palette/) for soft pastel accents on light and dark backgrounds.

All four projects publish under the [MIT license](https://opensource.org/license/mit). Preserve each upstream copyright and permission notice when adapting their work. Matrix and Turbo Vision are requested visual references. No third-party implementation was selected for either.

## 2026-12-18: inspiration only

User decision: do not copy these schemes. Use them and Monkeytype themes as inspiration for own palettes with own names. With no copied values, no upstream license notices are needed; the notice subtask was dropped from U5.11.

Monkeytype ([settings](https://monkeytype.com/settings), [themes.ts](https://github.com/monkeytypegame/monkeytype/blob/master/frontend/src/ts/constants/themes.ts)) is GPL-3.0, so copying its values is ruled out anyway.

- Color slots per theme: `bg`, `caret`, `main`, `sub`, `subAlt`, `text`, `error`, `errorExtra`, `colorfulError`, `colorfulErrorExtra`. Cross-check the U10.5 slots against this list, mainly a separate caret color and a secondary surface (`subAlt`).
- Themes sorted alphabetically; light variants use a `_light` suffix.
- Range runs from calm (blueberry light, rose pine dawn, nord) to wild: saturated backgrounds (miami pink `#f35588` with cyan accent, a red-and-yellow flag theme, vaporwave lilac), neon on black (husqy purple), pastels (beach, bento).
- Naming (user): generic hue schemes (Green, Blue, Purple, Red, Yellow dark only, Gray, Olive, Orange, open list) have no source; each derives light and dark backgrounds and typed text from one hue. Inspired schemes (Matrix, Dracula, Catppuccin, Solarized, GitHub) give both variants only where their source has both. Turbo Vision keeps its name, original DOS colors, single variant.
- Update (user): inspired schemes may use official names, and official hex codes where no legal problem. Monkeytype copies official hex codes with no per-theme credit; still, the four sources are MIT, so ship their notices when using their values. "GitHub" is a trademark with its own usage rules; Matrix has no official palette.
- GitHub scheme dropped (user).
- Unchecked: the settings page itself; the fetch returned only a CSS error page, so the picker UI was not seen.

## 2026-12-18: implementation

- `colorScheme` choice setting (`data-color-scheme`) in `src/settings/settings.ts`, 16 schemes: default, high-contrast, sepia, green, blue, purple, red, yellow, gray, olive, orange, turbo-vision, matrix, dracula, catppuccin, solarized. `theme` keeps only system, dark, light.
- Settings format 3: a saved `theme: 'sepia'` becomes `theme: 'light'` plus `colorScheme: 'sepia'`; test in `settings.test.ts`.
- `src/style.css`: scheme rules after the `data-theme` rules. Single-variant schemes (sepia light; yellow, turbo-vision, matrix, dracula dark) set `color-scheme`, so Auto/Dark/Light has no effect on them.
- Hue schemes: one shared rule in oklch with `--scheme-hue`, `--scheme-chroma` (gray .15, olive .7) and `--scheme-accent-hue` (30; red 85, orange 350, so errors differ from the scheme hue).
- Official hex codes: Dracula, Catppuccin Latte/Mocha, Solarized. Changes for contrast: Dracula pending `#9aa3c9` (spec comment `#6272a4` is about 3:1); Catppuccin Latte pending is subtext1; Solarized pending one grey step darker/lighter, buttons `#1f6fa8` light and cyan `#2aa198` with `#002b36` text dark (Solarized blue under its own text was 3.41:1).
- Turbo Vision: CGA blue `#0000aa`, grey pending `#aaaaaa`, yellow typed text and caret `#ffff55`, cyan buttons.
- `THIRD_PARTY_NOTICES.md` at the repo root: MIT text plus copyright lines, read from the upstream LICENSE files (Dracula 2023 Dracula Theme, Catppuccin 2021 Catppuccin, Solarized 2011 Ethan Schoonover).
- Settings panel: a "Color scheme" select in the Colors group (U6.6 preview buttons still open). Color pickers now pick the light or dark key from the computed `color-scheme`, and read hex through a drawn canvas pixel, because `oklch()` has no hex in `fillStyle`.
- Fix found on the way: `--rule`, `--rule-strong` and `--focus-ring` resolve on `:root`, so a scheme leaked its border colors into the library and other `.app-page` pages. `.app-page` now re-declares them.
- Contrast measured in Chromium for every scheme and variant: pending 4.56 to 10.02, typed 10.57 to 21, error 3.25 to 11.25, control borders 2.95 to 13.08 (sepia 2.95, unchanged from before), button text 4.79 or more except Solarized. Unchecked: Solarized buttons after the fix were estimated at about 4.8 to 4.9, not measured.
- Remaining: bolder Monkeytype-style schemes; ship `THIRD_PARTY_NOTICES.md` in the build; Firefox and Safari not checked.

## 2026-12-19: bold schemes

- Four own palettes appended to `colorScheme` choices and `src/style.css` after Solarized: `pink` (saturated magenta paper `#a3104f`, white typed, cyan caret and buttons, yellow errors; dark only), `crimson` (red paper `#9e1b1b`, yellow typed, cyan errors; dark only), `neon` (near-black `#0b0614`, neon cyan typed, purple buttons, magenta caret; dark only), `pastel` (mint paper with pink buttons light, dusky lilac with mint buttons dark).
- A saturated paper sits mid-lightness, so only light text on a deep tone reaches 4.5:1; that is why the saturated schemes are dark only.
- Contrast script: `~/temp/-home-mirec-Documents-Praca-python-marathype-web/color-schemes/contrast.mjs <style.css> <scheme>...` (hex-only schemes). Results: pending 4.83 to 6.05, typed 6.14 to 15.76, error vs paper 4.82 to 6.90, button text 6.88 to 11.62, borders 3.41 to 3.87. All pass.
- Script also flags pre-existing fails beyond U7.4: Catppuccin light caret 2.34 vs paper; Solarized dark and Turbo Vision error text vs error background 2.93 and 2.47. Not changed.
- Chromium: previews render, the three dark-only schemes get `data-single-variant`, Pastel splits diagonally; Pink applied to the reader works.
- Weak spot: Pink pending (pale pink) and typed (white) differ less than in other schemes.
