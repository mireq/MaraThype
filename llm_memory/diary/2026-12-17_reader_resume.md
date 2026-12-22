# Resume at the reading line

The existing engine restores the global offset. The reader now suppresses movement transitions until the first input after opening or returning to a chapter. Focusing the input preserves page scroll.

The Chrome reader check verified the saved character and centered line on reload, after font reflow and in a later chapter. No movement transitions ran during the tested font and chapter changes. Manual typing restored the 180 ms reader and 70 ms caret transitions. Reload preserved the caret position with zero vertical centering error at 800 × 640. TypeScript and git diff --check passed. Firefox and Safari were not tested.
