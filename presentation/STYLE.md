# Zen-type style manual: "Ink & Proofmark"

Rules for agents that build Zen-type screens. Live examples: `widgets.html`. Source of truth for values: `styles.css`.

## 1. Direction

A typing trainer for whole books should look like a well-set book, not a dashboard.

- Paper and ink: warm sand paper, near-black brown ink, one burnt sienna for actions.
- Bark brown (`--color-leaf`), taken from the logo: italic title emphasis, section numbers, the bookmark ribbon and the current item.
- One red pencil: vermilion (`--color-accent`) is the proofreader's pencil. Use it only for slips and proof marks. Never for buttons or large fills.
- Forest band: one landing section may use `.section--themed.theme-forest` (deep brown paper, light ink).
- Book typography: serif for all reading text and titles; sans for interface labels and controls.
- Hairline rules instead of shadows and cards. Only a book page gets a shadow.
- Calm: no gradients, no glow, no rounded pills, no emoji, no confetti.

Signature traits (keep at least three on every screen):

1. Running head with an italic red `§ n` number and a rule to the right (`.running-head`).
2. Bookmark ribbon on the current book or page (`.book-page__ribbon`, `.book-card__ribbon`).
3. Table-of-contents rows with dotted leaders or ruled rows (`.contents`, `.chapter-list`).
4. Proofreader marks for errors: wavy underline, strike, gap line (`.glyph--error`, `.proof-mark--*`).
5. Italic serif for quiet human sentences ("You typed 3 pages of Chapter 4.").

## 2. Tokens

All values live as custom properties on `:root` in `styles.css`. Never write a raw color, size or space in a component; use a token.

### Color

| Token | Light | Dark | Use |
|---|---|---|---|
| `--color-paper` | `#f7e9d8` | `#1a1512` | page background |
| `--color-surface` | `#fcf4e8` | `#241c17` | panels, book page, inputs |
| `--color-ink` | `#2b1b12` | `#ede3d6` | text, typed glyphs |
| `--color-ink-muted` | `#5c4031` | `#b8a798` | secondary text, labels |
| `--color-pending` | `#6f5747` | `#9c8b7d` | untyped book text |
| `--color-primary` | `#97552a` | `#e0a872` | buttons, links, caret, progress |
| `--color-primary-strong` | `#7a4019` | `#f0c69c` | hover of primary |
| `--color-on-primary` | `#ffffff` | `#1a1512` | text on primary fill |
| `--color-accent` | `#b4361e` | `#f0876a` | slips, proof marks |
| `--color-leaf` | `#8a4a1f` | `#e0a872` | title emphasis, ribbon, `§`, current item |
| `--color-wash` | `#f1dcc4` | `#33261d` | hover fill, quiet section, typed glyphs in the demo |
| `--color-rule` | `#e6d3bd` | `#3a2f28` | decorative hairlines only |
| `--color-rule-strong` | `#9c7e68` | `#7d6a5c` | control borders, state lines |
| `--color-heat-1..4` | light only | | keyboard heat map |

Themes: `.theme-dark`, `.theme-sepia` and `.theme-forest` re-declare the tokens. Put the class on any element to theme that subtree. In the app, map them to the existing `data-theme` attribute and `light-dark()` palettes in `src/style.css`.

Contrast contract (checked with tastemaker `check_contrast.py --matrix`, both modes):

- Text-safe (4.5:1 or more): ink, ink-muted, pending, primary and accent on paper and on surface; on-primary on primary; ink and primary on wash.
- UI-safe (3:1 or more): `--color-rule-strong` on paper and surface. Use it for any border that shows state or bounds a control.
- Decorative only: `--color-rule`. Never the only signal of a state.
- Typed and pending text differ by about 3.3:1. Pending must stay readable: the user reads it to type it.
- A new pairing not in this list needs a new contrast check before use.

### Type

- `--font-serif`: reading text, titles, numbers in stats, italic notes. Literata, then the system stack (Iowan, Palatino, P052, Georgia). Web fonts are self-hosted only, never loaded from a third party: the app is offline and private. `scripts/fonts.ts` downloads them into `src/fonts/` (gitignored) before dev and build.
- `--font-sans`: interface. Never `system-ui`: on Linux it follows fontconfig and can resolve to a monospace face.
- `--font-mono`: only the reader's "mono" font setting. Key names, combos and raw values (`.kbd`, `.mono`, `.keymap__key`, `.range__value`) use the serif with tabular numerals, so pages load fewer fonts.
- Reader font choices (`fontFace` setting) live in `src/fonts/reader-fonts.css`, imported by the app only. Each falls back to `--font-sans` or `--font-mono`.
- Reader text has ligatures off (`font-variant-ligatures: none`): one typed key is one glyph.
- Scale: `--text-xs` .8125, `--text-sm` .9375, `--text-base` 1.0625, `--text-lg` 1.25, `--text-xl` 1.625 rem, `--text-2xl` and `--text-3xl` fluid, `--text-reading` fluid for book text.
- Titles: serif, weight 500 (hero 600), tight tracking, `text-wrap: balance`. Never 700 serif.
- Labels: `.label`, uppercase, `.09em` tracking, `--text-xs`, muted.
- Numbers in tables and stats: `font-variant-numeric: tabular-nums`.
- Body measure: `--measure` (62ch).

### Space, shape, motion

- Space scale `--space-1` (.25rem) to `--space-24` (6rem). Inner padding of a box is never larger than the gap around it.
- Vertical rhythm inside a section: `.section__part` (space-16) and `.section__part--near` (space-10). Blocks never set their own outer margin.
- Radius: `--radius-sm` (3px) for controls and boxes, `--radius` (6px) for groups and covers. No pill shapes except the switch.
- Borders: `--rule` (decorative) or `--rule-strong` (state, controls).
- Shadow: only `--shadow-page`, only on book pages and covers.
- Focus: `--focus-ring` via `:focus-visible` on everything interactive. Never remove it.
- Motion: `--duration-fast` 120ms for color, `--duration` 180ms for movement, `--ease-out`. Animate only `color`, `background-color`, `border-color`, `opacity`, `transform`. Never `transition: all`, never width or height. Hover lift only under `@media (hover: hover)`. Loops allowed: caret blink, skeleton sweep. `prefers-reduced-motion` turns all motion off.
- Typing surface (hot path): no transitions on glyphs. Caret only.

## 3. BEM rules

- Block: `.book-card`. Element: `.book-card__title`. Modifier: `.book-card--uploaded`, `.button--quiet`.
- Element names are flat: `.book-card__cover-title`, never `.book-card__cover__title`.
- A modifier class always sits next to its base class: `class="button button--small"`.
- Runtime state uses native or ARIA attributes, not classes: `aria-pressed`, `aria-current`, `aria-busy`, `:checked`, `:disabled`, `[aria-disabled]`. Style them as `.segmented__option[aria-pressed="true"]`.
- Static variants use modifiers: `.chapter-list__item--current`, `.notice--error`.
- Theme scopes are the only global helper classes: `.theme-dark`, `.theme-sepia`. Other helpers: `.wrap`, `.section`, `.split`, `.title--*`, `.lead`, `.label`, `.muted`, `.mono`, `.kbd`, `.visually-hidden`.
- Glyph states on the typing surface use short element classes without block, for speed and small DOM: `.glyph--typed`, `.glyph--error`, `.glyph--caret`. Untyped glyphs have no class.
- A block may sit inside another block; it never styles the inner block's elements. Use a modifier on the inner block instead. One exception: `.chapter-list__item--done .meter__fill`.
- No inline styles except data-driven custom properties: `style="--value: .32"`, `style="--cover-color: #22406b"`.
- No IDs in selectors. No `!important` outside the reduced-motion rule.

## 4. Widgets

Each entry: purpose, markup, notes. See `widgets.html` for the rendered version.

### Brand

```html
<a class="brand" href="/"><img class="brand__logo" src="assets/logo.svg" alt="" width="53" height="44"><span class="brand__name">zen-type</span></a>
```

### Button and link

```html
<button class="button" type="button">Continue chapter 4</button>
<button class="button button--quiet" type="button">Import EPUB</button>
<button class="button button--ghost button--small" type="button">Chapters</button>
<a class="text-link" href="#how">See how it works</a>
```

- One primary `.button` per view. Secondary actions use `--quiet`. Toolbar actions use `--ghost`.
- Sizes: `--small` (34px), default (44px), `--large` (52px, landing only).

### Tag, kbd, stat, meter

```html
<span class="tag">EPUB</span> <span class="tag tag--accent">New</span>
<span class="kbd">Ctrl</span>
<span class="stat"><span class="stat__value">64</span><span class="stat__label">wpm</span></span>
<span class="stat stat--inline"><span class="stat__value">97%</span><span class="stat__label">accuracy</span></span>
<span class="meter"><span class="meter__fill" style="--value: .35"></span></span>
```

- `.meter` is decorative. Always show the value as text next to it.
- `--value` is a fraction from 0 to 1.

### Running head

```html
<header class="running-head"><span class="running-head__number">§ 2</span><span class="running-head__title">Forgiving typing</span></header>
```

Opens every landing section and every app page group that needs a heading above the title.

### App bar

```html
<header class="app-bar">
	<a class="brand" href="/">…</a>
	<nav class="app-bar__nav" aria-label="App">
		<a class="app-bar__link" href="/library" aria-current="page">Library</a>
		<a class="app-bar__link" href="/settings">Settings</a>
		<a class="app-bar__link" href="/about">About</a>
	</nav>
</header>
```

### Breadcrumbs and page head

```html
<nav class="crumbs" aria-label="Breadcrumb">
	<span class="crumbs__item"><a class="crumbs__link" href="/library">Library</a></span>
	<span class="crumbs__item" aria-current="page">Pride and Prejudice</span>
</nav>
<div class="page-head">
	<div><h1 class="page-head__title">Pride and Prejudice</h1><p class="page-head__meta">Jane Austen · 61 chapters · 32% typed</p></div>
	<div class="page-head__actions"><a class="button button--quiet" href="…">Read</a><a class="button" href="…">Continue chapter 4</a></div>
</div>
```

### Segmented filter

```html
<div class="segmented" role="group" aria-label="Show books">
	<button class="segmented__option" type="button" aria-pressed="true">All</button>
	<button class="segmented__option" type="button" aria-pressed="false">Built-in<span class="segmented__count">24</span></button>
	<button class="segmented__option" type="button" aria-pressed="false">Uploaded<span class="segmented__count">3</span></button>
	<button class="segmented__option" type="button" aria-pressed="false">Recently opened</button>
</div>
```

- Exactly one option has `aria-pressed="true"`. Reflect the filter in the URL (`?shelf=uploaded`).

### Search

```html
<label class="search"><span class="visually-hidden">Search books</span><input class="search__input" type="search" placeholder="Title or author"></label>
```

### Book card and grid

```html
<ul class="book-grid">
	<li><a class="book-card" href="/book/pride-and-prejudice">
		<span class="book-card__ribbon" aria-hidden="true"></span>
		<span class="book-card__cover" style="--cover-color: #22406b">
			<span class="book-card__cover-title">Pride and Prejudice</span>
			<span class="book-card__cover-author">Jane Austen</span>
		</span>
		<span class="book-card__title">Pride and Prejudice</span>
		<span class="book-card__meta"><span class="meter"><span class="meter__fill" style="--value: .32"></span></span>32%</span>
	</a></li>
</ul>
```

- The cover is typographic. A real cover image goes inside as `<img class="book-card__cover-image" alt="">` over the text.
- `--cover-color` comes from a fixed list of dark, muted hues (ink blue, moss, oxblood, slate, plum). Pick by a stable hash of the book id. White text on it must pass 4.5:1.
- Ribbon: only on the most recently opened book. It goes before the cover in the markup.
- Uploaded books add `<span class="tag">EPUB</span>` in `__meta`.

### Drop zone

```html
<label class="dropzone"><span class="dropzone__plus" aria-hidden="true">+</span><span>Drop an EPUB here<br>or choose a file</span><input class="visually-hidden" type="file" accept=".epub"></label>
```

Add `.dropzone--active` while a file is dragged over it. It sits as the last tile of the grid on the "Uploaded" filter.

### Chapter list

```html
<div class="chapter-list" role="list">
	<a class="chapter-list__item chapter-list__item--current" href="…" role="listitem" aria-current="true">
		<span class="chapter-list__number">4</span>
		<span class="chapter-list__title">Chapter 4</span>
		<span class="chapter-list__progress"><span class="meter"><span class="meter__fill" style="--value: .35"></span></span>35%</span>
		<span class="chapter-list__stat">64 wpm</span>
		<span class="chapter-list__stat chapter-list__stat--accuracy">97%</span>
	</a>
</div>
```

- Modifiers: `--current` (last opened, red rule on the left), `--done` (grey fill).
- Not started: progress text "Not started", stats "·".
- Below 900px progress and accuracy columns hide; speed stays.

### Settings: layout, group, field, controls

```html
<div class="settings-layout">
	<nav class="settings-nav" aria-label="Settings sections"><a class="settings-nav__link" href="#text" aria-current="true">Text</a>…</nav>
	<div>
		<section class="settings-group" id="text">
			<h2 class="settings-group__title">Text</h2>
			<div class="field">
				<label class="field__label" for="font-size">Font size</label>
				<p class="field__hint">Size of the book text.</p>
				<div class="field__control"><input class="range" id="font-size" type="range" …><output class="range__value" for="font-size">1.35 rem</output></div>
			</div>
		</section>
	</div>
</div>
```

Controls inside `.field__control`:

- On/off: `<input class="switch" type="checkbox">`. Native checkbox, styled.
- One of a few named values: `<select class="select">`.
- Number: `<input class="range" type="range">` plus `<output class="range__value">`.
- One of a few visual values (cursor shape, theme): `.choice` fieldset with `.choice__option` labels, each holding `<input class="choice__input" type="radio">` and a `.choice__preview`. Use `.field--stacked` so the choices get the full width.

Rules: every control has a `<label>`. Changes apply at once, so there is no Save button. Settings come from the registry in `src/settings/settings.ts`; render fields from it, grouped by its `group`.

### Typing surface

```html
<div class="typing">
	<div class="typing__bar"><a class="button button--ghost button--small" href="…">Chapters</a><span class="typing__chapter">Chapter 4</span><span class="stat stat--inline"><span class="stat__value">35%</span></span></div>
	<div class="typing__page">
		<p class="typing__paragraph"><span class="glyph--typed">When Jane</span><span class="glyph--error">l</span><span class="glyph--caret"> </span>to her sister…</p>
	</div>
	<div class="typing__hud"><span class="stat">…wpm…</span><span class="stat">…accuracy…</span></div>
</div>
```

- `.typing--focus` hides bar and HUD until hover.
- The reader settings (`--reader-font-size`, `--reader-line-height`, `--line-width`, caret settings) override `--text-reading`, line height and `--measure` here. Keep the app's existing variable names.
- No transitions, shadows or filters on glyphs.

### Session line

```html
<p class="session-line"><span class="session-line__text">You typed 3 pages of Chapter 4.</span><small class="session-line__caption">…</small></p>
```

Shown when a session ends. Words first, numbers on request.

### Book page (landing and reader preview)

`.book-page` with `__ribbon`, `__head`, `__body`, `__chapter`, `__text`, `__next`, `__foot`. See `../index.html` hero.

### Proof sheet, note list, contents, mode card, theme swatch, keymap

Landing-page blocks. See `../index.html`. `.note-list--columns` gives three columns. `.keymap__key--heat-1..4` shades keys from fine to worst.

### Empty state, notice, skeleton

```html
<div class="empty-state"><span class="empty-state__mark" aria-hidden="true">¶</span><h3 class="empty-state__title">No uploaded books yet</h3><p class="empty-state__text">…</p><button class="button button--quiet" type="button">Import EPUB</button></div>
<div class="notice" role="status"><span class="notice__icon" aria-hidden="true">i</span><p class="notice__title">Book imported</p><p class="notice__text">…</p></div>
<div class="notice notice--error" role="alert">…</div>
<span class="skeleton" style="width: 60%"></span>
```

- Empty state mark: one serif glyph (`¶`, `§`, `†`). No illustrations.
- Notice for import reports and errors. Error copy says what to do next.
- Skeleton while IndexedDB loads. The container gets `aria-busy="true"`.

## 5. Page recipes

Every app page except typing sits in `.app-page`: `.site-header` on top, then `.wrap` with `.page-head`, then content, then `.site-footer` with the wash wave. `.app-page` fixes the landing light and dark palettes: light or dark follows the system or the theme setting, while sepia and custom colors change only the typing screen. The footer wave is inline SVG, so its fills follow the palette. Shelves and page groups open with `.running-head`. The primary button in `.page-head__actions` takes the landing's moss call-to-action color.

1. Home (`/`): returning user sees a "Continue" panel first: `.book-page` preview of the current chapter with the ribbon, one primary button "Continue chapter 4", then a short `.book-grid` of recently opened books. New user sees the landing hero (`../index.html`).
2. Book list (`/library`): `.page-head` (title "Library", count meta, `.search`, "Import EPUB" quiet button), `.segmented` filter All / Built-in / Uploaded / Recently opened, `.book-grid`. Uploaded filter ends with `.dropzone`. Empty filter shows `.empty-state`.
3. Chapter list (`/book/:id`): `.crumbs`, `.page-head` with author, chapter count, percent and actions "Read" (quiet) and "Continue chapter n" (primary), then `.chapter-list` with a label header row.
4. Settings (`/settings`): `.page-head`, `.settings-layout` with `.settings-nav` and `.settings-group` per registry group. Data group holds export, import and merge buttons and a `.notice` for results.
5. Typing (`/book/:id/:chapter`): full screen `.typing`, no app bar. Theme comes from settings. On pause show `.session-line`.
6. About (`/about`): the landing page content (`../index.html`) without the hero demo, or with it. Same blocks: `.running-head`, `.split`, `.note-list`, `.site-footer`.

## 6. Copy voice

- Short, concrete, warm. One fact per sentence.
- Errors are "slips". Progress is described in pages and chapters before numbers.
- No exclamation marks, no countdown or competition words, no em dashes in new copy.

## 7. Checklist before shipping a screen

- Only tokens; no raw values except data custom properties.
- Every interactive element: visible `:focus-visible`, label, keyboard reachable.
- Red appears only for slips, marks, ribbon, `§` and current item.
- One primary button per view.
- Populated, empty, loading and error states exist.
- Checked at 1366px and at 500px wide; no horizontal scroll.
- Reduced motion: page still works, nothing moves.
- Run tastemaker scans: `anti_slop_scan.py` and `audit_motion.py` (skill at `~/.claude/skills/tastemaker/scripts/`). No HIGH findings.
