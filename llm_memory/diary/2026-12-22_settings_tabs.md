# Compact typing menu and settings

The typing bar groups book information, chapter progress, live statistics and five existing actions. Settings use five keyboard-accessible tabs, equal-width segmented options and compact paired color previews. Text size keeps the 0.125 rem buttons. Line width and word spacing use the registry ranges and apply during dragging. Pace and tempo retain numeric entry.

Updated scripts/pagination.check.ts for tab navigation, custom color mode, slider input and the existing separate WPM and accuracy elements. Fixed a local name collision with the cross-tab channel during development. Restarted Vite to verify the final stylesheet after stale CSS appeared in Chrome.

TypeScript, 14 settings tests, the Chrome pagination check and git diff --check passed. Chrome showed no horizontal panel overflow at 12 viewport widths from 320 to 1672 px. Mouse drags changed line width from 66ch to 88ch and word spacing from 0em to 0.75em before release. Checked desktop, narrow and landscape layouts and both themes. Firefox and Safari remain unchecked.

## Alignment corrections

Moved fullscreen last. Restored the original sample text, progress and stats in two columns with no nested scrollbar. The first layout had uneven preview insets and mismatched control sizes. Theme and Palette now share both edges. Font and text size share a 38 px height and matching widths. Checked 5 px preview insets, 3 px segment insets and 1 px stepper insets with corresponding corner radii. Chrome checks at 12 widths, text size changes, TypeScript and the pagination check passed again.

The font button retained 16 px vertical padding around a 24 px line in a 38 px border box. Removed that padding and adjusted five fonts after measuring glyphs. In Chrome, Literata went from 14 px above and 7 px below to 11 px and 10 px. The two gaps differed by at most 2 px across all 35 choices. Inspected desktop and mobile screenshots.
