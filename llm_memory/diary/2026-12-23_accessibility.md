# 2026-12-23 Accessibility (U7)

## Done
- `scripts/a11y.check.ts` (new, run `node scripts/a11y.check.ts` with Chrome): Vite dev server + Playwright.
	- axe-core (new dev dependency) on landing, home, library, book, statistics, typing setup, typing, settings panel. Rule sets wcag2a/aa, wcag21a/aa, wcag22aa, best-practice.
	- Focus rings: Tab through each screen (max 60 stops), compare outline, box-shadow, border color and `::after` box-shadow of the element and its parent focused vs blurred. `#input` exempt (caret shows focus).
	- Reflow: no horizontal scroll at 640 px (200% zoom of 1280) and at 1280 px with root font size 200%.
	- F2 announcement: text in `#announcer` is part of the opening text.
	- Contrast for all 20 schemes × light/dark via canvas sRGB: pending and typed text vs paper ≥ 4.5, error color vs paper ≥ 3 (underline). Error text vs error background only warns.
- Letter spacing setting (`letterSpacing`, 0 to 0.3 em, step 0.025, `--letter-spacing`), slider under word spacing. No settings version bump: addition only.
- Hidden polite live region `#announcer` in the typing screen; `announce()` and `sentenceAt()` exported from `src/reader/reader.ts`.
	- F2 in the typing sink reads the sentence at the cursor (Intl.Segmenter, sentence granularity, within the paragraph). Decision by Claude: F2 types nothing on any layout and is no common browser shortcut.
	- Resume announces "Typing resumed." when a pause marker was written. Pause already shows the session summary in `.session-line` (role=status); chapter end uses `#chapter-result` (role=status).
	- `#input` described by `#typing-keys` (visually hidden: F2 and Escape).
- axe fixes:
	- Landing demo link: aria-label replaced with visually hidden text; demo text `aria-hidden` (description stays in `aria-describedby`).
	- Scheme buttons: aria-label replaced with visually hidden name; preview `aria-hidden`.
	- Typing screen: visually hidden `h1#typing-heading` in `main`, set to the book title.
	- Book card cover author: removed `opacity: .85` (contrast on one generated cover).
- Landing header nav wraps (`flex-wrap`) instead of overflowing at 200% text size. Normal size looks unchanged (screenshot).

## State
- `node scripts/a11y.check.ts`: passed. `npx tsc --noEmit` clean. `settings.test.ts`, `imports.test.ts` pass.
- Reflow at 320 px (scratch script): no horizontal scroll on any screen.

## WCAG 2.2 AA audit (U7.9)
Failures by success criterion:
- 1.4.3 Contrast (Minimum): error text on error background below 4.5:1 in 18 variants. Worst: turbo-vision 2.47 (both), solarized dark 2.93, solarized light 3.36. Others 3.84 to 4.25: default light, sepia light/dark, green/blue/purple/red/gray/olive/orange light, dracula light/dark, catppuccin light, pastel light.
- 2.2.2 Pause, Stop, Hide: landing demo types in a loop forever with no pause control. Only `prefers-reduced-motion` stops it. Fixed: "Pause animation" / "Play animation" ghost button under the demo page (`.hero__demo` wrapper, hidden under reduced motion). The a11y check asserts that pause stops and play resumes the demo. Screenshots at 1280 and 390 px look fine.

Passed by automated check: 1.1.1, 1.3.1, 1.4.3 (other text), 1.4.10 (320 px), 1.4.11 (error underline), 2.1.1 (Tab reaches controls), 2.4.7, 2.5.8 (axe target-size), 4.1.2, 4.1.3 (status roles).

Logical tab order: checked by hand by the user, looks good.

Not checked:
- 2.4.11 Focus Not Obscured: sticky header and foot may cover focused controls.
- 1.4.12 Text Spacing with the WCAG override values.
- Real screen reader (NVDA, VoiceOver, Orca) for F2, resume and pause announcements.
- Firefox and Safari.
