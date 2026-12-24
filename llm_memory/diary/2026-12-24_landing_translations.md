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
- Translations are machine-quality, not reviewed by native speakers.

## About, privacy and terms (same day, user asked)
- `about/`, `privacy/`, `terms/` moved to `presentation/landing/{about,privacy,terms}.html.j2`. Shared partials: `_redirect.html.j2` (resume only on the landing page; browser language on every English page), `_alternates.html.j2` (canonical + hreflang), `_languages.html.j2` (footer switcher + click script). The about footer got the same `div` + `nav` structure as the others.
- `python/landing.py` renders `PAGES` × `LOCALES` = 24 pages; `root` = path to site root, `home` = path to the locale home. Links between site pages stay inside the locale. The `Updated` date is formatted with Babel `format_date(..., 'long')`; English uses `en_GB` (British spelling in the text), also as `og:locale`.
- Environment uses `trim_blocks` + `lstrip_blocks`; templates no longer use `{%-`. The English output matches the old pages except for the intended additions.
- 52 new strings per locale, filled with `~/temp/-home-mirec-Documents-Praca-python-marathype-web/landing-locale/fill_catalog.py` (checks that tags and `%(...)s` placeholders match; French nbsp rules). App button labels (`Log in with Google`, `Log out`, `Export backup`, `Progress`, `Progress + books`) stay English because the app is English.
- Vite inputs and the sitemap cover all 24 pages.
- Checks: tsc clean, build emits 24 site pages + app, no broken relative links in the build. Redirect check passes for `index.html` and `about/index.html`. Chrome with `de-AT`: `/privacy/` went to `/de/privacy/`.
- Fix (user report): switcher links to a landing page now end in `?home`, so a returning typist is not resumed into the app.
- Decision (user): no "English version prevails" clause on translated legal pages.
- Limits: legal translations not reviewed.

## App translations, U19.2 (same day; user said "backend", meant the app: `backend/wsgi.py` has no user-facing text)
- Installed `wuchale` 0.26.7 and `@wuchale/svelte` 0.21.4 (dev). `@wuchale/vite-plugin` is not needed: the plugin is `wuchale/vite`. Docs are online only (wuchale.dev); READMEs are stubs.
- `wuchale.config.js`: locales en de fr es cs sk, Svelte adapter on `src/ui/**/*.svelte`, custom heuristic. The default heuristic would translate code strings that start upper-case (`'Escape'`, `'Enter'`, `'Apple'`) and SVG path data. Rule: script strings without a space stay code unless markup text or a `label`/`title` property; skip single chars and path data (`All` matched the path letter set, so path data also needs a digit). One-word script labels got `/* @wc-include */` (App `About`, SessionDialog `Accuracy`, `Slips`).
- Lowercase fragments are not extracted: split `No typing in this {chapter|range}` and `Darker keys are {slower|...}` into whole sentences; fragments ` before removing local copies` and ` and keys` got `@wc-include`.
- `src/main.ts`: picks the locale (stored `zen-type:locale`, else first supported browser language, else `en`), sets `<html lang>`, `await loadLocale`, then mounts. `tsconfig.json` got `allowJs` for the generated `src/locales/data.js`. `prebuild` runs `wuchale` so `tsc` finds the generated loader. `.gitignore` keeps only `src/locales/*.po`.
- Date formatters (StatsPage, SessionDialog, LibraryPage) and `Intl.DisplayNames` use `document.documentElement.lang`.
- 210 strings × 5 locales filled with `~/temp/-home-mirec-Documents-Praca-python-marathype-web/landing-locale/fill_wuchale.py` (text-based so the Wuchale header with plural rules stays; checks `{n}` and `<n>` tags; restores trailing spaces editors trim; French nbsp).
- Landing legal `.po` files: app button names (`Log in with Google`, `Log out`, `Export backup`, `Progress`, `Progress + books`) replaced with the app's translations (7 per locale).
- Checks: tsc clean, build ok, `library.test.ts` + `session.test.ts` pass. Chrome: library in German, stats in French, `<html lang>` set.
- Not done: `typing.ts` (typing screen, settings panel) builds HTML in template literals; about 96 visible strings sit inside templates that start with `<`, so Wuchale skips them. A trial vanilla adapter on `typing.ts` + `settings.ts` extracted 106 strings (all setting labels) but also English sample book text and font names, and left the HTML text out. Reverted. Top-level strings there would also need the app modules imported after `loadLocale` (main.ts imports `typing.ts` statically).
- Not done: error messages from `store/`, `book/`, `ui/upload.ts`, `ui/drive.ts` stay English. Google Drive menu names (`Apps verwalten`, …) are guessed, not checked against the real Drive UI.

## Settings panel to Svelte, then translated (same day)
- New: `src/ui/SettingsPanel.svelte` (tabs, search filter, Escape, fonts popover, theme/palette/schemes, custom color pickers with canvas hex sync, text size, sliders, caret, WPM select, pace fields, settings file export/import with its confirm dialog), `VisibilityField.svelte` (show/hide segments, previews, stand-in help; shared with setup), `PreviewToggle.svelte` (hover-open popover), `SetupDialog.svelte` (first-run dialog), `samples.ts` (English book fragments for previews).
- `typing.ts`: panel HTML, helpers and wiring removed. It mounts the panel before `.typing__page`. `showSettings` calls `panel.show()`; setup calls `mount(SetupDialog)`, which unmounts itself on close. `onbeat` sets `previewBeat` and calls `updateLiveAids` after a metronome or tempo change. The `#settings-import-confirm` dialog moved into the component; all ids and classes are kept for `style.css`.
- Labels are literals in Svelte (registry `label`s in `settings.ts` stay for other uses). Font names use `/* @wc-ignore */`.
- Wuchale gotchas: it wraps every script message in `$derived`. A read during setup (`Object.entries(colorLabels)`) showed `[i18n-404:N]`, so those reads are now `$derived`. `@wc-include` before an array element or a render-tag argument is ignored; use a `const` or a property value. Markup text loses the edge spaces (`{0}or{1}`), so ` or ` is a script const.
- 127 new strings × 5 locales filled (`panel_<locale>.txt` in the scratch folder). `npx wuchale --clean` dropped obsolete entries.
- Checks: tsc clean, build ok, all catalogs complete. In Chrome, German and Czech showed no 404s. Tested search plus Escape, tabs, previews, stand-in help, WPM select show and hide, text size, ranges, custom color plus reset, Escape close (focus back to the input), and the setup dialog (preset, hover preview, close removes it).
- Warning: `.settings-body` scrolls 11 px sideways (scrollWidth 331 vs 320). The range `output` in the line width, word spacing and letter spacing rows overflows. Not checked against HEAD; the markup matches the old version.
- Not done: typing screen strings in `typing.ts`; error messages.

## Typing screen via the Wuchale vanilla adapter (same day; user chose the adapter over a Svelte rewrite)
- `wuchale.config.js`: the `heuristic` became a factory over a base heuristic. New adapter `typing` (`wuchale/adapter-vanilla`, vite loader) covers `src/ui/typing.ts` and `src/ui/session.ts`. The base adds a fake function scope: the default rejects module-level strings (path starts with `expression`), and the big `app.innerHTML` template is module-level. Both adapters share `src/locales/<locale>.po`.
- `main.ts` imports `./locales/typing.loader.js` before `loadLocale`, so the loader registers in time. It imports `App.svelte` and `typing.ts` dynamically after `loadLocale`, because module-level strings run on import.
- `typing.ts`: wuchale skips template literals that start with `<`, but it visits their expressions. 57 visible texts were wrapped as `${'Text'}` (single words with `/* @wc-include */`). `Saving…`, `of …` and `of ${count}` also got `@wc-include`. The error label and `sessionSummary` use `plural()` from the generated `src/locales/plural.js` (`#` becomes the count). `sessionSummary` got a `locale` parameter, default `en`, so `session.test.ts` passes unchanged. A trailing `!` (TSNonNull) hid the plural call from Wuchale, so the code uses `?? ''`.
- 59 strings × 5 filled from `typing_<locale>.txt`, plus 3 plural entries filled with `fill_plurals.py` (both in the scratch folder). Slots: de 2, fr/es 3, cs/sk 4.
- Checks: tsc clean, build ok, `session.test.ts` + `library.test.ts` pass 6/6, no empty entries. Chrome in Czech showed no 404s. Checked the footer hint, `Kapitola 1 z 10`, menu labels, the navigation and start-over dialogs, `0 chyb`, and the session line `Napsali jste 2 slova z kapitoly 1.`
- Limits: translated text goes into `innerHTML` unescaped (comment in code; the catalogs are ours). `plural.js` and `data.js` are generated and gitignored, so the `session.test.ts` import needs `npx wuchale` (or `npm run build`) first in a fresh clone. Error messages in `store/`, `book/` and `upload.ts` remain English.

## Error messages from store/, book/ and upload.ts
- `wuchale.config.js`: the `typing` vanilla adapter also scans `src/ui/upload.ts`, `src/store/{backup,storage,rebuild,rawlog}.ts` and `src/book/{cleaner,html,pdf}.ts`. Node tests and scripts import these files untransformed, so they keep English messages.
- Finding: Wuchale 0.26.7 (latest on npm) has no `visitThrowStatement` in the vanilla transformer, so every `throw new Error('…')` was skipped, also in `typing.ts` and Svelte files. Fix: the config adds that visitor to the exported `Transformer.prototype` (shortcut comment). It also pulled in 3 old throws: `Missing #app element`, `Only the writer tab may rebuild statistics`, `The book has no chapter {0}`.
- `cleaner.ts`: fallback chapter title `Section N` marked `/* @wc-ignore */`. It is book text; a translated title would change the content hash per locale.
- 73 new entries × 5 locales filled with `fill.py` in `~/temp/-home-mirec-Documents-Praca-python-marathype-web/error-translations/` (asserts placeholders match, no empty entries left). French uses a no-break space before `:` like the rest of the catalog.
- Checks: tsc clean, build ok, `cleaner.test.ts` 37/37, `backup.idb.test.ts` 11/11. Dev server in German: `decodeBackup` on a bad file threw `Die Datei ist keine Zen-Type-Sicherung.`
- Limits: developer-level integrity messages (raw log, rebuild, sync validation) are translated too, which is harder to search in bug reports. Translations not reviewed by a native speaker.
