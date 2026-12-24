#!/usr/bin/env python3
"""Render the static site pages into every locale: `<page>index.html` (English) and `<locale>/<page>index.html`.

Templates are `presentation/landing/<name>.html.j2` (partials start with `_`); translations are gettext
catalogs in `presentation/landing/locales/<locale>.po` with the English text as message id, shared by all pages.

	./venv/bin/python python/landing.py           # render all locales
	./venv/bin/python python/landing.py --update  # add new template strings to every catalog, then render
"""
import argparse
import io
import sys
from datetime import date
from pathlib import Path

from babel.dates import format_date
from babel.messages.catalog import Catalog
from babel.messages.mofile import write_mo
from babel.messages.pofile import read_po, write_po
from babel.support import Translations
from jinja2 import Environment, FileSystemLoader

PROJECT_ROOT = Path(__file__).resolve().parent.parent
LANDING_DIR = PROJECT_ROOT / 'presentation' / 'landing'
LOCALES_DIR = LANDING_DIR / 'locales'
# Page path below the locale root, template name.
PAGES = [
	('', 'index.html.j2'),
	('about/', 'about.html.j2'),
	('privacy/', 'privacy.html.j2'),
	('terms/', 'terms.html.j2'),
]
SITE_URL = 'https://zen-type.com/'
DEFAULT_LOCALE = 'en'
# Code, name in its own language, Open Graph and date format locale. The order is the order of the footer switcher.
LOCALES = [
	# The English text uses British spelling and dates.
	('en', 'English', 'en_GB'),
	('de', 'Deutsch', 'de_DE'),
	('fr', 'Français', 'fr_FR'),
	('es', 'Español', 'es_ES'),
	('cs', 'Čeština', 'cs_CZ'),
	('sk', 'Slovenčina', 'sk_SK'),
]


def create_environment() -> Environment:
	environment = Environment(loader=FileSystemLoader(LANDING_DIR), autoescape=True, extensions=['jinja2.ext.i18n'], keep_trailing_newline=True, trim_blocks=True, lstrip_blocks=True)
	# Message ids stay free of template indentation and line breaks.
	environment.policies['ext.i18n.trimmed'] = True
	return environment


def template_messages(environment: Environment) -> list[str]:
	messages = []
	for path in sorted(LANDING_DIR.glob('*.j2')):
		messages.extend(message for _line, _function, message in environment.extract_translations(path.read_text(encoding='utf-8')) if isinstance(message, str))
	return list(dict.fromkeys(messages))


def catalog_path(locale: str) -> Path:
	return LOCALES_DIR / f'{locale}.po'


def read_catalog(locale: str) -> Catalog:
	with catalog_path(locale).open('rb') as file:
		return read_po(file, locale=locale)


def update_catalogs(messages: list[str]) -> None:
	template = Catalog()
	for message in messages:
		template.add(message)
	LOCALES_DIR.mkdir(exist_ok=True)
	for locale, _name, _og_locale in LOCALES:
		if locale == DEFAULT_LOCALE:
			continue
		catalog = read_catalog(locale) if catalog_path(locale).exists() else Catalog(locale=locale)
		catalog.update(template, no_fuzzy_matching=True)
		with catalog_path(locale).open('wb') as file:
			write_po(file, catalog, width=0, omit_header=True, ignore_obsolete=True)


def load_translations(locale: str, messages: list[str]) -> Translations:
	catalog = read_catalog(locale)
	missing = [message for message in messages if not (catalog.get(message) and catalog.get(message).string and not catalog.get(message).fuzzy)]
	if missing:
		raise SystemExit(f'{catalog_path(locale).relative_to(PROJECT_ROOT)}: {len(missing)} untranslated, first: {missing[0]!r}. Run with --update, then translate.')
	compiled = io.BytesIO()
	write_mo(compiled, catalog)
	compiled.seek(0)
	return Translations(compiled)


def locale_prefix(locale: str) -> str:
	return '' if locale == DEFAULT_LOCALE else f'{locale}/'


def render_all(environment: Environment, messages: list[str]) -> None:
	for locale, _name, og_locale in LOCALES:
		if locale == DEFAULT_LOCALE:
			environment.install_null_translations()
		else:
			environment.install_gettext_translations(load_translations(locale, messages))
		for page, template_name in PAGES:
			relative_path = locale_prefix(locale) + page
			root = '../' * relative_path.count('/') or './'
			html = environment.get_template(template_name).render(
				locale=locale,
				og_locale=og_locale,
				default_locale=DEFAULT_LOCALE,
				page=page,
				root=root,
				home='../' if page else './',
				# `?home` keeps a returning typist on the landing page instead of resuming typing.
				languages=[(code, name, root + locale_prefix(code) + (page or '?home')) for code, name, _og_locale in LOCALES],
				urls={code: SITE_URL + locale_prefix(code) + page for code, _name, _og_locale in LOCALES},
				format_date=lambda iso_date: format_date(date.fromisoformat(iso_date), 'long', locale=og_locale),
			)
			path = PROJECT_ROOT / relative_path / 'index.html'
			path.parent.mkdir(parents=True, exist_ok=True)
			path.write_text(html, encoding='utf-8')
			print(path.relative_to(PROJECT_ROOT))


def main() -> None:
	parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
	parser.add_argument('--update', action='store_true', help='add new template strings to every catalog before rendering')
	arguments = parser.parse_args()
	environment = create_environment()
	messages = template_messages(environment)
	if arguments.update:
		update_catalogs(messages)
	render_all(environment, messages)


if __name__ == '__main__':
	sys.exit(main())
