# Reader UI and input

## Objective
Show a calm, book-like page where the user types the text in place. Every keystroke paints in under 16 ms on a mid-range laptop. Input works for any keyboard layout, dead keys and IME, without blocking the user's own shortcuts. Desktop first; phones are a secondary target with mobile layout, Bluetooth keyboards and PWA (user, 2026-12-09). Almost every visual and behavior is a user setting, like monkeytype.

## Suggested order
Ticks show finished epics. Counts include tasks and subtasks (2026-12-23).
1. [x] U1 Project skeleton (16 of 16) — TypeScript, build and static deploy unblock all other work. — [diary](../diary/2026-12-17_reader_split.md)
2. [x] U2 Input capture (21 of 21) — the riskiest part; validate the event model on 3 browsers before any visuals depend on it. — [diary](../diary/2026-12-16_escape_menu.md)
3. [x] U3 Text surface and rendering (13 of 13) — makes the engine visible; needs U2 events and the E output schema. — [diary](../diary/2026-12-17_reader_titles.md)
4. [x] U4 Performance harness (6 of 6) — [diary](../diary/2026-12-23_roadmap.md)
5. [x] U6.3 book page, then U6.1 + U6.11 library, plus U6.9 home — raised above all other open work (user, 2026-12-17); they free the settings panel from the book and chapter selects and the EPUB upload. Data deps S2.5, S3, S3.12 are done.
6. [x] U16 Writing modes and navigation (8 of 8) — decides how the surface scrolls or pages; settle it before more visuals build on the U3.9 reading line. — [diary](../diary/2026-12-17_reader_navigation.md)
7. [x] U10 Settings system (21 of 21) — [diary](../diary/2026-12-23_roadmap.md)
8. [x] U5 Calm design system (19 of 19) — [diary](../diary/2026-12-23_roadmap.md)
9. [x] U17 Whitespace display (4 of 4) — [diary](../diary/2026-12-17_whitespace.md)
10. [ ] U6 Screens (38 of 41) — book language filtering can proceed independently of storage protection.
11. [x] U18 PDF page view — [diary](../diary/2026-12-24_pdf_page_view.md)
12. [x] U7 Accessibility (12 of 12) — [diary](../diary/2026-12-23_accessibility.md)
13. [x] U8 Offline / PWA (6 of 6) — app installs and works offline.
14. [x] U11 Reader mode (2 of 2) — cheap once the text surface and U16 pagination exist.
15. [ ] U13 Live aids (9 of 10) — S9.5 records beat timing. U13.4 can use it.
16. [x] U15 Word speed praise (7 of 7) — [diary](../diary/2026-12-22_word_praise.md)
17. [ ] U12 Statistics charts (10 of 12) — only the suggested U12.5 drill remains. — [diary](../diary/2026-12-23_roadmap.md)
18. [x] U14 Mobile layout (4 of 4) — Unchecked: touch reader mode on a real phone. — [diary](../diary/2026-12-24_touch_reader.md)
19. [ ] U9 Test automation (0 of 7) — grows with each epic; the full cross-browser matrix is last.
20. [ ] U19 Translation support (1 of 3) — Wuchale chosen for the app.

## U1. Project skeleton
- [x] U1.1 Vite + TypeScript (strict) project, `base: './'` so the build runs from any subpath. — [diary](../diary/2026-12-14_project_skeleton.md)
- [x] U1.2 Folder layout: `engine/` (E, DOM-free), `store/` (S), `book/` (B), `reader/` (hot path, framework-free), `ui/` (screens). — [diary](../diary/2026-12-17_reader_split.md)
    - [x] Move `src/lib/` into `engine/`, `store/`, `book/` — [diary](../diary/2026-12-14_project_skeleton.md)
    - [x] Split `main.ts` into `reader/` and `ui/` (needs U2, U3). — [diary](../diary/2026-12-17_reader_split.md)
- [x] U1.3 Lint rule: `reader/` must not import the UI framework or any DOM-heavy library. Decision: a `node --test` check, no ESLint. — [diary](../diary/2026-12-16_reader_import_rule.md)
- [x] U1.4 Serve the static build from the user's own server: hashed assets immutable, `index.html` and service worker not cached. Public hosting is out of scope (user, 2026-12-09).
    - [x] Landing page at the site root, app at `app/`, books at `books/`. — [diary](../diary/2026-12-16_landing_root.md)
    - [x] Server cache rules: configured on the user's server (user, 2026-12-16). Deploy: both `index.html` and `app/index.html` are not cached; `assets/*` immutable; `books/*` not hashed, so short cache or revalidate.
- [x] U1.5 Self-hosted web fonts (OFL), `font-display: swap`, system stack as fallback, preload the default book font.
    - [x] Download from Google Fonts at dev/build time into a gitignored folder; never load from Google at runtime. Decision: fonts not in git (user, 2026-12-16). Unchecked: font choice Literata, Inter, JetBrains Mono picked by Claude. — [diary](../diary/2026-12-16_fonts.md)
    - [x] Reader font choices: Courier Prime, Fira Mono, DejaVu Sans, Roboto, Roboto Mono, Iosevka, OpenDyslexic, Ubuntu, Ubuntu Mono, Montserrat, plus Atkinson Hyperlegible Next, Lexend, Andika, IBM Plex Mono, Source Serif 4 (suggested by Claude, approved). Decision: ligatures off in reader text. — [diary](../diary/2026-12-16_fonts.md)
    - [x] E-book serif choices: Charis SIL, Gentium Book Plus, Libre Baskerville, Lora, EB Garamond, Merriweather, PT Serif, Noto Serif, Georgia (system only). — [diary](../diary/2026-12-16_fonts.md)
    - [x] E-book sans choices: Noto Sans, Open Sans, Lexend Deca, Bitter, Fira Sans, Source Sans 3, PT Sans, Verdana (system only). Decision: every font must cover Latin-2 letters; all pass. — [diary](../diary/2026-12-16_fonts.md)
    - [x] Preload the default book font. Unchecked: preload reuse in a browser. — [diary](../diary/2026-12-16_fonts.md)
- [x] U1.6 Hash router: works on any static host with no rewrite rules. Decision: routes from `presentation/STYLE.md` §5: `#/`, `#/library`, `#/book/<id>`, `#/book/<id>/<chapter>`, `#/settings`, `#/about` (user, 2026-12-15). Decision: chapter is 1-based in the URL. — [diary](../diary/2026-12-15_app_shell.md)
- [x] U1.7 App shell: Svelte 5 installed, root component switches screens by route, `.app-bar` on every app page except typing (needs U1.6). Unchecked: Firefox. — [diary](../diary/2026-12-15_app_shell.md)

## U2. Input capture
- [x] U2.1 Hidden but focusable `<textarea>` input sink, placed at the caret position (IME popup appears next to the text). — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.2 Attributes: `autocomplete=off autocorrect=off autocapitalize=off spellcheck=false`, `enterkeyhint=next`, `aria-label`. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.3 Characters come only from `beforeinput`/`input` data, never from `keydown.key` (layout-independent). — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.4 `keydown` records `code`, `key`, `repeat`, `timeStamp` in a short queue; pair each with the next input char for heatmaps (needs S2). Decision: one pending key, not a queue; the raw log stores code and modifiers. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.5 Composition: ignore `input` while `isComposing`; commit `compositionend.data` as one or more chars. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.6 Dead keys: `key === "Dead"` only records the code; the composed char arrives via input or compositionend. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.7 Sink reset: clear textarea value after each committed input, never during composition. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.8 Mobile: Bluetooth keyboards use the desktop path; on-screen keyboards keep 1 sentinel char in the sink so `deleteContentBackward` fires. Decision: the sink always holds the sentinel, on every device. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.9 Block `insertFromPaste`, `insertFromDrop`, `insertReplacementText` (autocorrect), `insertFromYank`. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.10 Backspace and Ctrl/Alt+Backspace (`deleteWordBackward`) mapped to engine delete commands (needs E). Decision: word delete allowed. Decision: word delete erases trailing whitespace, then back to the previous whitespace, and may cross into committed keys. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.11 Autorepeat: ignore repeated printable keys, allow repeated Backspace. Decision: user can switch in settings.
    - [x] Block repeated printable keys and Enter; Backspace and shortcuts repeat. — [diary](../diary/2026-12-14_input_capture.md)
    - [x] Settings switch for `InputAdapter.allowRepeat`: `allowRepeat` setting, saved and synced. The visible control comes with the U6.6 screen. — [diary](../diary/2026-12-14_settings_registry.md)
- [x] U2.12 Shortcuts pass through: any Ctrl/Meta combo except Ctrl+Backspace is not prevented; AltGr chars arrive via input. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.13 Caps Lock hint: `getModifierState('CapsLock')` plus 3 case-only substitutions in a row shows a quiet note. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.14 Focus loss (`blur`, `visibilitychange` hidden) pauses the session (needs S1); click or any key resumes. Decision: the resuming key also types. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.15 Escape opens the reader menu; Tab leaves the sink (keyboard users must be able to escape the trap).
    - [x] Tab leaves the sink. — [diary](../diary/2026-12-14_input_capture.md)
    - [x] Escape opens the reader menu. Decision: the menu is the typing top bar; Escape there returns to typing. Unchecked: Firefox. — [diary](../diary/2026-12-16_escape_menu.md)
- [x] U2.16 Enter sends `"\n"` to the engine; paragraph-end rule is decided by the engine (needs E). The rule itself is E4.2. — [diary](../diary/2026-12-14_input_capture.md)
- [x] U2.17 Input adapter emits one normalized stream `{char|cmd, code, t}` to the engine; unit-tested without DOM. — [diary](../diary/2026-12-14_input_capture.md)

## U3. Text surface and rendering
- [x] U3.1 Paragraph window: render current paragraph minus 3 to plus 6 from the in-memory book; one text node per paragraph (needs B1). Unchecked: one text node per inline run, not per paragraph, because paragraphs keep `<em>` and `<br>` (B1.3). — [diary](../diary/2026-12-16_paragraph_window.md)
- [x] U3.2 Window shift: add and remove paragraphs at edges outside the viewport; compensate the transform by measured height delta. Unchecked: Firefox, Safari. — [diary](../diary/2026-12-16_paragraph_window.md)
- [x] U3.3 `content-visibility: auto` with `contain-intrinsic-size` on paragraphs outside the active one. — [diary](../diary/2026-12-16_content_visibility.md). Unchecked: Firefox, Safari; no performance measurement.
- [x] U3.4 State colors via CSS Custom Highlight API, one `Highlight` per state, ranges over paragraph text nodes (needs E1 schema). — [diary](../diary/2026-12-17_reader_highlights.md)
- [x] U3.5 Range coalescing: contiguous chars with the same state share one Range; committed ranges are append-only. — [diary](../diary/2026-12-17_reader_highlights.md)
- [x] U3.6 Dirty-range update: per keystroke touch only ranges inside the engine's changed span. — [diary](../diary/2026-12-17_reader_highlights.md)
- [x] U3.7 Extra-char marks in an absolutely positioned overlay layer, anchored to the gap between two reference chars; zero reflow. — [diary](../diary/2026-12-17_reader_extras.md)
- [x] U3.8 Caret element in the overlay, positioned with `Range.getBoundingClientRect` of the next char; `transform` transition 70 ms. — [diary](../diary/2026-12-17_reader_caret.md)
- [x] U3.9 Fixed reading line: caret line stays at the vertical center of the writing area in continuous mode. Decision: always centered (user, 2026-12-09); on line change animate container `translateY` 180 ms. — [diary](../diary/2026-12-17_reader_caret.md)
- [x] U3.10 Show a browser upgrade message when `CSS.highlights` is unavailable. Decision: keep one renderer. — [diary](../diary/2026-12-17_reader_support.md)
- [x] U3.11 Reposition the caret and overlay in one animation frame after resize or font loading. Recheck every 5 seconds for missed events. — [diary](../diary/2026-12-17_reader_relayout.md)
- [x] U3.12 Resume: open at saved global offset, scroll target paragraph into the reading line without animation (needs S3). — [diary](../diary/2026-12-17_reader_resume.md)
- [x] U3.13 Chapter titles: body-text titles are typed like a paragraph; metadata-only titles show as a quiet heading row, not typed. Splits show as a quiet divider, not typed (user, 2026-12-09) (needs B2.8, B5.5). — [diary](../diary/2026-12-17_reader_titles.md)

## U4. Performance harness
- [x] U4.1 Instrument: `performance.mark` around engine call and render; aggregate p50/p95/max in a dev overlay. — [diary](../diary/2026-12-17_reader_performance.md)
- [x] U4.2 `PerformanceObserver` for `event` (Event Timing, `durationThreshold: 16`) and `long-animation-frame` in dev builds. — [diary](../diary/2026-12-17_reader_performance.md)
- [x] U4.3 Budget check script: replay 10 000 keystrokes on a real book via Playwright Chromium; fail on budget breach. Decision: fail if p95 main-thread work per key exceeds 8 ms or p95 input-to-paint exceeds 33 ms; 16 ms input-to-paint is below the browser floor (user, 2026-12-17). — [diary](../diary/2026-12-17_reader_performance.md)
- [x] U4.4 Benchmark the Highlight API on 1 000-char paragraphs at 4x CPU throttle. Unchecked: Firefox highlight cost. — [diary](../diary/2026-12-17_reader_performance.md)
- [x] U4.5 Memory check after 1 hour of scripted typing. No detached ranges or paragraph nodes observed. Active key history grows with typing. — [diary](../diary/2026-12-17_reader_performance.md)
- [x] U4.6 Move engine to a Worker only if U4.3 shows engine p95 over 1 ms (needs E4). Decision: no Worker; engine p95 stays far under 1 ms. — [diary](../diary/2026-12-17_reader_performance.md)

## U5. Calm design system
- [x] U5.1 Typography: serif book font (Literata or Source Serif 4), 19–21 px base, line-height 1.6, `max-width: 66ch`. Decision: Literata, 20 px, `ch` of the reader font. — [diary](../diary/2026-12-16_fonts.md)
- [x] U5.2 Themes: light, sepia, dark as presets of U10 CSS variables; follows `prefers-color-scheme` until the user picks one. Decision: `theme` setting (system, dark, light, sepia); color settings default to `''` (theme color), a hex value overrides the theme. — [diary](../diary/2026-12-14_themes.md)
- [x] U5.3 State styles: pending muted ink, typed full ink, error thin wavy underline in a muted warm tone; never red fill. Decision: keep vermilion accent and pale tint (STYLE.md red pencil); tint shows slips on spaces. — [diary](../diary/2026-12-17_state_styles.md)
- [x] U5.4 `prefers-reduced-motion`: caret and scroll transitions off, caret blink off. Decision: `motion` setting (system, reduce, allow) overrides the media query. — [diary](../diary/2026-12-14_settings_registry.md)
- [x] U5.5 Focus mode: hide all chrome; only text and caret; menu via Escape. Decision: opt-in `focusMode` setting, off by default, so the progress foot stays (U5.10). Unchecked: Firefox, Safari. — [diary](../diary/2026-12-17_focus_mode.md)
- [x] U5.6 Optional soft key sound, off by default, Web Audio, preloaded buffer, no sound on errors. Decision: `keySound` setting; tick is synthesized, no audio file; toggle comes with U6.6. Unchecked: sound in a real browser. — [diary](../diary/2026-12-17_key_sound.md)
- [x] U5.7 Gentle session end on pause or exit: "You typed 3 pages of Chapter 4." No score, no speed. — [diary](../diary/2026-12-17_session_summary.md)
- [x] U5.8 Font size control (A-/A+) and line width control, as U10 settings. Decision: buttons in the typing bar until the U6.6 settings screen. — [diary](../diary/2026-12-17_text_size_controls.md)
- [x] U5.9 Port the "Ink & Proofmark" tokens and widgets from `presentation/styles.css` into the app; theme presets and U10 color settings keep working. Decision: palette uses Ink names; widgets beyond the shell come with each U6 screen. — [diary](../diary/2026-12-15_ink_proofmark_style.md)
- [x] U5.10 Typing page takes the landing preview's style: running head, sticky foot with chapter progress. Decision: no page card, no ribbon (user, 2026-12-16). Unchecked: Firefox. — [diary](../diary/2026-12-16_fonts.md)

- [x] U5.11 Predefined color schemes for the reader and its controls (needs U10.5). [Inspiration sources](../diary/2026-12-17_color_schemes.md)
    - Decision: own palettes, only inspired by the listed schemes and by Monkeytype themes; never copy their hex sets. Name schemes by color, not by source (user, 2026-12-18).
    - Decision: a `colorScheme` setting beside the Auto/Dark/Light `theme`; sepia moved there (settings format 3).
    - [x] Default and High Contrast, each with light and dark variants. Keep the existing Sepia preset. — [diary](../diary/2026-12-17_color_schemes.md)
    - [x] Generic hue schemes: Green, Blue, Purple, Red, Yellow (dark only), Gray, Olive, Orange, more may follow. One picked hue each; derive good-looking light and dark backgrounds and typed text from it. No source scheme (user, 2026-12-18). — [diary](../diary/2026-12-17_color_schemes.md)
    - [x] Turbo Vision: keeps its name and the original DOS colors, single variant. Decision: no license applies to the color set (user, 2026-12-18). — [diary](../diary/2026-12-17_color_schemes.md)
    - [x] Schemes after Matrix and Dracula (dark only), and after Catppuccin and Solarized (light and dark, because their sources have both). Decision: official names allowed; official hex codes allowed where no legal problem; no GitHub scheme (user, 2026-12-18).
        - [x] Add the MIT notices of Dracula, Catppuccin and Solarized to a credits or license file when using their official hex codes. Unchecked: the notice file is not copied into the build.
        - [x] Matrix has no official palette: own colors.
    - [x] A few bolder schemes in Monkeytype's spirit: saturated backgrounds, neon accents, pastel pairs. Each still passes the U7.4 contrast check. Decision: Pink, Crimson, Neon (dark only), Pastel (light and dark). Unchecked: Firefox, Safari. — [diary](../diary/2026-12-17_color_schemes.md)
- [x] U5.12 Adjustable word spacing, as a U10 setting (user, 2026-12-18). Decision: extra space 0 to 1 em in 0.125 em steps, Tighter/Wider buttons in the Text group. — [diary](../diary/2026-12-18_word_spacing.md)

## U6. Screens
- [x] U6.1 Library: books in progress (title, percent), "continue" as the primary action (needs S3). Then the EPUB upload leaves the settings panel for the U6.11 drop zone. Unchecked: uploaded book cards, Firefox. — [diary](../diary/2026-12-17_book_page.md)
- [x] U6.2 Catalog: browse and download books, size shown before download (needs B4). Decision: no catalog screen or menu link; the library is the list, the download button sits on the book page (user, 2026-12-21). Unchecked: Firefox, Safari. — [diary](../diary/2026-12-21_catalog.md)
- [x] U6.3 Book page: chapter list with progress, WPM and accuracy per chapter; choosing a chapter opens the typing screen, which resumes at its own offset (needs S3.12, S2.5). Decision: then remove the book and chapter selects from the settings panel (user, 2026-12-16, moved from the bar 2026-12-17). Unchecked: Firefox, narrow layout; `reader-test.html` stops at an earlier, pre-existing failure. — [diary](../diary/2026-12-17_book_page.md)
- [x] U6.4 Reader screen: text surface plus a hidden-by-default top bar (book, chapter, menu). Decision: bar hides while typing, shows on hover or focus; selects and upload stay in it until U6.1 and U6.3. — [diary](../diary/2026-12-15_typing_screen.md)
- [x] U6.5 Stats views, only on request: session, global progress, keyboard map, combinations (U12). Decision: one `#/stats` page with a Stats link in the app header. Unchecked: Firefox, Safari, dark mode. — [diary](../diary/2026-12-22_stats_page.md)
- [x] U6.6 Settings screen generated from the U10 registry: grouped, searchable, each option with a live preview. Decision: a panel opened from the typing menu (Books, Chapters, Settings, Intro), not a page; `#/settings` route removed (user, 2026-12-17). Unchecked: Firefox, Safari. — [diary](../diary/2026-12-23_settings_layout.md)
    - [x] Search field above the tabs' content; it lists matches from every tab (user, 2026-12-23). — [diary](../diary/2026-12-23_settings_layout.md)
    - [x] Open the reader and settings from the app menu, using the current or last book and falling back to Pride and Prejudice, chapter 1. — [diary](../diary/2026-12-17_settings_panel.md)
    - [x] Auto, Dark and Light modes apply across the app and leave the presentation independent. — [diary](../diary/2026-12-17_settings_panel.md)
    - Decision: use a segmented control with “Show” and “Hide” for every binary visibility setting (user, 2026-12-17).
    - [x] Compact typing menu and tabbed settings with equal-width options and sliders for line width and word spacing. — [diary](../diary/2026-12-22_settings_tabs.md)
    - [x] Give every color scheme a large preview button with its name and sample text in its own colors (needs U5.11). Decision: segmented “Color scheme | Custom colors”; scheme mode ignores color settings, custom mode lays them over the chosen scheme and adds progress and stats colors (user, 2026-12-18). Unchecked: Firefox, narrow layout. — [diary](../diary/2026-12-18_color_scheme_previews.md)
        - [x] Split paired previews diagonally so both light and dark backgrounds and their text are visible on one button.
        - [x] Use the full button for a scheme with a single variant.
    - [x] Panel shell beside or under the book, text size and line width in it; book, chapter and EPUB upload sit there until U6.1 and U6.3. — [diary](../diary/2026-12-17_settings_panel.md)
    - [x] Keep the current book visible and apply changes to it immediately, including while dragging a slider. — [diary](../diary/2026-12-22_settings_tabs.md)
    - [x] On narrow screens, place settings at the bottom and limit the panel to 50% of the viewport height. — [diary](../diary/2026-12-23_settings_layout.md)
    - [x] On wide screens, allow a sidebar only if it fits within 50% of the viewport width. Otherwise use the bottom panel. — [diary](../diary/2026-12-23_settings_layout.md)
    - Decision: no panel fade and no extra previews; the open book shows every change live (user, 2026-12-23).
    - [x] Preview popover for settings whose effect the current text may not show: return symbols, space marks, next word, word speed praise, errors. It shows a small book fragment for each choice. Decision: native `popover` placed with CSS anchor positioning next to its row (user, 2026-12-23). — [diary](../diary/2026-12-23_settings_layout.md)
    - [x] ASCII stand-ins popover as help: which typographic chars the typist may type as ASCII, and with which keys. — [diary](../diary/2026-12-23_settings_layout.md)
    - [x] Caret shape, movement and blink as segmented controls; each segment shows a small book fragment with that caret. — [diary](../diary/2026-12-23_settings_layout.md)
    - [x] Preview popovers for the progress settings: page and chapter, chapter progress, WPM and accuracy, error count (user, 2026-12-23). — [diary](../diary/2026-12-23_settings_layout.md)
- [x] U6.7 Preview the backup before confirming replacement. — [diary](../diary/2026-12-23_backup.md)
    - [x] Export JSON and confirm before replacing local data on restore. — [diary](../diary/2026-12-23_roadmap.md)
- [x] U6.8 Storage notice: explain the risk of browser data clearing. The persistence request is complete (S5.1). — [diary](../diary/2026-12-23_storage_persistence.md)
- [x] U6.9 Home: recently opened books (only when there are any), a divider, then the built-in classics; choosing a book opens its book page (needs U6.3). Decision: replaces the Continue panel and landing hero idea; the site root landing page sends returning typists back on its own (user, 2026-12-16). Decision: each card also has Start or Continue to type directly; no book is assumed open, the Chapters link shows only after one is chosen (user, 2026-12-17). Unchecked: Firefox. — [diary](../diary/2026-12-17_book_page.md)
    - [x] Recently opened list, newest first. Decision: built from recorded sessions, so only books with typed text appear; a book opened without typing does not (user, 2026-12-16).
    - [x] One list of built-in books for home and library: `builtInBooks` in `src/book/books.ts`, used by the library. — [diary](../diary/2026-12-17_book_page.md)
- U6.10 Dropped: About screen inside the app. Decision: the "Intro" link and the static `about/` page are enough; no duplicate content (user, 2026-12-24).
- [x] U6.11 Library filter and search: All, Built-in, Uploaded, Recently opened; Uploaded ends with the drop zone; empty filter shows an empty state (needs U6.1). Decision: the EPUB upload left the settings panel; "Import EPUB" also sits in the library head. Unchecked: Firefox, drag and drop by hand. — [diary](../diary/2026-12-17_book_page.md)
- [x] U6.12 Chapter end: after the last char of a chapter, show that chapter's WPM and error rate; any key or click opens the next chapter (user, 2026-12-16). Decision: unlike the U5.7 session end, this screen shows speed. — [diary](../diary/2026-12-17_chapter_end.md)
- [x] U6.13 Site root sends a returning typist to the last typing place; `?home` keeps the landing page, linked as "Intro" in the app bar (user, 2026-12-16). — [diary](../diary/2026-12-16_landing_root.md)
- [x] U6.14 First-start setup opens once when typing begins without saved settings. U6.6 lets readers change these choices later. — [diary](../diary/2026-12-23_first_start.md)
    - [x] Two side-by-side preview cards above the controls. Distraction free hides all five indicators by default. With errors shows errors, WPM, accuracy and chapter progress. It hides word praise and the error count. — [diary](../diary/2026-12-23_first_start.md)
    - [x] Segmented controls: errors (hidden, current and previous word, shown, U13.8), speed markers (hidden, last word only, shown, U15), WPM, errors count and progress shown or hidden (U10.6 live statistics, live errors, chapter progress). Decision: "last word only" speed marks fade out once the next word starts (user, 2026-12-16). Decision: the errors segment uses "current and previous word" in place of "last word only" (user, 2026-12-22). — [diary](../diary/2026-12-23_first_start.md)
    - [x] Save each change immediately. Close with the button or Escape. — [diary](../diary/2026-12-23_first_start.md)
    - [x] Live preview of the typing page next to the controls; it renders every element from the current choices. — [diary](../diary/2026-12-23_first_start.md)
    - [x] Hover and keyboard focus preview each option with a fade. Leaving restores the saved choice. — [diary](../diary/2026-12-23_first_start.md)

- [x] U6.15 Filter library books by language. Unchecked: Firefox, axe scan with the select shown. — [diary](../diary/2026-12-24_book_language.md)
    - [x] Language in built-in book metadata; the review app publish step asks for it, pre-filled from the EPUB. Unchecked: end-to-end publish click. — [diary](../diary/2026-12-24_book_language.md)
    - [x] Library filter control for built-in and uploaded books. Decision: shown only when the library has more than one language (Claude). — [diary](../diary/2026-12-24_book_language.md)
- [x] U6.16 Make the landing page preview clickable. Open the exact book and chapter shown, ready for typing. — [diary](../diary/2026-12-18_landing_preview.md)
- [x] U6.17 Reset statistics for one chapter without affecting other chapters. “Start chapter over” also resets that chapter’s position. Overall statistics retain every session. — [diary](../diary/2026-12-23_roadmap.md)
- [x] U6.18 Chapter end shows session statistics like the U12.8 window: summary, speed and slips chart, kinds of slips (user, 2026-12-23) (needs U6.12, U12.8). Decision: covers the whole chapter across all its sessions and replaces the U6.12 WPM and error rate (user, 2026-12-23). Decision: a chapter change starts a new session, so each session lies in one chapter. Unchecked: a real typed chapter end, dark mode, narrow width. — [diary](../diary/2026-12-24_chapter_end_report.md)

## U7. Accessibility
- [x] U7.1 All screens keyboard-only operable; visible focus ring; logical tab order. — [diary](../diary/2026-12-23_accessibility.md)
    - [x] Tab reaches controls on every screen and each shows a visible focus ring (a11y check). — [diary](../diary/2026-12-23_accessibility.md)
    - [x] Logical tab order, checked by hand (user, 2026-12-23).
- [x] U7.2 Typing surface: no live announcements per keystroke; polite live region only for pause, resume, session end. Unchecked: real screen reader. — [diary](../diary/2026-12-23_accessibility.md)
- [x] U7.3 On-demand "read current sentence" shortcut writes the sentence to the live region. Decision: F2 (Claude). — [diary](../diary/2026-12-23_accessibility.md)
- [x] U7.4 Contrast: WCAG AA (4.5:1) for pending and typed text in every scheme and variant; error underline also 3:1 non-text contrast. — [diary](../diary/2026-12-23_accessibility.md)
- [x] U7.5 Visible errors have a wavy underline that distinguishes them from correct and pending text without relying on color. — [diary](../diary/2026-12-23_roadmap.md)
- [x] U7.6 Font scaling with browser zoom and rem units up to 200% without horizontal scroll. — [diary](../diary/2026-12-23_accessibility.md)
- [x] U7.7 Offer a dyslexia-friendly font and wider letter spacing. — [diary](../diary/2026-12-23_accessibility.md)
    - [x] Offer Atkinson Hyperlegible Next. — [diary](../diary/2026-12-23_roadmap.md)
- [x] U7.8 axe-core scan in Playwright on every screen. — [diary](../diary/2026-12-23_accessibility.md)
- [x] U7.9 Audit the landing page and app against WCAG 2.2 Level AA and record failures by success criterion. Unchecked: real screen reader, Firefox, Safari, 2.4.11, 1.4.12. — [diary](../diary/2026-12-23_accessibility.md)

## U8. Offline / PWA
- [x] U8.1 Web app manifest, icons, `display: standalone`. — [diary](../diary/2026-12-23_offline_shell.md)
- [x] U8.2 Service worker: precache app shell (hashed assets) at install; network-first for `index.html`. — [diary](../diary/2026-12-23_offline_shell.md)
- [x] U8.3 Open downloaded books fully offline after the first visit. — [diary](../diary/2026-12-23_offline_shell.md)
    - [x] Load downloaded books cache-first from a separate cache (B4.2). — [diary](../diary/2026-12-23_roadmap.md)
- [x] U8.4 Update flow: new version waits; quiet "update available, reload" note outside a typing session. — [diary](../diary/2026-12-23_offline_shell.md)
- [x] U8.5 Install prompt: custom button on `beforeinstallprompt` (Chromium); short instructions for Safari and Firefox. Unchecked: Safari steps (no Safari to test). — [diary](../diary/2026-12-23_offline_shell.md)

## U9. Test automation
- [ ] U9.1 Unit tests (Vitest) for the input adapter with recorded event sequences per browser.
- [ ] U9.2 Playwright e2e on Chromium, Firefox, WebKit: type scripted sequences, assert engine state and highlight ranges.
- [ ] U9.3 Input matrix fixtures: QWERTZ, AZERTY, Dvorak, dead-key accents, AltGr, Caps Lock.
- [ ] U9.4 IME test in Chromium via CDP `Input.imeSetComposition`; other browsers via synthetic composition events. Unchecked: synthetic events cover only handler logic.
- [ ] U9.5 Visual regression (`toHaveScreenshot`) for each theme and each char state, fonts loaded, animations off.
- [ ] U9.6 Performance trace check in CI (U4.3) on Chromium only; report trend, fail on budget breach.
- [ ] U9.7 Manual checklist: macOS Japanese IME, Windows US-International, Linux compose key, Android Gboard.

## U10. Settings system
- [x] U10.1 Typed settings registry: one entry per option `{key, group, type, default, min/max/choices, apply}`; the settings screen is generated from it. Decision: apply is declarative (CSS variable or data attribute); behavior settings reach their owner through `subscribe` (Svelte store contract); preview applies one key to a preview element. — [diary](../diary/2026-12-14_settings_registry.md)
- [x] U10.2 Every visual token is a CSS custom property on `:root` (colors per char state, caret, fonts, sizes, spacing, line width, transitions). Components read only variables.
    - [x] Reader text surface: char states, caret, extras, font, line height, transition. — [diary](../diary/2026-12-14_settings_registry.md)
    - [x] Page chrome (header, selects, dialogs, hints) reads theme variables. — [diary](../diary/2026-12-14_themes.md)
    - [x] Line width and paragraph spacing variables (`--line-width`, `--paragraph-spacing`); controls come with U5.8. — [diary](../diary/2026-12-14_themes.md)
- [x] U10.3 Apply path: a setting change writes CSS variables or a `data-*` attribute; no re-render of the text surface. Caret and marks re-position on every change, because font settings move the text. — [diary](../diary/2026-12-14_settings_registry.md)
- [x] U10.4 Persistence: one versioned JSON object in localStorage, with defaults merged on load and unknown keys dropped. Decision: saves only values that differ from defaults. — [diary](../diary/2026-12-14_settings_registry.md)
- [x] U10.5 Theme presets are named sets of variable values; a custom theme is the same object edited by the user. Decision: custom theme is the chosen preset plus one color setting per palette variable (default `''`); no separate named custom theme. `--backdrop-color` stays theme-only (alpha).
    - [x] Presets dark, light, sepia in `style.css`; the 4 color settings override single variables. — [diary](../diary/2026-12-14_themes.md)
    - [x] Color settings for every palette variable, guarded by a test against the sepia block. — [diary](../diary/2026-12-14_themes.md)
- [x] U10.6 Settings list (user, 2026-12-09): foreground and background color, text color, font size, font face, error display (shown, the default, or hidden), cursor shape (I-beam, block, underline), cursor movement (smooth or jumping), cursor blink (blinking or steady), ghost cursor and its pace, live statistics shown or hidden, live errors shown or hidden, chapter progress shown or hidden, metronome shown or hidden with its tempo. — [diary](../diary/2026-12-17_settings_panel.md)
    - [x] Registered: background, text and typed text colors, font size, font face (serif, sans, mono), error display, caret color, shape, movement and blink. — [diary](../diary/2026-12-14_settings_registry.md)
    - [x] Ghost cursor and pace, live statistics, live errors, chapter progress, metronome. — [diary](../diary/2026-12-17_settings_panel.md)
- [x] U10.7 Export and import settings as JSON, also included in the S6 backup.
    - [x] `serializeSettings` / `parseSettings`: same format as storage. — [diary](../diary/2026-12-14_settings_registry.md)
    - [x] Export and import buttons in the settings panel. Decision: import asks before it replaces all settings (user, 2026-12-18). — [diary](../diary/2026-12-18_settings_file.md)
    - [x] Add settings to the S6 backup (needs S6.1). Unchecked: browser round trip. — [diary](../diary/2026-12-20_backup.md)
- [x] U10.8 Further options: autorepeat, Ctrl+Backspace, sound, stand-ins on or off, reduced motion, focus mode.
    - [x] Autorepeat, Ctrl+Backspace (off: deletes one char), reduced motion. — [diary](../diary/2026-12-14_settings_registry.md)
    - [x] Key sound toggle — [diary](../diary/2026-12-17_settings_panel.md)
    - [x] Stand-ins toggle, live; focus mode came with U5.5. Unchecked: in the browser. — [diary](../diary/2026-12-18_stand_ins_setting.md)

## U11. Reader mode
- [x] U11.1 Open a book or chapter to read without typing: same typography and settings, no caret (user, 2026-12-09). Decision: shows pages, not scroll; uses U16.1 pagination (user, 2026-12-09). Unchecked: mobile layout. — [diary](../diary/2026-12-22_reader_mode.md)
- [x] U11.2 "Start typing here" from reader mode at a paragraph start; reading does not change typing progress. Decision: untyped text before it is skipped, not errors; behind the caret, statistics keep the earlier typing and the text after shows as not typed (user, 2026-12-22). Unchecked: rebuild from raw logs (S3.10) after a move. — [diary](../diary/2026-12-22_reader_mode.md)

## U12. Statistics charts
- [x] U12.1 Chart library: uPlot, loaded on demand through a shared lazy loader for big libraries (user, 2026-12-22). — [diary](../diary/2026-12-22_stats_page.md)
- [x] U12.2 Session chart: smoothed speed line and errors on a second axis (S9.1). — [diary](../diary/2026-12-22_stats_page.md)
- [x] U12.3 Progress chart: session points plus a trend line, date-range picker with a default of the last 365 days (S9.2). — [diary](../diary/2026-12-22_stats_page.md)
- [x] U12.4 Keyboard map: toggle between speed shades and error shades. Decision: HTML keys, not SVG; no layout setting exists, so labels come from the browser layout map (Chromium) with US labels elsewhere. — [diary](../diary/2026-12-22_stats_page.md)
- [ ] U12.5 Combinations list with sample words; click starts typing a short drill text built from book sentences that contain them. Suggestion.
    - [x] List with sample words from the last opened book. — [diary](../diary/2026-12-22_stats_page.md)
    - [ ] Drill on click. Blocker: the typing screen only types book chapters, not an ad-hoc text.
- [x] U12.6 Each chart has a data-table alternative for screen readers. — [diary](../diary/2026-12-22_stats_page.md)
- [x] U12.7 Chapter statistics: progress and session charts plus chapter totals for the open chapter, from a link in the typing bar (user, 2026-12-22). Decision: a session counts in the chapter where it started; keys and combinations stay book-wide. — [diary](../diary/2026-12-22_stats_page.md)
- [x] U12.8 Current session statistics from a button in the typing bar: totals, speed and slips chart, kinds of slips (user, 2026-12-22). Decision: a popup over the current screen, not a page; no route (user, 2026-12-22). Unchecked: dark mode, narrow width, a real typed session.
- [x] U12.9 Chart style: value axes start at 0, smoothed lines, slips as dots, no legend (user, 2026-12-22). — [diary](../diary/2026-12-22_stats_page.md) — [diary](../diary/2026-12-22_stats_page.md)
- [x] U12.10 Add a GitHub-style daily activity bar to Statistics. Color each day by the number of characters typed. Clicking a day filters all statistics to that day (user, 2026-12-22). Decision: the bar always shows the last year; a second click on the day restores it. Combinations stay all-time. Unchecked: dark mode. — [diary](../diary/2026-12-22_stats_page.md)

## U13. Live aids while typing (all optional)
- [x] U13.1 Timer starts at the first keystroke and pauses on idle; nothing is shown unless live statistics are on (user, 2026-12-09). — [diary](../diary/2026-12-17_settings_panel.md)
- [x] U13.2 Live statistics with session accuracy and average or last-minute WPM. — [diary](../diary/2026-12-17_settings_panel.md)
- [x] U13.3 Ghost cursor: a second caret moving at the set pace from the session start; it never pushes the user. — [diary](../diary/2026-12-17_settings_panel.md)
- [ ] U13.4 Metronome accuracy from recorded keystroke offsets. S9.5 records and scores timing. No accuracy display yet. Decision: sound only (user, 2026-12-17).
    - [x] Audible beat at the selected tempo — [diary](../diary/2026-12-17_settings_panel.md)
- [x] U13.5 Chapter progress: thin bar or percent, optional. — [diary](../diary/2026-12-17_settings_panel.md)

- [x] U13.6 When error feedback is on, show the mistyped character in a small popup beside the error. — [diary](../diary/2026-12-22_recent_errors.md)
- [x] U13.7 Highlight the next word to type, as an optional U10 setting (user, 2026-12-22). Decision: the word after the one being typed, so the eye can read ahead (user, 2026-12-22). — [diary](../diary/2026-12-22_next_word.md)
    - [x] Give every U5.11 color scheme a next-word color that clearly stands out from pending text. Decision: it should pull the eye; while typing a word the user already looks at the next one (user, 2026-12-22). — [diary](../diary/2026-12-22_next_word.md)
- [x] U13.8 Error display option that shows errors only in the current and previous word; older errors go back to plain typed text (user, 2026-12-22). Decision: goal is to not irritate the user with old errors. — [diary](../diary/2026-12-22_recent_errors.md)

## U15. Word speed praise (optional, not in PoC)
Idea from TypingClub per-word labels, cut down to stay calm (user, 2026-12-09). Only the word speed label; no other TypingClub UI.
- [x] U15.1 Word speed: time from the end of the previous word to the end of this word; counts the trailing space (needs U13.1). Decision: words with an idle gap inside get no speed. — [diary](../diary/2026-12-22_word_praise.md)
- [x] U15.2 Label only on words clearly faster than the user's own current speed, as motivation. Decision: never on every word. Decision: about 25% of words get a label, so the threshold is the 75th percentile of the user's recent word speeds (user, 2026-12-09). Decision: last 50 words, no label before 10. — [diary](../diary/2026-12-22_word_praise.md)
- [x] U15.3 No label on words with an error or with any edit (backspace inside the word). — [diary](../diary/2026-12-22_word_praise.md)
- [x] U15.4 Label sits above the word start: speed number, "wow" or similar praise, 1–3 tiny stars by how much faster than the user. Labels stay visible in Show mode. Decision: 1 star nice (above 75th percentile), 2 great (above 90th), 3 wow (faster than all recent words). — [diary](../diary/2026-12-22_word_praise.md)
- [x] U15.5 Labels never overlap: check against existing labels before placing; skip the label if there is no free space. Unchecked: labels can overlap after a relayout (font size change). — [diary](../diary/2026-12-22_word_praise.md)
- [x] U15.6 No next-word marker and no other extra info.
- [x] U15.7 Show, last word only or hide in U10 (needs U10.1). Decision: off by default (user, 2026-12-09). — [diary](../diary/2026-12-22_word_praise.md) — [diary](../diary/2026-12-23_first_start.md)

## U16. Writing modes and navigation
Added 2026-12-09: navigation inside a book was missing from the roadmap.
- [x] U16.1 Pagination engine: split text into pages by the measured writing area (width, height, font, line height). Pages are a view only; position is always the global char offset (needs S3). — [diary](../diary/2026-12-17_reader_pagination.md)
- [x] U16.2 Resize, font or setting change: recompute pages, keep the same offset on screen; the page number and page count may change (user, 2026-12-09). — [diary](../diary/2026-12-17_reader_pagination.md)
- [x] U16.3 Writing mode setting (needs U10.1): continuous (U3.9 fixed reading line), pages, fragment (user, 2026-12-09). — [diary](../diary/2026-12-17_writing_mode.md)
- [x] U16.4 Pages mode: the caret page is shown. Decision: the page turns automatically after the last char is typed, no confirm (user, 2026-12-09). — [diary](../diary/2026-12-17_reader_pages.md)
- [x] U16.5 Fragment mode: only N lines around the caret are visible; N is 3 or 5 (user, 2026-12-09). Decision: the caret line is the center line, with (N-1)/2 lines above and the same number below. Near the book start or end the window clamps to the text, so all N lines stay filled: on the first line the caret is the top row, on the last line the bottom row (user, 2026-12-09). — [diary](../diary/2026-12-17_reader_fragment.md)
- [x] U16.6 Navigation: table of contents, previous/next chapter, previous/next page, go to page or percent. Shared by reader and writing modes. — [diary](../diary/2026-12-17_reader_navigation.md)
- [x] U16.7 Position indicator: "page X of Y" and chapter name, optional (ties to U13.5). — [diary](../diary/2026-12-17_reader_navigation.md)
- [x] U16.8 Browsing away from the caret in writing mode does not move typing progress; one action returns to the caret. — [diary](../diary/2026-12-17_reader_navigation.md)
- Unchecked: whole-book page count needs layout of the whole book. Measure the cost on a long book; fall back to per-chapter counts or an estimate shown as "~Y" until idle measuring ends.

## U17. Whitespace display
Added 2026-12-09 (user).
- [x] U17.1 Return symbol (↵) after the last char wherever Enter must be typed: paragraph ends and hard line breaks, for example poem lines. Never on soft-wrapped lines. Rule: one symbol per "\n" in the book text; verse lines already end with "\n" (B2.6). Decision: on by default (user, 2026-12-09) (needs U2.16). — [diary](../diary/2026-12-17_whitespace.md)
- [x] U17.2 Space marks (·) on spaces, optional. — [diary](../diary/2026-12-17_whitespace.md)
- [x] U17.3 Two U10 switches: show return symbols, show space marks (needs U10.1). — [diary](../diary/2026-12-17_whitespace.md)
- [x] U17.4 Marks follow char state colors (pending, typed, error), so a missed Enter or space is visible. — [diary](../diary/2026-12-17_whitespace.md)
- Note: `::highlight()` cannot insert glyphs. Marks go in the U3.7 overlay layer, anchored to the char rect, with zero reflow.

## U18. PDF page view
Added 2026-12-16 (user). Typing a PDF book shows both views at once: the current PDF page on top, the standard typing area with the extracted text below.
- [x] U18.1 Split screen: the top pane renders the current PDF page; the bottom pane is the U6.4 typing surface with the same plain text and UI as other books (needs B12.5, B12.6). — [diary](../diary/2026-12-24_pdf_page_view.md). Decision: a drag handle resizes the pane and collapses it fully to the handle (user, 2026-12-24); hidden below 500px height.
- [x] U18.2 The PDF page highlights the current paragraph and marks the caret position inside it; both follow the caret (needs B12.5). Decision: paragraph plus caret (user, 2026-12-23). — [diary](../diary/2026-12-24_pdf_page_view.md)
- [x] U18.3 The top pane turns to the next page when the caret crosses a page boundary; opening a chapter shows its page. — [diary](../diary/2026-12-24_pdf_page_view.md).
- [x] U18.4 The PDF renderer lives in `ui/` and loads only for PDF books; `reader/` stays free of it (U1.3). — [diary](../diary/2026-12-24_pdf_page_view.md)
- [x] U18.5 Page rendering and highlight updates stay off the keystroke hot path, within the U4 frame budget. — [diary](../diary/2026-12-24_pdf_page_view.md). Unchecked: not measured with the U4 benchmark.

## U14. Mobile layout
Decision: no iOS-specific work.
- [x] U14.1 Responsive layout: one column, reader top bar collapses, stats charts stack. — [diary](../diary/2026-12-22_mobile_layout.md)
- [x] U14.2 Virtual keyboard: keep the caret line above the keyboard. — [diary](../diary/2026-12-22_mobile_layout.md)
- [x] U14.3 Bluetooth keyboard on phone and tablet: the same input path as desktop. — [diary](../diary/2026-12-22_mobile_layout.md)
- [x] U14.4 Touch reader mode: swipe or scroll to read, tap to start typing. Decision: horizontal swipe turns pages; a tap continues typing at the caret, not at the read page. — [diary](../diary/2026-12-24_touch_reader.md). Unchecked: on a real phone.

## U19. Translation support
- [x] U19.1 Generate static translations of the landing, about, privacy and terms pages with Python and Jinja2: German, French, Spanish, Czech, Slovak; English pages redirect to the browser language. Decision: a language picked in the footer wins over the browser language. Unchecked: native-speaker review of the translations, especially the legal pages. — [diary](../diary/2026-12-24_landing_translations.md)
- [ ] U19.2 Support translations in the app. Decision: use Wuchale for Svelte.
    - [x] Evaluate and choose a translation solution for Svelte. — [diary](../diary/2026-12-16_translations.md)
    - [x] Svelte screens (home, library, book, stats, session, sync) in the five landing languages; the app picks the same language as the landing pages. Unchecked: native-speaker review. — [diary](../diary/2026-12-24_landing_translations.md)
    - [x] Settings panel and first-run setup dialog as Svelte components, translated. Unchecked: native-speaker review. — [diary](../diary/2026-12-24_landing_translations.md)
    - [x] Typing screen and session line. Decision (user): Wuchale vanilla adapter, no Svelte rewrite. Unchecked: native-speaker review. — [diary](../diary/2026-12-24_landing_translations.md)
    - [ ] User-visible error messages from `store/`, `book/` and `ui/upload.ts`.

## Technical spec

### Framework
- Decision: TypeScript strict + Vite. Static output, no SSR.
- Decision: hot path (`reader/`) is plain TS that owns its DOM. No virtual DOM diff per keystroke.
- Decision (2026-12-08): screens use Svelte 5 (runes). Compiled fine-grained updates, no runtime proxy tree; the user found Vue reactivity slow. Preact + signals is the fallback; Lit is rejected (Shadow DOM complicates Highlight ranges and fonts).
- Rule: per-char typing state never enters reactive state. The reader exposes a few coarse values (position, paragraph done, session pause) as runes for the screens.
- Reason: per keystroke the work is "update a few Ranges and move one caret". Any framework render cycle there costs time and gives nothing.

### Rendering approaches
| Approach | Per-keystroke cost | Extra chars | A11y / selection | Verdict |
|---|---|---|---|---|
| Span per char | DOM class change; 10k+ nodes in window | inline span, causes reflow | good | rejected |
| Span per word | fewer nodes; still split on error | same reflow | good | no gain over highlights |
| Canvas | full control, fast | free | poor: no text a11y, own shaping, hi-DPI, i18n | rejected |
| CSS Custom Highlight API | no DOM mutation; Range updates only; no layout | not possible (paint-only) | good, text stays plain | chosen |

- Highlight API support: Chrome/Edge 105+, Safari 17.2+, Firefox 140+. Show an upgrade message when unavailable.
- `::highlight()` allows only paint properties (color, background-color, text-decoration, text-shadow). Error styles must use these.
- Extra chars: overlay layer, never in text flow. Show a small raised mark (the char at 60% size, muted) centered on the gap. Several extras: show count "+3".
- Committed text: ranges and overlay marks are frozen; only the uncommitted window is re-styled.
- Caret: one element, `transform: translate()`; position from the next char Range rect. Read rects in rAF after style writes; never read layout in the input handler.
- Scroll: no native scroll during typing. Container moves via `transform` so the caret line stays fixed. User wheel scroll is allowed; next keystroke glides back.

### Input event rules
| Situation | Event | Action |
|---|---|---|
| Printable char, any layout | `beforeinput` insertText | send `data` chars to engine; pair with queued `keydown.code` |
| Dead key press | `keydown` key `Dead` | record code only; wait for composed char |
| Dead key + letter | `input` or `compositionend` | send composed char (for example `é`) |
| IME composing | `compositionstart/update` | show composition text at caret, send nothing |
| IME commit | `compositionend` | send `data` chars; then clear the sink |
| Autocorrect / suggestion | `beforeinput` insertReplacementText | preventDefault; ignore |
| Paste, drop | `beforeinput` insertFromPaste / insertFromDrop | preventDefault; ignore |
| Backspace | `beforeinput` deleteContentBackward | engine delete char; keep sentinel |
| Ctrl+Backspace, Alt+Backspace (mac) | `beforeinput` deleteWordBackward | engine delete word |
| Enter | `beforeinput` insertLineBreak / insertParagraph | preventDefault; send `"\n"` |
| Autorepeat printable | `keydown` repeat=true | preventDefault (default setting) |
| Ctrl/Meta + other key | `keydown` | do nothing; browser handles it |
| AltGr char | `beforeinput` insertText | treat as normal char; ignore modifier flags |
| Escape | `keydown` | open reader menu; pause |
| Tab | `keydown` | default focus move; pause |
| Blur, tab hidden | `blur`, `visibilitychange` | pause; show quiet "paused" line |

### Frame budget (mid-range laptop, 4x throttle for CI)
- Input-to-paint p95 under 16 ms (Event Timing `duration`).
- Engine call p95 under 1 ms; render (ranges + caret) p95 under 4 ms.
- No forced layout inside the input handler; one rect read per frame.
- No long task over 50 ms while typing; window shift work split into idle callbacks.

### Calm design spec
- By default no visible timer, WPM or accuracy during typing. Opt-in settings may show them (U13.2, U15).
- No red, no flash, no shake. Errors: muted underline; color shifts at most 1 step from the text ink.
- Caret: 2 px, soft color, no blink while typing; slow blink (1.2 s) only when idle over 5 s.
- Motion 70–180 ms ease-out; all off with reduced motion.
- Sound off by default.
- Session end message counts pages and chapters, never speed.
- Stats only behind an explicit "Stats" action.

## Decisions (user)
- ASCII stand-ins accepted for typographic chars (E4.1, B1.2). 2026-12-08.
- Errors hidden by default (distraction-free preset, U6.14); configurable (U10.6). Replaces "errors show by default" from 2026-12-08. 2026-12-16.
- Desktop first; phones secondary with mobile layout, Bluetooth keyboards and PWA. 2026-12-09.
- Own server only; public hosting out of scope. 2026-12-09.

## Suggestions
- Colorize typed words by their speed relative to the user (user idea, 2026-12-09, "maybe in future").
- Raise error text contrast to 4.5:1 on the error background in all schemes; 18 variants fail WCAG 1.4.3 (U7.9 audit).
