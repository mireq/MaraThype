#!/usr/bin/env python3
"""Clean an EPUB and write its book and lint report."""

import argparse
import json
import os
from pathlib import Path
import sys

from book_html import parse_book
from cleaner import CHAPTER_MODES, clean_epub, length
from lint import lint_book


def replace_once(html, replacements):
	"""Apply documented per-book corrections the source cannot support, such as mojibake or typos."""
	for item in replacements:
		count = html.count(item['find'])
		if count != 1:
			raise ValueError(f'Override replace {item["find"]!r} matches {count} times, expected 1')
		html = html.replace(item['find'], item['replace'])
	return html


def clean(input_path, output_dir, override_path=None, sources=None):
	options = json.loads(Path(override_path).read_text()) if override_path else {}
	if not isinstance(options, dict) or ('skip' in options and (not isinstance(options['skip'], list) or any(not isinstance(item, str) or not item.strip() for item in options['skip']))) or ('chapters' in options and options['chapters'] not in CHAPTER_MODES):
		raise ValueError(f'Override must be {{"skip": ["<CSS selector>", ...], "chapters": one of {", ".join(CHAPTER_MODES)}}}, both optional')
	replacements = options.get('replace', [])
	if not isinstance(replacements, list) or any(not isinstance(item, dict) or not isinstance(item.get('find'), str) or not item['find'] or not isinstance(item.get('replace'), str) for item in replacements):
		raise ValueError('Override "replace" must be [{"find": "<book HTML>", "replace": "<book HTML>"}, ...]')
	input_path = Path(os.path.abspath(input_path))
	html = replace_once(clean_epub(input_path, options, sources), replacements)
	book = parse_book(html)
	report = {'input': str(input_path), 'override': os.path.abspath(override_path) if override_path else None, 'characters': length(book['text']), **lint_book(book)}
	output = Path(output_dir)
	output.mkdir(parents=True, exist_ok=True)
	for path, content in [(output / (input_path.stem + '.html'), html), (output / (input_path.stem + '.report.json'), json.dumps(report, ensure_ascii=False, indent=2) + '\n')]:
		path.write_text(content, encoding='utf-8')
		print(f'Wrote {path}')
	print(f"Lint: {len(report['errors'])} error type(s), {len(report['warnings'])} warning type(s)")
	for item in report['errors']:
		print(f"  error: {item['rule']} ({item['count']})")
	return 2 if report['errors'] else 0


def main():
	parser = argparse.ArgumentParser()
	parser.add_argument('input')
	parser.add_argument('--override')
	parser.add_argument('--out', required=True)
	args = parser.parse_args()
	return clean(args.input, args.out, args.override)


if __name__ == '__main__':
	try:
		sys.exit(main())
	except Exception as error:
		print(error, file=sys.stderr)
		sys.exit(1)
