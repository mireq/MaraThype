# Caret jumps after a paragraph (continuous mode)

## Problem
After Enter at a paragraph end, the caret landed lines below the next paragraph start (screenshot from the demo book). It corrected itself later (5 s layout check or resize).

## Cause
`#text > p:not(.active)` gets `content-visibility: auto` with `contain-intrinsic-block-size: auto 4lh`. The active paragraph had no intrinsic size rule, so it never recorded a remembered size. When typing left it, it was synchronously skipped at 4lh during the caret measurement in `render()`. A 2-line paragraph grew to 4 lines, so the caret sat 2 lines too low. Measured: 5-line paragraph collapsed from 256 px to 204.75 px (4 x 51.2 px) right after losing `.active`.

Overlay, caret transition and reader transform were not the cause.

## Fix
`src/style.css`: `contain-intrinsic-block-size: auto 4lh` now applies to all continuous-mode paragraphs, including `.active`; only `content-visibility: auto` stays on `:not(.active)`.

## Checked
Chrome via devtools on the demo book: caret at the next paragraph start after Enter for 2-line, 5-line and 1-line paragraphs, also across a chapter end.

## Warnings
- Paragraphs newly added to the window that were never rendered still start at 4lh until rendered. Paragraphs added below the caret do not move it. Paragraphs prepended above (backward jump) could still shift the caret until the next layout check.
