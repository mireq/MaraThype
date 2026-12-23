# Landing page translations (U19.1)

## Done
- `index.html` moved to `presentation/landing/index.html.j2` (git mv). Jinja2 i18n extension, trimmed policy, autoescape on. Book excerpts (Pride and Prejudice demo, proof-sheet samples, theme swatch quote, combo words) stay English: the demo book is English.
- `python/landing.py` renders `index.html` plus `de/ fr/ es/ cs/ sk/index.html`. Catalogs: `presentation/landing/locales/<locale>.po`, English text as msgid, no header. Babel reads them and compiles in memory. A missing or fuzzy translation stops the render. `--update` adds new template strings to every catalog.
- Installed `jinja2` 3.1.6 and `babel` 2.19.0 into `venv/`. No requirements file for `python/` exists; CLEANING.md lists pip installs for the cleaner only.
- Head script: resume redirect first, then (root page only) `zen-type:locale` from localStorage, else first `navigator.languages` base tag that is supported. Footer gets a language nav (`data-locale` links); clicking stores `zen-type:locale`.
- hreflang alternates + x-default, `og:locale`, `inLanguage` in JSON-LD, sitemap entries, Vite inputs derived from the `.po` file list, AGENTS.md layout line.
- Translations: de/es/cs/sk informal (du, tú, ty), fr formal (vous). French msgstr lines got U+202F before `? ! ;` and U+00A0 before `:` and inside « ».

## Checks
- `tsc --noEmit` clean, `vite build` emits all six landing pages.
- Redirect logic: 10 cases pass in `~/temp/-home-mirec-Documents-Praca-python-marathype-web/landing-locale/redirect_check.mjs index.html`.
- Chrome with languages `sk-SK, en`: `/` went to `/sk/`; clicking English in the footer stayed on `/` afterwards. Footer wraps to a second row at 1050px, looks fine.

## Limits
- Blocked storage: picking English cannot be remembered, so a non-English browser keeps landing on its locale from `/`.
- Current language in the footer has only `aria-current`, no visual mark.
- about/privacy/terms and the app stay English; localized landing links point to them.
- Translations are machine-quality, not reviewed by native speakers.
