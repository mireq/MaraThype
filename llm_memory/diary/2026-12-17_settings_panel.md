# 2026-12-17 Typing bar menu and settings panel

User did not like the book UX: crowded bar with boxy selects and six text buttons. Asked for a muted settings icon, settings as a window beside or under the book (not a page), and a menu of Books, Chapters, Settings, Intro.

## Done
- `src/ui/typing.ts`: bar is now a muted logo (opacity .55, links `#/`) plus menu: Books (`#/library`), Chapters (`#/book/<id>`, href set in `loadBook`), Settings (button with stroke gear SVG, `aria-expanded`, toggles panel), Intro (`../?home`).
- New `<aside id="settings" class="settings-panel">`, non-modal. Groups: Text (A−/A+, Narrower/Wider as `.segmented`), Book (book select, chapter select, Open EPUB). Book group is a shortcut until U6.1/U6.3.
- Close button and Escape in panel close it and focus the typing input. `menuEntry` (Escape target from reader) is now the Books link, not the logo.
- `src/style.css`: panel fixed right, `--settings-width: 20rem`; `.typing` gets `padding-right` so the text reflows instead of hiding. Below 40rem (panel would exceed 50% width) it is a bottom panel, max 50dvh, page gets `padding-bottom: 50dvh`, typing hint hidden. Ported `.segmented`, `.field`, `.settings-group` from `presentation/styles.css` in a compact form. Bar lost its bottom border.
- Router: `settings` screen removed; `#/settings` now parses as missing. Test updated.
- `App.svelte` app bar: Books, Chapters (current or last book), Intro. Settings and About links dropped from it (panel lives only on the typing page; About route stays).

## State
- `npx tsc --noEmit` clean. `node --test src/ui/router.test.ts`: 3 pass.
- Checked in Chrome at 1400x850 and 420x820 (light and dark): panel opens, text reflows, A+ changes `--reader-font-size`, Escape closes and refocuses input.

## Remains / warnings
- Large empty band above the first line in scroll mode (caret line kept mid-screen) — not changed; may be worth a look.
- U6.6 remainder: registry-generated fields, search, fade-on-interaction.
- Firefox not checked. Panel open state is not remembered across reloads.

The panel now follows the presentation settings example with a serif title, ruled sections and live size and width values. Text and Progress use native collapsible groups in a scrollable area below a fixed heading. The sidebar grows from 20 to 29 rem. Narrow screens use the bottom half. The three existing options remain available, including Show and Hide for the position indicator.

Compared the rendered widget sheet and panel. Checked Chrome at 320, 390, 641, 1000 and 1280 px, including light and dark themes, keyboard disclosure, live steps and Escape. TypeScript, pagination and diff checks passed.

## U10.6

Connected font, colors, error marks and caret controls. Added independent progress, session WPM and accuracy, error count, ghost pace and visual metronome settings. Chapter progress and error marks stay visible by default. Ghost starts at 60 WPM and metronome at 120 BPM when enabled. Live counts use immediate key verdicts, so committed stats can differ. The ghost starts from the current chapter position. Beat offset recording remains under U13.4.

Scoped the palette check to the reader theme. Refreshing swatches on panel open fixed an initial black background swatch. Checked desktop and mobile Chrome, idle pause, color resets, movement and persistence. Pagination, 11 settings tests, 3 clock tests, TypeScript and diff checks passed.

## Settings follow-up

The original settings selects missed the chapter picker wrapper and its arrow. Reused the wrapper and responsive styles, added font previews, and widened the font field after a long name wrapped at 320 px. Ghost pace hides while the ghost is off. WPM can use the session average or the last minute of active typing. Accuracy stays session-wide.

Added the existing correct-key sound toggle. Replaced the visual pulse with a looping Web Audio buffer. Chrome checked the key click, 90 BPM loop duration, blur stop, controls and saved choices. Checked font menus at 320 and 1080 px. TypeScript, 15 targeted tests, pagination and diff checks passed. Speaker output was not checked.

## Font samples and sound feedback

The WPM selector now hides with live statistics. Replaced native font options with a popover showing the same phrase in each font. Checked selection and previews in Chrome and Firefox. The original metronome was silent on toggle and reused the key sample. It now starts on toggle with a separate 1200 Hz tone and follows the idle pause after typing starts. Chrome Web Audio measured two beats in 650 ms at 120 BPM and distinct peak amplitudes with both sounds enabled. Headless Firefox kept the audio context suspended for both sounds. Speaker output remains unchecked. TypeScript, 15 targeted tests, pagination and diff checks passed.

## App menu

The app menu opens the reader with Settings visible. It uses the book on the Chapters page or the last opened book, with the current or stored chapter. A fresh visit opens Pride and Prejudice, chapter 1. The reader replaces the settings link with the normal chapter URL. The menu wraps below the brand on narrow screens.

Verified the fallback, chapter 3 resume before and after reload, and changing books from Chapters in Chrome. The menu fits at 320, 375 and 600 px. Library cards still extend beyond 320 px. Router tests, pagination, TypeScript and diff checks passed.

## App color mode

Added Auto, Dark and Light under Colors using the existing theme setting. Auto follows the system. Verified in Chrome that the reader, home, library and chapter list use the selected mode and the presentation stays independent. Checked the panel at 320 and 1080 px, saved selection across reload, and live changes to the system preference. All 11 settings tests, pagination, TypeScript and diff checks passed.
