# Reader relayout

ResizeObserver, window resize, settings changes, font loading and a five-second interval share one pending animation frame. It repositions the caret, input, reading line and extra marks without rebuilding highlights or restarting the blink.

Chrome measured zero immediate overlay reads and one on the next frame after eight resize and eight font events. The reader browser check passed, including a 10 px translation without a size change. TypeScript and git diff --check passed. Firefox and Safari were not tested.
