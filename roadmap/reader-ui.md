# Reader UI and input

## Objective
Show a calm, book-like page where the user types the text in place. Every keystroke paints in under 16 ms on a mid-range laptop. Input works for any keyboard layout, dead keys and IME, without blocking the user's own shortcuts. Desktop first; phones are a secondary target with mobile layout, Bluetooth keyboards and PWA (user, 2026-12-09). Almost every visual and behavior is a user setting, like monkeytype.

## Suggested order
1. U1 Project skeleton — TypeScript, build and static deploy unblock all other work.
2. U2 Input capture — the riskiest part; validate the event model on 3 browsers before any visuals depend on it.
3. U3 Text surface and rendering — makes the engine visible; needs U2 events and the E output schema.
4. U4 Performance harness — lock the frame budget while the surface is still small and cheap to change.
5. U16 Writing modes and navigation — decides how the surface scrolls or pages; settle it before more visuals build on the U3.9 reading line.
6. U10 Settings system — every later visual option plugs into it, so it comes before U5.
7. U5 Calm design system — themes and typography are cheap once the surface and settings exist.
8. U17 Whitespace display — the default return symbol tells the user where Enter is needed; needs the U3.7 overlay and U10 switches.
9. U6 Screens — library, resume, stats and settings need S and B data, which arrive later.
10. U7 Accessibility — audit after the screens exist; keep the basics in U2/U3 from day one.
11. U8 Offline / PWA — needs the final asset layout and the B book URLs.
12. U11 Reader mode — cheap once the text surface and U16 pagination exist.
13. U13 Live aids — ghost cursor and metronome need the settings system and session timer.
14. U15 Word speed praise — needs the U13.1 timer and the U10 settings switch.
15. U12 Statistics charts — need recorded data from S9.
16. U14 Mobile layout — secondary target, after desktop is solid.
17. U9 Test automation — grows with each epic; the full cross-browser matrix is last.

## U1. Project skeleton
- [ ] U1.1 Vite + TypeScript (strict) project, `base: './'` so the build runs from any subpath.
- [ ] U1.2 Folder layout: `engine/` (E, DOM-free), `store/` (S), `reader/` (hot path, framework-free), `ui/` (screens).
- [ ] U1.3 Lint rule: `reader/` must not import the UI framework or any DOM-heavy library.
- [ ] U1.4 Serve the static build from the user's own server: hashed assets immutable, `index.html` and service worker not cached. Public hosting is out of scope (user, 2026-12-09).
- [ ] U1.5 Self-hosted fonts (OFL), `font-display: swap`, preload the default book font.
- [ ] U1.6 Hash router (`#/library`, `#/read/<bookId>`): works on any static host with no rewrite rules.

## U2. Input capture
- [ ] U2.1 Hidden but focusable `<textarea>` input sink, placed at the caret position (IME popup appears next to the text).
- [ ] U2.2 Attributes: `autocomplete=off autocorrect=off autocapitalize=off spellcheck=false`, `enterkeyhint=next`, `aria-label`.
- [ ] U2.3 Characters come only from `beforeinput`/`input` data, never from `keydown.key` (layout-independent).
- [ ] U2.4 `keydown` records `code`, `key`, `repeat`, `timeStamp` in a short queue; pair each with the next input char for heatmaps (needs S2).
- [ ] U2.5 Composition: ignore `input` while `isComposing`; commit `compositionend.data` as one or more chars.
- [ ] U2.6 Dead keys: `key === "Dead"` only records the code; the composed char arrives via input or compositionend.
- [ ] U2.7 Sink reset: clear textarea value after each committed input, never during composition.
- [ ] U2.8 Mobile: Bluetooth keyboards use the desktop path; on-screen keyboards keep 1 sentinel char in the sink so `deleteContentBackward` fires. Unchecked: Gboard and iOS behavior.
- [ ] U2.9 Block `insertFromPaste`, `insertFromDrop`, `insertReplacementText` (autocorrect), `insertFromYank`.
- [ ] U2.10 Backspace and Ctrl/Alt+Backspace (`deleteWordBackward`) mapped to engine delete commands (needs E). Decision: word delete allowed.
- [ ] U2.11 Autorepeat: ignore repeated printable keys, allow repeated Backspace. Decision: user can switch in settings.
- [ ] U2.12 Shortcuts pass through: any Ctrl/Meta combo except Ctrl+Backspace is not prevented; AltGr chars arrive via input.
- [ ] U2.13 Caps Lock hint: `getModifierState('CapsLock')` plus 3 case-only substitutions in a row shows a quiet note.
- [ ] U2.14 Focus loss (`blur`, `visibilitychange` hidden) pauses the session (needs S1); click or any key resumes.
- [ ] U2.15 Escape opens the reader menu; Tab leaves the sink (keyboard users must be able to escape the trap).
- [ ] U2.16 Enter sends `"\n"` to the engine; paragraph-end rule is decided by the engine (needs E).
- [ ] U2.17 Input adapter emits one normalized stream `{char|cmd, code, t}` to the engine; unit-tested without DOM.

## U3. Text surface and rendering
- [ ] U3.1 Paragraph window: render current paragraph minus 3 to plus 6 from the in-memory book; one text node per paragraph (needs B1).
- [ ] U3.2 Window shift: add and remove paragraphs at edges outside the viewport; compensate the transform by measured height delta.
- [ ] U3.3 `content-visibility: auto` with `contain-intrinsic-size` on paragraphs outside the active one.
- [ ] U3.4 State colors via CSS Custom Highlight API, one `Highlight` per state, ranges over paragraph text nodes (needs E1 schema).
- [ ] U3.5 Range coalescing: contiguous chars with the same state share one Range; committed ranges are append-only.
- [ ] U3.6 Dirty-range update: per keystroke touch only ranges inside the engine's changed span.
- [ ] U3.7 Extra-char marks in an absolutely positioned overlay layer, anchored to the gap between two reference chars; zero reflow.
- [ ] U3.8 Caret element in the overlay, positioned with `Range.getBoundingClientRect` of the next char; `transform` transition 70 ms.
- [ ] U3.9 Fixed reading line: caret line stays at the vertical center of the writing area in continuous mode. Decision: always centered (user, 2026-12-09); on line change animate container `translateY` 180 ms.
- [ ] U3.10 Fallback renderer for browsers without `CSS.highlights`: per-char spans only in the uncommitted window, run spans for committed text.
- [ ] U3.11 Relayout handling: `ResizeObserver` and `document.fonts` load events recompute caret and overlay positions in one rAF.
- [ ] U3.12 Resume: open at saved global offset, scroll target paragraph into the reading line without animation (needs S3).
- [ ] U3.13 Chapter titles: body-text titles are typed like a paragraph; metadata-only titles show as a quiet heading row, not typed. Splits show as a quiet divider, not typed (user, 2026-12-09) (needs B2.8, B5.5).

## U4. Performance harness
- [ ] U4.1 Instrument: `performance.mark` around engine call and render; aggregate p50/p95/max in a dev overlay.
- [ ] U4.2 `PerformanceObserver` for `event` (Event Timing, `durationThreshold: 16`) and `long-animation-frame` in dev builds.
- [ ] U4.3 Budget check script: replay 10 000 keystrokes on a real book via Playwright Chromium; fail if p95 input-to-paint over 16 ms.
- [ ] U4.4 Benchmark Highlight API vs span fallback on 1 000-char paragraphs, 4x CPU throttle. Unchecked: Firefox highlight cost.
- [ ] U4.5 Memory check: heap stable after 1 hour of scripted typing (no leaked Ranges or paragraph nodes).
- [ ] U4.6 Move engine to a Worker only if U4.3 shows engine p95 over 1 ms (needs E4).

## U5. Calm design system
- [ ] U5.1 Typography: serif book font (Literata or Source Serif 4), 19–21 px base, line-height 1.6, `max-width: 66ch`.
- [ ] U5.2 Themes: light, sepia, dark as presets of U10 CSS variables; follows `prefers-color-scheme` until the user picks one.
- [ ] U5.3 State styles: pending muted ink, typed full ink, error thin wavy underline in a muted warm tone; never red fill.
- [ ] U5.4 `prefers-reduced-motion`: caret and scroll transitions off, caret blink off.
- [ ] U5.5 Focus mode: hide all chrome; only text and caret; menu via Escape.
- [ ] U5.6 Optional soft key sound, off by default, Web Audio, preloaded buffer, no sound on errors.
- [ ] U5.7 Gentle session end on pause or exit: "You typed 3 pages of Chapter 4." No score, no speed.
- [ ] U5.8 Font size control (A-/A+) and line width control, as U10 settings.

## U6. Screens
- [ ] U6.1 Library: books in progress (title, percent), "continue" as the primary action (needs S3).
- [ ] U6.2 Catalog: browse and download books, size shown before download (needs B4).
- [ ] U6.3 Book page: chapter list with progress, WPM and accuracy per chapter; open any chapter, which resumes at its own offset (needs S3.12, S2.5).
- [ ] U6.4 Reader screen: text surface plus a hidden-by-default top bar (book, chapter, menu).
- [ ] U6.5 Stats views, only on request: session, global progress, keyboard map, combinations (U12; needs S9).
- [ ] U6.6 Settings screen generated from the U10 registry: grouped, searchable, each option with a live preview.
- [ ] U6.7 Backup: export JSON file, import with preview and confirm before overwrite (needs S6).
- [ ] U6.8 Storage notice: request `navigator.storage.persist()` after first finished session; explain the risk of browser data clearing.

## U7. Accessibility
- [ ] U7.1 All screens keyboard-only operable; visible focus ring; logical tab order.
- [ ] U7.2 Typing surface: no live announcements per keystroke; polite live region only for pause, resume, session end.
- [ ] U7.3 On-demand "read current sentence" shortcut writes the sentence to the live region.
- [ ] U7.4 Contrast: WCAG AA (4.5:1) for pending and typed text in all three themes; error underline also 3:1 non-text contrast.
- [ ] U7.5 Errors are not marked by color alone: underline shape differs per state.
- [ ] U7.6 Font scaling with browser zoom and rem units up to 200% without horizontal scroll.
- [ ] U7.7 Dyslexia-friendly font option (Atkinson Hyperlegible or OpenDyslexic), plus wider letter spacing option.
- [ ] U7.8 axe-core scan in Playwright on every screen.

## U8. Offline / PWA
- [ ] U8.1 Web app manifest, icons, `display: standalone`.
- [ ] U8.2 Service worker: precache app shell (hashed assets) at install; network-first for `index.html`.
- [ ] U8.3 Downloaded books cached cache-first in a separate cache; the app works fully offline after the first visit (needs B4.2).
- [ ] U8.4 Update flow: new version waits; quiet "update available, reload" note outside a typing session.
- [ ] U8.5 Install prompt: custom button on `beforeinstallprompt` (Chromium); short instructions for Safari and Firefox.

## U9. Test automation
- [ ] U9.1 Unit tests (Vitest) for the input adapter with recorded event sequences per browser.
- [ ] U9.2 Playwright e2e on Chromium, Firefox, WebKit: type scripted sequences, assert engine state and highlight ranges.
- [ ] U9.3 Input matrix fixtures: QWERTZ, AZERTY, Dvorak, dead-key accents, AltGr, Caps Lock.
- [ ] U9.4 IME test in Chromium via CDP `Input.imeSetComposition`; other browsers via synthetic composition events. Unchecked: synthetic events cover only handler logic.
- [ ] U9.5 Visual regression (`toHaveScreenshot`) for each theme and each char state, fonts loaded, animations off.
- [ ] U9.6 Performance trace check in CI (U4.3) on Chromium only; report trend, fail on budget breach.
- [ ] U9.7 Manual checklist: macOS Japanese IME, Windows US-International, Linux compose key, Android Gboard, iOS Safari, Bluetooth keyboard on a phone.

## U10. Settings system
- [ ] U10.1 Typed settings registry: one entry per option `{key, group, type, default, min/max/choices, apply}`; the settings screen is generated from it.
- [ ] U10.2 Every visual token is a CSS custom property on `:root` (colors per char state, caret, fonts, sizes, spacing, line width, transitions). Components read only variables.
- [ ] U10.3 Apply path: a setting change writes CSS variables or a `data-*` attribute; no re-render of the text surface.
- [ ] U10.4 Persistence: one versioned JSON object in localStorage, with defaults merged on load and unknown keys dropped.
- [ ] U10.5 Theme presets are named sets of variable values; a custom theme is the same object edited by the user.
- [ ] U10.6 Settings list (user, 2026-12-09): foreground and background color, text color, font size, font face, error display (shown, the default, or hidden), cursor shape (I-beam, block, underline), cursor movement (smooth or jumping), cursor blink (blinking or steady), ghost cursor and its pace, live statistics shown or hidden, live errors shown or hidden, chapter progress shown or hidden, metronome shown or hidden with its tempo.
- [ ] U10.7 Export and import settings as JSON, also included in the S6 backup.
- [ ] U10.8 Further options: autorepeat, Ctrl+Backspace, sound, stand-ins on or off, reduced motion, focus mode.

## U11. Reader mode
- [ ] U11.1 Open a book or chapter to read without typing: same typography and settings, no caret (user, 2026-12-09). Decision: shows pages, not scroll; uses U16.1 pagination (user, 2026-12-09).
- [ ] U11.2 "Start typing here" from reader mode at a paragraph start; reading does not change typing progress.

## U12. Statistics charts (needs S9)
- [ ] U12.1 Chart library: uPlot (about 50 KB, canvas, fast with thousands of points, two y axes). Decision suggestion.
- [ ] U12.2 Session chart: smoothed speed line and errors on a second axis (S9.1).
- [ ] U12.3 Progress chart: session points plus a trend line, date-range picker with a default of the last 365 days (S9.2).
- [ ] U12.4 Keyboard map: SVG keyboard; toggle between speed shades and error shades; key labels from the layout setting (S9.3).
- [ ] U12.5 Combinations list with sample words; click starts typing a short drill text built from book sentences that contain them. Suggestion.
- [ ] U12.6 Each chart has a data-table alternative for screen readers.

## U13. Live aids while typing (all optional)
- [ ] U13.1 Timer starts at the first keystroke and pauses on idle; nothing is shown unless live statistics are on (user, 2026-12-09).
- [ ] U13.2 Live statistics: WPM and accuracy of the current session, small and muted.
- [ ] U13.3 Ghost cursor: a second caret moving at the set pace from the session start; it never pushes the user.
- [ ] U13.4 Metronome: visual pulse (sound optional) at the set tempo; recorded keystroke offsets from the beat give "accuracy to metronome" (S9.5).
- [ ] U13.5 Chapter progress: thin bar or percent, optional.

## U15. Word speed praise (optional, not in PoC)
Idea from TypingClub per-word labels, cut down to stay calm (user, 2026-12-09). Only the word speed label; no other TypingClub UI.
- [ ] U15.1 Word speed: time from the end of the previous word to the end of this word; counts the trailing space (needs U13.1).
- [ ] U15.2 Label only on words clearly faster than the user's own current speed, as motivation. Decision: never on every word. Decision: about 25% of words get a label, so the threshold is the 75th percentile of the user's recent word speeds (user, 2026-12-09).
- [ ] U15.3 No label on words with an error or with any edit (backspace inside the word).
- [ ] U15.4 Label sits above the word start: speed number, "wow" or similar praise, 1–3 tiny stars by how much faster than the user. Labels stay once shown.
- [ ] U15.5 Labels never overlap: check against existing labels before placing; skip the label if there is no free space.
- [ ] U15.6 No next-word marker and no other extra info.
- [ ] U15.7 On/off setting in U10 (needs U10.1). Decision: off by default (user, 2026-12-09).

## U16. Writing modes and navigation
Added 2026-12-09: navigation inside a book was missing from the roadmap.
- [ ] U16.1 Pagination engine: split text into pages by the measured writing area (width, height, font, line height). Pages are a view only; position is always the global char offset (needs S3).
- [ ] U16.2 Resize, font or setting change: recompute pages, keep the same offset on screen; the page number and page count may change (user, 2026-12-09).
- [ ] U16.3 Writing mode setting (needs U10.1): continuous (U3.9 fixed reading line), pages, fragment (user, 2026-12-09).
- [ ] U16.4 Pages mode: the caret page is shown. Decision: the page turns automatically after the last char is typed, no confirm (user, 2026-12-09).
- [ ] U16.5 Fragment mode: only N lines around the caret are visible; N is 3 or 5 (user, 2026-12-09). Decision: the caret line is the center line, with (N-1)/2 lines above and the same number below. Near the book start or end the window clamps to the text, so all N lines stay filled: on the first line the caret is the top row, on the last line the bottom row (user, 2026-12-09).
- [ ] U16.6 Navigation: table of contents, previous/next chapter, previous/next page, go to page or percent. Shared by reader and writing modes.
- [ ] U16.7 Position indicator: "page X of Y" and chapter name, optional (ties to U13.5).
- [ ] U16.8 Browsing away from the caret in writing mode does not move typing progress; one action returns to the caret.
- Unchecked: whole-book page count needs layout of the whole book. Measure the cost on a long book; fall back to per-chapter counts or an estimate shown as "~Y" until idle measuring ends.

## U17. Whitespace display
Added 2026-12-09 (user).
- [ ] U17.1 Return symbol (↵) after the last char wherever Enter must be typed: paragraph ends and hard line breaks, for example poem lines. Never on soft-wrapped lines. Rule: one symbol per "\n" in the book text; verse lines already end with "\n" (B2.6). Decision: on by default (user, 2026-12-09) (needs U2.16).
- [ ] U17.2 Space marks (·) on spaces, optional.
- [ ] U17.3 Two U10 switches: show return symbols, show space marks (needs U10.1).
- [ ] U17.4 Marks follow char state colors (pending, typed, error), so a missed Enter or space is visible.
- Note: `::highlight()` cannot insert glyphs. Marks go in the U3.7 overlay layer, anchored to the char rect, with zero reflow.

## U14. Mobile layout
- [ ] U14.1 Responsive layout: one column, reader top bar collapses, stats charts stack.
- [ ] U14.2 Virtual keyboard: keep the caret line above the keyboard via `visualViewport` resize.
- [ ] U14.3 Bluetooth keyboard on phone and tablet: the same input path as desktop; check on Android and iOS.
- [ ] U14.4 Touch reader mode: swipe or scroll to read, tap to start typing.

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
| Span per char | DOM class change; 10k+ nodes in window | inline span, causes reflow | good | fallback only, limited to active window |
| Span per word | fewer nodes; still split on error | same reflow | good | no gain over highlights |
| Canvas | full control, fast | free | poor: no text a11y, own shaping, hi-DPI, i18n | rejected |
| CSS Custom Highlight API | no DOM mutation; Range updates only; no layout | not possible (paint-only) | good, text stays plain | chosen |

- Highlight API support: Chrome/Edge 105+, Safari 17.2+, Firefox 140+. Fallback by `'highlights' in CSS`.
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
- Paragraph window under 3 000 chars in the uncommitted window for the span fallback.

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
- Errors show while typing by default; configurable (U10.6). 2026-12-08.
- Desktop first; phones secondary with mobile layout, Bluetooth keyboards and PWA. 2026-12-09.
- Own server only; public hosting out of scope. 2026-12-09.

## Suggestions
- Colorize typed words by their speed relative to the user (user idea, 2026-12-09, "maybe in future").
