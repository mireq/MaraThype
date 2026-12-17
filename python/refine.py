#!/usr/bin/env python3
from functools import partial
import hashlib
import json
import os
from pathlib import Path
import sys
import unicodedata

import regex

from book_html import parse_book, parse_chapter, serialize_book
from cleaner import length
from lint import lint_book


def digest(text):
	return hashlib.sha256(text.encode('utf-8')).hexdigest()


def book_hash(book):
	return digest(json.dumps(book, ensure_ascii=False, separators=(',', ':')))


def slice_units(text, start, end):
	return text.encode('utf-16-le', 'surrogatepass')[start * 2:end * 2].decode('utf-16-le', 'surrogatepass')


def split_context(text, pos):
	return slice_units(text, max(0, pos - 12), min(length(text), pos + 12))


def mark_context(text, start, end):
	return slice_units(text, max(0, start - 12), min(length(text), end + 12))


def export_review(book, source):
	text, chapters = book['text'], book['chapters']
	if not chapters or chapters[0]['start'] != 0 or chapters[-1]['end'] != length(text) or any(c['start'] >= c['end'] or (i > 0 and (c['start'] != chapters[i - 1]['end'] + 1 or slice_units(text, c['start'] - 1, c['start']) != '\n')) for i, c in enumerate(chapters)):
		raise ValueError('Invalid chapter ranges')
	review = {'source': source, 'bookHash': book_hash(book), 'chapters': []}
	for index, chapter in enumerate(chapters):
		start, end = chapter['start'], chapter['end']
		content = slice_units(text, start, end)
		splits = [pos - start for pos in book['splits'] if start <= pos <= end]
		marks = [{**mark, 'start': mark['start'] - start, 'end': mark['end'] - start} for mark in book['marks'] if mark['start'] >= start and mark['end'] <= end]
		review['chapters'].append({'index': index, 'originalHash': digest(content), 'title': chapter['title'], 'text': content, 'splits': splits, 'splitContexts': [split_context(content, pos) for pos in splits], 'marks': marks, 'markTexts': [slice_units(content, mark['start'], mark['end']) for mark in marks], 'markContexts': [mark_context(content, mark['start'], mark['end']) for mark in marks]})
	if sum(len(c['splits']) for c in review['chapters']) != len(book['splits']) or sum(len(c['marks']) for c in review['chapters']) != len(book['marks']):
		raise ValueError('Split or mark outside a chapter')
	apply_review(book, review)
	return review


def apply_review(book, review):
	if not isinstance(review, dict) or review.get('bookHash') != book_hash(book):
		raise ValueError('Review does not match the input book')
	if not isinstance(review.get('chapters'), list) or len(review['chapters']) != len(book['chapters']):
		raise ValueError('Review must contain every chapter')
	result = {**book, 'text': '', 'chapters': [], 'splits': [], 'marks': []}
	for index, chapter in enumerate(review['chapters']):
		original = book['chapters'][index]
		original_text = slice_units(book['text'], original['start'], original['end'])
		number = index + 1
		if not isinstance(chapter, dict) or chapter.get('index') != index or chapter.get('originalHash') != digest(original_text):
			raise ValueError(f'Invalid chapter identity: {number}')
		title, text = chapter.get('title'), chapter.get('text')
		validate_text(title, text, original['title'], original_text, number)
		if any(not isinstance(chapter.get(key), list) for key in ('splits', 'splitContexts', 'marks', 'markTexts', 'markContexts')):
			raise ValueError(f'Invalid annotations in chapter {number}')
		splits, marks = chapter['splits'], chapter['marks']
		if any(type(pos) is not int or pos < 0 or pos > len(text) or (i > 0 and pos <= splits[i - 1]) or (pos < len(text) and text[pos] != '\n') for i, pos in enumerate(splits)):
			raise ValueError(f'Invalid split in chapter {number}')
		if any(not isinstance(m, dict) or type(m.get('start')) is not int or type(m.get('end')) is not int or m['start'] < 0 or m['start'] >= m['end'] or m['end'] > len(text) or m.get('type') not in ('italic', 'bold', 'verse') for m in marks):
			raise ValueError(f'Invalid mark in chapter {number}')
		if len({(m['start'], m['end'], m['type']) for m in marks}) != len(marks):
			raise ValueError(f'Duplicate mark in chapter {number}')
		if chapter['splitContexts'] != [split_context(text, pos) for pos in splits]:
			raise ValueError(f'Stale split context in chapter {number}')
		if chapter['markTexts'] != [text[m['start']:m['end']] for m in marks]:
			raise ValueError(f'Stale mark text in chapter {number}')
		if chapter['markContexts'] != [mark_context(text, m['start'], m['end']) for m in marks]:
			raise ValueError(f'Stale mark context in chapter {number}')
		if result['text']:
			result['text'] += '\n'
		start = len(result['text'])
		result['text'] += text
		result['chapters'].append({'title': title, 'start': start, 'end': len(result['text'])})
		result['splits'].extend(pos + start for pos in splits)
		result['marks'].extend({**m, 'start': m['start'] + start, 'end': m['end'] + start} for m in marks)
	result['textHash'] = digest(result['text'])
	return result


def merge_proposal(chapter, proposal, log):
	def once(text, part):
		if not isinstance(part, str) or not part:
			return -1
		at = text.find(part)
		return at if at >= 0 and text.find(part, at + 1) < 0 else -1

	def quoted(value):
		return json.dumps(str(value)[:60], ensure_ascii=False)

	def apply_edit(text, splits, marks, edit):
		find, replace = edit.get('find'), edit.get('replace')
		at = once(text, find)
		if at < 0 or not isinstance(replace, str):
			log(f'skip edit, not found once: {quoted(find)}')
			return text, splits, marks
		end = at + len(find)
		while at < end and replace and text[at] == replace[0]:
			at += 1
			replace = replace[1:]
		while at < end and replace and text[end - 1] == replace[-1]:
			end -= 1
			replace = replace[:-1]

		def inside(pos):
			return at < pos < end

		def within(mark):
			return mark['start'] >= at and mark['end'] <= end and (mark['start'] > at or mark['end'] < end or not replace)

		if any(not within(mark) and (inside(mark['start']) or inside(mark['end'])) for mark in marks):
			log(f'skip edit, cuts a mark: {quoted(find)}')
			return text, splits, marks
		dropped = sum(within(mark) for mark in marks) + sum(inside(pos) for pos in splits)
		if dropped:
			log(f'edit drops {dropped} mark(s) or split(s) inside: {quoted(find)}')

		def move(pos):
			return pos + len(replace) - (end - at) if pos >= end else pos

		text = text[:at] + replace + text[end:]
		splits = [move(pos) for pos in splits if not inside(pos)]
		marks = [{**mark, 'start': move(mark['start']), 'end': move(mark['end'])} for mark in marks if not within(mark)]
		return text, splits, marks

	text = chapter['text']
	splits = chapter['splits'].copy()
	marks = [mark.copy() for mark in chapter['marks']]
	for edit in proposal.get('edits', []):
		text, splits, marks = apply_edit(text, splits, marks, edit)
	for add in proposal.get('marks', []):
		around = once(text, add['context']) if 'context' in add else 0
		local = once(add.get('context', text), add.get('text')) if around >= 0 else -1
		at = around + local if local >= 0 else -1
		if at < 0 or add.get('type') not in ('italic', 'bold', 'verse'):
			log(f"skip mark, not found once: {quoted(add.get('text'))}")
			continue
		mark = {'start': at, 'end': at + len(add['text']), 'type': add['type']}
		if mark not in marks:
			marks.append(mark)
	for add in proposal.get('splits', []):
		at = once(text, add.get('before'))
		if at < 1 or text[at - 1] != '\n':
			log(f"skip split, not found once at a paragraph start: {quoted(add.get('before'))}")
			continue
		splits.append(at - 1)
	splits = sorted(set(splits))
	marks.sort(key=lambda mark: (mark['start'], mark['end']))
	return {**chapter, 'title': proposal.get('title', chapter['title']), 'text': text, 'splits': splits, 'marks': marks, 'splitContexts': [split_context(text, pos) for pos in splits], 'markTexts': [text[mark['start']:mark['end']] for mark in marks], 'markContexts': [mark_context(text, mark['start'], mark['end']) for mark in marks]}


def read_json(path):
	return json.loads(Path(path).read_text(encoding='utf-8'))


def write_json(path, value):
	with open(path, 'x', encoding='utf-8') as output:
		output.write(json.dumps(value, ensure_ascii=False, indent=2) + '\n')


def validate_text(title, text, original_title, original_text, number):
	if not isinstance(title, str) or not title.strip() or regex.search(r'[\p{Cc}\p{Cf}]', title):
		raise ValueError(f'Invalid title in chapter {number}')
	if not isinstance(text, str) or not text or text != unicodedata.normalize('NFC', text):
		raise ValueError(f'Invalid text in chapter {number}')
	if original_text.split('\n')[0] == original_title and text.split('\n')[0] != title and (original_title in text.split('\n') or title not in text.split('\n')):
		raise ValueError(f'Heading and title differ in chapter {number}')
	if regex.search(r'\n\n|  | \n|\n |[^\S \n]', text) or regex.search(r'[\p{Cc}\p{Cf}\p{Cs}\ufe00-\ufe0f\U00010000-\U0010ffff]', text.replace('\n', '')) or text.strip() != text:
		raise ValueError(f'Invalid whitespace or characters in chapter {number}')


def export_html_review(source, epub):
	book = parse_book(source)
	chapters = []
	for index, chapter in enumerate(book['chapters']):
		title, markup = chapter['title'], chapter['html']
		text = chapter['text']
		validate_text(title, text, title, text, index + 1)
		chapters.append({'index': index, 'originalHash': digest(markup), 'title': title, 'html': markup})
	return {'source': epub, 'bookHash': digest(source), 'chapters': chapters}


def merge_html(chapter, proposal):
	if 'marks' in proposal or 'splits' in proposal:
		raise ValueError('Use HTML edits for formatting')
	markup = chapter['html']
	for edit in proposal.get('edits', []):
		find, replacement = edit.get('find'), edit.get('replace')
		if not isinstance(find, str) or not find or not isinstance(replacement, str) or find not in markup or markup.find(find) != markup.rfind(find):
			raise ValueError(f"Expected one matching HTML fragment in chapter {chapter['index']}")
		markup = markup.replace(find, replacement, 1)
	parse_chapter(markup)
	return {**chapter, 'html': markup, 'title': proposal.get('title', chapter['title'])}


def apply_html_review(source, review, output_path):
	book = parse_book(source)
	if review.get('bookHash') != digest(source) or not isinstance(review.get('chapters'), list) or len(review['chapters']) != len(book['chapters']):
		raise ValueError('Review does not match the input book')
	article = book['article']
	for index, chapter in enumerate(review['chapters']):
		original = book['chapters'][index]
		if type(chapter.get('index')) is not int or chapter['index'] != index or chapter.get('originalHash') != digest(original['html']):
			raise ValueError(f'Invalid chapter identity: {index + 1}')
		title, markup = chapter['title'], chapter['html']
		section, text = parse_chapter(markup)
		validate_text(title, text, original['title'], original['text'], index + 1)
		section.set('aria-label', title)
		if original['metadataTitle']:
			section.set('data-title-source', 'metadata')
		article[index] = section
	result = serialize_book(article)
	parsed = parse_book(result)
	with open(output_path, 'x', encoding='utf-8') as output:
		output.write(result)
	print(f'Wrote {output_path}')
	check_lint(parsed, output_path)


def merge_review(review, directory):
	seen = set()
	for path in sorted(Path(directory).glob('*.json')):
		proposal = read_json(path)
		chapter = next((i for i, item in enumerate(review['chapters']) if item['index'] == proposal.get('index')), None)
		if chapter is None:
			raise ValueError(f"{path.name}: no chapter {proposal.get('index')}")
		if chapter in seen or type(proposal.get('index')) is not int:
			raise ValueError(f'Invalid or duplicate proposal for chapter {chapter}')
		seen.add(chapter)
		current = review['chapters'][chapter]
		if 'html' in current:
			review['chapters'][chapter] = merge_html(current, proposal)
		else:
			review['chapters'][chapter] = merge_proposal(current, proposal, partial(print, f'{path.name}:'))
	return review


def check_lint(book, output_path):
	errors = lint_book(book)['errors']
	for item in errors:
		print(f"Lint error: {item['rule']} ({item['count']}): {json.dumps(item['contexts'], ensure_ascii=False)}")
	if errors:
		raise ValueError(f'{len(errors)} lint error type(s); {output_path} is not ready')


def main(args):
	if len(args) != 4 or args[0] not in ('export', 'apply', 'merge'):
		raise ValueError('Usage: refine.py export <book.html> <source.epub> <review.json> | apply <book.html> <review.json> <output.html> | merge <review.json> <proposals dir> <output review.json>')
	command, source, input_path, output_path = args
	if command == 'merge':
		output = merge_review(read_json(source), input_path)
	else:
		if command == 'export' and not Path(input_path).is_file():
			raise ValueError('Source EPUB must be a file')
		if source.endswith('.html'):
			book = Path(source).read_text(encoding='utf-8')
			if command == 'apply':
				return apply_html_review(book, read_json(input_path), output_path)
			output = export_html_review(book, os.path.abspath(input_path))
		else:
			book = read_json(source)
			output = export_review(book, os.path.abspath(input_path)) if command == 'export' else apply_review(book, read_json(input_path))
	write_json(output_path, output)
	print(f'Wrote {output_path}')
	if command == 'apply':
		check_lint(output, output_path)


if __name__ == '__main__':
	try:
		main(sys.argv[1:])
	except Exception as error:
		print(error, file=sys.stderr)
		sys.exit(1)
