# Typing on short screens

At 640×140 the sticky footer covered the reader. Hid the typing logo at all sizes. At 500px height or less, hid the title, position and progress and removed toolbar and footer padding. At 200px or less, hid live stats, reserved one line and let the footer scroll. Wrapped the book title so status errors stay visible.

Chrome showed one full line while typing at 640×100. Checked 640×140, 640×320, 640×540, 360×640 and a simulated save error. TypeScript and git diff checks passed. No physical Android keyboard test.

Live stats reserved 44px even before typing. They now overlay the upper right of the reader at heights of 201–500px. At 640×320 the reader grew from 204px to 248px and stayed there after the first key. Checked 201px and 140px heights. TypeScript and git diff checks passed.
