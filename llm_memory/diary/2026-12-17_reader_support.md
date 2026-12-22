# Browser support for typing

U3.10 now requires CSS.highlights. Browsers without it show an upgrade notice on typing routes and skip the writer lock. The user chose one renderer.

The Chrome reader browser check passed, including a frame with CSS.highlights removed before startup. Verified the notice visually and confirmed no held locks. TypeScript and git diff --check passed. No legacy browser was tested.
