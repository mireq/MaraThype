# 2026-12-15 Ink & Proofmark style

## Done
- Installed tastemaker skill: cloned to `~/temp/-home-mirec-Documents-Praca-python-marathype-web/tastemaker/repo`, copied `skills/tastemaker` to `~/.claude/skills/tastemaker`.
- `generate_palette.py --mood elegant` gave only beige/brown palettes close to the old look; palette hand-picked instead (ink blue `#22406b`, vermilion `#b4361e`, paper `#f5f2ea`), light and dark checked with `check_contrast.py --matrix`.
- Rewrote `presentation/styles.css` (tokens, BEM blocks, app widgets) and `presentation/index.html` (same copy, BEM classes, `§` running heads, contents list, proof sheet, ribbon).
- New `presentation/widgets.html` (catalog: tokens, controls, book list, chapter list, settings, typing light/dark, states) and `presentation/STYLE.md` (manual for agents: tokens, contrast contract, BEM rules, widget markup, page recipes, checklist).
- Checked in Chrome at 1366px and 500px: no overflow. anti_slop_scan passed; audit_motion: 0 HIGH (2 MEDIUM loops: caret blink, skeleton).

## Warnings
- `system-ui` resolves to Iosevka (monospace) on this machine; sans stack avoids it.
- Ribbon-before-cover fix in widgets.html not re-screenshotted.
- Skipped tastemaker parts: GSAP, photo/illustration fetch, `.tastemaker/` lock and logs in repo (STYLE.md serves as lock).

## Remains
- Token port done, see U5.9 section below.

## U5.9 token port (later same day)
- `src/style.css` rewritten: Ink tokens (fonts, `--text-*`, `--space-1..24`, radius, rule, focus ring, motion) on `:root`; palette in one `light-dark()` block under Ink names (`--color-paper`, `--color-ink`, …); sepia sets only paper, surface, ink, ink-muted, pending, rule.
- Reader colors keep their names but derive from Ink: typed = ink, caret = primary, error and extra = accent, skipped = primary; error and extra background `#f1ddd5` / dark `#3d2522` (not in the manual; contrast not checked with the script).
- Errors get the proofreader wavy underline via `::highlight(errors)`; hidden error display removes it.
- Widgets ported now: base, helpers (`.wrap`, `.label`, `.muted`, `.mono`, `.kbd`, `.visually-hidden`), brand, app bar, page head, button, text link, empty state, notice. Rest (crumbs, cards, chapter list, settings fields, typing surface, session line) comes with each U6 screen.
- Settings (`settings.ts`): color settings point at Ink names. Removed keys `headingColor`, `hintColor`, `ruleColor`, `dialogBackground` (merged into ink, ink-muted, rule, surface); added `primaryColor`, `primaryStrongColor`, `onPrimaryColor`, `washColor`. `accentColor` now means Ink accent (vermilion), not the old gold link color: an old stored override changes meaning.
- Test now reads palette names from the `light-dark()` block. `settings.test.ts` 10/10 pass, `tsc` clean. Screenshots of `#/library` and typing page in Chromium look right.
- Global reduced motion now covers all transitions, via `data-motion` (`reduce`, or `system` plus media query).

## Remains
- Typing page (`main.ts` markup) still uses legacy element rules; replaced by `.typing` in U6.4.
