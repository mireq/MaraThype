# Settings panel layout

Checked the typing screen in Chrome with Playwright. The bottom panel measured 284, 422 and 180 px at 320×568, 390×844 and 640×360. The right sidebar measured 320, 320 and 448 px at 641×360, 768×1024 and 1440×900. No panel overflow on the horizontal axis. Inspected screenshots at 390×844 and 641×360. Existing CSS meets both limits.

## Setting previews and caret segments (U6.6)

The panel fade plan was dropped because the book shows every change live.

Code in `src/ui/typing.ts` and `src/style.css`:
- `settingPreviews` holds one book fragment per choice. `previewToggle` adds an eye button with `popovertarget` and a `popover` that lists each choice with its fragment. It covers return symbols, space marks, next word, word speed praise, errors (Show, Recent, Hide), page and chapter, chapter progress, WPM and accuracy, and error count.
- The fragments use `.sample__*` classes, not the live `data-*` rules. So every choice renders whatever the current setting is.
- `standInHelp` shows an ASCII stand-ins help popover. It lists 18 common characters with keys read from `typing-map.json`, plus the total count (322).
- `caretControl` replaces the caret selects with segmented controls. Each segment shows "truth" with that caret. The movement samples walk in `ch` steps in monospace: ease-out for smooth, step-end for jumping. The blink sample reuses `caret-blink`. The movement and blink samples follow the chosen shape through `:root[data-caret-shape]`.
- The popover uses `position-area: bottom span-left`, with flip fallbacks and centered `bottom` and `top` fallbacks for narrow screens.
- The Escape handler checks for any `:popover-open` in the panel. Escape then closes the popover but keeps the panel open.

Checked in Chrome at 1050 px and 500 px wide: the errors, praise, stand-ins and live stats popovers rendered correctly, and Escape worked. A caret segment click sets `data-caret-shape`. `npx tsc --noEmit` is clean. `settings.test.ts` passed 14 of 14.

Not checked: Firefox and Safari. Firefox lacks anchor positioning, so popovers there fall back to the default centered popover. The return, space, next word, page and chapter, and error count popovers were not opened by eye. Keyboard focus order in the caret segments was not checked.

## Settings search (U6.6)

- The tab panels now sit in one `.settings-body` scroller with a sticky `#settings-search` field. Before, each panel scrolled on its own. A search can show several panels at once, which needs one scroller.
- `filterSettings` groups each panel's rows under their `h3`. A row matches by its `.field__label` text, or by `aria-label` for the scheme list. A matching heading keeps its whole section.
- Rows that miss get the `search-miss` class. The `hidden` attribute stays owned by the settings that hide their own rows. Empty sections and panels hide, and "No setting matches." shows when nothing matches.
- A tab click clears the search and scrolls to the top. Escape in the field clears it first, and a second Escape closes the panel. While a search is active, the panel has `data-searching`, and no tab is marked as current.

Checked in Chrome:
- "caret" listed the caret rows, "sound" listed the Sound section, "wpm" listed WPM and accuracy plus the WPM window, and "zzz" showed the empty message.
- Escape cleared the field, and only the selected tab came back.
- The sticky field stayed on top while scrolling at 500 px wide.
- `npx tsc --noEmit` is clean.

Not checked: Firefox and Safari. There is no unit test, because `typing.ts` has no DOM test harness.

## Preview button placement and hover (U6.6)

- Removed the "Above the book text" hint from page and chapter.
- The preview and help buttons now sit after the segmented control in `.field__control`. In panels with previews, rows without a button get a 28 px plus `--space-1` end margin, so the control edges line up. All six progress rows measured right = 1002 px.
- With a mouse, `pointerenter` calls `showPopover({ source: toggle })`. A plain `showPopover()` lost the anchor and opened at the top left of the page. `pointerleave` closes the popover.
- A hover-opened popover has `data-hover`, which sets `pointer-events: none`. The pointer can then reach the eye buttons it covers.
- A click while hover-open calls `preventDefault` on the `popovertarget` toggle, so the click pins the popover. Touch keeps the plain click toggle.

Checked in Chrome: hover opens below the button, and leaving closes it. Moving to the next row's button opens that preview. A click pins the preview. A click without hover opens it. `tsc` is clean.

Not checked: real touch input. `pointerType` "pen" counts as touch.
