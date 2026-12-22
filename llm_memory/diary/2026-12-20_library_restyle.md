# 2026-12-20 Library restyle (Home + Books pages)

Reference: screenshot "Pokojná knižnica klasikov Zen-Type.png" in repo root (untracked).

Done:
- `BookCard.svelte`: card is the `li`; horizontal layout (cover left, serif title, italic "Continue from chapter N", meter, action). Title link stretches over the card via `::after`; action has z-index above it.
- `HomePage.svelte`: `page-head--dunes`, recent shelf in `home__shelf--band`; `HOME_RECENT` 4 -> 3 (band cards are wider, one row = 3).
- `LibraryPage.svelte`: `page-head--dunes`.
- `style.css`: tokens `--dune-*`, `--band*` in `.app-page` (light-dark); waves are SVG masks in CSS variables so fills follow the palette; band full-bleed via `border-image ... fill 0 / / 0 50vw`; `.app-page` got `overflow-x: clip`. Dropzone now fills card height (no aspect ratio). Removed 2-column mobile grid (horizontal cards need 1 column).

Checked: screenshots light + dark at 1400px, light at 390px mobile; no horizontal overflow; `npx tsc --noEmit` clean.

Not done: `presentation/widgets.html` still shows the old vertical card markup.

## Round 2 (user: Books page dunes looked strange, book page unchanged)
- Dunes: paper-colored foreground hill removed; both dunes are masks intersected with a vertical fade, so they melt into the paper.
- `home__shelf--band` renamed `wave-band` (shared). `wave-band--fade`: earth band fading into paper, no bottom wave.
- Book page (`BookPage.svelte`) per second screenshot: hero with tilted cover (built-in path or stored cover blob, revoked in `$effect` cleanup), large title, progress meter, moss CTA, sun glow; facts row (chapters, characters, time left at the book's own cpm, only after a session); chapter table as a card, "Not started" pill, play mark (hidden on mobile).
- `library.ts`: `builtInCoverUrl` shared by library and book page.
- Fixed: head "Progress" label had no class, so on mobile it took the speed column.
Checked: light + dark desktop, light mobile 390px, no horizontal overflow; tsc clean; library.test.ts pass.
Note: test typing in the devtools browser left Alice ch. 1 progress in that browser's IndexedDB.

## Round 3
- Removed app footer slogan (`App.svelte`); `.site-footer__colophon` CSS stays, landing `index.html` still uses it.
- Removed hero sun. Home band is now brown too: one `--band` earth color, moss band and `--band-earth` gone.
- `timeLeft` moved to `chapters.ts` with a test in `chapters.test.ts`.
- Time check: the bogus 7014 wpm came from tool typing (111 chars in 190 ms). Patched the record in the devtools browser to 2000 chars / 600 000 ms (40 wpm): page shows "40 wpm" and "~ 12 h left", matching 141 953 × 0.99 / 200 cpm = 703 min.
