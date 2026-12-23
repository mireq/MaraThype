#!/usr/bin/env python3
"""Render the landing page into every locale: `index.html` (English) and `<locale>/index.html`.

The template is `presentation/landing/index.html.j2`; translations are gettext catalogs in
`presentation/landing/locales/<locale>.po` with the English text as message id.

	./venv/bin/python python/landing.py           # render all locales
	./venv/bin/python python/landing.py --update  # add new template strings to every catalog, then render
"""
import argparse
import io
import sys
from pathlib import Path

from babel.messages.catalog import Catalog
from babel.messages.mofile import write_mo
from babel.messages.pofile import read_po, write_po
from babel.support import Translations
from jinja2 import Environment, FileSystemLoader

PROJECT_ROOT = Path(__file__).resolve().parent.parent
LANDING_DIR = PROJECT_ROOT / 'presentation' / 'landing'
LOCALES_DIR = LANDING_DIR / 'locales'
TEMPLATE_NAME = 'index.html.j2'
SITE_URL = 'https://zen-type.com/'
DEFAULT_LOCALE = 'en'
# Code, name in its own language, Open Graph locale. The order is the order of the footer switcher.
LOCALES = [
	('en', 'English', 'en_US'),
	('de', 'Deutsch', 'de_DE'),
	('fr', 'Français', 'fr_FR'),
	('es', 'Español', 'es_ES'),
	('cs', 'Čeština', 'cs_CZ'),
	('sk', 'Slovenčina', 'sk_SK'),
]


def create_environment() -> Environment:
	environment = Environment(loader=FileSystemLoader(LANDING_DIR), autoescape=True, extensions=['jinja2.ext.i18n'], keep_trailing_newline=True)
	# Message ids stay free of template indentation and line breaks.
	environment.policies['ext.i18n.trimmed'] = True
	return environment


def template_messages(environment: Environment) -> list[str]:
	source = (LANDING_DIR / TEMPLATE_NAME).read_text(encoding='utf-8')
	return list(dict.fromkeys(message for _line, _function, message in environment.extract_translations(source) if isinstance(message, str)))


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


def output_path(locale: str) -> Path:
	return PROJECT_ROOT / ('index.html' if locale == DEFAULT_LOCALE else f'{locale}/index.html')


def render_all(environment: Environment, messages: list[str]) -> None:
	urls = {locale: SITE_URL if locale == DEFAULT_LOCALE else f'{SITE_URL}{locale}/' for locale, _name, _og_locale in LOCALES}
	for locale, _name, og_locale in LOCALES:
		if locale == DEFAULT_LOCALE:
			environment.install_null_translations()
		else:
			environment.install_gettext_translations(load_translations(locale, messages))
		page = environment.get_template(TEMPLATE_NAME).render(
			locale=locale,
			og_locale=og_locale,
			default_locale=DEFAULT_LOCALE,
			locales=[(code, name) for code, name, _og_locale in LOCALES],
			urls=urls,
			root='./' if locale == DEFAULT_LOCALE else '../',
		)
		path = output_path(locale)
		path.parent.mkdir(exist_ok=True)
		path.write_text(page, encoding='utf-8')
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
